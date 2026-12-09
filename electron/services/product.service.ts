import { validateWeight } from '../../shared/models/weight';
import crypto from 'crypto';
import { getDatabaseConnection } from '../database/database-connection';
import { ProductRepository } from '../database/repositories/product.repository';
import { ProductBarcodeRepository } from '../database/repositories/product-barcode.repository';
import { UnitOfMeasureRepository } from '../database/repositories/unit-of-measure.repository';
import { TaxRateRepository } from '../database/repositories/tax-rate.repository';
import { ProductCategoryRepository } from '../database/repositories/product-category.repository';
import { BrandRepository } from '../database/repositories/brand.repository';
import { PricingService } from './pricing.service';
import { OpeningBalanceService } from './opening-balance.service';
import { InventoryService } from './inventory.service';
import { ShopRepository } from '../database/repositories/shop.repository';
import { resolveEffectiveNegativeStock } from './stock-policy';
import {
  CreateProductRequest, UpdateProductRequest,
  ProductData, ProductListFilter, ProductListResult,
  ProductBarcodeData,
} from '../../shared/types/ipc';
import { Product } from '../../shared/models/product';
import { logInfo } from '../utils/logger';
import {
  validateProductFields,
  validateProductPrice,
  enforceServiceProductRestrictions,
  validateBarcodeBatch,
} from './import/domain-rules';

function normalizeStr(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export class ProductService {
  private _productRepo = new ProductRepository();
  private _barcodeRepo = new ProductBarcodeRepository();
  private _unitRepo = new UnitOfMeasureRepository();
  private _taxRepo = new TaxRateRepository();
  private _categoryRepo = new ProductCategoryRepository();
  private _brandRepo = new BrandRepository();
  private _pricingService = new PricingService();
  private _openingBalanceService = new OpeningBalanceService();
  private _inventoryService = new InventoryService();
  private _shopRepo = new ShopRepository();

  private mapProductToData(product: Product): ProductData {
    const barcodes: ProductBarcodeData[] = this._barcodeRepo.listByProduct(product.id).map(b => ({
      id: b.id, productId: b.productId, barcode: b.barcode,
      barcodeType: b.barcodeType, isPrimary: b.isPrimary, isActive: b.isActive,
      createdAt: b.createdAt, updatedAt: b.updatedAt,
    }));

    const prices = this._pricingService.resolveDefaultPrice(product.id);
    const shop = this._shopRepo.getShop() || { allowNegativeStockGlobally: false };
    const effectiveNeg = resolveEffectiveNegativeStock(product, shop);

    const db = getDatabaseConnection();
    const puoms = db.prepare(`
      SELECT pu.*, u.shortName, u.name as uomName, u.decimalAllowed, u.decimalPlaces
      FROM ProductUOM pu
      JOIN UnitOfMeasure u ON u.id = pu.uomId
      WHERE pu.productId = ?
    `).all(product.id) as any[];

    const allowedUoms = puoms.map(pu => ({
      id: pu.id,
      productId: pu.productId,
      uomId: pu.uomId,
      uomCode: pu.shortName,
      uomName: pu.uomName,
      conversionFactor: Number(pu.conversionFactor),
      isBaseUOM: Boolean(pu.isBaseUOM),
      decimalAllowed: Boolean(pu.decimalAllowed),
      decimalPlaces: Number(pu.decimalPlaces),
      purchaseAllowed: Boolean(pu.purchaseAllowed),
      salesAllowed: Boolean(pu.salesAllowed),
      isActive: Boolean(pu.isActive)
    }));

    return {
      id: product.id,
      productCode: product.productCode,
      name: product.name,
      printName: product.printName,
      description: product.description,
      categoryId: product.categoryId,
      categoryName: null, // enriched via SQL in list queries; single-get enrichment below
      brandId: product.brandId,
      brandName: null,
      defaultSupplierId: product.defaultSupplierId ?? null,
      defaultSupplierName: null,
      weight: product.weight,
      weightUnit: product.weightUnit,
      primaryUnitId: product.primaryUnitId,
      unitName: null,
      unitShortName: null,
      hsnSacCode: product.hsnSacCode,
      taxRateId: product.taxRateId,
      taxRateName: null,
      taxRate: null,
      productType: product.productType,
      trackInventory: product.trackInventory,
      allowNegativeStock: effectiveNeg,
      negativeStockPolicy: product.negativeStockPolicy,
      minimumStockLevel: product.minimumStockLevel,
      reorderLevel: product.reorderLevel,
      maximumStockLevel: product.maximumStockLevel,
      sku: product.sku,
      barcodes,
      purchasePrice: prices.purchasePrice,
      sellingPrice: prices.sellingPrice,
      mrp: prices.mrp,
      wholesalePrice: prices.wholesalePrice,
      isActive: product.isActive,
      version: product.version,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
      allowedUoms,
      defaultSalesUomId: product.defaultSalesUomId,
      defaultPurchaseUomId: product.defaultPurchaseUomId,
      hasHistory: this._productRepo.hasHistory(product.id),
    };
  }

  public async listProducts(filter: ProductListFilter): Promise<ProductListResult> {
    return this._productRepo.list(filter);
  }

  public async getProductById(id: string): Promise<ProductData | null> {
    const product = this._productRepo.findById(id);
    if (!product) return null;

    const data = this.mapProductToData(product);

    const lookups = this._productRepo.getDetailLookups(product.id);
    data.categoryName = lookups.categoryName;
    data.brandName = lookups.brandName;
    data.defaultSupplierName = lookups.defaultSupplierName;
    data.unitName = lookups.unitName;
    data.unitShortName = lookups.unitShortName;
    data.taxRateName = lookups.taxRateName;
    data.taxRate = lookups.taxRate;

    return data;
  }

  public async getProductByBarcode(barcode: string): Promise<ProductData | null> {
    const product = this._productRepo.findByBarcode(barcode);
    if (!product) return null;
    return this.getProductById(product.id);
  }

  /**
   * Create a Product with Barcodes, Default Price, and optional Opening Balance
   * atomically in a single database transaction.
   * Any failure rolls back the entire operation.
   */
  public async createProduct(request: CreateProductRequest): Promise<ProductData> {
    const { product: prodInput, barcodes, defaultPrice, openingBalance } = request;
    validateWeight(prodInput.weight, prodInput.weightUnit);

    // --- Pre-transaction validation ---
    validateProductFields({
      productCode: prodInput.productCode,
      name: prodInput.name,
      productType: prodInput.productType,
    });

    const productType = prodInput.productType || 'GOODS';
    const trackInventory = productType === 'SERVICE' ? false : (prodInput.trackInventory !== false);
    const allowNegativeStock = productType === 'SERVICE' ? false : (prodInput.allowNegativeStock ?? false);
    
    enforceServiceProductRestrictions(productType, trackInventory, allowNegativeStock);
    validateProductPrice(defaultPrice);
    validateBarcodeBatch(barcodes);

    const normCode = normalizeStr(prodInput.productCode);
    if (this._productRepo.findByNormalizedCode(normCode)) {
      throw new Error(`Product code "${prodInput.productCode.trim()}" already exists.`);
    }

    if (prodInput.sku) {
      const normSku = normalizeStr(prodInput.sku);
      if (this._productRepo.findByNormalizedSku(normSku)) {
        throw new Error(`SKU "${prodInput.sku.trim()}" already exists.`);
      }
    }

    // Validate unit exists
    if (!this._unitRepo.findById(prodInput.primaryUnitId)) {
      throw new Error('Selected unit of measure does not exist.');
    }

    if (prodInput.categoryId && !this._categoryRepo.findById(prodInput.categoryId)) {
      throw new Error('Selected category does not exist.');
    }

    if (prodInput.brandId && !this._brandRepo.findById(prodInput.brandId)) {
      throw new Error('Selected brand does not exist.');
    }

    // Validate tax rate exists (if provided)
    if (prodInput.taxRateId && !this._taxRepo.findById(prodInput.taxRateId)) {
      throw new Error('Selected tax rate does not exist.');
    }

    // SERVICE-type opening balance restrictions
    if (productType === 'SERVICE') {
      if (openingBalance && (openingBalance.quantity ?? 0) > 0) {
        throw new Error('Opening balance is not allowed for SERVICE products.');
      }
    }
    if (productType === 'GOODS' && trackInventory === false && openingBalance && (openingBalance.quantity ?? 0) > 0) {
      throw new Error('Opening balance is only allowed when inventory tracking is enabled.');
    }

    for (const b of barcodes) {
      if (this._barcodeRepo.barcodeExists(b.barcode.trim())) {
        throw new Error(`Barcode "${b.barcode.trim()}" already assigned to another product.`);
      }
    }

    // Get shop for opening balance
    const shop = this._shopRepo.getShop();

    // --- Atomic transaction ---
    const db = getDatabaseConnection();
    const productId = crypto.randomUUID();

    db.transaction(() => {
      // 1. Create Product row
      this._productRepo.createRow({
        ...prodInput,
        id: productId,
        productCode: prodInput.productCode.trim(),
        name: prodInput.name.trim(),
        trackInventory: productType === 'SERVICE' ? false : (prodInput.trackInventory !== false),
        allowNegativeStock: productType === 'SERVICE' ? false : (prodInput.allowNegativeStock ?? false),
        negativeStockPolicy: productType === 'SERVICE' ? 'BLOCK' : (prodInput.negativeStockPolicy || 'INHERIT'),
        productType,
      });

      // 1.1 Create Base ProductUOM row
      const baseProductUomId = crypto.randomUUID();
      const nowStr = new Date().toISOString();
      db.prepare(`
        INSERT INTO ProductUOM (id, productId, uomId, conversionFactor, isBaseUOM, purchaseAllowed, salesAllowed, isActive, createdAt, updatedAt)
        VALUES (?, ?, ?, 1.0, 1, 1, 1, 1, ?, ?)
      `).run(baseProductUomId, productId, prodInput.primaryUnitId, nowStr, nowStr);

      // Store mapping from uomId to ProductUOM.id
      const uomIdToProductUomId = new Map<string, string>();
      uomIdToProductUomId.set(prodInput.primaryUnitId, baseProductUomId);

      // Create alternate ProductUOM rows if provided
      if (request.allowedUoms) {
        for (const item of request.allowedUoms) {
          if (item.uomId === prodInput.primaryUnitId) continue;
          const puomId = crypto.randomUUID();
          db.prepare(`
            INSERT INTO ProductUOM (id, productId, uomId, conversionFactor, isBaseUOM, purchaseAllowed, salesAllowed, isActive, createdAt, updatedAt)
            VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
          `).run(
            puomId, productId, item.uomId, item.conversionFactor,
            item.purchaseAllowed ? 1 : 0, item.salesAllowed ? 1 : 0,
            item.isActive !== false ? 1 : 0, nowStr, nowStr
          );
          uomIdToProductUomId.set(item.uomId, puomId);
        }
      }

      // Update product default sales/purchase UOMs
      let finalSalesUomId = baseProductUomId;
      let finalPurchaseUomId = baseProductUomId;

      if (prodInput.defaultSalesUomId) {
        finalSalesUomId = (uomIdToProductUomId.get(prodInput.defaultSalesUomId) || prodInput.defaultSalesUomId) as any;
      }
      if (prodInput.defaultPurchaseUomId) {
        finalPurchaseUomId = (uomIdToProductUomId.get(prodInput.defaultPurchaseUomId) || prodInput.defaultPurchaseUomId) as any;
      }

      db.prepare(`
        UPDATE Product
        SET defaultSalesUomId = ?, defaultPurchaseUomId = ?
        WHERE id = ?
      `).run(finalSalesUomId, finalPurchaseUomId, productId);

      // 2. Create Barcodes — clear primary before setting new one
      const hasPrimary = barcodes.some(b => b.isPrimary);
      for (const b of barcodes) {
        if (b.isPrimary && hasPrimary) {
          this._barcodeRepo.clearPrimaryForProduct(productId);
        }
        let bUomId = null;
        if (b.productUomId) {
          bUomId = uomIdToProductUomId.get(b.productUomId) || b.productUomId;
        } else {
          bUomId = baseProductUomId;
        }
        this._barcodeRepo.create(productId, { ...b, barcode: b.barcode.trim(), productUomId: bUomId });
      }

      // 3. Create Default ProductPrice + update cache (PricingService)
      const priceInput = {
        ...defaultPrice,
        uomId: defaultPrice.uomId || prodInput.primaryUnitId
      };
      this._pricingService.createDefaultPrice(productId, priceInput);

      // 4. Optional Opening Balance
      if (openingBalance && openingBalance.quantity > 0 && shop) {
        const openingRecord = this._openingBalanceService.create({
          productId,
          shopId: shop.id,
          quantity: openingBalance.quantity,
          unitCost: openingBalance.unitCost ?? 0,
          recordedAt: new Date().toISOString(),
        });
        this._inventoryService.postOpeningStock({
          productId,
          quantity: openingBalance.quantity,
          unitCost: openingBalance.unitCost ?? 0,
          reason: 'PRODUCT_OPENING_BALANCE',
          notes: 'Posted from Product create opening balance.',
          occurredAt: openingRecord.recordedAt,
        });
      }
    })();

    logInfo(`ProductService: Created product ${productId} (${prodInput.productCode})`);

    const created = await this.getProductById(productId);
    if (!created) throw new Error('Product creation succeeded but retrieval failed.');
    return created;
  }

  public async updateProduct(id: string, request: UpdateProductRequest): Promise<ProductData> {
    const existing = this._productRepo.findById(id);
    if (!existing) throw new Error('Product not found.');

    const { product: prodInput, barcodes, defaultPrice } = request;
    validateWeight(prodInput.weight, prodInput.weightUnit);

    // Validate code uniqueness if changing
    if (prodInput.productCode) {
      const normCode = normalizeStr(prodInput.productCode);
      const dup = this._productRepo.findByNormalizedCode(normCode);
      if (dup && dup.id !== id) throw new Error(`Product code "${prodInput.productCode.trim()}" already exists.`);
    }

    if (prodInput.sku) {
      const normSku = normalizeStr(prodInput.sku);
      const dup = this._productRepo.findByNormalizedSku(normSku);
      if (dup && dup.id !== id) throw new Error(`SKU "${prodInput.sku.trim()}" already exists.`);
    }

    if (prodInput.primaryUnitId && !this._unitRepo.findById(prodInput.primaryUnitId)) {
      throw new Error('Selected unit of measure does not exist.');
    }

    if (prodInput.categoryId && !this._categoryRepo.findById(prodInput.categoryId)) {
      throw new Error('Selected category does not exist.');
    }

    if (prodInput.brandId && !this._brandRepo.findById(prodInput.brandId)) {
      throw new Error('Selected brand does not exist.');
    }

    if (prodInput.taxRateId && !this._taxRepo.findById(prodInput.taxRateId)) {
      throw new Error('Selected tax rate does not exist.');
    }

    const productType = prodInput.productType ?? existing.productType;

    validateProductFields({
      productCode: prodInput.productCode || existing.productCode,
      name: prodInput.name || existing.name,
      productType: productType,
    });

    const trackInventory = productType === 'SERVICE' ? false : (prodInput.trackInventory !== undefined ? prodInput.trackInventory : existing.trackInventory);
    const allowNegativeStock = productType === 'SERVICE' ? false : (prodInput.allowNegativeStock !== undefined ? prodInput.allowNegativeStock : existing.allowNegativeStock);
    enforceServiceProductRestrictions(productType, trackInventory, allowNegativeStock);

    if (defaultPrice) {
      validateProductPrice(defaultPrice);
    }
    if (barcodes !== undefined) {
      validateBarcodeBatch(barcodes);
    }

    const db = getDatabaseConnection();
    db.transaction(() => {
      // 1. UOM Updates
      const existingPuoms = db.prepare('SELECT * FROM ProductUOM WHERE productId = ?').all(id) as any[];
      const primaryUnitId = prodInput.primaryUnitId || existing.primaryUnitId;


      // Update base ProductUOM if primaryUnitId changed
      if (prodInput.primaryUnitId && prodInput.primaryUnitId !== existing.primaryUnitId) {
        if (this._productRepo.hasHistory(id)) {
          throw new Error('PRODUCT_BASE_UOM_LOCKED');
        }
        const basePu = existingPuoms.find(pu => pu.isBaseUOM);
        if (basePu) {
          db.prepare('UPDATE ProductUOM SET uomId = ? WHERE id = ?').run(prodInput.primaryUnitId, basePu.id);
        }
      }

      const incomingUomIds = new Set((request.allowedUoms || []).map(u => u.uomId));
      const nowStr = new Date().toISOString();

      if (request.allowedUoms) {
        for (const incoming of request.allowedUoms) {
          if (incoming.uomId === primaryUnitId) continue;
          const match = existingPuoms.find(ex => ex.uomId === incoming.uomId);
          if (match) {
            db.prepare(`
              UPDATE ProductUOM
              SET conversionFactor = ?, purchaseAllowed = ?, salesAllowed = ?, isActive = ?, updatedAt = ?
              WHERE id = ?
            `).run(
              incoming.conversionFactor,
              incoming.purchaseAllowed ? 1 : 0,
              incoming.salesAllowed ? 1 : 0,
              incoming.isActive !== false ? 1 : 0,
              nowStr,
              match.id
            );
          } else {
            const newPuomId = crypto.randomUUID();
            db.prepare(`
              INSERT INTO ProductUOM (id, productId, uomId, conversionFactor, isBaseUOM, purchaseAllowed, salesAllowed, isActive, createdAt, updatedAt)
              VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
            `).run(
              newPuomId, id, incoming.uomId, incoming.conversionFactor,
              incoming.purchaseAllowed ? 1 : 0, incoming.salesAllowed ? 1 : 0,
              incoming.isActive !== false ? 1 : 0, nowStr, nowStr
            );
          }
        }
      }

      if (request.allowedUoms !== undefined) {
        for (const old of existingPuoms) {
          if (old.isBaseUOM) continue;
          if (!incomingUomIds.has(old.uomId)) {
            const checkOpening = db.prepare('SELECT count(*) as c FROM InventoryOpeningBalance WHERE productId = ? AND transactionUomId = ?').get(id, old.uomId) as any;
            const checkPurchase = db.prepare('SELECT count(*) as c FROM PurchaseInvoiceLine WHERE productId = ? AND unitId = ?').get(id, old.uomId) as any;
            const checkSales = db.prepare('SELECT count(*) as c FROM SalesInvoiceLine WHERE productId = ? AND unitId = ?').get(id, old.uomId) as any;
            const checkAdjust = db.prepare('SELECT count(*) as c FROM InventoryAdjustmentLine WHERE productId = ? AND transactionUomId = ?').get(id, old.uomId) as any;
            const hasUomHistory = (checkOpening?.c > 0) || (checkPurchase?.c > 0) || (checkSales?.c > 0) || (checkAdjust?.c > 0);
            if (hasUomHistory) {
              db.prepare('UPDATE ProductUOM SET isActive = 0, updatedAt = ? WHERE id = ?').run(nowStr, old.id);
            } else {
              db.prepare('DELETE FROM ProductUOM WHERE id = ?').run(old.id);
            }
          }
        }
      }

      // Fetch updated ProductUOM list to build the mapping map
      const updatedPuoms = db.prepare('SELECT * FROM ProductUOM WHERE productId = ?').all(id) as any[];
      const uomIdToProductUomId = new Map<string, string>();
      for (const pu of updatedPuoms) {
        uomIdToProductUomId.set(pu.uomId, pu.id);
      }

      // Map default UOM fields
      let defaultSalesUomId = prodInput.defaultSalesUomId !== undefined ? prodInput.defaultSalesUomId : existing.defaultSalesUomId;
      let defaultPurchaseUomId = prodInput.defaultPurchaseUomId !== undefined ? prodInput.defaultPurchaseUomId : existing.defaultPurchaseUomId;

      if (defaultSalesUomId) {
        defaultSalesUomId = uomIdToProductUomId.get(defaultSalesUomId) || defaultSalesUomId;
      } else {
        defaultSalesUomId = updatedPuoms.find(pu => pu.isBaseUOM)?.id || null;
      }
      if (defaultPurchaseUomId) {
        defaultPurchaseUomId = uomIdToProductUomId.get(defaultPurchaseUomId) || defaultPurchaseUomId;
      } else {
        defaultPurchaseUomId = updatedPuoms.find(pu => pu.isBaseUOM)?.id || null;
      }

      // 2. Update Product row
      this._productRepo.update(id, {
        ...prodInput,
        trackInventory,
        allowNegativeStock,
        negativeStockPolicy: productType === 'SERVICE' ? 'BLOCK' : (prodInput.negativeStockPolicy || 'INHERIT'),
        defaultSalesUomId,
        defaultPurchaseUomId
      });

      // 3. Re-create barcodes with resolved productUomId
      if (barcodes !== undefined) {
        for (const b of barcodes) {
          if (this._barcodeRepo.barcodeExists(b.barcode.trim(), id)) {
            throw new Error(`Barcode "${b.barcode.trim()}" already assigned to another product.`);
          }
        }
        this._barcodeRepo.deleteByProductId(id);
        const hasPrimary = barcodes.some(b => b.isPrimary);
        for (const b of barcodes) {
          if (b.isPrimary && hasPrimary) {
            this._barcodeRepo.clearPrimaryForProduct(id);
          }
          let bUomId = null;
          if (b.productUomId) {
            bUomId = uomIdToProductUomId.get(b.productUomId) || b.productUomId;
          } else {
            bUomId = updatedPuoms.find(pu => pu.isBaseUOM)?.id || null;
          }
          this._barcodeRepo.create(id, { ...b, barcode: b.barcode.trim(), productUomId: bUomId });
        }
      }

      // 4. Update defaultPrice
      if (defaultPrice !== undefined) {
        if (defaultPrice.sellingPrice < 0) throw new Error('Selling price cannot be negative.');
        if (defaultPrice.mrp < 0) throw new Error('MRP cannot be negative.');
        const priceInput = {
          ...defaultPrice,
          uomId: defaultPrice.uomId || primaryUnitId
        };
        this._pricingService.updateDefaultPrice(id, priceInput);
      }
    })();

    logInfo(`ProductService: Updated product ${id}`);

    const updated = await this.getProductById(id);
    if (!updated) throw new Error('Product update succeeded but retrieval failed.');
    return updated;
  }

  public async setProductActive(id: string, isActive: boolean): Promise<ProductData> {
    const existing = this._productRepo.findById(id);
    if (!existing) throw new Error('Product not found.');
    this._productRepo.setActive(id, isActive);
    const updated = await this.getProductById(id);
    if (!updated) throw new Error('Product status update succeeded but retrieval failed.');
    return updated;
  }
}

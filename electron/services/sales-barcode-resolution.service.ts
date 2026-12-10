import { inventoryReadBranchIds, type InventoryBranchScope } from '../database/repositories/inventory-branch-scope';
import { getDatabaseConnection } from '../database/database-connection';
import { POSProductResult } from '../../shared/types/pos';
import { SalesPriceResolutionService } from './sales-price-resolution.service';
import { resolveEffectiveNegativeStock } from './stock-policy';

export class SalesBarcodeResolutionService {
  constructor(private readonly scope?: InventoryBranchScope) {}

  private priceResolutionService = new SalesPriceResolutionService();

  public resolveProductByBarcode(input: {
    shopId: string;
    barcode: string;
    customerId?: string;
    draftDate?: string;
  }): POSProductResult {
    const db = getDatabaseConnection();
    const shop = db.prepare('SELECT * FROM Shop WHERE id = ?').get(input.shopId) as any;
    
    // 1. Normalize barcode deterministically
    const normalizedBarcode = input.barcode.trim();
    if (!normalizedBarcode) {
      throw new Error('Barcode cannot be empty.');
    }

    // 2. Find matching active barcodes
    const barcodeRows = db.prepare(`
      SELECT * FROM ProductBarcode 
      WHERE barcode = ? AND isActive = 1
    `).all(normalizedBarcode) as any[];

    if (barcodeRows.length === 0) {
      throw new Error('PRODUCT_NOT_FOUND');
    }

    // 3. Detect duplicate active barcode conflicts
    if (barcodeRows.length >= 2) {
      throw new Error(`Duplicate active barcode conflict detected for "${normalizedBarcode}".`);
    }

    const barcodeRow = barcodeRows[0];
    const productId = barcodeRow.productId;

    // 4. Load Product details
    const product = db.prepare('SELECT * FROM Product WHERE id = ?').get(productId) as any;
    if (!product) {
      throw new Error(`Product associated with barcode "${normalizedBarcode}" not found.`);
    }

    // 5. Confirm Product is active
    if (!product.isActive) {
      throw new Error(`Product "${product.name}" is inactive.`);
    }

    // 6. Resolve UOM from barcode
    let puom = null;
    if (barcodeRow.productUomId) {
      puom = db.prepare('SELECT * FROM ProductUOM WHERE id = ? AND isActive = 1').get(barcodeRow.productUomId) as any;
    }
    if (!puom && product.defaultSalesUomId) {
      puom = db.prepare('SELECT * FROM ProductUOM WHERE id = ? AND isActive = 1').get(product.defaultSalesUomId) as any;
    }
    if (!puom) {
      puom = db.prepare('SELECT * FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1').get(productId, product.primaryUnitId) as any;
    }

    const puomUnit = db.prepare('SELECT * FROM UnitOfMeasure WHERE id = ?').get(puom?.uomId ?? product.primaryUnitId) as any;
    const unitName = puomUnit ? puomUnit.shortName : null;
    const allowsDecimalQuantity = puomUnit ? Boolean(puomUnit.decimalAllowed) : false;
    const decimalPlaces = puomUnit ? (puomUnit.decimalPlaces ?? 0) : 0;

    // 7. Load TaxRate
    let taxCategory: 'EXEMPT' | 'GST' | 'ZERO_RATED' | 'NON_GST' = 'EXEMPT';
    let taxRate = 0;
    if (product.taxRateId) {
      const tax = db.prepare('SELECT * FROM TaxRate WHERE id = ?').get(product.taxRateId) as any;
      if (tax) {
        if (!tax.isActive) {
          throw new Error(`Tax rate "${tax.name}" is inactive.`);
        }
        taxCategory = tax.taxType;
        taxRate = tax.rate;
      }
    }

    // 8. Resolve Product Price for the scanned/resolved UOM
    const priceResolution = this.priceResolutionService.resolvePrice({
      shopId: input.shopId,
      productId: product.id,
      customerId: input.customerId,
      draftDate: input.draftDate,
      uomId: puom ? puom.uomId : product.primaryUnitId,
    });

    // 9. Load current stock summary (in base UOM)
    const stockRow = db.prepare('SELECT COALESCE(SUM(quantity), 0) AS quantityOnHand FROM InventoryTransaction WHERE shopId = ? AND productId = ? AND branchId IN (SELECT value FROM json_each(?))').get(input.shopId, product.id, JSON.stringify(inventoryReadBranchIds(input.shopId, this.scope))) as { quantityOnHand: number } | undefined;
    const currentStock = stockRow ? stockRow.quantityOnHand : 0;

    // Build allowedUoms DTO list
    const puoms = db.prepare(`
      SELECT pu.*, u.shortName, u.name as uomName, u.decimalAllowed, u.decimalPlaces
      FROM ProductUOM pu
      JOIN UnitOfMeasure u ON u.id = pu.uomId
      WHERE pu.productId = ? AND pu.isActive = 1
    `).all(product.id) as any[];

    const allowedUoms: any[] = [];
    for (const item of puoms) {
      if (!item.salesAllowed) continue;
      try {
        const uomPrice = this.priceResolutionService.resolvePrice({
          shopId: input.shopId,
          productId: product.id,
          customerId: input.customerId,
          draftDate: input.draftDate,
          uomId: item.uomId
        });
        allowedUoms.push({
          productUomId: item.id,
          uomId: item.uomId,
          code: item.shortName,
          name: item.uomName,
          conversionFactor: Number(item.conversionFactor),
          decimalAllowed: Boolean(item.decimalAllowed),
          decimalPlaces: item.decimalPlaces ?? 0,
          resolvedSellingPrice: uomPrice.sellingPrice,
          mrp: uomPrice.mrp,
          priceSource: uomPrice.priceSource,
          isDefault: puom ? item.id === puom.id : item.id === product.defaultSalesUomId
        });
      } catch (e) {
        // Skip UOM if pricing fails
      }
    }

    return {
      productId: product.id,
      productCode: product.productCode,
      productName: product.name,
      productType: product.productType,
      barcode: barcodeRow.barcode,
      unitId: puom ? puom.uomId : product.primaryUnitId,
      unitName,
      allowsDecimalQuantity,
      decimalPlaces,
      taxRateId: product.taxRateId,
      taxCategory,
      taxRate,
      hsnSacCode: product.hsnSacCode || null,
      sellingPrice: priceResolution.sellingPrice,
      mrp: priceResolution.mrp,
      minimumSellingPrice: null,
      minimumSellingPriceConfigured: false,
      priceSource: priceResolution.priceSource,
      currentStock,
      stockAsOf: new Date().toISOString(),
      trackInventory: Boolean(product.trackInventory),
      allowNegativeStock: resolveEffectiveNegativeStock(product, shop || { allowNegativeStockGlobally: 0 }),
      warnings: priceResolution.warnings,
      allowedUoms,
      defaultSalesUomId: puom ? puom.id : product.defaultSalesUomId,
      defaultPurchaseUomId: product.defaultPurchaseUomId
    };
  }
}

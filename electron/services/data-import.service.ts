import { normalizeProductCode, assertNoProductCodeCollisions, resolveImportedProduct, importedProductFields, optionalImportText } from './import/product-import-fields';
import { normalizeSupplierText } from '../database/repositories/supplier.repository';
import { DEFAULT_PRICE_BOOK_ID } from '../database/repositories/price-book.repository';
import { parseImportedWeight } from '../../shared/models/weight';
import * as XLSX from 'xlsx';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { app } from 'electron';
import { getDatabaseConnection } from '../database/database-connection';
import { ProductRepository } from '../database/repositories/product.repository';
import { ProductService } from './product.service';
import { CustomerService } from './customer.service';
import { SupplierService } from './supplier.service';
import { InventoryService } from './inventory.service';
import { UnitOfMeasureService } from './unit-of-measure.service';
import { BrandService } from './brand.service';
import { ProductCategoryService } from './product-category.service';
import { getImportTempDir } from '../database/database-paths';

export interface ImportPreviewRow {
  sheet: string;
  rowNumber: number;
  businessKey: string;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'SKIP' | 'READ_ONLY' | 'REJECT';
  status: 'VALID' | 'INVALID' | 'SKIPPED' | 'READ_ONLY';
  message: string | null;
  errorCode?: string | null;
}

export interface ImportJobSummary {
  jobId: string;
  fileName: string;
  timestamp: string;
  mode: 'CREATE_AND_UPDATE' | 'CREATE_ONLY' | 'UPDATE_ONLY';
  totalRows: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  readOnly: number;
  failed: number;
  rows: ImportPreviewRow[];
}

export class DataImportService {
  private static activeJobs = new Map<string, {
    filePath: string;
    mode: string;
    skipUnchanged: boolean;
    summary: ImportJobSummary;
  }>();

  private productRepo = new ProductRepository();
  private productService = new ProductService();
  private customerService = new CustomerService();
  private supplierService = new SupplierService();
  private inventoryService = new InventoryService();
  private uomService = new UnitOfMeasureService();
  private brandService = new BrandService();
  private categoryService = new ProductCategoryService();

  public async validateImportFile(filePath: string, mode: 'CREATE_AND_UPDATE' | 'CREATE_ONLY' | 'UPDATE_ONLY', skipUnchanged: boolean): Promise<ImportJobSummary> {
    // 1. Initial size safety limit check
    const stats = fs.statSync(filePath);
    if (stats.size > 25 * 1024 * 1024) { // 25 MB limit
      throw new Error('IMPORT_FILE_TOO_LARGE: File size exceeds the maximum limit of 25 MB.');
    }

    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.readFile(filePath, { cellFormula: false });
    } catch (err: any) {
      throw new Error(`INVALID_IMPORT_FILE: Failed to read Excel file: ${err.message}`);
    }

    if (workbook.vbaraw) {
      throw new Error('INVALID_IMPORT_FILE: Excel files with VBA macros are blocked.');
    }

    // 2. Validate Metadata version
    const metaSheet = workbook.Sheets['METADATA'];
    if (!metaSheet) {
      throw new Error('MISSING_REQUIRED_SHEET: METADATA sheet is missing.');
    }
    const metaRows = XLSX.utils.sheet_to_json(metaSheet) as any[];
    const versionRow = metaRows.find((r: any) => String(r.Key || r.key || '').trim().toLowerCase() === 'export version');
    if (!versionRow || String(versionRow.Value || versionRow.value || '').trim() !== '1') {
      throw new Error('UNSUPPORTED_IMPORT_VERSION: Supported export schema version is 1.');
    }

    const jobId = `job-${crypto.randomUUID()}`;
    const nowStr = new Date().toISOString();

    const db = getDatabaseConnection();

    // 3. Load DB caching maps
    const units = db.prepare('SELECT id, shortName, name FROM UnitOfMeasure').all() as any[];
    const existingUnits = new Map<string, { id: string; name: string }>();
    for (const u of units) existingUnits.set(u.shortName.toLowerCase(), { id: u.id, name: u.name });

    const categories = db.prepare('SELECT id, name FROM ProductCategory').all() as any[];
    const existingCategories = new Map<string, string>();
    for (const c of categories) existingCategories.set(c.name.toLowerCase(), c.id);

    const brands = db.prepare('SELECT id, name FROM Brand').all() as any[];
    const existingBrands = new Map<string, string>();
    for (const b of brands) existingBrands.set(b.name.toLowerCase(), b.id);

    const taxRates = db.prepare('SELECT id, name FROM TaxRate').all() as any[];
    const existingTaxRates = new Map<string, string>();
    for (const t of taxRates) existingTaxRates.set(t.name.toLowerCase(), t.id);

    const dbProducts = db.prepare(`
      SELECT p.id, p.productCode, p.name, p.weight, p.weightUnit, p.sku, p.description, p.hsnSacCode, p.defaultSupplierId, p.primaryUnitId, u.shortName as unitCode, p.trackInventory, p.allowNegativeStock, p.negativeStockPolicy, p.minimumStockLevel, p.maximumStockLevel, p.reorderLevel, p.isActive
      FROM Product p
      JOIN UnitOfMeasure u ON p.primaryUnitId = u.id
    `).all() as any[];
    const existingProducts = new Map<string, any>();
    for (const p of dbProducts) {
      existingProducts.set(normalizeProductCode(p.productCode), {
        ...p,
        trackInventory: p.trackInventory === 1,
        allowNegativeStock: p.allowNegativeStock === 1,
        isActive: p.isActive === 1,
        hasHistory: this.productRepo.hasHistory(p.id)
      });
    }

    const dbCustomers = db.prepare('SELECT * FROM Customer').all() as any[];
    const existingCustomers = new Map<string, any>();
    for (const c of dbCustomers) {
      existingCustomers.set(c.customerCode.toLowerCase(), {
        ...c,
        isWalkIn: c.isWalkIn === 1,
        isActive: c.isActive === 1
      });
    }

    const dbSuppliers = db.prepare('SELECT * FROM Supplier').all() as any[];
    const existingSuppliers = new Map<string, any>();
    for (const s of dbSuppliers) {
      existingSuppliers.set(normalizeSupplierText(s.supplierCode), {
        ...s,
        isActive: s.isActive === 1
      });
    }

    const puoms = db.prepare(`
      SELECT pu.id, pu.productId, pu.uomId, p.productCode, u.shortName as unitCode, pu.isBaseUOM, pu.conversionFactor, pu.salesAllowed, pu.purchaseAllowed, pu.isActive
      FROM ProductUOM pu
      JOIN Product p ON pu.productId = p.id
      JOIN UnitOfMeasure u ON pu.uomId = u.id
    `).all() as any[];
    const existingProductUOMs = new Map<string, any>();
    for (const pu of puoms) {
      existingProductUOMs.set(`${pu.productCode.toLowerCase()}:${pu.unitCode.toLowerCase()}`, {
        ...pu,
        isBaseUOM: pu.isBaseUOM === 1,
        salesAllowed: pu.salesAllowed === 1,
        purchaseAllowed: pu.purchaseAllowed === 1,
        isActive: pu.isActive === 1
      });
    }

    const barcodes = db.prepare('SELECT barcode, productId FROM ProductBarcode').all() as any[];
    const existingBarcodes = new Map<string, string>();
    for (const b of barcodes) existingBarcodes.set(b.barcode.toLowerCase(), b.productId);

    // Track planned creations in-memory to resolve cross-sheet relations
    const plannedUnits = new Set<string>();
    const plannedCategories = new Set<string>();
    const plannedBrands = new Set<string>();
    const plannedTaxRates = new Set<string>();
    const plannedProducts = new Map<string, string>(); // code -> baseUomCode
    const plannedCustomers = new Set<string>();
    const plannedSuppliers = new Set<string>();

    const previewRows: ImportPreviewRow[] = [];

    // Helper to get sheet rows safely
    const getSheetRows = (name: string, requiredCols: string[]): any[] => {
      const sheet = workbook.Sheets[name];
      if (!sheet) return [];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' }) as any[];
      if (rows.length === 0) return [];
      const headers = Object.keys(rows[0]);
      for (const req of requiredCols) {
        if (!headers.includes(req)) {
          throw new Error(`MISSING_REQUIRED_COLUMN: Sheet "${name}" is missing required column "${req}".`);
        }
      }
      return rows;
    };

    // Stage 1: Load and check master sheets to populate planned sets
    const rawUoms = getSheetRows('UOMS', ['UOM Code', 'UOM Name']);
    for (const row of rawUoms) {
      const code = String(row['UOM Code'] || '').trim();
      if (code) plannedUnits.add(code.toLowerCase());
    }

    const rawCats = getSheetRows('CATEGORIES', ['Category Name']);
    for (const row of rawCats) {
      const name = String(row['Category Name'] || '').trim();
      if (name) plannedCategories.add(name.toLowerCase());
    }

    const rawBrands = getSheetRows('BRANDS', ['Brand Name']);
    for (const row of rawBrands) {
      const name = String(row['Brand Name'] || '').trim();
      if (name) plannedBrands.add(name.toLowerCase());
    }

    const rawTaxes = getSheetRows('TAX_CODES', ['Tax Code', 'Tax Name', 'Tax Category']);
    for (const row of rawTaxes) {
      const code = String(row['Tax Code'] || '').trim();
      if (code) plannedTaxRates.add(code.toLowerCase());
    }

    const rawProducts = getSheetRows('PRODUCTS', ['Product Code', 'Product Name', 'Product Type', 'Base UOM Code']);
    for (const row of rawProducts) {
      const code = String(row['Product Code'] || '').trim();
      const baseUom = String(row['Base UOM Code'] || '').trim();
      if (code && baseUom) plannedProducts.set(normalizeProductCode(code), baseUom.toLowerCase());
    }

    const rawCustomers = getSheetRows('CUSTOMERS', ['Customer Code', 'Customer Name']);
    for (const row of rawCustomers) {
      const code = String(row['Customer Code'] || '').trim();
      if (code) plannedCustomers.add(code.toLowerCase());
    }

    const rawSuppliers = getSheetRows('SUPPLIERS', ['Supplier Code', 'Supplier Name']);
    for (const row of rawSuppliers) {
      const code = String(row['Supplier Code'] || '').trim();
      if (code) plannedSuppliers.add(code.toLowerCase());
    }

    // Row limits check
    let totalRowsCount = 0;
    const allSheetNames = workbook.SheetNames;
    for (const name of allSheetNames) {
      const sheet = workbook.Sheets[name];
      if (sheet) {
        const rows = XLSX.utils.sheet_to_json(sheet);
        totalRowsCount += rows.length;
        if (rows.length > 50000) {
          throw new Error(`IMPORT_FILE_TOO_LARGE: Sheet "${name}" exceeds the maximum limit of 50,000 rows.`);
        }
      }
    }
    if (totalRowsCount > 100000) {
      throw new Error('IMPORT_FILE_TOO_LARGE: Total rows exceed the maximum limit of 100,000 rows.');
    }

    // Helper to evaluate row plan
    const evaluateAction = (
      sheet: string,
      rowNumber: number,
      businessKey: string,
      exists: boolean,
      isIdentical: boolean,
      validators: () => string | null
    ): ImportPreviewRow => {
      let action: any = 'UNCHANGED';
      let status: any = 'VALID';
      let message: string | null = null;

      const validationError = validators();
      if (validationError) {
        action = 'REJECT';
        status = 'INVALID';
        message = validationError;
      } else if (exists) {
        if (isIdentical) {
          action = 'UNCHANGED';
          status = 'SKIPPED';
        } else {
          if (mode === 'CREATE_ONLY') {
            action = 'SKIP';
            status = 'SKIPPED';
            message = 'Record already exists (Create Only mode)';
          } else {
            action = 'UPDATE';
            status = 'VALID';
          }
        }
      } else {
        if (mode === 'UPDATE_ONLY') {
          action = 'SKIP';
          status = 'SKIPPED';
          message = 'Record not found (Update Only mode)';
        } else {
          action = 'CREATE';
          status = 'VALID';
        }
      }

      return { sheet, rowNumber, businessKey, action, status, message };
    };

    // Loop through recognized sheets and validate
    // 1. UOMS
    rawUoms.forEach((row, idx) => {
      const code = String(row['UOM Code'] || '').trim();
      const name = String(row['UOM Name'] || '').trim();
      const existing = existingUnits.get(code.toLowerCase());
      const isIdentical = existing ? (existing.name.toLowerCase() === name.toLowerCase()) : false;

      const preview = evaluateAction('UOMS', idx + 2, code, !!existing, isIdentical, () => {
        if (!code) return 'MISSING_REQUIRED_COLUMN: UOM Code is required.';
        if (!name) return 'MISSING_REQUIRED_COLUMN: UOM Name is required.';
        return null;
      });
      previewRows.push(preview);
    });

    // 2. CATEGORIES
    rawCats.forEach((row, idx) => {
      const name = String(row['Category Name'] || '').trim();
      const desc = String(row['Description'] || '').trim();
      const existingId = existingCategories.get(name.toLowerCase());
      const isIdentical = !!existingId; // Simplified check

      const preview = evaluateAction('CATEGORIES', idx + 2, name, !!existingId, isIdentical, () => {
        if (!name) return 'Category Name is required.';
        return null;
      });
      previewRows.push(preview);
    });

    // 3. BRANDS
    rawBrands.forEach((row, idx) => {
      const name = String(row['Brand Name'] || '').trim();
      const existingId = existingBrands.get(name.toLowerCase());
      const isIdentical = !!existingId;

      const preview = evaluateAction('BRANDS', idx + 2, name, !!existingId, isIdentical, () => {
        if (!name) return 'Brand Name is required.';
        return null;
      });
      previewRows.push(preview);
    });

    // 4. TAX_CODES
    rawTaxes.forEach((row, idx) => {
      const code = String(row['Tax Code'] || '').trim();
      const rate = Number(row['GST Rate'] || 0);
      const existingId = existingTaxRates.get(code.toLowerCase());
      const isIdentical = !!existingId;

      const preview = evaluateAction('TAX_CODES', idx + 2, code, !!existingId, isIdentical, () => {
        if (!code) return 'Tax Code is required.';
        if (isNaN(rate) || rate < 0) return 'GST Rate must be non-negative.';
        return null;
      });
      previewRows.push(preview);
    });

    // 5. PRODUCTS
    if (rawProducts.length) assertNoProductCodeCollisions();
    const firstProductRows = new Map<string, number>();
    rawProducts.forEach((row, idx) => {
      const code = String(row['Product Code'] || '').trim();
      const name = String(row['Product Name'] || '').trim();
      const baseUom = String(row['Base UOM Code'] || '').trim();
      const key = normalizeProductCode(code);
      const existing = existingProducts.get(key);
      const firstRow = firstProductRows.get(key);
      if (firstRow === undefined) firstProductRows.set(key, idx + 2);
      const hsn = optionalImportText(row['HSN/SAC Code'] ?? row['HSN/SAC']);
      const supplierCode = optionalImportText(row['Tagged Supplier Code']);
      const supplier = supplierCode ? existingSuppliers.get(normalizeSupplierText(supplierCode)) : undefined;
      
      let importedWeight: Partial<ReturnType<typeof parseImportedWeight>> = {};
      let weightError: string | undefined;
      try {
        importedWeight = parseImportedWeight(row['Weight'], row['Weight Unit']);
      } catch (error) {
        weightError = error instanceof Error ? error.message : 'Invalid product weight.';
      }
      const isIdentical = existing ? (
        !weightError &&
        (!hsn || hsn === existing.hsnSacCode) &&
        (!supplierCode || supplier?.id === existing.defaultSupplierId) &&
        (importedWeight.weight === undefined || importedWeight.weight === existing.weight) &&
        (importedWeight.weightUnit === undefined || importedWeight.weightUnit === existing.weightUnit) &&
        existing.name === name &&
        existing.unitCode.toLowerCase() === baseUom.toLowerCase()
      ) : false;

      const preview = evaluateAction('PRODUCTS', idx + 2, code, !!existing, isIdentical, () => {
        if (firstRow !== undefined) return `Duplicate Product Code; first occurrence is row ${firstRow}.`;
        if (hsn && hsn.length > 20) return 'HSN/SAC Code cannot exceed 20 characters.';
        if (supplierCode && !supplier) return `Tagged Supplier Code "${supplierCode}" does not exist in Supplier Master.`;
        if (!code) return 'Product Code is required.';
        if (!name) return 'Product Name is required.';
        if (!baseUom) return 'Base UOM Code is required.';
        if (weightError) return weightError;
        
        // Base UOM locked validation
        if (existing) {
          if (existing.unitCode.toLowerCase() !== baseUom.toLowerCase() && existing.hasHistory) {
            return 'PRODUCT_BASE_UOM_LOCKED: Base UOM cannot be changed after inventory or transaction history exists.';
          }
        } else {
          // Verify Base UOM Code exists or is planned
          if (!existingUnits.has(baseUom.toLowerCase()) && !plannedUnits.has(baseUom.toLowerCase())) {
            return 'INVALID_UOM: Base UOM Code must exist in UOMs sheet or database.';
          }
        }
        return null;
      });
      previewRows.push(preview);
    });

    // 6. PRODUCT_UOMS
    const rawProdUoms = getSheetRows('PRODUCT_UOMS', ['Product Code', 'UOM Code', 'Conversion Factor']);
    rawProdUoms.forEach((row, idx) => {
      const prodCode = String(row['Product Code'] || '').trim();
      const uomCode = String(row['UOM Code'] || '').trim();
      const factor = Number(row['Conversion Factor'] || 1.0);
      const isBase = String(row['Is Base UOM'] || '').trim().toUpperCase() === 'TRUE';

      const key = `${prodCode.toLowerCase()}:${uomCode.toLowerCase()}`;
      const existing = existingProductUOMs.get(key);
      const isIdentical = existing ? (existing.conversionFactor === factor && existing.isBaseUOM === isBase) : false;

      const preview = evaluateAction('PRODUCT_UOMS', idx + 2, `${prodCode}/${uomCode}`, !!existing, isIdentical, () => {
        if (!prodCode) return 'Product Code is required.';
        if (!uomCode) return 'UOM Code is required.';
        if (isNaN(factor) || factor <= 0) return 'INVALID_CONVERSION_FACTOR: Conversion Factor must be a positive number.';

        // Product existence
        const dbProd = existingProducts.get(normalizeProductCode(prodCode));
        if (!dbProd && !plannedProducts.has(normalizeProductCode(prodCode))) {
          return 'RECORD_NOT_FOUND: Product Code does not exist.';
        }

        // Base UOM constraints
        if (isBase && factor !== 1.0) {
          return 'INVALID_CONVERSION_FACTOR: Base UOM must have a conversion factor of 1.0.';
        }

        if (dbProd) {
          // Lock check
          if (dbProd.unitCode.toLowerCase() !== uomCode.toLowerCase() && isBase && dbProd.hasHistory) {
            return 'PRODUCT_BASE_UOM_LOCKED: Base UOM cannot be changed after inventory or transaction history exists.';
          }
        }
        return null;
      });
      previewRows.push(preview);
    });

    // 7. PRODUCT_PRICES
    const rawPrices = getSheetRows('PRODUCT_PRICES', ['Product Code', 'UOM Code', 'Selling Price']);
    rawPrices.forEach((row, idx) => {
      const prodCode = String(row['Product Code'] || '').trim();
      const uomCode = String(row['UOM Code'] || '').trim();
      const sellPrice = Number(row['Selling Price'] || 0.0);

      const key = `${prodCode.toLowerCase()}:${uomCode.toLowerCase()}`;
      const existingUom = existingProductUOMs.get(key);
      
      // Look up price
      let existingPrice: any = null;
      if (existingUom) {
        existingPrice = db.prepare('SELECT sellingPrice FROM ProductPrice WHERE productId = ? AND COALESCE(uomId, ?) = ? AND priceBookId = ? ORDER BY isActive DESC, effectiveFrom DESC').get(existingUom.productId, existingUom.isBaseUOM ? existingUom.uomId : '', existingUom.uomId, DEFAULT_PRICE_BOOK_ID);
      }
      const isIdentical = existingPrice ? (existingPrice.sellingPrice === sellPrice) : false;

      const preview = evaluateAction('PRODUCT_PRICES', idx + 2, `${prodCode}/${uomCode}`, !!existingPrice, isIdentical, () => {
        if (!prodCode) return 'Product Code is required.';
        if (!uomCode) return 'UOM Code is required.';
        if (isNaN(sellPrice) || sellPrice < 0) return 'INVALID_PRICE: Selling Price must be a non-negative number.';
        
        // Product existence
        if (!existingProducts.has(normalizeProductCode(prodCode)) && !plannedProducts.has(normalizeProductCode(prodCode))) {
          return 'RECORD_NOT_FOUND: Product Code does not exist.';
        }
        return null;
      });
      previewRows.push(preview);
    });

    // 8. PRODUCT_BARCODES
    const rawBarcodes = getSheetRows('PRODUCT_BARCODES', ['Product Code', 'Barcode']);
    rawBarcodes.forEach((row, idx) => {
      const prodCode = String(row['Product Code'] || '').trim();
      const barcode = String(row['Barcode'] || '').trim();
      const uomCode = String(row['UOM Code'] || '').trim();

      const existingProdIdForBarcode = existingBarcodes.get(barcode.toLowerCase());
      const existingProd = existingProducts.get(normalizeProductCode(prodCode));
      const isIdentical = existingProdIdForBarcode ? (existingProd && existingProd.id === existingProdIdForBarcode) : false;

      const preview = evaluateAction('PRODUCT_BARCODES', idx + 2, barcode, !!existingProdIdForBarcode, isIdentical, () => {
        if (!prodCode) return 'Product Code is required.';
        if (!barcode) return 'Barcode is required.';

        // Uniqueness
        if (existingProdIdForBarcode && (!existingProd || existingProd.id !== existingProdIdForBarcode)) {
          return 'BARCODE_ALREADY_EXISTS: Barcode already assigned to another product.';
        }
        return null;
      });
      previewRows.push(preview);
    });

    // 9. CUSTOMERS
    rawCustomers.forEach((row, idx) => {
      const code = String(row['Customer Code'] || '').trim();
      const name = String(row['Customer Name'] || '').trim();
      const phone = String(row['Phone'] || '').trim();
      const existing = existingCustomers.get(code.toLowerCase());
      const isIdentical = existing ? (existing.name === name && existing.phone === phone) : false;

      const preview = evaluateAction('CUSTOMERS', idx + 2, code, !!existing, isIdentical, () => {
        if (!code) return 'Customer Code is required.';
        if (!name) return 'Customer Name is required.';
        return null;
      });
      previewRows.push(preview);
    });

    // 10. SUPPLIERS
    rawSuppliers.forEach((row, idx) => {
      const code = String(row['Supplier Code'] || '').trim();
      const name = String(row['Supplier Name'] || '').trim();
      const existing = existingSuppliers.get(code.toLowerCase());
      const isIdentical = existing ? (existing.supplierName === name) : false;

      const preview = evaluateAction('SUPPLIERS', idx + 2, code, !!existing, isIdentical, () => {
        if (!code) return 'Supplier Code is required.';
        if (!name) return 'Supplier Name is required.';
        return null;
      });
      previewRows.push(preview);
    });

    // 11. OPENING_STOCK
    const rawOpening = getSheetRows('OPENING_STOCK', ['Reference', 'Opening Date', 'Product Code', 'Transaction Quantity']);
    rawOpening.forEach((row, idx) => {
      const ref = String(row['Reference'] || '').trim();
      const code = String(row['Product Code'] || '').trim();
      const qty = Number(row['Transaction Quantity'] || 0.0);

      // Check if reference exists in DB
      const existingCount = db.prepare('SELECT count(*) as c FROM InventoryOpeningBalance WHERE COALESCE(reference, id) = ?').get(ref) as { c: number };
      const exists = existingCount.c > 0;

      const preview = evaluateAction('OPENING_STOCK', idx + 2, `${ref}/${code}`, exists, false, () => {
        if (!ref) return 'Reference is required.';
        if (!code) return 'Product Code is required.';
        if (isNaN(qty) || qty <= 0) return 'Transaction Quantity must be positive.';

        if (exists) {
          return 'OPENING_STOCK_ALREADY_EXISTS: Opening stock transaction reference already exists and cannot be modified.';
        }
        return null;
      });
      previewRows.push(preview);
    });

    // 12. STOCK_ADJUSTMENTS
    const rawAdjust = getSheetRows('STOCK_ADJUSTMENTS', ['Reference', 'Date', 'Product Code', 'Quantity', 'UOM Code', 'Adjustment Type']);
    rawAdjust.forEach((row, idx) => {
      const ref = String(row['Reference'] || '').trim();
      const code = String(row['Product Code'] || '').trim();
      const qty = Number(row['Quantity'] || 0.0);
      const uom = String(row['UOM Code'] || '').trim();
      const type = String(row['Adjustment Type'] || '').trim().toUpperCase();

      // Check if adjustment reference exists
      const existingCount = db.prepare('SELECT count(*) as c FROM InventoryAdjustment WHERE adjustmentNumber = ?').get(ref) as { c: number };
      const exists = existingCount.c > 0;

      const preview = evaluateAction('STOCK_ADJUSTMENTS', idx + 2, `${ref}/${code}`, exists, false, () => {
        if (!ref) return 'Reference is required.';
        if (!code) return 'Product Code is required.';
        if (isNaN(qty) || qty <= 0) return 'Quantity must be positive.';
        if (type !== 'ADD' && type !== 'SUB') return 'Adjustment Type must be ADD or SUB.';
        
        const dbProd = existingProducts.get(normalizeProductCode(code));
        if (!dbProd) return 'RECORD_NOT_FOUND: Product Code does not exist.';

        const key = `${code.toLowerCase()}:${uom.toLowerCase()}`;
        if (!existingProductUOMs.has(key)) return 'INVALID_UOM: Product UOM mapping not found.';
        
        return null;
      });
      previewRows.push(preview);
    });

    // 13. Validate read-only sheets (Mark all rows as READ_ONLY)
    const readOnlySheets = [
      'STOCK_SNAPSHOT', 'PURCHASES', 'PURCHASE_LINES', 'SALES',
      'SALE_LINES', 'PAYMENTS', 'CUSTOMER_LEDGER', 'SUPPLIER_LEDGER',
      'INVENTORY_TRANSACTIONS'
    ];

    for (const name of readOnlySheets) {
      const sheet = workbook.Sheets[name];
      if (sheet) {
        const rows = XLSX.utils.sheet_to_json(sheet) as any[];
        rows.forEach((row, idx) => {
          previewRows.push({
            sheet: name,
            rowNumber: idx + 2,
            businessKey: String(row['Product Code'] || row['Invoice No'] || row['Purchase No'] || row['Customer Code'] || row['Supplier Code'] || 'Line'),
            action: 'READ_ONLY',
            status: 'READ_ONLY',
            message: 'Historical transaction or system snapshot cannot be updated.'
          });
        });
      }
    }

    // Counts mapping
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let skipped = 0;
    let readOnly = 0;
    let failed = 0;

    for (const r of previewRows) {
      if (r.action === 'CREATE') created++;
      else if (r.action === 'UPDATE') updated++;
      else if (r.action === 'UNCHANGED') unchanged++;
      else if (r.action === 'SKIP') skipped++;
      else if (r.action === 'READ_ONLY') readOnly++;
      else if (r.action === 'REJECT' || r.status === 'INVALID') failed++;
    }

    const summary: ImportJobSummary = {
      jobId,
      fileName: path.basename(filePath),
      timestamp: nowStr,
      mode,
      totalRows: previewRows.length,
      created,
      updated,
      unchanged,
      skipped,
      readOnly,
      failed,
      rows: previewRows
    };

    // Store in activeJobs cache map
    DataImportService.activeJobs.set(jobId, {
      filePath,
      mode,
      skipUnchanged,
      summary
    });

    return summary;
  }

  public async executeImportPlan(jobId: string): Promise<{
    jobId: string;
    total: number;
    created: number;
    updated: number;
    failed: number;
    errorSummary: string | null;
  }> {
    const job = DataImportService.activeJobs.get(jobId);
    if (!job) {
      throw new Error('IMPORT_EXECUTION_FAILED: Job plan is stale or not found. Please validate the file again.');
    }

    const db = getDatabaseConnection();
    const { filePath, summary } = job;
    const workbook = XLSX.readFile(filePath, { cellFormula: false });

    // Group rows by sheet
    const rowsBySheet = new Map<string, ImportPreviewRow[]>();
    for (const r of summary.rows) {
      if (r.action === 'REJECT' || r.status === 'INVALID') continue; // Skip invalid rows
      if (r.action === 'UNCHANGED' && job.skipUnchanged) continue; // Skip unchanged
      if (r.action === 'READ_ONLY' || r.action === 'SKIP') continue; // Skip read-only/skipped

      if (!rowsBySheet.has(r.sheet)) rowsBySheet.set(r.sheet, []);
      rowsBySheet.get(r.sheet)!.push(r);
    }

    let createdCount = 0;
    let updatedCount = 0;
    let failedCount = 0;

    const nowStr = new Date().toISOString();

    // 1. UOMS
    const uomRows = rowsBySheet.get('UOMS') || [];
    const uomDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['UOMS'] || {}) as any[];
    for (const r of uomRows) {
      try {
        const rowData = uomDataRows[r.rowNumber - 2];
        const code = String(rowData['UOM Code']).trim();
        const name = String(rowData['UOM Name']).trim();
        const decAllowed = String(rowData['Decimal Allowed']).trim().toUpperCase() === 'TRUE';
        const decPlaces = Number(rowData['Decimal Precision'] || 0);

        if (r.action === 'CREATE') {
          await this.uomService.createUnit({
            name,
            shortName: code,
            decimalAllowed: decAllowed,
            decimalPlaces: decPlaces
          });
          createdCount++;
        } else if (r.action === 'UPDATE') {
          const existing = db.prepare('SELECT id FROM UnitOfMeasure WHERE shortName = ?').get(code) as any;
          if (existing) {
            await this.uomService.updateUnit(existing.id, {
              name,
              decimalAllowed: decAllowed,
              decimalPlaces: decPlaces,
              isActive: String(rowData['Active']).trim().toUpperCase() !== 'FALSE'
            });
            updatedCount++;
          }
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at UOMS Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // 2. CATEGORIES
    const catRows = rowsBySheet.get('CATEGORIES') || [];
    const catDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['CATEGORIES'] || {}) as any[];
    for (const r of catRows) {
      try {
        const rowData = catDataRows[r.rowNumber - 2];
        const name = String(rowData['Category Name']).trim();
        const parent = String(rowData['Parent Category'] || '').trim();
        const desc = String(rowData['Description'] || '').trim();

        let parentId: string | undefined;
        if (parent) {
          const parentRow = db.prepare('SELECT id FROM ProductCategory WHERE name = ?').get(parent) as any;
          if (parentRow) parentId = parentRow.id;
        }

        if (r.action === 'CREATE') {
          await this.categoryService.createCategory({
            name,
            parentCategoryId: parentId,
            description: desc || undefined
          });
          createdCount++;
        } else if (r.action === 'UPDATE') {
          const existing = db.prepare('SELECT id FROM ProductCategory WHERE name = ?').get(name) as any;
          if (existing) {
            await this.categoryService.updateCategory(existing.id, {
              parentCategoryId: parentId,
              description: desc || undefined,
              isActive: String(rowData['Active']).trim().toUpperCase() !== 'FALSE'
            });
            updatedCount++;
          }
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at CATEGORIES Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // 3. BRANDS
    const brandRows = rowsBySheet.get('BRANDS') || [];
    const brandDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['BRANDS'] || {}) as any[];
    for (const r of brandRows) {
      try {
        const rowData = brandDataRows[r.rowNumber - 2];
        const name = String(rowData['Brand Name']).trim();
        const desc = String(rowData['Description'] || '').trim();

        if (r.action === 'CREATE') {
          await this.brandService.createBrand({ name, description: desc || undefined });
          createdCount++;
        } else if (r.action === 'UPDATE') {
          const existing = db.prepare('SELECT id FROM Brand WHERE name = ?').get(name) as any;
          if (existing) {
            await this.brandService.updateBrand(existing.id, {
              name,
              description: desc || undefined,
              isActive: String(rowData['Active']).trim().toUpperCase() !== 'FALSE'
            });
            updatedCount++;
          }
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at BRANDS Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // 4. TAX_CODES (Direct SQL inserts/updates for master)
    const taxRows = rowsBySheet.get('TAX_CODES') || [];
    const taxDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['TAX_CODES'] || {}) as any[];
    for (const r of taxRows) {
      try {
        const rowData = taxDataRows[r.rowNumber - 2];
        const code = String(rowData['Tax Code']).trim();
        const name = String(rowData['Tax Name']).trim();
        const category = String(rowData['Tax Category'] || 'TAXABLE').toUpperCase();
        const rate = Number(rowData['GST Rate'] || 0.0);
        const cgst = Number(rowData['CGST Rate'] || 0.0);
        const sgst = Number(rowData['SGST Rate'] || 0.0);
        const igst = Number(rowData['IGST Rate'] || 0.0);
        const cess = Number(rowData['Cess Rate'] || 0.0);
        const active = String(rowData['Active']).trim().toUpperCase() !== 'FALSE' ? 1 : 0;

        if (r.action === 'CREATE') {
          const id = crypto.randomUUID();
          db.prepare(`
            INSERT INTO TaxRate (id, name, taxType, rate, cgstRate, sgstRate, igstRate, cessRate, effectiveFrom, isActive, createdAt, updatedAt)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(id, code, category === 'TAXABLE' ? 'GST' : category, rate, cgst, sgst, igst, cess, nowStr.slice(0, 10), active, nowStr, nowStr);
          createdCount++;
        } else if (r.action === 'UPDATE') {
          db.prepare(`
            UPDATE TaxRate
            SET name = ?, taxType = ?, rate = ?, cgstRate = ?, sgstRate = ?, igstRate = ?, cessRate = ?, isActive = ?, updatedAt = ?
            WHERE name = ? COLLATE NOCASE
          `).run(name, category === 'TAXABLE' ? 'GST' : category, rate, cgst, sgst, igst, cess, active, nowStr, code);
          updatedCount++;
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at TAX_CODES Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // 5. PRODUCTS (Grouped with dependencies by Product Code)
    const prodRows = rowsBySheet.get('PRODUCTS') || [];
    const prodDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['PRODUCTS'] || {}) as any[];
    
    const prodUomDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['PRODUCT_UOMS'] || {}) as any[];
    const prodPriceDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['PRODUCT_PRICES'] || {}) as any[];
    const prodBarcodeDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['PRODUCT_BARCODES'] || {}) as any[];

    for (const r of prodRows) {
      try {
        const rowData = prodDataRows[r.rowNumber - 2];
        const code = String(rowData['Product Code']).trim();
        const name = String(rowData['Product Name']).trim();
        const type = String(rowData['Product Type'] || 'GOODS').toUpperCase() as any;
        const sku = String(rowData['SKU'] || '').trim();
        const desc = String(rowData['Description'] || '').trim();
        const fields = importedProductFields(rowData['HSN/SAC Code'] ?? rowData['HSN/SAC'], rowData['Tagged Supplier Code']);
        const matched = resolveImportedProduct(code);
        if (r.action === 'CREATE' && matched) throw new Error('Product Code already exists. Revalidate workbook.');
        if (r.action === 'UPDATE' && !matched) throw new Error('Product no longer exists. Revalidate workbook.');
        const baseUomCode = String(rowData['Base UOM Code']).trim();
        const taxCode = String(rowData['Tax Code'] || '').trim();
        const brandName = String(rowData['Brand'] || '').trim();
        const catName = String(rowData['Category'] || '').trim();
        const trackInv = String(rowData['Track Inventory']).trim().toUpperCase() !== 'FALSE';
        const negStock = String(rowData['Allow Negative Stock']).trim().toUpperCase() === 'TRUE';
        const negPolicy = String(rowData['Negative Stock Policy'] || 'INHERIT');
        const minStock = rowData['Minimum Stock'] !== '' ? Number(rowData['Minimum Stock']) : undefined;
        const maxStock = rowData['Maximum Stock'] !== '' ? Number(rowData['Maximum Stock']) : undefined;
        const reorder = rowData['Reorder Level'] !== '' ? Number(rowData['Reorder Level']) : undefined;
        const active = String(rowData['Active']).trim().toUpperCase() !== 'FALSE';

        // Resolve IDs
        const uomRow = db.prepare('SELECT id FROM UnitOfMeasure WHERE shortName = ?').get(baseUomCode) as any;
        const taxRow = taxCode ? db.prepare('SELECT id FROM TaxRate WHERE name = ? COLLATE NOCASE').get(taxCode) as any : null;
        const brandRow = brandName ? db.prepare('SELECT id FROM Brand WHERE name = ?').get(brandName) as any : null;
        const catRow = catName ? db.prepare('SELECT id FROM ProductCategory WHERE name = ?').get(catName) as any : null;

        const uomsForProd = prodUomDataRows.filter((u: any) => String(u['Product Code']).trim().toLowerCase() === code.toLowerCase());
        const pricesForProd = prodPriceDataRows.filter((p: any) => String(p['Product Code']).trim().toLowerCase() === code.toLowerCase());
        const barcodesForProd = prodBarcodeDataRows.filter((b: any) => String(b['Product Code']).trim().toLowerCase() === code.toLowerCase());

        // Build request payload
        const defaultPrice = pricesForProd.find((p: any) => String(p['UOM Code']).trim().toLowerCase() === baseUomCode.toLowerCase());
        const basePriceInput = {
          purchasePrice: defaultPrice ? Number(defaultPrice['Purchase Price'] || 0.0) : 0.0,
          sellingPrice: defaultPrice ? Number(defaultPrice['Selling Price'] || 0.0) : 0.0,
          mrp: defaultPrice ? Number(defaultPrice['MRP'] || 0.0) : 0.0,
          wholesalePrice: defaultPrice && defaultPrice['Wholesale Price'] !== '' ? Number(defaultPrice['Wholesale Price']) : undefined
        };

        const prodInput = {
          ...parseImportedWeight(rowData['Weight'], rowData['Weight Unit']),
          productCode: code,
          name,
          productType: type,
          sku: sku || undefined,
          description: desc || undefined,
          ...fields,
          primaryUnitId: uomRow?.id || '',
          taxRateId: taxRow?.id || undefined,
          brandId: brandRow?.id || undefined,
          categoryId: catRow?.id || undefined,
          trackInventory: type === 'SERVICE' ? false : trackInv,
          allowNegativeStock: type === 'SERVICE' ? false : negStock,
          negativeStockPolicy: (type === 'SERVICE' ? 'BLOCK' : negPolicy) as any,
          minimumStockLevel: minStock,
          maximumStockLevel: maxStock,
          reorderLevel: reorder,
          isActive: active
        };

        const allowedUoms = uomsForProd.map((u: any) => {
          const innerUomCode = String(u['UOM Code']).trim();
          const uomM = db.prepare('SELECT id FROM UnitOfMeasure WHERE shortName = ?').get(innerUomCode) as any;
          return {
            uomId: uomM?.id || '',
            conversionFactor: Number(u['Conversion Factor'] || 1.0),
            purchaseAllowed: String(u['Purchase Allowed']).trim().toUpperCase() !== 'FALSE',
            salesAllowed: String(u['Sales Allowed']).trim().toUpperCase() !== 'FALSE',
            isActive: String(u['Active']).trim().toUpperCase() !== 'FALSE'
          };
        });

        // Resolve default Sales and default Purchase mapping ids
        const salesUomRow = uomsForProd.find((u: any) => String(u['Default Sales']).trim().toUpperCase() === 'TRUE');
        const purchaseUomRow = uomsForProd.find((u: any) => String(u['Default Purchase']).trim().toUpperCase() === 'TRUE');
        
        let defaultSalesUomId: string | undefined;
        if (salesUomRow) {
          const innerCode = String(salesUomRow['UOM Code']).trim();
          const resolvedUnit = db.prepare('SELECT id FROM UnitOfMeasure WHERE shortName = ?').get(innerCode) as any;
          defaultSalesUomId = resolvedUnit?.id;
        }
        let defaultPurchaseUomId: string | undefined;
        if (purchaseUomRow) {
          const innerCode = String(purchaseUomRow['UOM Code']).trim();
          const resolvedUnit = db.prepare('SELECT id FROM UnitOfMeasure WHERE shortName = ?').get(innerCode) as any;
          defaultPurchaseUomId = resolvedUnit?.id;
        }

        const requestProductPayload = {
          ...prodInput,
          defaultSalesUomId,
          defaultPurchaseUomId
        };

        const barcodesPayload = barcodesForProd.map((b: any) => {
          const bUomCode = String(b['UOM Code'] || '').trim();
          let productUomId: string | undefined;
          if (bUomCode) {
            const uomM = db.prepare('SELECT id FROM UnitOfMeasure WHERE shortName = ?').get(bUomCode) as any;
            if (uomM) {
              // Resolved uomId
              productUomId = uomM.id;
            }
          }
          return {
            barcode: String(b['Barcode']).trim(),
            barcodeType: String(b['Barcode Type'] || 'EAN13').trim(),
            isPrimary: String(b['Is Primary']).trim().toUpperCase() === 'TRUE',
            uomId: productUomId // matches backend ProductBarcode structure mapping key
          };
        });

        if (r.action === 'CREATE') {
          await this.productService.createProduct({
            product: requestProductPayload,
            defaultPrice: basePriceInput,
            barcodes: barcodesPayload,
            allowedUoms
          });
          createdCount++;
        } else if (r.action === 'UPDATE') {
          const existing = matched;
          if (existing) {
            await this.productService.updateProduct(existing.id, {
              product: {...requestProductPayload, productCode: existing.productCode,
                trackInventory: rowData['Track Inventory'] == null || rowData['Track Inventory'] === '' ? existing.trackInventory : requestProductPayload.trackInventory,
                allowNegativeStock: rowData['Allow Negative Stock'] == null || rowData['Allow Negative Stock'] === '' ? existing.allowNegativeStock : requestProductPayload.allowNegativeStock,
                negativeStockPolicy: rowData['Negative Stock Policy'] == null || rowData['Negative Stock Policy'] === '' ? existing.negativeStockPolicy : requestProductPayload.negativeStockPolicy,
                minimumStockLevel: rowData['Minimum Stock'] == null || rowData['Minimum Stock'] === '' ? undefined : requestProductPayload.minimumStockLevel,
                maximumStockLevel: rowData['Maximum Stock'] == null || rowData['Maximum Stock'] === '' ? undefined : requestProductPayload.maximumStockLevel,
                reorderLevel: rowData['Reorder Level'] == null || rowData['Reorder Level'] === '' ? undefined : requestProductPayload.reorderLevel,
                isActive: rowData['Active'] == null || rowData['Active'] === '' ? existing.isActive : requestProductPayload.isActive},
              defaultPrice: defaultPrice ? basePriceInput : undefined,
              barcodes: barcodesForProd.length ? barcodesPayload : undefined,
              allowedUoms: uomsForProd.length ? allowedUoms : undefined
            });
            updatedCount++;
          }
        }

        // Handle additional explicit alternate UOM price updates
        for (const pr of pricesForProd) {
          const altUomCode = String(pr['UOM Code']).trim();
          if (altUomCode.toLowerCase() === baseUomCode.toLowerCase()) continue; // Handled as base price

          // For alternate, query ProductUOM row
          const puomRow = db.prepare(`
            SELECT pu.uomId, pu.productId FROM ProductUOM pu
            JOIN Product p ON pu.productId = p.id
            JOIN UnitOfMeasure u ON pu.uomId = u.id
            WHERE p.id = ? AND u.shortName = ?
          `).get(resolveImportedProduct(code)?.id ?? '', altUomCode) as any;

          if (puomRow) {
            const altSell = Number(pr['Selling Price'] || 0.0);
            const altCost = Number(pr['Purchase Price'] || 0.0);
            const altMrp = Number(pr['MRP'] || 0.0);
            const altWholesale = pr['Wholesale Price'] !== '' ? Number(pr['Wholesale Price']) : null;
            const activePrice = String(pr['Active']).trim().toUpperCase() !== 'FALSE' ? 1 : 0;

            // Check if ProductPrice exists
            const existingPrice = db.prepare('SELECT id FROM ProductPrice WHERE productId = ? AND uomId = ? AND priceBookId = ? ORDER BY isActive DESC, effectiveFrom DESC').get(puomRow.productId, puomRow.uomId, DEFAULT_PRICE_BOOK_ID) as any;
            if (existingPrice) {
              db.prepare(`
                UPDATE ProductPrice
                SET sellingPrice = ?, purchasePrice = ?, mrp = ?, wholesalePrice = ?, isActive = ?, updatedAt = ?
                WHERE id = ?
              `).run(altSell, altCost, altMrp, altWholesale, activePrice, nowStr, existingPrice.id);
            } else {
              const newPriceId = crypto.randomUUID();
              db.prepare(`
                INSERT INTO ProductPrice (id, productId, uomId, sellingPrice, purchasePrice, mrp, wholesalePrice, isActive, createdAt, updatedAt, priceBookId, effectiveFrom)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `).run(newPriceId, puomRow.productId, puomRow.uomId, altSell, altCost, altMrp, altWholesale, activePrice, nowStr, nowStr, DEFAULT_PRICE_BOOK_ID, nowStr.slice(0, 10));
            }
          }
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at PRODUCTS Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // 6. CUSTOMERS
    const custRows = rowsBySheet.get('CUSTOMERS') || [];
    const custDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['CUSTOMERS'] || {}) as any[];
    for (const r of custRows) {
      try {
        const rowData = custDataRows[r.rowNumber - 2];
        const code = String(rowData['Customer Code']).trim();
        const name = String(rowData['Customer Name']).trim();
        const phone = String(rowData['Phone'] || '').trim();
        const altPhone = String(rowData['Alternate Phone'] || '').trim();
        const email = String(rowData['Email'] || '').trim();
        const gst = String(rowData['GST Number'] || '').trim();
        const pan = String(rowData['PAN Number'] || '').trim();
        const add1 = String(rowData['Billing Address 1'] || '').trim();
        const add2 = String(rowData['Billing Address 2'] || '').trim();
        const city = String(rowData['City'] || '').trim();
        const state = String(rowData['State'] || '').trim();
        const pin = String(rowData['Postal Code'] || '').trim();
        const country = String(rowData['Country'] || 'India').trim();
        const payDays = rowData['Payment Terms Days'] !== '' ? Number(rowData['Payment Terms Days']) : 0;
        const limit = rowData['Credit Limit'] !== '' ? Number(rowData['Credit Limit']) : 0;
        const notes = String(rowData['Notes'] || '').trim();
        const active = String(rowData['Active']).trim().toUpperCase() !== 'FALSE';

        const payload = {
          customerCode: code,
          name,
          customerType: 'RETAIL' as any,
          phone: phone || undefined,
          alternatePhone: altPhone || undefined,
          email: email || undefined,
          gstNumber: gst || undefined,
          panNumber: pan || undefined,
          billingAddressLine1: add1 || undefined,
          billingAddressLine2: add2 || undefined,
          city: city || undefined,
          state: state || undefined,
          postalCode: pin || undefined,
          country,
          paymentTermsDays: payDays,
          creditLimit: limit,
          notes: notes || undefined,
          isActive: active
        };

        if (r.action === 'CREATE') {
          await this.customerService.createCustomer(payload);
          createdCount++;
        } else if (r.action === 'UPDATE') {
          const existing = db.prepare('SELECT id FROM Customer WHERE customerCode = ?').get(code) as any;
          if (existing) {
            await this.customerService.updateCustomer(existing.id, payload);
            updatedCount++;
          }
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at CUSTOMERS Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // 7. SUPPLIERS
    const suppRows = rowsBySheet.get('SUPPLIERS') || [];
    const suppDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['SUPPLIERS'] || {}) as any[];
    for (const r of suppRows) {
      try {
        const rowData = suppDataRows[r.rowNumber - 2];
        const code = String(rowData['Supplier Code']).trim();
        const name = String(rowData['Supplier Name']).trim();
        const person = String(rowData['Contact Person'] || '').trim();
        const phone = String(rowData['Phone'] || '').trim();
        const altPhone = String(rowData['Alternate Phone'] || '').trim();
        const email = String(rowData['Email'] || '').trim();
        const gst = String(rowData['GST Number'] || '').trim();
        const pan = String(rowData['PAN Number'] || '').trim();
        const add1 = String(rowData['Billing Address 1'] || '').trim();
        const add2 = String(rowData['Billing Address 2'] || '').trim();
        const city = String(rowData['City'] || '').trim();
        const state = String(rowData['State'] || '').trim();
        const pin = String(rowData['Postal Code'] || '').trim();
        const country = String(rowData['Country'] || 'India').trim();
        const payDays = rowData['Payment Terms Days'] !== '' ? Number(rowData['Payment Terms Days']) : 0;
        const limit = rowData['Credit Limit'] !== '' ? Number(rowData['Credit Limit']) : 0;
        const notes = String(rowData['Notes'] || '').trim();
        const active = String(rowData['Active']).trim().toUpperCase() !== 'FALSE';

        const payload = {
          supplierCode: code,
          name,
          contactPerson: person || undefined,
          phone: phone || undefined,
          alternatePhone: altPhone || undefined,
          email: email || undefined,
          gstNumber: gst || undefined,
          panNumber: pan || undefined,
          billingAddressLine1: add1 || undefined,
          billingAddressLine2: add2 || undefined,
          city: city || undefined,
          state: state || undefined,
          postalCode: pin || undefined,
          country,
          paymentTermsDays: payDays,
          creditLimit: limit,
          notes: notes || undefined,
          isActive: active
        };

        if (r.action === 'CREATE') {
          await this.supplierService.createSupplier(payload);
          createdCount++;
        } else if (r.action === 'UPDATE') {
          const existing = db.prepare('SELECT id FROM Supplier WHERE supplierCode = ?').get(code) as any;
          if (existing) {
            await this.supplierService.updateSupplier(existing.id, payload);
            updatedCount++;
          }
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at SUPPLIERS Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // 8. OPENING_STOCK
    const openingRows = rowsBySheet.get('OPENING_STOCK') || [];
    const openingDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['OPENING_STOCK'] || {}) as any[];
    for (const r of openingRows) {
      try {
        const rowData = openingDataRows[r.rowNumber - 2];
        const code = String(rowData['Product Code']).trim();
        const qty = Number(rowData['Transaction Quantity']);
        const cost = rowData['Unit Cost'] !== '' ? Number(rowData['Unit Cost']) : undefined;
        const notes = String(rowData['Notes'] || '').trim();
        const date = String(rowData['Opening Date']).trim();

        const prod = resolveImportedProduct(code);
        if (prod && r.action === 'CREATE') {
          await this.inventoryService.postOpeningStock({
            productId: prod.id,
            quantity: qty,
            unitCost: cost,
            reason: 'Excel Import Opening Stock',
            notes: notes || undefined,
            occurredAt: date
          });
          createdCount++;
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at OPENING_STOCK Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // 9. STOCK_ADJUSTMENTS
    const adjustRows = rowsBySheet.get('STOCK_ADJUSTMENTS') || [];
    const adjustDataRows = XLSX.utils.sheet_to_json(workbook.Sheets['STOCK_ADJUSTMENTS'] || {}) as any[];
    for (const r of adjustRows) {
      try {
        const rowData = adjustDataRows[r.rowNumber - 2];
        const code = String(rowData['Product Code']).trim();
        const qty = Number(rowData['Quantity']);
        const cost = rowData['Unit Cost'] !== '' ? Number(rowData['Unit Cost']) : undefined;
        const uom = String(rowData['UOM Code']).trim();
        const type = String(rowData['Adjustment Type']).trim().toUpperCase() as any;
        const reason = String(rowData['Reason'] || 'Stock Adjustment Import').trim();
        const notes = String(rowData['Notes'] || '').trim();
        const date = String(rowData['Date'] || '').trim();

        const prod = resolveImportedProduct(code);
        if (prod && r.action === 'CREATE') {
          await this.inventoryService.postAdjustment({
            productId: prod.id,
            adjustmentType: type === 'ADD' ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
            quantity: qty,
            unitCost: cost,
            reason,
            notes: notes || undefined,
            occurredAt: date || undefined
          });
          createdCount++;
        }
      } catch (err: any) {
        failedCount++;
        throw new Error(`Execution error at STOCK_ADJUSTMENTS Row ${r.rowNumber}: ${err.message}`);
      }
    }

    // Remove job from active map after success
    DataImportService.activeJobs.delete(jobId);

    return {
      jobId,
      total: summary.rows.length,
      created: createdCount,
      updated: updatedCount,
      failed: failedCount,
      errorSummary: null
    };
  }

  public downloadImportErrors(jobId: string, destinationPath: string): boolean {
    const job = DataImportService.activeJobs.get(jobId);
    if (!job) {
      throw new Error('INVALID_JOB_ID: Import job details not found.');
    }

    const failedRows = job.summary.rows.filter(r => r.status === 'INVALID' || r.action === 'REJECT');
    if (failedRows.length === 0) {
      throw new Error('NO_ERRORS_FOUND: The validated import job contains zero rows with validation errors.');
    }

    const workbook = XLSX.readFile(job.filePath, { cellFormula: false });

    // Output columns: Sheet, Row, Business Key, Field, Error Code, Message, Original Value
    const errorOutputRows = failedRows.map(f => {
      const sheet = workbook.Sheets[f.sheet];
      let origVal = '';
      if (sheet) {
        const dataRows = XLSX.utils.sheet_to_json(sheet) as any[];
        const idx = f.rowNumber - 2;
        if (idx >= 0 && idx < dataRows.length) {
          origVal = JSON.stringify(dataRows[idx]);
        }
      }
      return {
        Sheet: f.sheet,
        Row: f.rowNumber,
        'Business Key': f.businessKey,
        'Error Code': f.errorCode || 'VAL_ERR',
        Message: f.message || 'Validation failed',
        'Original Value': origVal
      };
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(errorOutputRows);
    XLSX.utils.book_append_sheet(wb, ws, 'IMPORT_ERRORS');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    fs.writeFileSync(destinationPath, buf);

    return true;
  }
}

/**
 * Phase 6.6.2 — Full Data Export, Re-Import & Bulk Update Engine
 * Targeted test: verifies FULL export sheet manifest, row counts per sheet,
 * read-only classification, Base UOM lock, CREATE_ONLY mode, error download.
 *
 * Run: npx ts-node -P tsconfig.electron.json scripts/test-phase662-data-export-import.ts
 */

import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { FULL_EXPORT_SHEETS } from '../electron/services/data-export.service';

// ── Test helpers ───────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;

function ok(condition: boolean, label: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

function section(name: string) {
  console.log(`\n--- ${name} ---`);
}

// ── DB bootstrap ───────────────────────────────────────────────────────────
const testDataDir = path.resolve(process.cwd(), 'test-data', 'phase662-v2', 'user-data');
if (!fs.existsSync(testDataDir)) fs.mkdirSync(testDataDir, { recursive: true });

async function main() {
  console.log('\n====================================================');
  console.log('  Phase 6.6.2 — Data Export Coverage Test (v2)');
  console.log('====================================================\n');

  // Import services after env setup
  const { getDatabaseConnection } = require('../electron/database/database-connection');
  const { DataExportService, FULL_EXPORT_SHEETS: MANIFEST } = require('../electron/services/data-export.service');
  const { DataImportService } = require('../electron/services/data-import.service');

  const db = getDatabaseConnection();
  const exportService = new DataExportService();
  const importService = new DataImportService();

  // ── STEP 1: Verify canonical manifest ────────────────────────────────────
  section('Step 1: Canonical FULL_EXPORT_SHEETS manifest');
  const EXPECTED_SHEETS = [
    'METADATA', 'IMPORT_GUIDE', 'UOMS', 'CATEGORIES', 'BRANDS', 'TAX_CODES',
    'PRODUCTS', 'PRODUCT_UOMS', 'PRODUCT_PRICES', 'PRODUCT_BARCODES',
    'CUSTOMERS', 'SUPPLIERS',
    'OPENING_STOCK', 'STOCK_SNAPSHOT', 'STOCK_ADJUSTMENTS',
    'PURCHASES', 'PURCHASE_LINES',
    'SALES', 'SALE_LINES', 'PAYMENTS',
    'CUSTOMER_LEDGER', 'SUPPLIER_LEDGER',
    'INVENTORY_TRANSACTIONS',
  ];
  ok(EXPECTED_SHEETS.every(s => (MANIFEST as readonly string[]).includes(s)),
    `All ${EXPECTED_SHEETS.length} expected sheets present in FULL_EXPORT_SHEETS manifest`);

  // ── STEP 2: Seed known master data ────────────────────────────────────────
  section('Step 2: Seed test master data');

  // Shop
  const shop = db.prepare('SELECT id FROM Shop LIMIT 1').get() as any;
  let shopId: string;
  if (!shop) {
    shopId = 'shop-test-662v2';
    db.prepare(`INSERT INTO Shop (id, name, normalizedName, currency, financialYearStart, createdAt, updatedAt)
      VALUES (?, 'Test Shop', 'test shop', 'INR', '04-01', datetime('now'), datetime('now'))`).run(shopId);
  } else { shopId = shop.id; }
  console.log('  Shop:', shopId);

  // UOM
  const existingUom = db.prepare("SELECT id FROM UnitOfMeasure WHERE shortName = 'PCS'").get() as any;
  let uomId: string;
  if (!existingUom) {
    uomId = 'uom-pcs-v2';
    db.prepare(`INSERT INTO UnitOfMeasure (id, name, shortName, decimalAllowed, decimalPlaces, isActive, createdAt, updatedAt)
      VALUES (?, 'Piece', 'PCS', 0, 0, 1, datetime('now'), datetime('now'))`).run(uomId);
    console.log('  Created UOM: PCS');
  } else { uomId = existingUom.id; console.log('  Using UOM:', uomId); }

  // Product
  const pCode = 'PROD-662-V2';
  const existProd = db.prepare('SELECT id FROM Product WHERE productCode = ?').get(pCode) as any;
  let prodId: string;
  if (!existProd) {
    prodId = 'prod-662-v2';
    db.prepare(`INSERT INTO Product
      (id, shopId, productCode, normalizedProductCode, name, normalizedName,
       primaryUnitId, productType, trackInventory, allowNegativeStock, negativeStockPolicy, isActive, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, 'Export V2 Product', 'export v2 product', ?, 'GOODS', 1, 0, 'INHERIT', 1, datetime('now'), datetime('now'))
    `).run(prodId, shopId, pCode, pCode.toLowerCase(), uomId);
    console.log('  Created Product:', pCode);
  } else { prodId = existProd.id; console.log('  Using Product:', pCode); }

  // ProductUOM (base)
  const existPuom = db.prepare('SELECT id FROM ProductUOM WHERE productId = ? AND uomId = ?').get(prodId, uomId) as any;
  let puomId: string;
  if (!existPuom) {
    puomId = 'puom-662-v2';
    db.prepare(`INSERT INTO ProductUOM
      (id, productId, uomId, conversionFactor, isBaseUOM, salesAllowed, purchaseAllowed, isActive, createdAt, updatedAt)
      VALUES (?, ?, ?, 1.0, 1, 1, 1, 1, datetime('now'), datetime('now'))`).run(puomId, prodId, uomId);
    console.log('  Created ProductUOM');
  } else { puomId = existPuom.id; }

  // ProductPrice
  const existPrice = db.prepare('SELECT id FROM ProductPrice WHERE productId = ? AND productUomId = ?').get(prodId, puomId) as any;
  if (!existPrice) {
    db.prepare(`INSERT INTO ProductPrice
      (id, productId, productUomId, sellingPrice, purchasePrice, mrp, isActive, createdAt, updatedAt)
      VALUES (?, ?, ?, 100.0, 80.0, 120.0, 1, datetime('now'), datetime('now'))`).run('price-662-v2', prodId, puomId);
    console.log('  Created ProductPrice');
  }

  // Customer
  const cCode = 'CUST-662-V2';
  const existCust = db.prepare('SELECT id FROM Customer WHERE customerCode = ?').get(cCode) as any;
  if (!existCust) {
    db.prepare(`INSERT INTO Customer
      (id, shopId, customerCode, normalizedCustomerCode, name, normalizedName,
       customerType, isWalkIn, isActive, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, 'V2 Customer', 'v2 customer', 'RETAIL', 0, 1, datetime('now'), datetime('now'))
    `).run('cust-662-v2', shopId, cCode, cCode.toLowerCase());
    console.log('  Created Customer:', cCode);
  }

  // Supplier
  const sCode = 'SUPP-662-V2';
  const existSupp = db.prepare('SELECT id FROM Supplier WHERE supplierCode = ?').get(sCode) as any;
  if (!existSupp) {
    db.prepare(`INSERT INTO Supplier
      (id, supplierCode, normalizedSupplierCode, name, normalizedName,
       isActive, country, paymentTermsDays, creditLimit, openingBalance, openingBalanceType, createdAt, updatedAt, version)
      VALUES (?, ?, ?, 'V2 Supplier', 'v2 supplier', 1, 'India', 0, 0, 0, 'DEBIT', datetime('now'), datetime('now'), 1)
    `).run('supp-662-v2', sCode, sCode.toLowerCase());
    console.log('  Created Supplier:', sCode);
  }

  // Inventory transaction
  const existTx = db.prepare("SELECT id FROM InventoryTransaction WHERE id = 'tx-662-v2'").get() as any;
  if (!existTx) {
    db.prepare(`INSERT INTO InventoryTransaction
      (id, shopId, productId, transactionType, quantity, unitCost, referenceType, referenceNumber,
       reasonCode, occurredAt, postedAt, createdAt, updatedAt, version)
      VALUES (?, ?, ?, 'OPENING', 50.0, 10.0, 'MANUAL_OPENING', 'REF-V2', 'OPENING',
              datetime('now'), datetime('now'), datetime('now'), datetime('now'), 1)
    `).run('tx-662-v2', shopId, prodId);
    console.log('  Created InventoryTransaction');
  }

  console.log('✅ Seed complete');

  // ── STEP 3: Export FULL workbook ──────────────────────────────────────────
  section('Step 3: Export FULL workbook');
  const exportPath = path.join(testDataDir, 'export-662-v2.xlsx');
  await exportService.exportBusinessData(exportPath, 'FULL');
  ok(fs.existsSync(exportPath), 'Export file created on disk');

  const wb = XLSX.readFile(exportPath, { cellFormula: false });
  const sheetNames = wb.SheetNames;
  console.log('  Workbook sheets:', sheetNames.join(', '));

  // ── STEP 4: Sheet manifest assertion ──────────────────────────────────────
  section('Step 4: All expected sheets present in workbook');
  for (const expected of EXPECTED_SHEETS) {
    ok(sheetNames.includes(expected), `Sheet exists: ${expected}`);
  }

  // ── STEP 5: Row count assertions per sheet ────────────────────────────────
  section('Step 5: Row counts — exported ≥ DB count for editable sheets');

  const dbCount = (sql: string): number => {
    const row = db.prepare(sql).get() as any;
    return row?.cnt ?? 0;
  };

  const exportedRows = (sheetName: string): number => {
    if (!sheetNames.includes(sheetName)) return -1;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName]) as any[];
    // Filter out header-only empty rows
    return rows.filter(r => Object.values(r).some(v => v !== '')).length;
  };

  const assertCount = (sheetName: string, dbSql: string) => {
    const dbN = dbCount(dbSql);
    const exN = exportedRows(sheetName);
    ok(exN >= dbN, `${sheetName}: DB=${dbN}, Exported=${exN >= 0 ? exN : 'SHEET_MISSING'}`);
  };

  assertCount('UOMS',                  'SELECT COUNT(*) AS cnt FROM UnitOfMeasure');
  assertCount('PRODUCTS',              'SELECT COUNT(*) AS cnt FROM Product');
  assertCount('PRODUCT_UOMS',          'SELECT COUNT(*) AS cnt FROM ProductUOM');
  assertCount('PRODUCT_PRICES',        'SELECT COUNT(*) AS cnt FROM ProductPrice');
  assertCount('PRODUCT_BARCODES',      'SELECT COUNT(*) AS cnt FROM ProductBarcode');
  assertCount('CUSTOMERS',             'SELECT COUNT(*) AS cnt FROM Customer');
  assertCount('SUPPLIERS',             'SELECT COUNT(*) AS cnt FROM Supplier');
  assertCount('INVENTORY_TRANSACTIONS','SELECT COUNT(*) AS cnt FROM InventoryTransaction');
  assertCount('SUPPLIER_LEDGER',       'SELECT COUNT(*) AS cnt FROM SupplierLedgerEntry');
  assertCount('CUSTOMER_LEDGER',       'SELECT COUNT(*) AS cnt FROM CustomerLedgerEntry');

  // ── STEP 6: Sheets with zero records still have headers ───────────────────
  section('Step 6: Zero-record sheets still have header row');
  const zeroSheets = ['PRODUCT_BARCODES', 'STOCK_ADJUSTMENTS', 'PURCHASES',
                      'PURCHASE_LINES', 'SALES', 'SALE_LINES', 'PAYMENTS'];
  for (const s of zeroSheets) {
    if (!sheetNames.includes(s)) { ok(false, `${s} exists (missing)`); continue; }
    const wsData = XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1 }) as any[][];
    ok(wsData.length >= 1 && wsData[0].length > 0, `${s}: has header row`);
  }

  // ── STEP 7: METADATA version check ────────────────────────────────────────
  section('Step 7: METADATA sheet valid');
  const metaRows = XLSX.utils.sheet_to_json(wb.Sheets['METADATA']) as any[];
  const vRow = metaRows.find((r: any) => String(r.Key || '').toLowerCase().includes('export version'));
  ok(vRow && String(vRow.Value).trim() === '1', 'METADATA Export Version = 1');
  const scopeRow = metaRows.find((r: any) => String(r.Key || '').toLowerCase() === 'scope');
  ok(scopeRow && String(scopeRow.Value).trim() === 'FULL', 'METADATA Scope = FULL');

  // ── STEP 8: IMPORT_GUIDE sheet ────────────────────────────────────────────
  section('Step 8: IMPORT_GUIDE sheet');
  ok(sheetNames.includes('IMPORT_GUIDE'), 'IMPORT_GUIDE sheet present');
  const guideRows = XLSX.utils.sheet_to_json(wb.Sheets['IMPORT_GUIDE']) as any[];
  ok(guideRows.length > 0, `IMPORT_GUIDE has ${guideRows.length} row(s)`);
  ok(guideRows.some((r: any) => r.Sheet === 'PRODUCTS' && r.Policy === 'EDITABLE'),
    'IMPORT_GUIDE: PRODUCTS row is EDITABLE');
  ok(guideRows.some((r: any) => r.Sheet === 'SALES' && r.Policy === 'READ_ONLY'),
    'IMPORT_GUIDE: SALES row is READ_ONLY');

  // ── STEP 9: STOCK_SNAPSHOT populated ─────────────────────────────────────
  section('Step 9: STOCK_SNAPSHOT populated');
  const snapRows = XLSX.utils.sheet_to_json(wb.Sheets['STOCK_SNAPSHOT']) as any[];
  ok(snapRows.length > 0, `STOCK_SNAPSHOT has ${snapRows.length} row(s)`);

  // ── STEP 10: Dry-run import preview roundtrip ─────────────────────────────
  section('Step 10: Dry-run import preview (roundtrip)');
  const dryRun = await importService.validateImportFile(exportPath, 'CREATE_AND_UPDATE', true);
  ok(!!dryRun.jobId, `Dry-run returned jobId: ${dryRun.jobId}`);
  console.log(`  Total=${dryRun.totalRows}, Create=${dryRun.created}, Update=${dryRun.updated}, Unchanged=${dryRun.unchanged}, ReadOnly=${dryRun.readOnly}, Errors=${dryRun.failed}`);
  ok(dryRun.failed === 0, 'Zero REJECT rows in roundtrip dry-run');

  const readOnlySheets = ['STOCK_SNAPSHOT', 'PURCHASES', 'PURCHASE_LINES', 'SALES',
    'SALE_LINES', 'PAYMENTS', 'CUSTOMER_LEDGER', 'SUPPLIER_LEDGER', 'INVENTORY_TRANSACTIONS'];
  const badReadOnly = dryRun.rows.filter((r: any) =>
    r.action === 'READ_ONLY' && !readOnlySheets.includes(r.sheet));
  ok(badReadOnly.length === 0, 'No editable sheets misclassified as READ_ONLY');

  // ── STEP 11: Base UOM lock test ───────────────────────────────────────────
  section('Step 11: Base UOM lock enforcement');
  // Ensure inventory transaction exists
  const txExists = db.prepare('SELECT id FROM InventoryTransaction WHERE productId = ?').get(prodId) as any;
  ok(!!txExists, 'Product has inventory history (lock prerequisite)');

  // Build mock workbook attempting to change Base UOM
  const lockWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(lockWb,
    XLSX.utils.aoa_to_sheet([['Key', 'Value'], ['Export Version', '1'], ['Application', 'Smart Vyapar']]),
    'METADATA');
  XLSX.utils.book_append_sheet(lockWb,
    XLSX.utils.json_to_sheet([{
      'Product Code': pCode,
      'Product Name': 'Export V2 Product',
      'Product Type': 'GOODS',
      'Base UOM Code': 'BOX',   // ← different UOM — must be rejected
      'Track Inventory': 'TRUE',
      'Allow Negative Stock': 'FALSE',
      'Negative Stock Policy': 'INHERIT',
      'Active': 'TRUE',
    }]),
    'PRODUCTS');

  const lockPath = path.join(testDataDir, 'lock-test-v2.xlsx');
  fs.writeFileSync(lockPath, XLSX.write(lockWb, { type: 'buffer', bookType: 'xlsx' }));
  const lockRun = await importService.validateImportFile(lockPath, 'CREATE_AND_UPDATE', false);
  const lockedRow = lockRun.rows.find((r: any) => r.sheet === 'PRODUCTS' && r.action === 'REJECT');
  ok(!!lockedRow, 'Base UOM change rejected for product with history');
  ok(lockedRow?.message?.includes('PRODUCT_BASE_UOM_LOCKED'),
    `REJECT message is PRODUCT_BASE_UOM_LOCKED (got: ${lockedRow?.message})`);

  // ── STEP 12: CREATE_ONLY mode ─────────────────────────────────────────────
  section('Step 12: CREATE_ONLY mode — existing records skipped');
  const createOnly = await importService.validateImportFile(exportPath, 'CREATE_ONLY', true);
  const updateInCO = createOnly.rows.filter((r: any) => r.action === 'UPDATE');
  ok(updateInCO.length === 0, `CREATE_ONLY: 0 UPDATE rows (got ${updateInCO.length})`);

  // ── STEP 13: Error report download ────────────────────────────────────────
  section('Step 13: Error report download');
  const errPath = path.join(testDataDir, 'import-errors-v2.xlsx');
  if (lockRun.failed > 0) {
    importService.downloadImportErrors(lockRun.jobId, errPath);
    ok(fs.existsSync(errPath), 'Error report file created');
    const errWb = XLSX.readFile(errPath);
    ok(errWb.SheetNames.includes('IMPORT_ERRORS'), 'IMPORT_ERRORS sheet present in error report');
    const errRows = XLSX.utils.sheet_to_json(errWb.Sheets['IMPORT_ERRORS']) as any[];
    ok(errRows.length > 0, `Error report has ${errRows.length} row(s)`);
  } else {
    console.log('  (Skipping: lockRun had 0 failures — unexpected, investigate)');
    ok(false, 'Expected Base UOM lock to produce at least 1 error row');
  }

  // ── STEP 14: Cleanup ──────────────────────────────────────────────────────
  section('Step 14: Cleanup');
  for (const f of [exportPath, lockPath, errPath]) {
    if (fs.existsSync(f)) { fs.unlinkSync(f); console.log('  Deleted:', path.basename(f)); }
  }

  // ── FINAL REPORT ──────────────────────────────────────────────────────────
  console.log('\n====================================================');
  console.log(`  Results: ${passed} PASS  /  ${failed} FAIL`);
  if (failed === 0) {
    console.log('\n  ✅ FULL BUSINESS DATA EXPORT COVERAGE VERIFIED');
  } else {
    console.log('\n  ❌ Some checks failed — review output above.');
  }
  console.log('====================================================\n');

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('\n❌ Phase 6.6.2 Test crashed:', err.message || err);
  process.exit(1);
});

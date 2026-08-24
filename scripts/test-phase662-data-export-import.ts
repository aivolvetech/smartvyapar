/**
 * Phase 6.6.2 — Full Data Export, Re-Import & Bulk Update Engine
 * Test Script: Verifies export file generation, import preview dry-run,
 * create/update behavior, Base UOM lock enforcement, and read-only protections.
 *
 * Run: npx ts-node -P tsconfig.electron.json scripts/test-phase662-data-export-import.ts
 */

import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';

// Bootstrap DB in test mode
process.env.SMART_VYAPAR_ELECTRON_SMOKE = 'true';
const testDataDir = path.resolve(process.cwd(), 'test-data', 'phase662-test', 'user-data');
process.env.SMART_VYAPAR_ELECTRON_SMOKE_USER_DATA = testDataDir;

// We need the Electron app path for userData before importing
const { app } = require('electron');

async function main() {
  console.log('\n========================================');
  console.log('  Phase 6.6.2 — Data Export/Import Test');
  console.log('========================================\n');

  // Ensure test data directory exists
  if (!fs.existsSync(testDataDir)) fs.mkdirSync(testDataDir, { recursive: true });

  // Initialize DB
  const { initializeDatabase } = require('../electron/database/database-initializer');
  const dbOk = await initializeDatabase();
  if (!dbOk) {
    throw new Error('Database initialization failed during test setup.');
  }
  console.log('✅ Database initialized');

  const { getDatabaseConnection } = require('../electron/database/database-connection');
  const { DataExportService } = require('../electron/services/data-export.service');
  const { DataImportService } = require('../electron/services/data-import.service');

  const db = getDatabaseConnection();
  const exportService = new DataExportService();
  const importService = new DataImportService();

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 1: Seed minimal master data
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Step 1: Seed test master data ---');

  // Insert a Shop
  const existingShop = db.prepare('SELECT id FROM Shop LIMIT 1').get() as any;
  let shopId: string;
  if (!existingShop) {
    shopId = 'shop-test-662';
    db.prepare(`
      INSERT INTO Shop (id, name, normalizedName, currency, financialYearStart, createdAt, updatedAt)
      VALUES (?, 'Test Shop 662', 'test shop 662', 'INR', '04-01', datetime('now'), datetime('now'))
    `).run(shopId);
    console.log('   Created Shop:', shopId);
  } else {
    shopId = existingShop.id;
    console.log('   Using existing Shop:', shopId);
  }

  // Insert a UOM
  const uomCode = 'PCS';
  const existingUom = db.prepare('SELECT id FROM UnitOfMeasure WHERE shortName = ?').get(uomCode) as any;
  let uomId: string;
  if (!existingUom) {
    uomId = 'uom-pcs-test';
    db.prepare(`
      INSERT INTO UnitOfMeasure (id, name, shortName, decimalAllowed, decimalPlaces, isActive, createdAt, updatedAt)
      VALUES (?, 'Piece', 'PCS', 0, 0, 1, datetime('now'), datetime('now'))
    `).run(uomId);
    console.log('   Created UOM: PCS');
  } else {
    uomId = existingUom.id;
    console.log('   Using existing UOM: PCS');
  }

  // Insert a Product
  const productCode = 'PROD-662-EXPORT';
  const existingProd = db.prepare('SELECT id FROM Product WHERE productCode = ?').get(productCode) as any;
  let productId: string;
  if (!existingProd) {
    productId = 'prod-662-export';
    db.prepare(`
      INSERT INTO Product (
        id, shopId, productCode, normalizedProductCode, name, normalizedName,
        primaryUnitId, productType, trackInventory, allowNegativeStock,
        negativeStockPolicy, isActive, createdAt, updatedAt
      )
      VALUES (?, ?, ?, ?, 'Test Export Product', 'test export product', ?, 'GOODS', 1, 0, 'INHERIT', 1, datetime('now'), datetime('now'))
    `).run(productId, shopId, productCode, productCode.toLowerCase(), uomId);
    console.log('   Created Product:', productCode);
  } else {
    productId = existingProd.id;
    console.log('   Using existing Product:', productCode);
  }

  // Insert a Customer
  const customerCode = 'CUST-662-TEST';
  const existingCust = db.prepare('SELECT id FROM Customer WHERE customerCode = ?').get(customerCode) as any;
  if (!existingCust) {
    db.prepare(`
      INSERT INTO Customer (
        id, shopId, customerCode, normalizedCustomerCode, name, normalizedName,
        customerType, isWalkIn, isActive, createdAt, updatedAt
      )
      VALUES (?, ?, ?, ?, 'Export Test Customer', 'export test customer', 'RETAIL', 0, 1, datetime('now'), datetime('now'))
    `).run('cust-662-test', shopId, customerCode, customerCode.toLowerCase());
    console.log('   Created Customer:', customerCode);
  } else {
    console.log('   Using existing Customer:', customerCode);
  }

  // Insert a Supplier
  const supplierCode = 'SUPP-662-TEST';
  const existingSupp = db.prepare('SELECT id FROM Supplier WHERE supplierCode = ?').get(supplierCode) as any;
  if (!existingSupp) {
    db.prepare(`
      INSERT INTO Supplier (
        id, shopId, supplierCode, normalizedSupplierCode, name, normalizedName,
        isActive, createdAt, updatedAt
      )
      VALUES (?, ?, ?, ?, 'Export Test Supplier', 'export test supplier', 1, datetime('now'), datetime('now'))
    `).run('supp-662-test', shopId, supplierCode, supplierCode.toLowerCase());
    console.log('   Created Supplier:', supplierCode);
  } else {
    console.log('   Using existing Supplier:', supplierCode);
  }

  console.log('✅ Master data seeded');

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 2: Export Full Data
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Step 2: Export Full Data ---');
  const exportPath = path.join(testDataDir, 'test-export-662.xlsx');
  await exportService.exportBusinessData(exportPath, 'FULL');

  if (!fs.existsSync(exportPath)) {
    throw new Error('FAIL: Export file was not created at: ' + exportPath);
  }
  console.log('✅ Export file created:', exportPath);

  const wb = XLSX.readFile(exportPath, { cellFormula: false });
  const requiredSheets = ['METADATA', 'PRODUCTS', 'PRODUCT_UOMS', 'CUSTOMERS', 'SUPPLIERS', 'UOMS'];
  for (const sheet of requiredSheets) {
    if (!wb.SheetNames.includes(sheet)) {
      throw new Error(`FAIL: Required sheet "${sheet}" is missing from export workbook.`);
    }
  }
  console.log('✅ All required sheets present in workbook');

  // Check METADATA version
  const metaRows = XLSX.utils.sheet_to_json(wb.Sheets['METADATA']) as any[];
  const versionRow = metaRows.find((r: any) => String(r.Key || '').toLowerCase().includes('export version'));
  if (!versionRow || String(versionRow.Value || '').trim() !== '1') {
    throw new Error('FAIL: METADATA sheet does not contain a valid Export Version = 1 entry.');
  }
  console.log('✅ METADATA version validated');

  // Verify PRODUCTS sheet contains our seeded product
  const productRows = XLSX.utils.sheet_to_json(wb.Sheets['PRODUCTS']) as any[];
  const exportedProd = productRows.find((r: any) => String(r['Product Code'] || '') === productCode);
  if (!exportedProd) {
    throw new Error(`FAIL: Seeded product "${productCode}" not found in PRODUCTS sheet.`);
  }
  console.log(`✅ Product "${productCode}" verified in export`);

  // Verify read-only sheets are present
  const readOnlySheets = ['PURCHASES', 'SALES', 'CUSTOMER_LEDGER'];
  for (const ros of readOnlySheets) {
    if (!wb.SheetNames.includes(ros)) {
      console.warn(`⚠️  Warning: Read-only sheet "${ros}" not found. May be empty (no data to export).`);
    }
  }
  console.log('✅ Read-only sheet check complete');

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 3: Dry-Run Import Preview
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Step 3: Dry-Run Import Preview ---');
  const summary = await importService.validateImportFile(exportPath, 'CREATE_AND_UPDATE', true);

  if (!summary.jobId) {
    throw new Error('FAIL: Import preview did not return a valid jobId.');
  }
  console.log(`✅ Dry-run completed. JobId: ${summary.jobId}`);
  console.log(`   Total: ${summary.totalRows}, Created: ${summary.created}, Updated: ${summary.updated}, Unchanged: ${summary.unchanged}, Errors: ${summary.failed}`);

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 4: Verify Read-Only Sheet Rows Marked Correctly
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Step 4: Read-Only Row Classification ---');
  const readOnlyRows = summary.rows.filter(r => r.action === 'READ_ONLY');
  const rejectRows = summary.rows.filter(r => r.action === 'REJECT');
  const readOnlySheetNames = ['STOCK_SNAPSHOT', 'PURCHASES', 'PURCHASE_LINES', 'SALES',
    'SALE_LINES', 'PAYMENTS', 'CUSTOMER_LEDGER', 'SUPPLIER_LEDGER', 'INVENTORY_TRANSACTIONS'];

  for (const r of readOnlyRows) {
    if (!readOnlySheetNames.includes(r.sheet)) {
      throw new Error(`FAIL: Row from sheet "${r.sheet}" was incorrectly marked as READ_ONLY.`);
    }
  }
  console.log(`✅ All ${readOnlyRows.length} read-only rows correctly classified`);

  if (rejectRows.length > 0) {
    const rejectSample = rejectRows.slice(0, 5).map(r => `[${r.sheet} row ${r.rowNumber}] ${r.message}`).join('\n   ');
    throw new Error(`FAIL: ${rejectRows.length} row(s) have validation errors:\n   ${rejectSample}`);
  }
  console.log(`✅ Zero REJECT rows — export roundtrip validation clean`);

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 5: Base UOM Lock Enforcement Test
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Step 5: Base UOM Lock Enforcement ---');

  // Create an inventory transaction so the product has history
  const txId = 'tx-test-662';
  const existingTx = db.prepare('SELECT id FROM InventoryTransaction WHERE id = ?').get(txId) as any;
  if (!existingTx) {
    db.prepare(`
      INSERT INTO InventoryTransaction (
        id, shopId, productId, transactionType, quantity, unitCost,
        referenceType, referenceNumber, reasonCode, occurredAt, createdAt, updatedAt
      )
      VALUES (?, ?, ?, 'OPENING', 10.0, 0.0, 'MANUAL_OPENING', 'REF-TEST-662', 'OPENING', datetime('now'), datetime('now'), datetime('now'))
    `).run(txId, shopId, productId);
    console.log('   Created inventory transaction for product to simulate history');
  }

  // Build a mock workbook with a PRODUCTS sheet that tries to change Base UOM
  const lockTestWb = XLSX.utils.book_new();
  const lockMetaSheet = XLSX.utils.aoa_to_sheet([
    ['Key', 'Value'],
    ['Export Version', '1'],
    ['Application', 'Smart Vyapar'],
  ]);
  XLSX.utils.book_append_sheet(lockTestWb, lockMetaSheet, 'METADATA');

  const lockProductSheet = XLSX.utils.json_to_sheet([{
    'Product Code': productCode,
    'Product Name': 'Test Export Product',
    'Product Type': 'GOODS',
    'Base UOM Code': 'BOX', // Different UOM — should be REJECTED due to lock
    'Track Inventory': 'TRUE',
    'Allow Negative Stock': 'FALSE',
    'Negative Stock Policy': 'INHERIT',
    'Active': 'TRUE',
  }]);
  XLSX.utils.book_append_sheet(lockTestWb, lockProductSheet, 'PRODUCTS');

  const lockTestPath = path.join(testDataDir, 'lock-test-662.xlsx');
  const lockBuf = XLSX.write(lockTestWb, { type: 'buffer', bookType: 'xlsx' });
  fs.writeFileSync(lockTestPath, lockBuf);

  const lockSummary = await importService.validateImportFile(lockTestPath, 'CREATE_AND_UPDATE', false);
  const lockedRow = lockSummary.rows.find(r => r.sheet === 'PRODUCTS' && r.action === 'REJECT');
  if (!lockedRow) {
    throw new Error('FAIL: Base UOM change for a product with history was NOT rejected.');
  }
  if (!lockedRow.message?.includes('PRODUCT_BASE_UOM_LOCKED')) {
    throw new Error(`FAIL: Expected PRODUCT_BASE_UOM_LOCKED error, got: ${lockedRow.message}`);
  }
  console.log('✅ Base UOM lock correctly enforced for product with history');

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 6: CREATE_ONLY Mode Test
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Step 6: CREATE_ONLY mode — existing records skipped ---');
  const createOnlySummary = await importService.validateImportFile(exportPath, 'CREATE_ONLY', true);
  const updateRowsInCreateOnly = createOnlySummary.rows.filter(r => r.action === 'UPDATE');
  if (updateRowsInCreateOnly.length > 0) {
    throw new Error(`FAIL: CREATE_ONLY mode should not produce UPDATE rows, got ${updateRowsInCreateOnly.length}.`);
  }
  console.log(`✅ CREATE_ONLY mode: ${updateRowsInCreateOnly.length} UPDATE rows — correct`);

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 7: Error Download for Failed Rows
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Step 7: Error Report Download ---');
  const errorReportPath = path.join(testDataDir, 'import-errors-test-662.xlsx');

  if (lockSummary.failed > 0) {
    importService.downloadImportErrors(lockSummary.jobId, errorReportPath);
    if (!fs.existsSync(errorReportPath)) {
      throw new Error('FAIL: Error report file was not created.');
    }
    const errWb = XLSX.readFile(errorReportPath);
    if (!errWb.SheetNames.includes('IMPORT_ERRORS')) {
      throw new Error('FAIL: Error report workbook missing IMPORT_ERRORS sheet.');
    }
    const errRows = XLSX.utils.sheet_to_json(errWb.Sheets['IMPORT_ERRORS']) as any[];
    if (errRows.length === 0) {
      throw new Error('FAIL: Error report sheet is empty.');
    }
    console.log(`✅ Error report created with ${errRows.length} row(s) at: ${errorReportPath}`);
  } else {
    console.log('   (Skipping error download test: no errors in lock-test summary — not expected)');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 8: Cleanup
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Step 8: Cleanup test artifacts ---');
  for (const f of [exportPath, lockTestPath, errorReportPath]) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  console.log('✅ Test artifacts cleaned up');

  // ──────────────────────────────────────────────────────────────────────────
  // SUMMARY
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n========================================');
  console.log('  Phase 6.6.2 — ALL TESTS PASSED ✅');
  console.log('========================================\n');
}

main().then(() => process.exit(0)).catch((err) => {
  console.error('\n❌ Phase 6.6.2 Test FAILED:', err.message || err);
  process.exit(1);
});

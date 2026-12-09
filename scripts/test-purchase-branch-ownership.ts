import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';

// Isolated SQL fixture: exercise upgrade, legacy compatibility and fail-closed guards.
// Full purchase and encrypted workspace integration remains a separate release gate.
const db = new Database(':memory:');
try {
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE Shop(id TEXT PRIMARY KEY, legacyBranchId TEXT);
    CREATE TABLE Branch(id TEXT PRIMARY KEY, shopId TEXT, isActive INTEGER);
    CREATE TABLE PurchaseInvoice(id TEXT PRIMARY KEY,shopId TEXT,supplierId TEXT,invoiceDate TEXT,grandTotal REAL);
    CREATE TABLE SupplierLedgerEntry(id TEXT PRIMARY KEY,shopId TEXT,supplierId TEXT,referenceType TEXT,referenceId TEXT,creditAmount REAL,debitAmount REAL);
    INSERT INTO Shop VALUES ('s','main');
    INSERT INTO Branch VALUES ('main','s',1),('remote','s',1),('foreign','other',1);
    INSERT INTO PurchaseInvoice VALUES ('p','s','supplier','2026-12-09',100);
    INSERT INTO SupplierLedgerEntry VALUES ('l','s','supplier','PURCHASE_INVOICE','p',100,0);
  `);
  const sql=fs.readFileSync(path.resolve(__dirname,'../prisma/migrations/20261209002100_purchase_branch_ownership/migration.sql'),'utf8');
  db.transaction(()=>db.exec(sql))();
  assert.deepEqual(db.prepare('SELECT branchId,grandTotal FROM PurchaseInvoice WHERE id=?').get('p'),{branchId:'main',grandTotal:100});
  assert.deepEqual(db.prepare('SELECT branchId,creditAmount,debitAmount FROM SupplierLedgerEntry WHERE id=?').get('l'),{branchId:'main',creditAmount:100,debitAmount:0});
  db.exec("INSERT INTO PurchaseInvoice(id,shopId,supplierId,invoiceDate,grandTotal) VALUES ('p2','s','supplier','2026-12-09',200)");
  assert.deepEqual(db.prepare('SELECT branchId FROM PurchaseInvoice WHERE id=?').get('p2'),{branchId:'main'});
  db.exec("INSERT INTO SupplierLedgerEntry(id,shopId,supplierId,referenceType,referenceId,creditAmount,debitAmount) VALUES ('l2','s','supplier','PURCHASE_INVOICE','p2',200,0)");
  assert.deepEqual(db.prepare('SELECT branchId FROM SupplierLedgerEntry WHERE id=?').get('l2'),{branchId:'main'});
  assert.throws(()=>db.exec("UPDATE PurchaseInvoice SET branchId='remote' WHERE id='p'"),/cannot be changed/);
  assert.throws(()=>db.exec("UPDATE SupplierLedgerEntry SET branchId='remote' WHERE id='l'"),/cannot be changed/);
  for(const branch of ['remote','foreign']) {
    assert.throws(()=>db.prepare("INSERT INTO PurchaseInvoice VALUES ('bad','s','supplier','2026-12-09',1,?)").run(branch),/historical branch/);
    assert.throws(()=>db.prepare("INSERT INTO SupplierLedgerEntry VALUES ('bad','s','supplier','PURCHASE_INVOICE','p',1,0,?)").run(branch),/historical branch/);
  }
  assert.throws(()=>db.exec("INSERT INTO SupplierLedgerEntry VALUES ('bad','s','wrong','PURCHASE_INVOICE','p',1,0,'main')"),/matching historical branch/);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  console.log('PASS: purchase ownership upgrade, legacy writes, immutable ownership, secondary and foreign branch denial, supplier reference validation.');
} finally { db.close(); }

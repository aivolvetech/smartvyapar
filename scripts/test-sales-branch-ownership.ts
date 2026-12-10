import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';

const db = new Database(':memory:');
const tables = ['SalesInvoice','SalesOrder','SalesReturn','CustomerLedgerEntry'] as const;
try {
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE Shop(id TEXT PRIMARY KEY,legacyBranchId TEXT);
    CREATE TABLE Branch(id TEXT PRIMARY KEY,shopId TEXT,isActive INTEGER);
    CREATE TABLE SalesInvoice(id TEXT PRIMARY KEY,shopId TEXT,invoiceDate TEXT,grandTotal REAL);
    CREATE TABLE SalesOrder(id TEXT PRIMARY KEY,shopId TEXT,orderDate TEXT,invoiceId TEXT);
    CREATE TABLE SalesReturn(id TEXT PRIMARY KEY,shopId TEXT,returnDate TEXT,salesInvoiceId TEXT);
    CREATE TABLE CustomerLedgerEntry(id TEXT PRIMARY KEY,shopId TEXT,customerId TEXT,occurredAt TEXT,debitAmount REAL);
    INSERT INTO Shop VALUES ('s','main'),('other','foreign');
    INSERT INTO Branch VALUES ('main','s',1),('remote','s',1),('foreign','other',1),('inactive','s',0);
    INSERT INTO SalesInvoice VALUES ('i','s','2026-12-09',100),('fi','other','2026-12-09',200);
    INSERT INTO SalesOrder VALUES ('o','s','2026-12-09','i');
    INSERT INTO SalesReturn VALUES ('r','s','2026-12-09','i');
    INSERT INTO CustomerLedgerEntry VALUES ('l','s','c','2026-12-09',100);
  `);
  const migration = fs.readFileSync(path.resolve(__dirname,'../prisma/migrations/20261209002400_sales_branch_ownership/migration.sql'),'utf8');
  db.transaction(()=>db.exec(migration))();
  for (const table of tables) {
    assert.equal((db.prepare('SELECT branchId FROM '+table+' WHERE shopId=?').get('s') as {branchId:string}).branchId,'main');
    assert.throws(()=>db.exec("UPDATE "+table+" SET branchId='remote' WHERE shopId='s'"),/cannot be changed|outside the transaction branch/);
    assert.throws(()=>db.exec("UPDATE "+table+" SET branchId=NULL WHERE shopId='s'"),/cannot be changed|outside the transaction branch/);
  }
  assert.deepEqual(db.prepare("SELECT grandTotal FROM SalesInvoice WHERE id='i'").get(),{grandTotal:100});
  assert.deepEqual(db.prepare("SELECT debitAmount FROM CustomerLedgerEntry WHERE id='l'").get(),{debitAmount:100});
  const inserts = [
    ["SalesInvoice","id,shopId,invoiceDate,grandTotal", "'i2','s','2026-12-09',150"],
    ["SalesOrder","id,shopId,orderDate,invoiceId","'o2','s','2026-12-09','i'"],
    ["SalesReturn","id,shopId,returnDate,salesInvoiceId","'r2','s','2026-12-09','i'"],
    ["CustomerLedgerEntry","id,shopId,customerId,occurredAt,debitAmount","'l2','s','c','2026-12-09',150"]
  ];
  for(const [table,cols,values] of inserts) {
    for(const branch of ['remote','foreign','inactive']) {
      assert.throws(()=>db.prepare('INSERT INTO '+table+'('+cols+',branchId) VALUES ('+values+',?)').run(branch),/historical branch|outside the transaction branch/);
    }
    db.exec('INSERT INTO '+table+'('+cols+') VALUES ('+values+')');
    assert.equal((db.prepare('SELECT count(*) AS n FROM '+table+" WHERE shopId='s' AND branchId='main'").get() as {n:number}).n,2);
  }
  assert.throws(()=>db.exec("UPDATE SalesOrder SET invoiceId='fi' WHERE id='o'"),/outside the transaction branch/);
  assert.throws(()=>db.exec("UPDATE SalesReturn SET salesInvoiceId='fi' WHERE id='r'"),/outside the transaction branch/);
  assert.throws(()=>db.exec("INSERT INTO SalesReturn(id,shopId,returnDate,salesInvoiceId) VALUES ('bad','s','2026-12-09','fi')"),/outside the transaction branch/);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  console.log('PASS: historical sales ownership, legacy writes, immutable branch, secondary denial and cross-company invoice reference protection.');
} finally { db.close(); }

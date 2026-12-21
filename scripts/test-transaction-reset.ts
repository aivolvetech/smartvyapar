import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createVerifiedResetBackup} from '../electron/database/backup/transaction-reset-backup';
import {resetPreview, executeTransactionReset} from '../electron/database/repositories/transaction-reset.repository';
import {openingDatesForDatabase} from '../electron/database/repositories/opening-dates';
import * as XLSX from 'xlsx';
import {inventoryIntelligenceWorkbook} from '../electron/services/inventory-intelligence.service';
import {readInventoryIntelligence} from '../electron/database/repositories/inventory-intelligence.queries';
import {readMoqReportForScope,saveBranchSupplierMapping} from '../electron/database/repositories/moq-reorder.queries';
import {runResetWorker} from '../electron/services/transaction-reset-worker-client';
import {beginResetMaintenance,guardedOperation,isResetMaintenanceActive} from '../electron/ipc/reset-maintenance-gate';
import type {ResetPreview,ResetResult,ResetProgress} from '../shared/models/transaction-reset';
import {formatCompactINR} from '../src/utils/formatters';
import type Database from 'better-sqlite3-multiple-ciphers';

// Node's built-in SQLite provides a real SQL-engine fallback for Linux development
// where the Electron/SQLCipher binary is unavailable. Encryption/IPC still require Windows verification.
let native:typeof Database|undefined;
try{const Driver=require('better-sqlite3-multiple-ciphers') as typeof Database;const probe=new Driver(':memory:');probe.close();native=Driver;}catch(e){if(!process.argv.includes('--sqlite-fallback'))throw e;}
function fixture(file=':memory:',key?:string){
  const raw:any=native?new native(file):new (require('node:sqlite').DatabaseSync)(':memory:');
  if(key)raw.pragma(`key = '${key}'`);
  raw.exec('PRAGMA foreign_keys=OFF');
  for(const entry of fs.readdirSync('prisma/migrations').sort()){
    const file=path.join('prisma/migrations',entry,'migration.sql');
    if(fs.existsSync(file))raw.exec(fs.readFileSync(file,'utf8'));
  }
  raw.exec(`
    PRAGMA foreign_keys=ON;
    INSERT INTO Shop(id,name,updatedAt) VALUES('shop','Test Company','2026-01-01');
    INSERT INTO Branch(id,shopId,code,name,createdAt,updatedAt) VALUES('b1','shop','B1','Branch One','2026-01-01','2026-01-01'),('b2','shop','B2','Branch Two','2026-01-01','2026-01-01');
    INSERT INTO StockLocation(id,shopId,branchId,code,name,createdAt,updatedAt) VALUES('l1','shop','b1','L1','Location One','2026-01-01','2026-01-01'),('l2','shop','b2','L2','Location Two','2026-01-01','2026-01-01');
    INSERT INTO DmsUser(username,role,salt,passwordHash,userId) VALUES('owner','ADMIN','salt','hash','u1');
    INSERT INTO Supplier(id,supplierCode,normalizedSupplierCode,name,normalizedName,openingBalance,openingBalanceType,createdAt,updatedAt) VALUES('s','S','s','Supplier','supplier',200,'PAYABLE','2026-01-01','2026-01-01');
    INSERT INTO Product(id,productCode,normalizedProductCode,name,normalizedName,primaryUnitId,createdAt,updatedAt,defaultSupplierId,minimumStockLevel) VALUES('p','P','p','Product','product','uom-pcs','2026-01-01','2026-01-01','s',10);
    INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId)
    VALUES('a','shop','p','OPENING',10,'2026-01-01','2026-01-01','2026-01-01','2026-01-01','b1','l1'),
      ('b','shop','p','OPENING',20,'2026-01-01','2026-01-01','2026-01-01','2026-01-01','b2','l2'),
      ('c','shop','p','ADJUSTMENT_IN',3,'2026-01-01','2026-01-01','2026-01-01','2026-01-01','b1','l1');
    INSERT INTO FinanceRevision(shopId,branchId,id,revision,kind,day,category,amountPaise,mode,description,cancelled,reason,actor,changedAt)
      VALUES('shop','b1','cat',1,'CATEGORY','2026-01-01','Travel',0,'Other','',0,'','owner','2026-01-01'),
      ('shop','b1','exp',1,'EXPENSE','2026-01-01','Travel',500,'Other','',0,'','owner','2026-01-01');
  `);
  const adapter=native?raw:{
    prepare:raw.prepare.bind(raw), exec:raw.exec.bind(raw),
    pragma:(sql:string,opt?:{simple:boolean})=>{
      if(sql.includes('=')){raw.exec('PRAGMA '+sql);return;}
      const rows=raw.prepare('PRAGMA '+sql).all();
      return opt?.simple?Object.values(rows[0]??{})[0]:rows;
    },
    transaction:(fn:()=>unknown)=>({immediate:()=>{raw.exec('BEGIN IMMEDIATE');try{const result=fn();raw.exec('COMMIT');return result;}catch(e){raw.exec('ROLLBACK');throw e;}}}),
  } as unknown as Database.Database;
  return {raw,db:adapter};
}
{
 const {raw,db}=fixture();
 const req={action:'read' as const,days:30 as const,filter:'ALL' as const,search:'',brand:null,page:1};
 raw.exec(`UPDATE InventoryTransaction SET unitCost=10 WHERE id='a';
 UPDATE InventoryTransaction SET unitCost=20 WHERE id='b';
 UPDATE InventoryTransaction SET unitCost=10 WHERE id='c';
 INSERT INTO Customer(id,shopId,customerCode,normalizedCustomerCode,name,normalizedName,createdAt,updatedAt) VALUES('cust','shop','C','c','Customer','customer','2026-01-01','2026-01-01');
 INSERT INTO SalesInvoice(id,shopId,customerId,draftReference,invoiceDate,status,invoiceNumber,createdAt,updatedAt,branchId,stockLocationId) VALUES('inv','shop','cust','D','2026-01-15','POSTED','INV001','2026-01-15','2026-01-15','b1','l1');
 INSERT INTO SalesInvoiceLine(id,salesInvoiceId,productId,productCodeSnapshot,productNameSnapshot,productTypeSnapshot,taxCategorySnapshot,quantity,transactionQuantity,unitId,createdAt,updatedAt) VALUES('line','inv','p','P','Product','GOODS','GST',2,2,'uom-pcs','2026-01-15','2026-01-15');
 INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,unitCost,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId,referenceType,referenceId)
 VALUES('sale','shop','p','SALE_OUT',-2,10,'2026-01-15','2026-01-15','2026-01-15','2026-01-15','b1','l1','SALES_INVOICE','inv'),
 ('damage','shop','p','DAMAGE_OUT',-1,10,'2026-01-16','2026-01-16','2026-01-16','2026-01-16','b1','l1',NULL,NULL);`);
 const get=(branch:string,loc:string,extra={})=>readInventoryIntelligence(db,'shop',[branch],[loc],[loc],{...req,...extra},'2026-01-31');
 const one=get('b1','l1').dashboard,two=get('b2','l2').dashboard;
 assert.equal(one.totalStock,10);assert.equal(one.stockValue,100);
 assert.equal(two.totalStock,20);assert.equal(two.stockValue,400);
 assert.equal(one.fast,1);assert.equal(two.fast,0);assert.equal(one.alerts.damage,1);assert.equal(one.alerts.damageValue,10);
 assert.equal(one.trend.reduce((n,r)=>n+r.sales,0),2);assert.equal(one.trend.length,30);
 assert.equal(one.health.reduce((n,r)=>n+r.count,0),one.totalProducts);
 assert.equal(get('b1','l1',{filter:'LOW'}).filtered.length,1);
 assert.equal(get('b1','l1',{search:'notfound'}).filtered.length,0);
 assert.equal(get('b1','l1',{filter:'FAST'}).filtered.length,1);
 assert.equal(get('b2','l2',{filter:'SLOW'}).filtered.length,1);
 assert.throws(()=>get('b2','l1'),/scope/);
 assert.throws(()=>get('b1','l1',{days:999}),/filters/);
 const combined=readInventoryIntelligence(db,'shop',['b1','b2'],['l1','l2'],null,req,'2026-01-31').dashboard;
 assert.equal(combined.totalStock,30);assert.equal(combined.stockValue,500);assert.equal(combined.reorder,null);
 assert.equal(readInventoryIntelligence(db,'shop',['b2'],['l2'],['l2'],req,'2026-05-01').dashboard.dead,1);
 const filtered=get('b1','l1',{filter:'LOW'});
 const wb=inventoryIntelligenceWorkbook(filtered.dashboard,filtered.filtered,{...req,filter:'LOW'});
 const reopened=XLSX.read(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}),{type:'buffer'});
 assert.deepEqual(reopened.SheetNames,['Scope','Filtered Inventory']);
 const exportRows=XLSX.utils.sheet_to_json(reopened.Sheets['Filtered Inventory']) as Record<string,unknown>[];
 assert.equal(exportRows.length,1);assert.equal(exportRows[0]['Product Code'],'P');assert.equal(exportRows[0]['Recorded Value INR'],100);
 raw.exec(`INSERT INTO StockLocation(id,shopId,branchId,code,name,createdAt,updatedAt) VALUES('l3','shop','b1','L3','Other warehouse','2026-01-01','2026-01-01');
 INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,unitCost,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId)
 VALUES('extra-stock','shop','p','OPENING',5,10,'2026-01-01','2026-01-01','2026-01-01','2026-01-01','b1','l3');
 INSERT INTO DistributorRuleVersion(shopId,branchId,kind,version,payload,actor,changedAt)
 VALUES('shop','b1','moq',1,'[{"kind":"moq","target":"p","threshold":20,"extra":25,"rate":0,"start":"","end":""}]','owner','2026-01-01');
 INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,unitCost,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId,reversalOfTransactionId)
 VALUES('reverse-damage','shop','p','REVERSAL',1,10,'2026-01-17','2026-01-17','2026-01-17','2026-01-17','b1','l1','damage');`);
 const scoped=readInventoryIntelligence(db,'shop',['b1'],['l1'],['l1','l3'],req,'2026-01-31').dashboard;
 assert.equal(scoped.totalStock,11);assert.equal(scoped.stockValue,110);assert.equal(scoped.alerts.damage,0);
 assert.equal(scoped.reorder?.total,1);assert.equal(scoped.reorder?.suppliers[0].orderQty,25);

 raw.exec(`INSERT INTO Product(id,productCode,normalizedProductCode,name,normalizedName,primaryUnitId,createdAt,updatedAt)
 VALUES('future','FUT','fut','Future product','future product','uom-pcs','2026-01-01','2026-01-01');
 INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,unitCost,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId)
 VALUES('future-in','shop','future','OPENING',2,30,'2026-02-01','2026-01-01','2026-01-01','2026-01-01','b1','l1');`);
 const future=get('b1','l1').dashboard;
 assert.equal(future.totalStock,13);assert.equal(future.stockValue,170);assert.equal(future.futureOnly,1);
 assert.equal(future.health.find(h=>h.label==='UNCONFIGURED')?.count,1);
 assert.equal(get('b1','l1',{filter:'FUTURE'}).filtered[0].productId,'future');
 assert.equal(get('b1','l1',{filter:'UNCONFIGURED'}).filtered.length,1);
 assert.equal(future.aging.find(a=>a.label==='Future-dated only')?.count,1);
 assert.match(formatCompactINR(543046714.37),/54.30.*Cr/);
 assert.match(formatCompactINR(125000),/1.25.*L/);
 raw.close();console.log('PASS inventory intelligence: scoped quantities, official valuation, sales and damage, trend, filters, aging, consolidated scope, future-dated data, unconfigured minimum and compact currency');
}
{
 const {raw,db}=fixture();
 raw.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<15569)
 INSERT INTO Product(id,productCode,normalizedProductCode,name,normalizedName,primaryUnitId,createdAt,updatedAt)
 SELECT 'synthetic-'||i,'SYN-'||printf('%05d',i),'syn-'||printf('%05d',i),'Synthetic '||i,'synthetic '||i,'uom-pcs','2026-01-01','2026-01-01' FROM n`);
 const started=Date.now();
 const big=readInventoryIntelligence(db,'shop',['b1'],['l1'],['l1'],{action:'read',days:30,filter:'ALL',brand:null,search:'',page:2},'2026-01-31');
 assert.equal(big.dashboard.totalProducts,15570);assert.equal(big.dashboard.rows.length,25);assert.equal(big.dashboard.filteredCount,15570);assert.equal(big.dashboard.totalStock,13);
 assert.equal(big.dashboard.health.reduce((n,r)=>n+r.count,0),15570);
 console.log('PASS inventory intelligence 15,570-product synthetic catalog, scoped pagination, '+(Date.now()-started)+' ms');
 raw.close();
}
{
 const {raw,db}=fixture();
 raw.exec(`INSERT INTO DistributorRuleVersion(shopId,branchId,kind,version,payload,actor,changedAt)
 VALUES('shop','b1','moq',1,'[{"kind":"moq","target":"p","threshold":15,"extra":25,"rate":0,"start":"","end":""}]','owner','2026-01-01')`);
 const a=readMoqReportForScope(db,'shop','b1',['l1']).products[0];
 const b=readMoqReportForScope(db,'shop','b2',['l2']).products[0];
 assert.equal(a.stock,13);assert.equal(a.minimum,15);assert.equal(a.orderQty,25);assert.equal(a.supplierId,'s');
 assert.equal(b.stock,20);assert.equal(b.minimum,10);assert.equal(b.below,false);
 assert.throws(()=>readMoqReportForScope(db,'shop','b2',['l1']),/scope/);
 raw.exec("INSERT INTO Supplier(id,supplierCode,normalizedSupplierCode,name,normalizedName,createdAt,updatedAt) VALUES('s2','S2','s2','Supplier Two','supplier two','2026-01-01','2026-01-01')");
 saveBranchSupplierMapping(db,'shop','b1','u1',['p'],'BRANCH','s2');
 const mapped=()=>readMoqReportForScope(db,'shop','b1',['l1']).products[0];
 assert.equal(mapped().supplierId,'s2');assert.equal(mapped().supplierSource,'BRANCH');
 assert.equal(readMoqReportForScope(db,'shop','b2',['l2']).products[0].supplierId,'s');
 assert.throws(()=>saveBranchSupplierMapping(db,'shop','b1','u1',['p','invalid'],'BRANCH','s'),/Product unavailable/);
 assert.equal(mapped().supplierId,'s2');
 assert.throws(()=>saveBranchSupplierMapping(db,'other','b1','u1',['p'],'BRANCH','s'),/Invalid branch/);
 saveBranchSupplierMapping(db,'shop','b1','u1',['p'],'BRANCH',null);
 assert.equal(mapped().supplierId,null);assert.equal(mapped().supplierSource,'BRANCH');
 saveBranchSupplierMapping(db,'shop','b1','u1',['p'],'DEFAULT',null);
 assert.equal(mapped().supplierId,'s');assert.equal(mapped().supplierSource,'DEFAULT');
 saveBranchSupplierMapping(db,'shop','b1','u1',['p'],'BRANCH','s2');
 const opts={mode:'FULL' as const,resetInvoice:false,resetPurchase:false};
 const preview=resetPreview(db,'shop',opts);
 executeTransactionReset(db,'shop','u1',opts,preview.fingerprint,{path:'test',checksum:'test'});
 assert.equal(mapped().supplierId,'s2');
 raw.close();
 console.log('PASS MOQ actual SQL: branch and warehouse isolation, supplier mapping, branch rule');
}
{
 const {raw,db}=fixture();
 raw.exec(`
 INSERT INTO InventoryOpeningBalance(id,productId,shopId,quantity,recordedAt,createdAt,migratedTransactionId) VALUES('ob','p','shop',10,'2026-01-01','2026-01-01','a');
 INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId)
 VALUES('reversed-opening','shop','p','OPENING',1,'2026-01-02','2026-01-02','2026-01-02','2026-01-02','b1','l1');
 INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId,reversalOfTransactionId)
 VALUES('reverse','shop','p','REVERSAL',-1,'2026-01-03','2026-01-03','2026-01-03','2026-01-03','b1','l1','reversed-opening');
 `);
 const correct=(entries:{id:string;occurredAt:string}[])=>openingDatesForDatabase(db,'shop','b1','l1','u1',{action:'correct',day:'2025-12-31',reason:'Opening date correction test',entries});
 const rows=openingDatesForDatabase(db,'shop','b1','l1','u1',{action:'list'});
 assert.deepEqual(rows.map(r=>r.id),['a']);
 assert.throws(()=>correct([{id:'a',occurredAt:'2026-01-01'},{id:'b',occurredAt:'2026-01-01'}]),/unavailable/);
 assert.equal(raw.prepare("SELECT occurredAt FROM InventoryTransaction WHERE id='a'").get()?.occurredAt,'2026-01-01');
 assert.throws(()=>correct([{id:'reversed-opening',occurredAt:'2026-01-02'}]),/unavailable/);
 const updated=correct([{id:'a',occurredAt:'2026-01-01'}]);
 assert.equal(updated[0].occurredAt,'2025-12-31');
 assert.equal(raw.prepare("SELECT recordedAt FROM InventoryOpeningBalance WHERE id='ob'").get()?.recordedAt,'2025-12-31');
 assert.equal(raw.prepare("SELECT occurredAt FROM InventoryTransaction WHERE id='b'").get()?.occurredAt,'2026-01-01');
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM DmsSecurityEvent WHERE action='OPENING_DATE_CORRECTED'").get()?.n,1);
 assert.throws(()=>correct([{id:'a',occurredAt:'2026-01-01'}]),/changed/);
 raw.close();
 console.log('PASS historical opening date correction: branch scope, reversed exclusion, stale rejection, atomic rollback and audit');
}
const options={mode:'KEEP_OPENING_STOCK' as const,resetInvoice:false,resetPurchase:false};
const backup={path:'test-only',checksum:'test'};
{
 const {raw,db}=fixture(),preview=resetPreview(db,'shop',options);
 assert.equal(preview.total,2);
 assert.throws(()=>executeTransactionReset(db,'shop','u1',options,'stale',backup),/changed/);
 // Audit FK failure occurs after cleanup: the entire transaction and DDL must roll back.
 assert.throws(()=>executeTransactionReset(db,'shop','missing',options,preview.fingerprint,backup));
 assert.equal(resetPreview(db,'shop',options).fingerprint,preview.fingerprint);
 const result=executeTransactionReset(db,'shop','u1',options,preview.fingerprint,backup);
 assert.equal(result.deleted,2);
 assert.equal(raw.prepare('SELECT SUM(quantity) qty FROM InventoryTransaction').get()?.qty,30);
 assert.equal(raw.prepare('SELECT openingBalance FROM Supplier').get()?.openingBalance,0);
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM FinanceRevision').get()?.n,1);
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM Product').get()?.n,1);
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM DmsSecurityEvent WHERE action='TRANSACTION_RESET'").get()?.n,1);
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE '%no_delete'").get()?.n,3);
 raw.close();
}
{
 const {raw,db}=fixture(),full={...options,mode:'FULL' as const};
 const preview=resetPreview(db,'shop',full);
 assert.equal(preview.total,4);
 executeTransactionReset(db,'shop','u1',full,preview.fingerprint,backup);
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM InventoryTransaction').get()?.n,0);
 raw.exec('CREATE TABLE Unexpected(id TEXT)');
 assert.throws(()=>resetPreview(db,'shop',full),/compatibility/);
 raw.close();
}
{
 const {raw,db}=fixture();
 raw.exec(`
 INSERT INTO Customer(id,shopId,customerCode,normalizedCustomerCode,name,normalizedName,createdAt,updatedAt) VALUES('cust','shop','C','c','Customer','customer','2026-01-01','2026-01-01');
 INSERT INTO SalesInvoice(id,shopId,customerId,draftReference,invoiceDate,status,invoiceNumber,createdAt,updatedAt,branchId,stockLocationId) VALUES('inv','shop','cust','D','2026-01-01','POSTED','INV001','2026-01-01','2026-01-01','b1','l1');
 INSERT INTO SalesInvoiceLine(id,salesInvoiceId,productId,productCodeSnapshot,productNameSnapshot,productTypeSnapshot,taxCategorySnapshot,quantity,transactionQuantity,unitId,createdAt,updatedAt) VALUES('line','inv','p','P','Product','GOODS','GST',1,1,'uom-pcs','2026-01-01','2026-01-01');
 INSERT INTO SalesOrder(id,shopId,customerId,reference,orderDate,status,totalPaise,branchId,stockLocationId) VALUES('ord','shop','cust','SO1','2026-01-01','CONFIRMED',100,'b1','l1');
 INSERT INTO SalesOrderLine(orderId,position,productId,unitId,quantity,pricePaise) VALUES('ord',0,'p','uom-pcs',1,100);
 INSERT INTO SalesOrderInvoiceLink(orderId,invoiceId,source) VALUES('ord','inv','FULFILLMENT');
 INSERT INTO SalesOrderInvoiceAllocation(orderId,orderLinePosition,invoiceId,invoiceLineId,quantity) VALUES('ord',0,'inv','line',1);
 INSERT INTO PurchaseInvoice(id,shopId,supplierId,purchaseNumber,invoiceDate,createdAt,updatedAt,branchId,stockLocationId) VALUES('pur','shop','s','P1','2026-01-01','2026-01-01','2026-01-01','b2','l2');
 INSERT INTO SalesPayment(id,salesInvoiceId,paymentMode,amount,paymentDate,createdAt) VALUES('pay','inv','CASH',1,'2026-01-01','2026-01-01');
 INSERT INTO BankAccount(id,shopId,name,kind) VALUES('cash','shop','Cash','CASH');
 INSERT INTO BankMovement(id,accountId,mode,amountPaise,transactionDate,paymentId,recordedBy,branchId) VALUES('m','cash','CASH',100,'2026-01-01','pay','owner','b1');
 `);
 assert.throws(()=>raw.exec('DELETE FROM SalesOrderInvoiceLink'),/immutable/);
 const full={...options,mode:'FULL' as const},preview=resetPreview(db,'shop',full);
 executeTransactionReset(db,'shop','u1',full,preview.fingerprint,backup);
 for(const table of ['SalesOrder','SalesOrderInvoiceLink','SalesOrderInvoiceAllocation','SalesInvoice','SalesPayment','PurchaseInvoice','BankMovement'])
   assert.equal(raw.prepare('SELECT COUNT(*) n FROM '+table).get()?.n,0,table);
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM Customer').get()?.n,1);
 assert.equal(raw.prepare('SELECT COUNT(*) n FROM BankAccount').get()?.n,1);
 raw.close();
 console.log('PASS linked fulfillment, sales, purchase, bank cleanup with immutable trigger restoration');
}
if(native){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sv-reset-'));
 try{
  const key='a'.repeat(64),{raw,db}=fixture(path.join(dir,'source.db'),key);
  const full={...options,mode:'FULL' as const},preview=resetPreview(db,'shop',full);
  const verified=createVerifiedResetBackup(db,key,'shop',full,preview.fingerprint,dir);
  executeTransactionReset(db,'shop','u1',full,preview.fingerprint,verified);
  raw.close();
  const reopened=new native(path.join(dir,'source.db'),{readonly:true});reopened.pragma(`key = '${key}'`);
  assert.equal(reopened.prepare('SELECT COUNT(*) n FROM InventoryTransaction').get() as any && (reopened.prepare('SELECT COUNT(*) n FROM InventoryTransaction').get() as any).n,0);
  reopened.close();
  const restoreCopy=path.join(dir,'restore-copy.db');fs.copyFileSync(verified.path,restoreCopy);
  const restored=new native(restoreCopy,{readonly:true});restored.pragma(`key = '${key}'`);restored.pragma('foreign_keys=ON');
  assert.equal(resetPreview(restored,'shop',full).fingerprint,preview.fingerprint);
  restored.close();
  console.log('PASS encrypted backup, checksum manifest, reset persistence and independent backup restore-copy verification');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}else console.log('SKIP SQLCipher backup verification: native driver unavailable');
console.log('PASS transaction reset: both modes, stale preview, rollback, master preservation, branch stock, category retention, audit, unknown-table rejection');

// Native bundled worker test: use a temporary encrypted database, never a workspace.
async function verifyWorkerAndGate(){
  let finish!:()=>void;
  const pending=guardedOperation(()=>new Promise<void>(resolve=>{finish=resolve;}));
  await guardedOperation(()=>assert.throws(()=>beginResetMaintenance(),/Another operation/));
  finish();await pending;
  await guardedOperation(async()=>{
    const release=beginResetMaintenance();
    try{assert(isResetMaintenanceActive());let invoked=false;
      const denied=await guardedOperation(()=>{invoked=true;});
      assert(!invoked);assert.equal((denied as {success:boolean}).success,false);
    }finally{release();}
  });
  assert(!isResetMaintenanceActive());
  console.log('PASS reset maintenance gate: existing operation refusal, duplicate and new operation blocking, release');
  if(!native||process.argv.includes('--sqlite-fallback'))return;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sv-reset-worker-')),databasePath=path.join(dir,'worker.db'),key='b'.repeat(64);
  const {raw,db}=fixture(databasePath,key);
  try{
    raw.pragma('journal_mode = WAL');
    raw.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<15569)
      INSERT INTO Product(id,productCode,normalizedProductCode,name,normalizedName,primaryUnitId,createdAt,updatedAt)
      SELECT 'worker-'||i,'WK-'||printf('%05d',i),'wk-'||printf('%05d',i),'Worker sample '||i,'worker sample '||i,'uom-pcs','2026-01-01','2026-01-01' FROM n;
      INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,unitCost,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId)
      SELECT 'open-'||id,'shop',id,'OPENING',10,20,'2026-01-01','2026-01-01','2026-01-01','2026-01-01','b1','l1' FROM Product WHERE id LIKE 'worker-%';
      INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,unitCost,occurredAt,postedAt,createdAt,updatedAt,branchId,stockLocationId)
      SELECT 'adjust-'||id,'shop',id,'ADJUSTMENT_IN',1,20,'2026-01-02','2026-01-02','2026-01-02','2026-01-02','b1','l1' FROM Product WHERE id LIKE 'worker-%';`);
    const opts={mode:'FULL' as const,resetInvoice:false,resetPurchase:false};
    const workerPath=path.resolve('dist-electron/transaction-reset.worker.js');
    const input={operation:'preview' as const,databasePath,key,shopId:'shop',options:opts};
    let beats=0;const pulse=setInterval(()=>beats++,10);const start=Date.now();
    let preview:ResetPreview;
    try{preview=await runResetWorker(input,()=>{},workerPath) as ResetPreview;}finally{clearInterval(pulse);}
    assert(beats>0,'Main event loop must continue during background preview');assert.equal(preview.fingerprint,resetPreview(db,'shop',opts).fingerprint);
    console.log('PASS background preview: '+preview.total+' affected rows, '+(Date.now()-start)+' ms incl. fingerprint comparison, '+beats+' timer ticks');
    const execute={...input,operation:'execute' as const,actor:'u1',fingerprint:preview.fingerprint,backupDir:dir};
    await assert.rejects(runResetWorker({...execute,fingerprint:'stale'},()=>{},workerPath),/Data changed/);
    const invalidDir=path.join(dir,'blocked');fs.writeFileSync(invalidDir,'not a directory');
    await assert.rejects(runResetWorker({...execute,backupDir:invalidDir},()=>{},workerPath));
    assert.equal(resetPreview(db,'shop',opts).fingerprint,preview.fingerprint);
    const stageList:ResetProgress[]=[];beats=0;const resetPulse=setInterval(()=>beats++,10);
    let result:ResetResult;
    try{result=await runResetWorker(execute,s=>stageList.push(s),workerPath) as ResetResult;}finally{clearInterval(resetPulse);}
    assert(beats>0);assert.deepEqual(stageList,['CHECKING','BACKUP','VERIFYING_BACKUP','RESETTING','VERIFYING_RESET']);
    assert.equal(result.deleted,preview.total);assert.equal(resetPreview(db,'shop',opts).total,0);
    assert.equal(raw.prepare('SELECT COUNT(*) n FROM Product').get().n,15570);
    assert(fs.existsSync(result.backupPath));assert(fs.existsSync(result.backupPath+'.json'));
    console.log('PASS background reset: verified encrypted backup, stale preview and backup failure protection, actual stage events, master preservation, '+beats+' timer ticks');
  }finally{raw.close();fs.rmSync(dir,{recursive:true,force:true});}
}
verifyWorkerAndGate().catch(e=>{console.error(e);process.exitCode=1;});

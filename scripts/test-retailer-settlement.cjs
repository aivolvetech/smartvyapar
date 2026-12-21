// Run with node scripts/test-retailer-settlement.cjs. All records are in memory.
const fs=require('node:fs'),assert=require('node:assert/strict');
if(!process.versions.electron && !process.getBuiltinModule?.('node:sqlite')){
  const child=require('node:child_process').spawnSync(require('electron'),[__filename],{
    stdio:'inherit',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}
  });
  if(child.error)throw child.error;
  process.exit(child.status??1);
}
const native=Boolean(process.versions.electron);
const DatabaseSync=native?require('better-sqlite3-multiple-ciphers'):require('node:sqlite').DatabaseSync;
const ts=require('typescript');
function comp(path){return ts.transpileModule(fs.readFileSync(path,'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
}).outputText}
function get(path,m={}){const e={};new Function('exports','require',comp(path))(e,()=>m);return e}
const model=get('shared/models/finance-entry.ts'), db=new DatabaseSync(':memory:');
db.exec("PRAGMA foreign_keys=OFF");
const m={...model,getDatabaseConnection:()=>db,inventoryReadLocationIds:()=>['W'],inventoryReadBranchIds:()=>['A']};
const {saveFinanceEntry:save}=get('electron/database/repositories/finance-entry.ts',m);
const {readFinancialSummary:read}=get('electron/database/repositories/financial-summary.ts',m);
db.exec(`create table Shop(id text primary key); insert into Shop values('S');
create table Branch(id text primary key,shopId,name,isActive);insert into Branch values('A','S','Main',1),('B','S','Second',1);
create table Product(id,productCode);insert into Product values('p','SKU-1');
create table StockLocation(id,name);insert into StockLocation values('W','Main');alter table Product add column name;create table SalesOrder(id,shopId,branchId,salesperson,invoiceId);create table SalesOrderInvoiceLink(invoiceId,orderId);insert into SalesOrder values('o','S','A','Rep',null);insert into SalesOrderInvoiceLink values('i','o');
create table Customer(id);insert into Customer values(1);
create table CustomerLedgerEntry(shopId,branchId,occurredAt,customerId,debitAmount,creditAmount);
create table SupplierLedgerEntry(shopId,branchId,occurredAt,supplierId,debitAmount,creditAmount);
create table InventoryTransaction(id,shopId,branchId,stockLocationId,productId,transactionType,quantity,unitCost,occurredAt,reversalOfTransactionId);
insert into InventoryTransaction values ('in','S','A','W','p','OPENING',130,100,'2026-06-01',null),('out','S','A','W','p','SALE_OUT',-50,100,'2026-12-01',null);
create table SalesInvoice(id,shopId,branchId,stockLocationId,status,invoiceDate,invoiceNumber);
insert into SalesInvoice values('i','S','A','W','POSTED','2026-12-01','INV1');
create table SalesInvoiceLine(id,salesInvoiceId,productId,taxableAmount,discountAmount,invoiceDiscountAllocation,quantity,baseQuantity,inventoryTransactionId);
insert into SalesInvoiceLine values('l','i','p',6500,10,20,10,50,'out');
create table SalesReturn(id,shopId,branchId,stockLocationId,status,returnDate,salesInvoiceId,returnNumber);
create table SalesReturnLine(salesReturnId,salesInvoiceLineId,productId,taxableAmount,returnedQty);`);
db.exec(fs.readFileSync('prisma/migrations/20261220000100_offline_finance_tds/migration.sql','utf8'));
assert.equal(db.prepare('select tdsRate from Customer').get().tdsRate,0);db.exec('update Customer set tdsRate=1.25');assert.throws(()=>db.exec('update Customer set tdsRate=105'));
const input={id:'record-0001',revision:0,branchId:'A',day:'2026-12-01',kind:'EXPENSE',amountPaise:15000,category:'Salary',mode:'Cash',description:'Test'};
const post=(o={})=>save('S','A','admin',{...input,...o});
const list=(start='2026-12-01')=>read('S',{},start,'2026-12-20').rows.map(r=>r.values);
db.exec(`PRAGMA foreign_keys=off;
alter table Customer add column name;
alter table SalesOrder add column ownerUserId;
update SalesOrder set ownerUserId='u';
create table DmsUser(userId,profile,username,role);insert into DmsUser values('u','{"fullName":"Rahul"}','order1','ORDER_CREATION'),('v','{"fullName":"Rahul"}','order2','ORDER_CREATION');
create table BankAccount(id,shopId,kind);insert into BankAccount values('cash','S','CASH');
create table BankMovement(id,accountId,mode,amountPaise,transactionDate,reference unique,paymentId,supplierId,recordedBy,branchId,reversalOf,customerReceiptId);
alter table SalesInvoice add column customerId TEXT;
alter table SalesInvoice add column paymentStatus;
alter table SalesInvoice add column version integer default 0;
alter table SalesInvoice add column grandTotal real default 100;
alter table SalesInvoice add column outstandingAmount real default 100;
alter table SalesInvoice add column updatedAt;
update SalesInvoice set customerId=1;
`);
db.exec(fs.readFileSync('prisma/migrations/20261221000200_distributor_settlement/migration.sql','utf8'));
db.exec(fs.readFileSync('prisma/migrations/20261221000100_distributor_rules/migration.sql','utf8'));
const d=get('shared/models/distributor.ts');
const settle=get('electron/database/repositories/retailer-settlement.ts',m);
const rules=get('electron/database/repositories/distributor-rules.ts',{...m,...d,readFinancialSummary:read,randomUUID:require('node:crypto').randomUUID}).distributorRules;
let depth=0;
if(!native)db.transaction=fn=>{const f=()=>{const n='x'+depth++;db.exec('SAVEPOINT '+n);try{let result=fn();db.exec('RELEASE '+n);return result}catch(e){db.exec('ROLLBACK TO '+n+'; RELEASE '+n);throw e}finally{depth--}};f.immediate=f;return f};
assert.equal(list().find(r=>r.repId==='u').grossProfit,1500);
const run=cmd=>rules('S','A','admin',true,{kind:'commission',branch:'A',...cmd},{writeBranchId:'A'});
run({version:0,rules:[{kind:'commission',target:'user:u',threshold:0,extra:10000,rate:2}]});
const approve={version:1,approve:{start:'2026-12-01',end:'2026-12-20',paise:13000,repId:'u'}};
run(approve);assert.throws(()=>run(approve),/overlaps/);
assert.equal(list().find(r=>r.category==='DSR commission').amountPaise,13000);
db.exec(`insert into SalesOrder values('o2','S','A','Rahul',null,'v');
insert into SalesInvoice(id,shopId,branchId,stockLocationId,status,invoiceDate,invoiceNumber,customerId) values('i2','S','A','W','POSTED','2026-12-01','INV2','other');
insert into SalesInvoiceLine values('l2','i2','p',200,0,0,1,1,'out');
insert into SalesOrderInvoiceLink values('i2','o2');
update SalesOrder set ownerUserId='u' where id='o2';`);
assert.equal(list().find(r=>r.repId==='v').netSales,200);
assert.equal(list().find(r=>r.repId==='u').netSales,6500);
db.exec("update SalesInvoice set status='CANCELLED' where id='i2'");
console.log('PASS ID based commission, automatic expense and duplicate guard');
db.exec("insert into BankMovement(id,accountId,amountPaise,transactionDate,branchId) values('m','cash',5000,'2026-11-01','A');insert into RetailerExcess values('m',1,1)");
assert.equal(settle.useAdvance('S','B','i'),0);
assert.equal(settle.useAdvance('S','A','i'),5000);
assert.equal(settle.useAdvance('S','A','i'),0);
assert.throws(()=>db.exec("insert into BankMovement(id,reversalOf) values('r','m')"),/allocated/);
assert.equal(db.prepare("select outstandingAmount from SalesInvoice").get().outstandingAmount,50);
settle.changeDue('i','S','A',5000);
assert.equal(db.prepare("select outstandingAmount from SalesInvoice").get().outstandingAmount,0);
settle.changeDue('i','S','A',-5000);
console.log('PASS advance and adjustment');
db.exec(`alter table Customer add column isWalkIn integer default 0;
alter table Customer add column shopId text default 'S';
update Customer set id='retailer',tdsRate=1;
update SalesInvoice set customerId='retailer',outstandingAmount=100;
alter table BankMovement add column reason;
alter table BankMovement add column salesReturnId;
alter table CustomerLedgerEntry add column referenceId;
alter table CustomerLedgerEntry add column referenceType;
alter table CustomerLedgerEntry add column entryType;
create table SalesPayment(id,salesInvoiceId,amount,paymentMode,status);
`);
class Dummy{}
class Ledger {
 create(x){db.prepare("insert into CustomerLedgerEntry values('S','A',?,?,?,?,?,?,?)").run(x.occurredAt,x.customerId,x.debitAmount||0,x.creditAmount||0,x.referenceId,x.referenceType,x.entryType);return {id:'receipt'}}
}
class Sales {
 receiveCustomerPayment(id,mode,amount,ref,context,meta){
  db.prepare("insert into SalesPayment values(?,?,?,?,'CAPTURED')").run(meta.id,id,amount,mode);
  new Ledger().create({occurredAt:meta.date,customerId:'retailer',creditAmount:amount,referenceId:meta.id,referenceType:'SALES_PAYMENT',entryType:'RECEIPT'});
  settle.changeDue(id,'S','A',Math.round(amount*100));
 }
 reverseDmsReceipt(id){const p=db.prepare("select * from SalesPayment where id=?").get(id);settle.changeDue(p.salesInvoiceId,'S','A',-Math.round(p.amount*100))}
}
const bank=get('electron/services/dms-banking.service.ts',{...d,...m,...settle,BANK_MODES:['CASH'],inventoryWriteBranchId:()=>'A',randomUUID:require('node:crypto').randomUUID,ShopRepository:class {getShop(){return {id:'S'}}},CustomerLedgerRepository:Ledger,SalesService:Sales,SupplierRepository:Dummy,SupplierLedgerRepository:Dummy});
const svc=new bank.DmsBankingService();
svc.workspace=()=>({invoices:db.prepare("select id,customerId,invoiceDate,invoiceNumber,outstandingAmount from SalesInvoice where id='i'").all()});
const req={action:'payment',invoiceId:'i',accountId:'cash',mode:'CASH',amount:99,reference:'test',date:'2025-01-01',tds:{base:10000,paise:100}};
db.exec("update SalesInvoice set invoiceDate='2025-01-01'");
assert.throws(()=>svc.run({...req,tds:{base:10000,paise:99}},'admin'));
const due=()=>db.prepare('select outstandingAmount from SalesInvoice').get().outstandingAmount;
assert.equal(due(),100);
svc.run(req,'admin');assert.equal(due(),0);
const receipt=db.prepare("select * from BankMovement where reference='test'").get();
assert.equal(receipt.amountPaise,9900);
assert.equal(list()[0].tdsReceivable,1);
svc.run({action:'reverse',id:receipt.id,reason:'test'},'admin');assert.equal(due(),100);
console.log('PASS TDS credit, rollback, bank value, reversal');
svc.run({...req,amount:125,tds:undefined,order:'newest',preview:[{id:'i',paise:10000}],excess:{paise:2500,automatic:true},reference:'extra'},'admin');
assert.equal(db.prepare("select available from OpenRetailerExcess where customerId='retailer'").get().available,2500);
console.log('PASS automatic advance creation');

assert.equal(db.prepare("select count(*) n from InvoiceRepSnapshot").get().n,2);
db.close();

import {createHash} from 'node:crypto';
import type Database from 'better-sqlite3-multiple-ciphers';
import type {ResetOptions,ResetPreview,ResetResult} from '../../../shared/models/transaction-reset';

// FK children first. Only an entire isolated company may be reset; cross-branch links
// (including transfers and fulfillment allocation) must never be partially deleted.
const transactionTables = [
  'AdvanceUse','RetailerWithholding','RetailerExcess','CommissionApproval','InvoiceRepSnapshot',
  'SalesOrderInvoiceAllocation','SalesOrderInvoiceLink','SalesOrderFulfillmentMigrationIssue',
  'StockTransferDiscrepancyDecision','StockTransferReceiptLine','StockTransferLine','StockTransferEvent','StockTransfer',
  'BankMovement','SalesPayment','SalesReturnLine','SalesReturn','SalesOrderEvent','SalesOrderLine','SalesOrder',
  'SalesInvoiceLine','SalesInvoice','PurchaseInvoiceLine','PurchaseInvoice','CommercialNote',
  'CustomerLedgerEntry','SupplierLedgerEntry','InventoryAdjustmentLine','InventoryAdjustment',
  'InventoryOpeningBalance','InventoryTransaction','FinanceRevision',
] as const;
const masterTables = [
  'AppMigration','BankAccount','Branch','BranchProductSupplier','Brand','Customer','DistributorRuleVersion','DmsCustomRole','DmsFeaturePolicy',
  'DmsSecurityEvent','DmsUser','DmsUserBankAccount','DmsUserBranch','DmsUserCustomer','DmsUserEvent','DmsUserStockLocation',
  'DocumentSequence','DocumentTemplateHistory','DocumentTemplateSettings','ImportJob','ImportJobRow','ImportTemplate',
  'NumberSeriesConfig','PriceBook','Product','ProductBarcode','ProductCategory','ProductPrice','ProductUOM','Shop',
  'StockLocation','StorePriceBook','Supplier','TaxRate','UnitOfMeasure','sqlite_sequence',
] as const;
const deleteGuards=['order_invoice_allocation_no_delete','order_invoice_link_no_delete','transfer_discrepancy_decision_no_delete'];
const quoted=(name:string)=>'"'+name+'"';
const openingIds=`WITH RECURSIVE retained(id) AS (
  SELECT id FROM InventoryTransaction WHERE transactionType='OPENING'
  UNION SELECT i.id FROM InventoryTransaction i JOIN retained r ON i.reversalOfTransactionId=r.id WHERE i.transactionType='REVERSAL'
) SELECT id FROM retained`;
function where(table:string,options:ResetOptions){
  if(table==='FinanceRevision')return " WHERE kind <> 'CATEGORY'";
  if(options.mode==='KEEP_OPENING_STOCK'){
    if(table==='InventoryOpeningBalance')return ' WHERE 0';
    if(table==='InventoryTransaction')return ' WHERE id NOT IN ('+openingIds+')';
  }
  return '';
}
function validateOptions(o:ResetOptions){
  if(!o||!['FULL','KEEP_OPENING_STOCK'].includes(o.mode)||typeof o.resetInvoice!=='boolean'||typeof o.resetPurchase!=='boolean')
    throw Error('Invalid reset options.');
}
function validateSchema(db:Database.Database,shopId:string){
  const tables=(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {name:string}[]).map(r=>r.name);
  const known=new Set<string>([...masterTables,...transactionTables]);
  if(tables.some(t=>!known.has(t))||transactionTables.some(t=>!tables.includes(t)))throw Error('Database schema needs reset compatibility review.');
  const shops=db.prepare('SELECT id,name FROM Shop').all() as {id:string;name:string}[];
  if(shops.length!==1||shops[0].id!==shopId)throw Error('Reset requires an isolated single-company database.');
  if(db.pragma('foreign_keys',{simple:true})!==1||(db.pragma('foreign_key_check') as unknown[]).length)throw Error('Database integrity needs review before reset.');
  return {company:shops[0].name,tables};
}
function digest(db:Database.Database,tables:readonly string[],masterOnly=false){
  const hash=createHash('sha256');
  for(const name of tables.slice().sort()){
    let columns='*',suffix='';
    if(masterOnly){
      if(name==='sqlite_sequence'||name==='DmsSecurityEvent')continue;
      if(name==='Supplier'||name==='DocumentSequence'||name==='NumberSeriesConfig'){
        const excluded=name==='Supplier'?['openingBalance','openingBalanceType']:['nextNumber'];
        columns=(db.pragma('table_info('+quoted(name)+')') as {name:string}[]).map(r=>r.name).filter(c=>!excluded.includes(c)).map(quoted).join(',');
      }
      if(name==='FinanceRevision')suffix=" WHERE kind='CATEGORY'";
    }
    hash.update(name+'\n');
    for(const row of db.prepare('SELECT '+columns+' FROM '+quoted(name)+suffix+' ORDER BY rowid').iterate())hash.update(JSON.stringify(row)+'\n');
  }
  return hash.digest('hex');
}
export function resetPreview(db:Database.Database,shopId:string,options:ResetOptions):ResetPreview{
  validateOptions(options);
  const {company,tables}=validateSchema(db,shopId);
  const counts=transactionTables.map(name=>({name,count:(db.prepare('SELECT COUNT(*) count FROM '+quoted(name)+where(name,options)).get() as {count:number}).count}));
  return {company,counts,total:counts.reduce((sum,r)=>sum+r.count,0),fingerprint:digest(db,tables),options:{...options}};
}
export function executeTransactionReset(db:Database.Database,shopId:string,actor:string,options:ResetOptions,fingerprint:string,backup:{path:string;checksum:string},onVerification?:()=>void):ResetResult{
  return db.transaction(()=>{
    const preview=resetPreview(db,shopId,options);
    if(preview.fingerprint!==fingerprint)throw Error('Data changed since preview. Preview again.');
    const {tables}=validateSchema(db,shopId);
    const stable=tables.filter(t=>!transactionTables.includes(t as typeof transactionTables[number])||t==='FinanceRevision');
    const masterBefore=digest(db,stable,true);
    const retainedBefore=options.mode==='KEEP_OPENING_STOCK'?db.prepare('SELECT id,quantity FROM InventoryTransaction WHERE id IN ('+openingIds+') ORDER BY id').all():[];
    const guards=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name IN (SELECT value FROM json_each(?))").all(JSON.stringify(deleteGuards)) as {name:string;sql:string}[];
    if(guards.length!==deleteGuards.length)throw Error('Transaction history protection is not in the expected state.');
    // Transaction-local DDL is rolled back on failure, and original guards are restored before commit.
    for(const guard of guards)db.exec('DROP TRIGGER '+quoted(guard.name));
    db.pragma('defer_foreign_keys = ON');
    let deleted=0;
    for(const table of transactionTables)deleted+=db.prepare('DELETE FROM '+quoted(table)+where(table,options)).run().changes;
    for(const guard of guards)db.exec(guard.sql);
    db.prepare("UPDATE Supplier SET openingBalance=0,openingBalanceType='NONE' WHERE openingBalance<>0 OR openingBalanceType<>'NONE'").run();
    if(options.resetInvoice)db.prepare("UPDATE NumberSeriesConfig SET nextNumber=1 WHERE shopId=? AND documentType='SALES_INVOICE'").run(shopId);
    if(options.resetPurchase)db.prepare("UPDATE DocumentSequence SET nextNumber=1 WHERE documentType='PURCHASE'").run();
    onVerification?.();
    if(deleted!==preview.total||digest(db,stable,true)!==masterBefore||(db.pragma('foreign_key_check') as unknown[]).length)throw Error('Reset integrity validation failed.');
    if(resetPreview(db,shopId,options).total!==0)throw Error('Transaction data remains after reset.');
    const retainedAfter=db.prepare('SELECT id,quantity FROM InventoryTransaction ORDER BY id').all();
    if(JSON.stringify(retainedBefore)!==JSON.stringify(retainedAfter)||db.pragma('integrity_check',{simple:true})!=='ok')throw Error('Stock or database integrity check failed.');
    const completedAt=new Date().toISOString();
    db.prepare("INSERT INTO DmsSecurityEvent(shopId,actorUserId,action,entity,details,occurredAt) VALUES (?,?,'TRANSACTION_RESET','Company',?,?)")
      .run(shopId,actor,JSON.stringify({options,deleted,backupPath:backup.path,checksum:backup.checksum,counts:preview.counts}),completedAt);
    return {deleted,backupPath:backup.path,checksum:backup.checksum,completedAt};
  }).immediate();
}

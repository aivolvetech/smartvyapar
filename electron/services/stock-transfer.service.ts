
import {randomUUID} from 'crypto';
import {parseQuickSalesCsv} from './import/quick-sales-csv';
import {getDatabaseConnection} from '../database/database-connection';
import {InventoryTransactionRepository} from '../database/repositories/inventory-transaction.repository';
import {inventoryReadLocationIds,inventoryReadBranchIds,type InventoryBranchScope} from '../database/repositories/inventory-branch-scope';
import {StockTransferRepository} from '../database/repositories/stock-transfer.repository';
import type {TransferInput,TransferActor,TransferDetail,TransferProduct,TransferCsvResult} from '../../shared/models/stock-transfer';

type Location={id:string;branchId:string};
type ProductRow={id:string;productCode:string;name:string;uom:string;decimalAllowed:number;decimalPlaces:number;cachedPurchasePrice:number|null};
const qty=(value:number,places:number)=>{
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>1e9||value!==Number(value.toFixed(places)))throw new Error('Invalid transfer quantity or UOM precision.');
 return value;
};
const round=(value:number,places:number)=>Number(value.toFixed(places));
/** Backend-only: scope and actor must originate from authenticated authorization, never renderer input. */
export class StockTransferService {
 private readonly repo:StockTransferRepository;
 private readonly locations:readonly string[];
 private readonly branches:readonly string[];
 constructor(private readonly shopId:string,scope:InventoryBranchScope,private readonly actor:TransferActor){
  this.branches=inventoryReadBranchIds(shopId,scope);
  this.locations=inventoryReadLocationIds(shopId,scope);
  if(!actor.id||!actor.name)throw new Error('Authenticated actor required.');
  this.repo=new StockTransferRepository(shopId,this.locations);
 }
 private location(id:string):Location{
  if(!this.locations.includes(id))throw new Error('Stock location is not authorized.');
  const row=getDatabaseConnection().prepare(`SELECT l.id,l.branchId FROM StockLocation l JOIN Branch b ON b.id=l.branchId AND b.shopId=l.shopId
   WHERE l.id=? AND l.shopId=? AND l.isActive=1 AND b.isActive=1 AND l.allowStockAdjustment=1
   AND l.locationType IN ('GODOWN','WAREHOUSE','RETAIL_OUTLET','STORE','SHOWROOM','OTHER')`).get(id,this.shopId) as Location|undefined;
  if(!row||!this.branches.includes(row.branchId))throw new Error('Stock location is inactive or unavailable for transfer.');
  return row;
 }
 private validatePair(src:Location,dst:Location){
  if(src.branchId===dst.branchId)return;
  const db=getDatabaseConnection();
  const read=(id:string)=>db.prepare("SELECT upper(trim(COALESCE(json_extract(profile,'$.gstNumber'),''))) gst,trim(COALESCE(json_extract(profile,'$.stateCode'),'')) state FROM Branch WHERE id=? AND shopId=?").get(id,this.shopId) as {gst:string;state:string}|undefined;
  const a=read(src.branchId),b=read(dst.branchId);
  if(!a||!b||!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(a.gst)||a.gst!==b.gst||a.state!==a.gst.slice(0,2)||b.state!==a.state)throw new Error('Cross-branch transfer requires matching explicit GSTIN and state codes. Separate tax/document workflow required otherwise.');
 }
 private ledger(location:Location){return new InventoryTransactionRepository({branchIds:[location.branchId],writeBranchId:location.branchId,locationIds:[location.id],writeLocationId:location.id});}
 private product(id:string):ProductRow{
  const row=getDatabaseConnection().prepare(`SELECT p.id,p.productCode,p.name,p.cachedPurchasePrice,u.shortName uom,u.decimalAllowed,u.decimalPlaces
   FROM Product p JOIN UnitOfMeasure u ON u.id=p.primaryUnitId WHERE p.id=? AND p.isActive=1 AND p.trackInventory=1 AND p.productType='GOODS' AND u.isActive=1`).get(id) as ProductRow|undefined;
  if(!row)throw new Error('Select an active inventory product.');
  return row;
 }
 private reason(value:string){if(typeof value!=='string'||!value.trim()||value.trim().length>500)throw new Error('Enter a reason of up to 500 characters.');return value.trim();}
 get(id:string){return this.repo.get(id);}
 list(page:number,search='',status=''){if(!Number.isSafeInteger(page)||page<1||page>100000)throw new Error('Invalid page.');if(typeof search!=='string'||search.length>200||!['','DRAFT','CONFIRMED','DISPATCHED','PARTIALLY_RECEIVED','COMPLETED','CANCELLED','REVERSED'].includes(status))throw new Error('Invalid filter.');return this.repo.list(page,search.trim(),status);}
 listLocations(){return getDatabaseConnection().prepare(`SELECT l.id,l.branchId,b.name branchName,l.name,l.code FROM StockLocation l JOIN Branch b ON b.id=l.branchId AND b.shopId=l.shopId WHERE l.shopId=? AND l.id IN (SELECT value FROM json_each(?)) AND l.isActive=1 AND b.isActive=1 AND l.allowStockAdjustment=1 AND l.locationType IN ('GODOWN','WAREHOUSE','RETAIL_OUTLET','STORE','SHOWROOM','OTHER') ORDER BY l.name`).all(this.shopId,JSON.stringify(this.locations)) as import('../../shared/models/stock-transfer').TransferLocation[];}
 searchProducts(sourceId:string,search:string){const src=this.location(sourceId);if(typeof search!=='string'||search.length>200)throw new Error('Invalid search.');return getDatabaseConnection().prepare(`SELECT p.id,p.productCode,p.name,u.shortName uom,CASE WHEN u.decimalAllowed=1 THEN u.decimalPlaces ELSE 0 END decimalPlaces,COALESCE((SELECT SUM(t.quantity) FROM InventoryTransaction t WHERE t.shopId=? AND t.branchId=? AND t.stockLocationId=? AND t.productId=p.id),0) available FROM Product p JOIN UnitOfMeasure u ON u.id=p.primaryUnitId WHERE p.isActive=1 AND p.trackInventory=1 AND p.productType='GOODS' AND u.isActive=1 AND (instr(lower(p.productCode),lower(?))>0 OR instr(lower(p.name),lower(?))>0) ORDER BY p.productCode LIMIT 50`).all(this.shopId,src.branchId,src.id,search.trim(),search.trim()) as import('../../shared/models/stock-transfer').TransferProduct[];}
 private productStock(src:Location,id:string):TransferProduct{
  const p=this.product(id),decimalPlaces=p.decimalAllowed?p.decimalPlaces:0;
  if(!Number.isInteger(decimalPlaces)||decimalPlaces<0||decimalPlaces>6)throw new Error('Unsupported UOM precision.');
  return {id:p.id,productCode:p.productCode,name:p.name,uom:p.uom,decimalPlaces,available:this.ledger(src).currentStock(this.shopId,id,src.id)};
 }
 stock(sourceId:string,ids:string[]):TransferProduct[]{
  const src=this.location(sourceId);
  if(!Array.isArray(ids)||ids.length>500||ids.some(id=>typeof id!=='string'))throw new Error('Invalid product selection.');
  return [...new Set(ids)].map(id=>this.productStock(src,id));
 }
 csv(sourceId:string,csv:string):TransferCsvResult{
  const src=this.location(sourceId),db=getDatabaseConnection(),seen=new Set<string>();
  return {rows:parseQuickSalesCsv(csv).map(row=>{
   const parsed={rowNumber:row.rowNumber,productCode:row.productCode,quantity:row.quantity};
   if(row.error)return {...parsed,error:row.error};
   try{
    const matches=db.prepare('SELECT id FROM Product WHERE normalizedProductCode=? LIMIT 2').all(row.productCode.trim().toLowerCase().replace(/\s+/g,' ')) as {id:string}[];
    if(matches.length!==1)throw new Error('Product code not found or ambiguous.');
    const product=this.productStock(src,matches[0].id);
    qty(Number(row.quantity),product.decimalPlaces);
    if(seen.has(product.id))throw new Error('Duplicate product in CSV; combine quantities and retry.');
    seen.add(product.id);
    return {...parsed,product};
   }catch(error){return {...parsed,error:error instanceof Error?error.message:'Invalid product.'};}
  })};
 }
 private insertLines(id:string,input:TransferInput){
  const db=getDatabaseConnection(),seen=new Set<string>();
  if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>500)throw new Error('Select 1–500 product lines.');
  for(const line of input.lines){
   const p=this.product(line.productId),places=p.decimalAllowed?p.decimalPlaces:0;
   if(!Number.isInteger(places)||places<0||places>6)throw new Error('Unsupported UOM precision.');
   if(seen.has(p.id))throw new Error('Merge duplicate product quantities before saving.');
   seen.add(p.id);
   db.prepare('INSERT INTO StockTransferLine(id,transferId,productId,productCode,productName,uom,decimalPlaces,quantity) VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(),id,p.id,p.productCode,p.name,p.uom,places,qty(line.quantity,places));
  }
 }
 edit(id:string,version:number,input:TransferInput):TransferDetail{
  const db=getDatabaseConnection();
  return db.transaction(()=>{
   const old=this.checked(id,version,['DRAFT']),src=this.location(input.sourceLocationId),dst=this.location(input.destinationLocationId);
   if(src.id===dst.id)throw new Error('Source and destination must differ.');
   this.validatePair(src,dst);
   const reason=this.reason(input.reason);
   this.repo.transition(id,version,'DRAFT');
   db.prepare('UPDATE StockTransfer SET sourceLocationId=?,destinationLocationId=?,reason=? WHERE id=? AND shopId=?').run(src.id,dst.id,reason,id,this.shopId);
   db.prepare('DELETE FROM StockTransferLine WHERE transferId=?').run(id);
   this.insertLines(id,input);
   this.repo.event(id,'EDIT',this.actor,JSON.stringify({previousSource:old.sourceLocationId,previousDestination:old.destinationLocationId,previousReason:old.reason,previousLines:old.lines.map(l=>({productId:l.productId,productCode:l.productCode,quantity:l.quantity,uom:l.uom}))}));
   return this.get(id);
  }).immediate();
 }
 create(input:TransferInput):TransferDetail{
  const db=getDatabaseConnection();
  return db.transaction(()=>{
   const src=this.location(input.sourceLocationId),dst=this.location(input.destinationLocationId);
   if(src.id===dst.id)throw new Error('Source and destination must differ.');
   this.validatePair(src,dst);
   if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>500)throw new Error('Select 1–500 product lines.');
   const reason=this.reason(input.reason),id=randomUUID(),now=new Date().toISOString();
   const number='ST-'+id.toUpperCase();
   db.prepare('INSERT INTO StockTransfer(id,shopId,sourceLocationId,destinationLocationId,transferNumber,status,reason,createdAt) VALUES (?,?,?,?,?,?,?,?)').run(id,this.shopId,src.id,dst.id,number,'DRAFT',reason,now);
   this.insertLines(id,input);
   this.repo.event(id,'CREATE',this.actor,reason);
   return this.get(id);
  }).immediate();
 }
 private checked(id:string,version:number,statuses:string[]){
  const t=this.get(id);
  if(t.version!==version||!statuses.includes(t.status))throw new Error('Transfer status or version changed. Refresh before retrying.');
  return t;
 }
 private validateStock(t:TransferDetail,src:Location){
  const ledger=this.ledger(src);
  for(const line of t.lines){
   const p=this.product(line.productId);
   if(p.uom!==line.uom|| (p.decimalAllowed?p.decimalPlaces:0)!==line.decimalPlaces)throw new Error('Product UOM changed; recreate the transfer.');
   if(round(ledger.currentStock(this.shopId,line.productId,src.id),6)<line.quantity)throw new Error('Insufficient stock: '+line.productCode);
  }
 }
 confirm(id:string,version:number){
  return getDatabaseConnection().transaction(()=>{
   const t=this.checked(id,version,['DRAFT']);
   const src=this.location(t.sourceLocationId);this.validatePair(src,this.location(t.destinationLocationId));this.validateStock(t,src);
   this.repo.transition(id,version,'CONFIRMED');this.repo.event(id,'CONFIRM',this.actor);
   return this.get(id);
  }).immediate();
 }
 dispatch(id:string,version:number){
  const db=getDatabaseConnection();
  return db.transaction(()=>{
   const t=this.checked(id,version,['CONFIRMED']),src=this.location(t.sourceLocationId);
   this.validatePair(src,this.location(t.destinationLocationId));this.validateStock(t,src);
   const ledger=this.ledger(src);
   for(const line of t.lines){
    const cost=ledger.averageCost(this.shopId,line.productId)??this.product(line.productId).cachedPurchasePrice;
    if(cost===null||!Number.isFinite(cost)||cost<0)throw new Error('Transfer cost unavailable: '+line.productCode);
    const tx=ledger.create({shopId:this.shopId,productId:line.productId,stockLocationId:src.id,requiredCapability:'allowStockAdjustment',transactionType:'TRANSFER_OUT',quantity:-line.quantity,unitCost:cost,referenceType:'STOCK_TRANSFER',referenceId:id,referenceNumber:t.transferNumber,reasonCode:'TRANSFER_DISPATCH'});
    db.prepare('UPDATE StockTransferLine SET unitCost=?,dispatchTransactionId=? WHERE id=?').run(cost,tx.id,line.id);
   }
   this.repo.transition(id,version,'DISPATCHED');this.repo.event(id,'DISPATCH',this.actor);
   return this.get(id);
  }).immediate();
 }
 receive(id:string,version:number,items:{lineId:string;quantity:number}[]){
  const db=getDatabaseConnection();
  return db.transaction(()=>{
   const t=this.checked(id,version,['DISPATCHED','PARTIALLY_RECEIVED']);
   const dst=this.location(t.destinationLocationId),ledger=this.ledger(dst);
   if(!Array.isArray(items)||!items.length||items.length>t.lines.length)throw new Error('Select receipt quantities.');
   const eventId=this.repo.event(id,'RECEIVE',this.actor),seen=new Set<string>();
   for(const item of items){
    const line=t.lines.find(l=>l.id===item.lineId);
    if(!line||seen.has(item.lineId)||!line.dispatchTransactionId||line.unitCost===null)throw new Error('Invalid receipt line.');
    seen.add(item.lineId);
    const quantity=qty(item.quantity,line.decimalPlaces);
    if(quantity>round(line.quantity-line.received-line.settled-t.discrepancies.filter(d=>d.lineId===line.id&&d.status==='PENDING').reduce((n,d)=>n+d.quantity,0),line.decimalPlaces))throw new Error('Receipt exceeds in-transit quantity.');
    const tx=ledger.create({shopId:this.shopId,productId:line.productId,stockLocationId:dst.id,requiredCapability:'allowStockAdjustment',transactionType:'TRANSFER_IN',quantity,unitCost:line.unitCost,referenceType:'STOCK_TRANSFER',referenceId:id,referenceNumber:t.transferNumber,reasonCode:'TRANSFER_RECEIPT'});
    db.prepare('INSERT INTO StockTransferReceiptLine(eventId,lineId,quantity,inventoryTransactionId) VALUES (?,?,?,?)').run(eventId,line.id,quantity,tx.id);
   }
   const remaining=this.get(id).lines.some(l=>round(l.quantity-l.received-l.settled,l.decimalPlaces)>0);
   this.repo.transition(id,version,remaining?'PARTIALLY_RECEIVED':'COMPLETED');
   return this.get(id);
  }).immediate();
 }
 report(page:number,search:string,mode:string){
  if(!Number.isSafeInteger(page)||page<1||page>100000||typeof search!=='string'||search.length>200||!['TRANSIT','HISTORY','DISCREPANCY','REVERSAL'].includes(mode))throw new Error('Invalid report filter.');
  return this.repo.report(page,search.trim(),mode);
 }
 discrepancy(id:string,version:number,lineId:string,quantity:number,kind:string,reason:string){
  return getDatabaseConnection().transaction(()=>{
   const t=this.checked(id,version,['DISPATCHED','PARTIALLY_RECEIVED']),line=t.lines.find(l=>l.id===lineId);
   if(!line||!['SHORTAGE','DAMAGE'].includes(kind))throw new Error('Invalid discrepancy.');
   const amount=qty(quantity,line.decimalPlaces);
   if(amount>round(line.quantity-line.received-line.settled-t.discrepancies.filter(d=>d.lineId===line.id&&d.status==='PENDING').reduce((n,d)=>n+d.quantity,0),line.decimalPlaces))throw new Error('Discrepancy exceeds in-transit quantity.');
   const message=this.reason(reason);
   this.repo.transition(id,version,t.status);
   this.repo.event(id,'DISCREPANCY',this.actor,JSON.stringify({lineId,productCode:line.productCode,quantity:amount,uom:line.uom,kind,reason:message}));
   return this.get(id);
  }).immediate();
 }
 damageLocations(id:string){
  const t=this.get(id),dst=this.location(t.destinationLocationId);
  return getDatabaseConnection().prepare("SELECT l.id,l.branchId,b.name branchName,l.name,l.code FROM StockLocation l JOIN Branch b ON b.id=l.branchId AND b.shopId=l.shopId WHERE l.shopId=? AND l.branchId=? AND l.id IN (SELECT value FROM json_each(?)) AND l.isActive=1 AND b.isActive=1 AND l.allowStockAdjustment=1 AND l.allowSales=0 AND l.locationType IN ('DAMAGED','DAMAGED_LOCATION','QUARANTINE_LOCATION') ORDER BY l.name").all(this.shopId,dst.branchId,JSON.stringify(this.locations)) as import('../../shared/models/stock-transfer').TransferLocation[];
 }
 settle(id:string,version:number,eventId:string,decision:string,reason:string,damageLocationId?:string){
  const db=getDatabaseConnection();
  return db.transaction(()=>{
   const t=this.checked(id,version,['DISPATCHED','PARTIALLY_RECEIVED']),issue=t.discrepancies.find(d=>d.id===eventId);
   if(!issue||issue.status!=='PENDING'||!['APPROVE','REJECT'].includes(decision))throw new Error('Invalid or already decided discrepancy.');
   const line=t.lines.find(l=>l.id===issue.lineId);
   if(!line||line.unitCost===null||!line.dispatchTransactionId)throw new Error('Missing dispatch history.');
   const message=this.reason(reason);
   let damageId:string|null=null,txId:string|null=null;
   if(decision==='APPROVE'){
    const amount=qty(issue.quantity,line.decimalPlaces);
    if(amount>round(line.quantity-line.received-line.settled,line.decimalPlaces))throw new Error('Discrepancy exceeds remaining transit.');
    if(issue.kind==='DAMAGE'){
     const location=this.damageLocations(id).find(l=>l.id===damageLocationId);
     if(!location)throw new Error('Select an authorized non-sellable damage location in the destination branch.');
     damageId=location.id;
     txId=this.ledger(location).create({shopId:this.shopId,productId:line.productId,stockLocationId:location.id,requiredCapability:'allowStockAdjustment',transactionType:'TRANSFER_IN',quantity:amount,unitCost:line.unitCost,referenceType:'STOCK_TRANSFER',referenceId:id,referenceNumber:t.transferNumber,reasonCode:'TRANSFER_DAMAGE_RECEIPT',notes:message}).id;
    }else if(issue.kind!=='SHORTAGE')throw new Error('Invalid discrepancy kind.');
   }
   const decisionId=this.repo.event(id,'DISCREPANCY_DECISION',this.actor,message);
   db.prepare('INSERT INTO StockTransferDiscrepancyDecision(reportEventId,decisionEventId,decision,damageLocationId,inventoryTransactionId) VALUES (?,?,?,?,?)').run(eventId,decisionId,decision==='APPROVE'?'APPROVED':'REJECTED',damageId,txId);
   const current=this.get(id),remaining=current.lines.some(l=>round(l.quantity-l.received-l.settled,l.decimalPlaces)>0);
   this.repo.transition(id,version,remaining?'PARTIALLY_RECEIVED':'COMPLETED');
   return this.get(id);
  }).immediate();
 }
 reverse(id:string,version:number,reason:string){
  const db=getDatabaseConnection();
  return db.transaction(()=>{
   const t=this.checked(id,version,['DISPATCHED','PARTIALLY_RECEIVED','COMPLETED']),message=this.reason(reason);
   const src=this.location(t.sourceLocationId),dst=this.location(t.destinationLocationId);
   this.validatePair(src,dst);
   if(t.discrepancies.some(d=>d.status!=='REJECTED'))throw new Error('Reported or approved discrepancy prevents full reversal. Use a separate corrective transfer after physical reconciliation.');
   const sourceLedger=this.ledger(src),destLedger=this.ledger(dst);
   for(const line of t.lines){
    if(!line.dispatchTransactionId||line.unitCost===null)throw new Error('Missing dispatch history.');
    if(round(destLedger.currentStock(this.shopId,line.productId,dst.id),6)<round(line.received,line.decimalPlaces))throw new Error('Insufficient destination stock for reversal: '+line.productCode);
    const receipts=db.prepare('SELECT r.inventoryTransactionId id,r.quantity FROM StockTransferReceiptLine r JOIN StockTransferEvent e ON e.id=r.eventId WHERE r.lineId=? AND e.transferId=?').all(line.id,id) as {id:string;quantity:number}[];
    if(round(receipts.reduce((n,r)=>n+r.quantity,0),line.decimalPlaces)!==round(line.received,line.decimalPlaces))throw new Error('Receipt history mismatch.');
    for(const r of receipts)destLedger.create({shopId:this.shopId,productId:line.productId,stockLocationId:dst.id,requiredCapability:'allowStockAdjustment',transactionType:'REVERSAL',quantity:-r.quantity,unitCost:line.unitCost,referenceType:'STOCK_TRANSFER',referenceId:id,referenceNumber:t.transferNumber,sourceTransactionId:r.id,reversalOfTransactionId:r.id,reasonCode:'TRANSFER_REVERSAL',notes:message});
    sourceLedger.create({shopId:this.shopId,productId:line.productId,stockLocationId:src.id,requiredCapability:'allowStockAdjustment',transactionType:'REVERSAL',quantity:line.quantity,unitCost:line.unitCost,referenceType:'STOCK_TRANSFER',referenceId:id,referenceNumber:t.transferNumber,sourceTransactionId:line.dispatchTransactionId,reversalOfTransactionId:line.dispatchTransactionId,reasonCode:'TRANSFER_REVERSAL',notes:message});
   }
   this.repo.transition(id,version,'REVERSED');this.repo.event(id,'REVERSE',this.actor,message);
   return this.get(id);
  }).immediate();
 }
 cancel(id:string,version:number,reason:string){
  return getDatabaseConnection().transaction(()=>{
   this.checked(id,version,['DRAFT','CONFIRMED']);
   this.repo.transition(id,version,'CANCELLED');this.repo.event(id,'CANCEL',this.actor,this.reason(reason));
   return this.get(id);
  }).immediate();
 }
}

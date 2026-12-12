
import {getDatabaseConnection} from '../database-connection';
import type {TransferDetail,TransferLine,TransferStatus,TransferActor} from '../../../shared/models/stock-transfer';
import {randomUUID} from 'crypto';
export class StockTransferRepository {
 constructor(private readonly shopId:string,private readonly locations:readonly string[]){}
 list(page:number,search:string,status:string){
  const db=getDatabaseConnection(),scope=JSON.stringify(this.locations),where=`t.shopId=? AND t.sourceLocationId IN (SELECT value FROM json_each(?)) AND t.destinationLocationId IN (SELECT value FROM json_each(?)) AND (?='' OR t.status=?) AND (?='' OR instr(lower(t.transferNumber),lower(?))>0 OR instr(lower(s.name),lower(?))>0 OR instr(lower(d.name),lower(?))>0)`;
  const from=`FROM StockTransfer t JOIN StockLocation s ON s.id=t.sourceLocationId JOIN StockLocation d ON d.id=t.destinationLocationId WHERE ${where}`;
  const args=[this.shopId,scope,scope,status,status,search,search,search,search];
  const total=(db.prepare(`SELECT COUNT(*) n ${from}`).get(...args) as {n:number}).n;
  const items=db.prepare(`SELECT t.id,t.transferNumber,s.name sourceName,d.name destinationName,(SELECT name FROM Branch WHERE id=s.branchId) sourceBranch,(SELECT name FROM Branch WHERE id=d.branchId) destinationBranch,t.status,t.createdAt,t.version,(SELECT COUNT(*) FROM StockTransferLine l WHERE l.transferId=t.id) lineCount ${from} ORDER BY t.createdAt DESC,t.id DESC LIMIT 25 OFFSET ?`).all(...args,(page-1)*25) as import('../../../shared/models/stock-transfer').TransferListRow[];
  return {items,total,page};
 }
 report(page:number,search:string,mode:string):import('../../../shared/models/stock-transfer').TransferReport{
  const db=getDatabaseConnection(),scope=JSON.stringify(this.locations);
  const where="t.shopId=? AND t.sourceLocationId IN (SELECT value FROM json_each(?)) AND t.destinationLocationId IN (SELECT value FROM json_each(?)) AND (?='' OR instr(lower(l.productCode),lower(?))>0 OR instr(lower(t.transferNumber),lower(?))>0 OR instr(lower(sb.name),lower(?))>0 OR instr(lower(db.name),lower(?))>0 OR instr(lower(s.name),lower(?))>0 OR instr(lower(d.name),lower(?))>0)";
  let from="FROM StockTransferLine l JOIN StockTransfer t ON t.id=l.transferId JOIN StockLocation s ON s.id=t.sourceLocationId JOIN StockLocation d ON d.id=t.destinationLocationId JOIN Branch sb ON sb.id=s.branchId JOIN Branch db ON db.id=d.branchId WHERE "+where+(mode==='TRANSIT'?" AND t.status IN ('DISPATCHED','PARTIALLY_RECEIVED') ":mode==='REVERSAL'?" AND t.status='REVERSED'":mode==='DISCREPANCY'?" AND EXISTS(SELECT 1 FROM StockTransferEvent e WHERE e.transferId=t.id AND e.action='DISCREPANCY' AND json_extract(e.reason,'$.lineId')=l.id)":"");
  const args=[this.shopId,scope,scope,search,search,search,search,search,search,search];
  const received="COALESCE((SELECT SUM(r.quantity) FROM StockTransferReceiptLine r WHERE r.lineId=l.id),0)";
  const settled="COALESCE((SELECT SUM(CAST(json_extract(e.reason,'$.quantity') AS REAL)) FROM StockTransferEvent e JOIN StockTransferDiscrepancyDecision dd ON dd.reportEventId=e.id AND dd.decision='APPROVED' WHERE e.transferId=t.id AND e.action='DISCREPANCY' AND json_extract(e.reason,'$.lineId')=l.id),0)";
  if(mode==='TRANSIT')from+=" AND ROUND(l.quantity-"+received+"-"+settled+",l.decimalPlaces)>0";
  const total=(db.prepare("SELECT COUNT(*) n "+from).get(...args) as {n:number}).n;
  const items=db.prepare("SELECT t.id,t.transferNumber,t.status,sb.name sourceBranch,db.name destinationBranch,s.name sourceName,d.name destinationName,l.productCode,l.uom,l.quantity,"+received+" received,"+settled+" settled,CASE WHEN t.status IN ('DISPATCHED','PARTIALLY_RECEIVED') THEN ROUND(l.quantity-"+received+"-"+settled+",l.decimalPlaces) ELSE 0 END inTransit,(SELECT COUNT(*) FROM StockTransferEvent e WHERE e.transferId=t.id AND e.action='DISCREPANCY' AND json_extract(e.reason,'$.lineId')=l.id) discrepancyCount "+from+" ORDER BY t.createdAt DESC,t.id,l.id LIMIT 25 OFFSET ?").all(...args,(page-1)*25) as import('../../../shared/models/stock-transfer').TransferReport['items'];
  return {total,page,items};
 }
 get(id:string):TransferDetail{
  const db=getDatabaseConnection();
  const row=db.prepare(`SELECT id,transferNumber,sourceLocationId,destinationLocationId,status,reason,createdAt,version FROM StockTransfer
    WHERE id=? AND shopId=? AND sourceLocationId IN (SELECT value FROM json_each(?)) AND destinationLocationId IN (SELECT value FROM json_each(?))`)
   .get(id,this.shopId,JSON.stringify(this.locations),JSON.stringify(this.locations)) as Omit<TransferDetail,'lines'|'events'|'discrepancies'>|undefined;
  if(!row)throw new Error('Transfer unavailable in authorized locations.');
  const lines=db.prepare(`SELECT l.id,l.productId,l.productCode,l.productName,l.uom,l.decimalPlaces,l.quantity,l.unitCost,l.dispatchTransactionId,
    COALESCE((SELECT SUM(r.quantity) FROM StockTransferReceiptLine r WHERE r.lineId=l.id),0) received FROM StockTransferLine l WHERE l.transferId=? ORDER BY l.productCode`).all(id) as TransferLine[];
  const events=db.prepare('SELECT id,action,actorName,occurredAt,reason FROM StockTransferEvent WHERE transferId=? ORDER BY occurredAt,rowid').all(id) as import('../../../shared/models/stock-transfer').TransferEvent[];
  const discrepancies=db.prepare(`SELECT e.id,json_extract(e.reason,'$.lineId') lineId,json_extract(e.reason,'$.kind') kind,CAST(json_extract(e.reason,'$.quantity') AS REAL) quantity,json_extract(e.reason,'$.reason') reason,COALESCE(d.decision,'PENDING') status,de.reason decisionReason,d.damageLocationId FROM StockTransferEvent e LEFT JOIN StockTransferDiscrepancyDecision d ON d.reportEventId=e.id LEFT JOIN StockTransferEvent de ON de.id=d.decisionEventId WHERE e.transferId=? AND e.action='DISCREPANCY' ORDER BY e.occurredAt,e.id`).all(id) as import('../../../shared/models/stock-transfer').TransferDiscrepancy[];
  return {...row,lines:lines.map(l=>({...l,pending:Number(discrepancies.filter(d=>d.lineId===l.id&&d.status==='PENDING').reduce((n,d)=>n+d.quantity,0).toFixed(l.decimalPlaces)),settled:Number(discrepancies.filter(d=>d.lineId===l.id&&d.status==='APPROVED').reduce((n,d)=>n+d.quantity,0).toFixed(l.decimalPlaces))})),events,discrepancies};
 }
 event(id:string,action:string,actor:TransferActor,reason:string|null=null){
  const eventId=randomUUID();
  getDatabaseConnection().prepare('INSERT INTO StockTransferEvent(id,transferId,action,actorId,actorName,occurredAt,reason) VALUES (?,?,?,?,?,?,?)').run(eventId,id,action,actor.id,actor.name,new Date().toISOString(),reason);
  return eventId;
 }
 transition(id:string,version:number,status:TransferStatus){
  const result=getDatabaseConnection().prepare('UPDATE StockTransfer SET status=?,version=version+1 WHERE id=? AND shopId=? AND version=?').run(status,id,this.shopId,version);
  if(result.changes!==1)throw new Error('Transfer changed. Refresh before retrying.');
 }
}

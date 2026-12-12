
import {getDatabaseConnection} from '../database-connection';
import type {TransferDetail,TransferLine,TransferStatus,TransferActor} from '../../../shared/models/stock-transfer';
import {randomUUID} from 'crypto';
export class StockTransferRepository {
 constructor(private readonly shopId:string,private readonly locations:readonly string[]){}
 get(id:string):TransferDetail{
  const db=getDatabaseConnection();
  const row=db.prepare(`SELECT id,transferNumber,sourceLocationId,destinationLocationId,status,reason,createdAt,version FROM StockTransfer
    WHERE id=? AND shopId=? AND sourceLocationId IN (SELECT value FROM json_each(?)) AND destinationLocationId IN (SELECT value FROM json_each(?))`)
   .get(id,this.shopId,JSON.stringify(this.locations),JSON.stringify(this.locations)) as Omit<TransferDetail,'lines'>|undefined;
  if(!row)throw new Error('Transfer unavailable in authorized locations.');
  const lines=db.prepare(`SELECT l.id,l.productId,l.productCode,l.productName,l.uom,l.decimalPlaces,l.quantity,l.unitCost,l.dispatchTransactionId,
    COALESCE((SELECT SUM(r.quantity) FROM StockTransferReceiptLine r WHERE r.lineId=l.id),0) received FROM StockTransferLine l WHERE l.transferId=? ORDER BY l.productCode`).all(id) as TransferLine[];
  return {...row,lines};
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

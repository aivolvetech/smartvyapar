import type Database from 'better-sqlite3-multiple-ciphers';
import { getDatabaseConnection } from '../database-connection';
import type { OpeningRow,DateRequest } from '../../../shared/models/opening-dates';

export function openingDates(shop:string,branch:string,location:string,actor:string,input:DateRequest):OpeningRow[]{
  return openingDatesForDatabase(getDatabaseConnection(),shop,branch,location,actor,input);
}

export function openingDatesForDatabase(db:Database.Database,shop:string,branch:string,location:string,actor:string,input:DateRequest):OpeningRow[]{
  const now=new Date();
  const today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const list=db.prepare(`SELECT t.id,p.productCode code,p.name,w.name warehouse,t.quantity,t.occurredAt
    FROM InventoryTransaction t JOIN Product p ON p.id=t.productId JOIN StockLocation w ON w.id=t.stockLocationId
    WHERE t.shopId=? AND t.branchId=? AND t.stockLocationId=? AND w.branchId=t.branchId AND w.shopId=t.shopId
    AND t.transactionType='OPENING' AND t.reversalOfTransactionId IS NULL
    AND NOT EXISTS(SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId=t.id)
    ORDER BY t.occurredAt DESC,p.productCode,t.id`);
  const rows=()=>list.all(shop,branch,location) as OpeningRow[];
  if(input.action==='list')return rows();
  if(input.action!=='correct'||!Array.isArray(input.entries)||!input.entries.length||input.entries.length>500||
    typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>300||
    typeof input.day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(input.day)||input.day>today||
    !Number.isFinite(Date.parse(input.day))||new Date(input.day).toISOString().slice(0,10)!==input.day)
    throw Error('Choose 1–500 entries, a valid date through today and a reason.');
  return db.transaction(()=>{
    const available=new Map(rows().map(r=>[r.id,r]));
    const update=db.prepare('UPDATE InventoryTransaction SET occurredAt=? WHERE id=? AND shopId=? AND branchId=? AND stockLocationId=? AND occurredAt=?');
    const source=db.prepare('UPDATE InventoryOpeningBalance SET recordedAt=? WHERE shopId=? AND migratedTransactionId=?');
    const audit=db.prepare(`INSERT INTO DmsSecurityEvent(shopId,actorUserId,action,entity,details,occurredAt)
      VALUES (?,?,'OPENING_DATE_CORRECTED',?,?,?)`);
    for(const entry of input.entries){
      const row=available.get(entry.id);
      if(!row||row.occurredAt!==entry.occurredAt)throw Error('Opening changed or unavailable. Refresh and retry.');
      available.delete(row.id);
      const next=input.day+row.occurredAt.slice(10);
      if(update.run(next,row.id,shop,branch,location,row.occurredAt).changes!==1)throw Error('Opening changed.');
      source.run(next,shop,row.id);
      audit.run(shop,actor,row.id,JSON.stringify({branch,location,previous:row.occurredAt,next,reason:input.reason.trim()}),now.toISOString());
    }
    return rows();
  }).immediate();
}

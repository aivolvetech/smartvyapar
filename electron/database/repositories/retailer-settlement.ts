import {getDatabaseConnection} from '../database-connection';

// Called inside the same transaction as posting. Advances have already credited the party ledger.
export function useAdvance(shop:string,branch:string,invoiceId:string,manual?:{actor:string;expected:number;customerId:string}){
  const db=getDatabaseConnection();
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='RetailerExcess'").get())return 0;
  const invoice=db.prepare("SELECT customerId,invoiceDate,outstandingAmount FROM SalesInvoice WHERE id=? AND shopId=? AND branchId=? AND status='POSTED'")
    .get(invoiceId,shop,branch) as {customerId:string;invoiceDate:string;outstandingAmount:number}|undefined;
  if(!invoice||invoice.outstandingAmount<=0||manual&&invoice.customerId!==manual.customerId)return 0;
  const credits=db.prepare(`SELECT movementId,available FROM OpenRetailerExcess e WHERE shopId=? AND branchId=? AND customerId=?
    AND (automatic=1 OR ?=1) AND available>0 AND transactionDate<=?
    AND NOT EXISTS(SELECT 1 FROM AdvanceUse u WHERE u.invoiceId=? AND u.movementId=e.movementId)
    ORDER BY transactionDate,movementId`).all(shop,branch,invoice.customerId,manual?1:0,
      manual?new Date().toISOString().slice(0,10):invoice.invoiceDate.slice(0,10),invoiceId) as {movementId:string;available:number}[];
  const due=Math.round(invoice.outstandingAmount*100);
  let used=0;
  for(const c of credits){
    const part=Math.min(due-used,c.available);
    if(part<=0)break;
    db.prepare('INSERT INTO AdvanceUse(movementId,invoiceId,amountPaise,actor) VALUES(?,?,?,?)').run(c.movementId,invoiceId,part,manual?.actor??'Auto');
    used+=part;
  }
  if(manual&&used!==manual.expected)throw Error('Available advance changed. Refresh first.');
  if(used) changeDue(invoiceId,shop,branch,used);
  return used;
}
export function changeDue(id:string,shop:string,branch:string,credit:number){
  const db=getDatabaseConnection();
  if(!Number.isSafeInteger(credit)||!credit)throw Error('Invalid settlement.');
  const result=db.prepare(`UPDATE SalesInvoice SET outstandingAmount=(ROUND(outstandingAmount*100)-@credit)/100.0,
    paymentStatus=CASE WHEN ROUND(outstandingAmount*100)=@credit THEN 'PAID'
      WHEN ROUND(outstandingAmount*100)-@credit<ROUND(grandTotal*100) THEN 'PARTIALLY_PAID' ELSE 'UNPAID' END,
    version=version+1,updatedAt=@now WHERE id=@id AND shopId=@shop AND branchId=@branch AND status='POSTED'
    AND ROUND(outstandingAmount*100)-@credit BETWEEN 0 AND ROUND(grandTotal*100)`)
    .run({id,shop,branch,credit,now:new Date().toISOString()});
  if(result.changes!==1)throw Error('Settlement exceeds invoice outstanding or invoice changed.');
}

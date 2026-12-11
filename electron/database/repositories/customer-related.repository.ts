import {getDatabaseConnection} from '../database-connection';
import {inventoryReadBranchIds,inventoryReadLocationIds,type InventoryBranchScope} from './inventory-branch-scope';
import type {CustomerRelatedKind,CustomerRelatedRow,CustomerRelatedResult} from '../../../shared/models/customer';
/** Read-only projection of persisted transaction headers; no independent financial calculations. */
export function listCustomerRelated(shopId:string,customerId:string,kind:CustomerRelatedKind,scope:InventoryBranchScope,page:number):CustomerRelatedResult {
 const db=getDatabaseConnection();
 const branches=JSON.stringify(inventoryReadBranchIds(shopId,scope));
 const locations=JSON.stringify(inventoryReadLocationIds(shopId,scope));
 const common='t.shopId=@shopId AND t.customerId=@customerId AND t.branchId IN (SELECT value FROM json_each(@branches))';
 const loc=' AND t.stockLocationId IN (SELECT value FROM json_each(@locations))';
 const configs={
 orders:{table:'SalesOrder',ref:'t.reference',date:'t.orderDate',status:'t.status',amount:'t.totalPaise / 100.0',description:'t.notes',extra:loc,location:true},
 invoices:{table:'SalesInvoice',ref:'COALESCE(t.invoiceNumber,t.draftReference)',date:'t.invoiceDate',status:'t.status',amount:'t.grandTotal',description:'t.notes',extra:loc,location:true},
 returns:{table:'SalesReturn',ref:'t.returnNumber',date:'t.returnDate',status:'t.status',amount:'t.grandTotal',description:'t.reason',extra:loc,location:true},
 credit:{table:'CommercialNote',ref:'t.number',date:'t.createdAt',status:'t.status',amount:'t.amountPaise / 100.0',description:'t.reason',extra:" AND t.kind='CREDIT'",location:false},
 debit:{table:'CommercialNote',ref:'t.number',date:'t.createdAt',status:'t.status',amount:'t.amountPaise / 100.0',description:'t.reason',extra:" AND t.kind='DEBIT'",location:false},
 payments:{table:'CustomerLedgerEntry',ref:'t.referenceNumber',date:'t.occurredAt',status:'t.entryType',amount:'CASE WHEN t.entryType=\'RECEIPT_REVERSAL\' THEN -t.debitAmount ELSE t.creditAmount END',description:'t.notes',extra:" AND t.entryType IN ('RECEIPT','RECEIPT_REVERSAL')",location:false}
 } as const;
 const c=configs[kind];
 const params={shopId,customerId,branches,...(c.location?{locations}: {})};
 const from=' FROM '+c.table+' t WHERE '+common+c.extra;
 const count=db.prepare('SELECT count(*) AS n'+from).get(params) as {n:number};
 const rows=db.prepare('SELECT t.id,'+c.ref+' AS reference,'+c.date+' AS date,'+c.status+' AS status,'+c.amount+' AS amount,'+c.description+' AS description,(SELECT b.name FROM Branch b WHERE b.id=t.branchId AND b.shopId=t.shopId) AS branchName,'+(c.location?'(SELECT l.name FROM StockLocation l WHERE l.id=t.stockLocationId AND l.shopId=t.shopId)':'NULL')+' AS locationName'+from+' ORDER BY '+c.date+' DESC,t.id DESC LIMIT 25 OFFSET @offset').all({...params,offset:(page-1)*25}) as CustomerRelatedRow[];
 return {items:rows,totalItems:count.n,totalPages:Math.max(1,Math.ceil(count.n/25))};
}

import { getDatabaseConnection } from '../database-connection';
import { inventoryReadBranchIds, inventoryReadLocationIds, type InventoryBranchScope } from './inventory-branch-scope';
import type { ReportPage, ReportRow } from '../../../shared/models/report-workspace';

function valid(day?: string): day is string {
  return !!day && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0,10) === day;
}

// Aggregate posted taxable lines without joining sales orders (an invoice may have several links).
const earningSource = `
WITH lines AS (
 SELECT i.id docId,i.invoiceNumber document,i.invoiceDate day,'sale' kind,i.branchId bid, substr(i.invoiceDate,1,7) month,
   l.taxableAmount sales, 0 returns, l.discountAmount+l.invoiceDiscountAllocation discount,
   COALESCE(l.baseQuantity,l.quantity) units, l.inventoryTransactionId tx, l.productId pid
 FROM SalesInvoice i JOIN SalesInvoiceLine l ON l.salesInvoiceId=i.id
 WHERE i.shopId=@shop AND i.branchId IN (SELECT value FROM json_each(@branches))
   AND i.stockLocationId IN (SELECT value FROM json_each(@locations)) AND i.status='POSTED'
   AND i.invoiceDate>=@start AND i.invoiceDate<date(@end,'+1 day')
 UNION ALL
 SELECT r.id,r.returnNumber,r.returnDate,'return',r.branchId,substr(r.returnDate,1,7),0,l.taxableAmount,0,
   -l.returnedQty*COALESCE(1.0*il.baseQuantity/NULLIF(il.quantity,0),1),il.inventoryTransactionId,l.productId
 FROM SalesReturn r JOIN SalesReturnLine l ON l.salesReturnId=r.id
 JOIN SalesInvoiceLine il ON il.id=l.salesInvoiceLineId AND il.salesInvoiceId=r.salesInvoiceId
 WHERE r.shopId=@shop AND r.branchId IN (SELECT value FROM json_each(@branches))
   AND r.stockLocationId IN (SELECT value FROM json_each(@locations)) AND r.status='POSTED'
   AND r.returnDate>=@start AND r.returnDate<date(@end,'+1 day')
)`;
const earnings = (detail:boolean) => `${earningSource}
SELECT ${detail?'docId,document,day,kind,':''}bid,month,ROUND(SUM(sales),2) sales,ROUND(SUM(returns),2) returns,
 ROUND(SUM(discount),2) discount,
 CASE WHEN COUNT(*)=COUNT(CASE WHEN t.unitCost>0 AND units IS NOT NULL THEN 1 END)
 THEN ROUND(SUM(units*t.unitCost),2) END cost
FROM lines LEFT JOIN InventoryTransaction t ON t.id=tx AND t.branchId=bid
 AND t.shopId=@shop AND t.productId=pid AND t.transactionType='SALE_OUT'
GROUP BY bid,month${detail?',docId,document,day,kind ORDER BY day DESC,document DESC':''}`;

const position = `
WITH parties AS (
 SELECT branchId, 'customer' kind, ROUND(SUM(debitAmount-creditAmount),2) amount
 FROM CustomerLedgerEntry WHERE shopId=@shop AND branchId IN (SELECT value FROM json_each(@branches))
 AND occurredAt<date(@end,'+1 day') GROUP BY branchId,customerId
 UNION ALL
 SELECT branchId,'supplier',ROUND(SUM(creditAmount-debitAmount),2)
 FROM SupplierLedgerEntry WHERE shopId=@shop AND branchId IN (SELECT value FROM json_each(@branches))
 AND occurredAt<date(@end,'+1 day') GROUP BY branchId,supplierId
), dues AS (
 SELECT branchId, SUM(CASE WHEN kind='customer' THEN MAX(amount,0) ELSE 0 END) receivable,
 SUM(CASE WHEN kind='supplier' THEN MAX(amount,0) ELSE 0 END) payable,
 SUM(CASE WHEN kind='customer' THEN MAX(-amount,0) ELSE 0 END) customerAdv,
 SUM(CASE WHEN kind='supplier' THEN MAX(-amount,0) ELSE 0 END) supplierAdv
 FROM parties GROUP BY branchId
), movements AS (
 SELECT t.branchId,t.stockLocationId,t.productId,t.quantity,t.unitCost,
 CASE WHEN t.quantity>0 AND t.reversalOfTransactionId IS NULL AND NOT EXISTS
 (SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId=t.id AND r.shopId=t.shopId
 AND r.branchId=t.branchId AND r.occurredAt<date(@end,'+1 day')) THEN t.quantity ELSE 0 END received
 FROM InventoryTransaction t WHERE t.shopId=@shop AND t.branchId IN (SELECT value FROM json_each(@branches))
 AND t.stockLocationId IN (SELECT value FROM json_each(@locations)) AND t.occurredAt<date(@end,'+1 day')
), balances AS (
 SELECT branchId, productId, SUM(quantity) closing,
 CASE WHEN SUM(CASE WHEN received>0 AND COALESCE(unitCost,0)<=0 THEN 1 ELSE 0 END)=0
 THEN SUM(unitCost*received)*1.0/NULLIF(SUM(received),0) END rate
 FROM movements GROUP BY branchId,stockLocationId,productId
), stock AS (
 SELECT branchId, GROUP_CONCAT(CASE WHEN closing<0 OR (closing<>0 AND rate IS NULL) THEN (SELECT productCode FROM Product p WHERE p.id=balances.productId) END) issueCodes, SUM(CASE WHEN closing<0 OR (closing<>0 AND rate IS NULL) THEN 1 ELSE 0 END) issues,
 ROUND(SUM(closing*rate),2) valuation FROM balances GROUP BY branchId
)
SELECT b.id bid,b.name branch,COALESCE(d.receivable,0) receivable,COALESCE(d.payable,0) payable,
 s.issueCodes, COALESCE(s.issues,0) issues, COALESCE(d.customerAdv,0) customerAdv,COALESCE(d.supplierAdv,0) supplierAdv,
 CASE WHEN COALESCE(s.issues,0)=0 THEN COALESCE(s.valuation,0) END inventory
 FROM Branch b LEFT JOIN dues d ON d.branchId=b.id LEFT JOIN stock s ON s.branchId=b.id
 WHERE b.shopId=@shop AND b.id IN (SELECT value FROM json_each(@branches)) ORDER BY b.name`;

export function readFinancialSummary(shop:string,scope:InventoryBranchScope,start?:string,end?:string,detail=false):ReportPage {
  if (!valid(start)||!valid(end)||start>end) throw new Error('Select a valid reporting period.');
  const db=getDatabaseConnection();
  const params={shop,end,branches:JSON.stringify(inventoryReadBranchIds(shop,scope)),
    locations:JSON.stringify(inventoryReadLocationIds(shop,{...scope,writeLocationId:null}))};
  return db.transaction(()=>{
    const values=[...(detail?[]:db.prepare(position).all(params)),...db.prepare(earnings(detail)).all({...params,start})] as ReportRow['values'][];
    if(!detail){
      const ledger=db.prepare(`WITH versions AS (
        SELECT *,MAX(revision) OVER(PARTITION BY branchId,id) latest
        FROM FinanceRevision WHERE shopId=@shop AND branchId IN (SELECT value FROM json_each(@branches))
      ), ids AS (SELECT branchId,id FROM versions WHERE revision=latest AND
        (kind='CATEGORY' OR (kind IN ('BALANCE','OPENING') AND day<=@end) OR day BETWEEN @start AND @end))
        SELECT v.branchId bid,v.id,v.revision,v.latest,v.kind,v.day,v.category,v.amountPaise,v.mode,v.description,
        v.cancelled,v.reason,v.actor,v.changedAt FROM versions v JOIN ids i ON i.id=v.id AND i.branchId=v.branchId
        ORDER BY v.day DESC,v.changedAt DESC`).all({shop,branches:params.branches,start,end}) as ReportRow['values'][];
      for(const row of ledger)values.push(row);
    }
    return {columns:[],metrics:[],totals:{},pageSize:values.length||1,totalRows:values.length,
      rows:values.map(values=>({values}))};
  })();
}

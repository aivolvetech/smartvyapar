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
 SELECT i.id invoiceKey,i.id docId,i.invoiceNumber document,i.invoiceDate day,'sale' kind,i.branchId bid, substr(i.invoiceDate,1,7) month,
   l.taxableAmount sales, 0 returns, l.discountAmount+l.invoiceDiscountAllocation discount,
   COALESCE(l.baseQuantity,l.quantity) units, l.inventoryTransactionId tx, l.productId pid
 FROM SalesInvoice i JOIN SalesInvoiceLine l ON l.salesInvoiceId=i.id
 WHERE i.shopId=@shop AND i.branchId IN (SELECT value FROM json_each(@branches))
   AND i.stockLocationId IN (SELECT value FROM json_each(@locations)) AND i.status='POSTED'
   AND i.invoiceDate>=@start AND i.invoiceDate<date(@end,'+1 day')
 UNION ALL
 SELECT r.salesInvoiceId,r.id,r.returnNumber,r.returnDate,'return',r.branchId,substr(r.returnDate,1,7),0,l.taxableAmount,0,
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
 SELECT branchId, stockLocationId, productId, SUM(quantity) closing,
 CASE WHEN SUM(CASE WHEN received>0 AND COALESCE(unitCost,0)<=0 THEN 1 ELSE 0 END)=0
 THEN SUM(unitCost*received)*1.0/NULLIF(SUM(received),0) END rate
 FROM movements GROUP BY branchId,stockLocationId,productId
), stock AS (
 SELECT balances.branchId, GROUP_CONCAT(CASE WHEN closing<0 OR (closing<>0 AND rate IS NULL) THEN (SELECT productCode FROM Product p WHERE p.id=balances.productId) END) issueCodes, SUM(CASE WHEN closing<0 OR (closing<>0 AND rate IS NULL) THEN 1 ELSE 0 END) issues,
 json_group_array(json_object('code',p.productCode,'name',p.name,'warehouse',w.name,
 'qty',closing,'cost',rate)) FILTER (WHERE closing<0 OR (closing<>0 AND rate IS NULL)) issueDetails,
 ROUND(SUM(closing*rate),2) valuation FROM balances LEFT JOIN Product p ON p.id=balances.productId LEFT JOIN StockLocation w ON w.id=balances.stockLocationId GROUP BY balances.branchId
)
SELECT b.id bid,b.name branch,COALESCE(d.receivable,0) receivable,COALESCE(d.payable,0) payable,
 s.issueCodes,s.issueDetails, COALESCE(s.issues,0) issues, COALESCE(d.customerAdv,0) customerAdv,COALESCE(d.supplierAdv,0) supplierAdv,
 CASE WHEN COALESCE(s.issues,0)=0 THEN COALESCE(s.valuation,0) END inventory
 FROM Branch b LEFT JOIN dues d ON d.branchId=b.id LEFT JOIN stock s ON s.branchId=b.id
 WHERE b.shopId=@shop AND b.id IN (SELECT value FROM json_each(@branches)) ORDER BY b.name`;

export function readFinancialSummary(shop:string,scope:InventoryBranchScope,start?:string,end?:string,detail=false,banking=false):ReportPage {
  if (!valid(start)||!valid(end)||start>end) throw new Error('Select a valid reporting period.');
  const db=getDatabaseConnection();
  const params={shop,end,branches:JSON.stringify(inventoryReadBranchIds(shop,scope)),
    locations:JSON.stringify(inventoryReadLocationIds(shop,{...scope,writeLocationId:null}))};
  return db.transaction(()=>{
    const values=[...(detail?[]:db.prepare(position).all(params)),...db.prepare(earnings(detail)).all({...params,start})] as ReportRow['values'][];
    if(!detail){
      const reps=db.prepare(earningSource+`
        , attributed AS (
          SELECT bid, sales, returns, units, tx, pid,
          COALESCE((SELECT NULLIF(TRIM(o.salesperson),'') FROM SalesOrder o
            WHERE o.shopId=@shop AND o.branchId=bid AND o.id=COALESCE(
              (SELECT orderId FROM SalesOrderInvoiceLink WHERE invoiceId=invoiceKey),
              (SELECT MIN(old.id) FROM SalesOrder old WHERE old.invoiceId=invoiceKey AND old.shopId=@shop AND old.branchId=bid HAVING COUNT(*)=1)
            )), 'Unassigned') rep
          FROM lines
        )
        SELECT bid,rep,ROUND(SUM(sales-returns),2) netSales,
        CASE WHEN COUNT(*)=COUNT(CASE WHEN t.unitCost>0 AND units IS NOT NULL THEN 1 END)
          THEN ROUND(SUM(sales-returns-units*t.unitCost),2) END grossProfit
        FROM attributed LEFT JOIN InventoryTransaction t ON t.id=tx AND t.shopId=@shop AND t.branchId=bid
          AND t.productId=pid AND t.transactionType='SALE_OUT'
        GROUP BY bid,rep ORDER BY netSales DESC`).all({...params,start}) as ReportRow['values'][];
      const ledger=db.prepare(`WITH versions AS (
        SELECT *,MAX(revision) OVER(PARTITION BY branchId,id) latest
        FROM FinanceRevision WHERE shopId=@shop AND branchId IN (SELECT value FROM json_each(@branches))
      ), ids AS (SELECT branchId,id FROM versions WHERE revision=latest AND
        (kind='CATEGORY' OR (kind IN ('BALANCE','OPENING') AND day<=@end) OR day BETWEEN @start AND @end))
        SELECT v.branchId bid,v.id,v.revision,v.latest,v.kind,v.day,v.category,v.amountPaise,v.mode,v.description,
        v.cancelled,v.reason,v.actor,v.changedAt FROM versions v JOIN ids i ON i.id=v.id AND i.branchId=v.branchId
        ORDER BY v.day DESC,v.changedAt DESC`).all({shop,branches:params.branches,start,end}) as ReportRow['values'][];
      if(banking){
        // Suggest only from a dated opening and recorded movements. Never overwrite confirmed figures.
        const net=db.prepare(`SELECT SUM(m.amountPaise) amount FROM BankMovement m JOIN BankAccount a ON a.id=m.accountId
          WHERE a.shopId=? AND m.branchId=? AND a.kind=? AND m.transactionDate>=? AND m.transactionDate<date(?,'+1 day')`);
        for(const b of values.filter(v=>v.branch)) for(const category of ['Cash','Bank']){
          const opening=ledger.find(l=>l.bid===b.bid && l.kind==='OPENING' && l.revision===l.latest && !l.cancelled && l.category===category);
          if(!opening) continue;
          const movement=net.get(shop,b.bid,category.toUpperCase(),opening.day,end) as {amount:number|null};
          if(movement.amount!==null) Object.assign(b,{[category+'Estimate']:(Number(opening.amountPaise)+movement.amount)/100});
        }
      }
      for(const row of ledger)values.push(row);
      for(const rep of reps)values.push(rep);
    }
    return {columns:[],metrics:[],totals:{},pageSize:values.length||1,totalRows:values.length,
      rows:values.map(values=>({values}))};
  })();
}

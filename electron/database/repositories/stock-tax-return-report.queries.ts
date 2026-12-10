import { cashMetric, column, countMetric, dateRange, document, matches, money, qty, search, status, sum } from './report-queries';
import type { ReportQuery } from './report-queries';

const stockIdentity = [column('sku', 'SKU'), column('product', 'Product'), column('unit', 'Base Unit'), column('location', 'Stock Scope')];

export function stockReport(view: string): ReportQuery {
  if (view === 'movement') return {
    sql: `WITH movement AS (
      SELECT t.*, SUM(t.quantity) OVER (PARTITION BY t.branchId,t.productId ORDER BY t.occurredAt,t.rowid) closing
      FROM InventoryTransaction t WHERE t.shopId = @shop
      AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND (@productId IS NULL OR t.productId = @productId)
    )
    SELECT COALESCE(t.referenceNumber, t.id) document, t.id docId, 'movement' docKind,
      substr(t.occurredAt,1,10) date, p.productCode sku, p.name product, u.shortName unit, branch.name location,
      t.transactionType type, t.reasonCode reason, t.closing - t.quantity opening, MAX(0,t.quantity) stockIn,
      MAX(0,-t.quantity) stockOut, t.closing, t.unitCost cost, COALESCE(t.totalCost, ABS(t.quantity)*t.unitCost) movementValue
    FROM movement t JOIN Product p ON p.id = t.productId JOIN Branch branch ON branch.id = t.branchId AND branch.shopId = t.shopId
    LEFT JOIN UnitOfMeasure u ON u.id = p.primaryUnitId
    WHERE ${dateRange('t.occurredAt')} AND ${search('p.productCode', 'p.name', 't.referenceNumber', 't.reasonCode', 't.transactionType')}`,
    columns: [document('Reference'), column('date', 'Date'), ...stockIdentity, column('type', 'Movement'),
      qty('opening', 'Opening'), qty('stockIn', 'Stock In'), qty('stockOut', 'Stock Out'), qty('closing', 'Closing'),
      money('cost', 'Unit Cost', false), money('movementValue', 'Movement Cost', false), column('reason', 'Reason')],
    defaultSort: 'date',
  };
  const sql = `WITH transactions AS (
    SELECT t.*, EXISTS (SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId = t.id
      AND r.shopId = t.shopId AND r.branchId=t.branchId AND (@dateTo IS NULL OR r.occurredAt < date(@dateTo, '+1 day'))) AS reversed
    FROM InventoryTransaction t WHERE t.shopId = @shop
      AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches))
      AND (@productId IS NULL OR t.productId = @productId) AND (@dateTo IS NULL OR t.occurredAt < date(@dateTo, '+1 day'))
  ), balances AS (
    SELECT productId,branchId,
      SUM(CASE WHEN @dateFrom IS NOT NULL AND occurredAt < @dateFrom THEN quantity ELSE 0 END) opening,
      SUM(CASE WHEN (@dateFrom IS NULL OR occurredAt >= @dateFrom) AND quantity > 0 THEN quantity ELSE 0 END) stockIn,
      SUM(CASE WHEN (@dateFrom IS NULL OR occurredAt >= @dateFrom) AND quantity < 0 THEN -quantity ELSE 0 END) stockOut,
      SUM(quantity) closing,
      SUM(CASE WHEN quantity > 0 AND NOT reversed AND reversalOfTransactionId IS NULL THEN quantity * unitCost ELSE 0 END) /
      NULLIF(SUM(CASE WHEN quantity > 0 AND NOT reversed AND reversalOfTransactionId IS NULL THEN quantity ELSE 0 END), 0) averageCost
    FROM transactions GROUP BY productId,branchId
  )
  SELECT p.productCode sku, p.name product, u.shortName unit, branch.name location, COALESCE(b.opening,0) opening,
    COALESCE(b.stockIn,0) stockIn, COALESCE(b.stockOut,0) stockOut, COALESCE(b.closing,0) closing,
    COALESCE(b.closing,0) available, b.averageCost cost,
    CASE WHEN COALESCE(b.closing,0) = 0 THEN 0 ELSE ROUND(b.closing*b.averageCost,2) END value
  FROM Product p JOIN Shop shop ON shop.id = @shop JOIN Branch branch ON branch.shopId=shop.id AND branch.id IN (SELECT value FROM json_each(@purchaseBranches))
  LEFT JOIN balances b ON b.productId = p.id AND b.branchId=branch.id
  LEFT JOIN UnitOfMeasure u ON u.id = p.primaryUnitId
  WHERE p.productType = 'GOODS' AND (p.trackInventory = 1 OR b.productId IS NOT NULL)
    AND (@productId IS NULL OR p.id = @productId) AND ${search('p.productCode', 'p.name')}`;
  return {
    sql, defaultSort: 'product', note: 'Available stock is on-hand stock. Valuation uses weighted recorded inbound costs and excludes reversed cost entries. Uncosted balances are shown without a value.',
    columns: [...stockIdentity, qty('opening', 'Opening Stock'), qty('stockIn', 'Stock In'), qty('stockOut', 'Stock Out'),
      qty('closing', 'Closing Stock'), qty('available', 'Available Stock'),
      ...(view === 'product' ? [money('cost', 'Average Unit Cost', false)] : []), money('value', 'Stock Value')],
    metrics: { sql: `SELECT COUNT(*) products, ${sum('value')} value,
      COUNT(CASE WHEN closing <> 0 AND value IS NULL THEN 1 END) uncosted FROM (${sql})`,
      fields: [countMetric('products','Product / Branch Balances'), cashMetric('value','Recorded Stock Value'), countMetric('uncosted','Uncosted Balances')] },
  };
}

export function adjustmentReport(): ReportQuery {
  const sql = `SELECT DISTINCT a.id docId, 'adjustment' docKind, a.adjustmentNumber document, substr(a.occurredAt,1,10) date,
    p.productCode sku, p.name product, branch.name location, a.reasonCode reason, l.systemQuantity previousQty,
    l.differenceQuantity adjustmentQty, l.systemQuantity + l.differenceQuantity newQty,
    ROUND(l.differenceQuantity*l.unitCost,2) value, NULL actor,
    CASE WHEN a.status = 'REVERSED' OR EXISTS (SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId = t.id)
      THEN 'REVERSED' ELSE a.status END status
  FROM InventoryAdjustment a JOIN InventoryAdjustmentLine l ON l.adjustmentId = a.id
  JOIN Product p ON p.id = l.productId JOIN InventoryTransaction t ON t.referenceType = 'INVENTORY_ADJUSTMENT'
    AND t.referenceId = a.id AND t.productId = l.productId
  JOIN Branch branch ON branch.id = t.branchId AND branch.shopId = t.shopId
  WHERE t.shopId = @shop AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches))
    AND a.branchId = t.branchId AND a.status IN ('POSTED','REVERSED') AND ${dateRange('a.occurredAt')}
    AND (@productId IS NULL OR p.id = @productId) AND ${search('a.adjustmentNumber', 'p.name', 'p.productCode', 'a.reasonCode')}`;
  return { sql, columns: [document('Adjustment No.'), column('date','Date'), column('product','Product'),
    column('location','Stock Scope'), column('reason','Reason'), qty('previousQty','Previous Qty'),
    qty('adjustmentQty','Adjustment Qty'), qty('newQty','New Qty'), money('value','Adjustment Value'), column('actor','User'), status],
    totalPredicate: "status = 'POSTED'",
    defaultSort: 'date', note: 'Adjustment values use the recorded unit cost. User attribution was not captured for these records.',
    metrics: {sql: `SELECT COUNT(DISTINCT docId) documents, ${sum("CASE WHEN status = 'POSTED' THEN value ELSE 0 END")} value FROM (${sql})`,
      fields: [countMetric('documents','Adjustments'),cashMetric('value','Value of Posted Adjustments')]},
  };
}

function taxSource(kind: 'sale' | 'purchase' | 'return', lines: boolean): string {
  const isReturn = kind === 'return';
  const purchase = kind === 'purchase';
  const sign = isReturn ? '-' : '';
  const header = isReturn ? 'SalesReturn' : purchase ? 'PurchaseInvoice' : 'SalesInvoice';
  const number = isReturn ? 'returnNumber' : purchase ? 'purchaseNumber' : 'invoiceNumber';
  const date = isReturn ? 'returnDate' : 'invoiceDate';
  const party = purchase ? 'Supplier' : 'Customer';
  const field = (name: string, lineName = name) => sign + (lines ? 'l.' + lineName : 'i.' + name);
  const lineFk = isReturn ? 'salesReturnId' : purchase ? 'purchaseInvoiceId' : 'salesInvoiceId';
  return `SELECT i.id docId, '${kind}' docKind, i.${number} document, i.${date} date,
    p.name party, p.gstNumber gstin, NULL place,
    ${lines ? 'l.productId' : 'NULL'} productId, ${lines ? 'l.' + (isReturn ? 'hsnSnapshot' : 'hsnSacCodeSnapshot') : 'NULL'} hsn,
    ${field('taxableAmount')} taxable, ${field('cgstTotal','cgstAmount')} cgst,
    ${field('sgstTotal','sgstAmount')} sgst, NULL utgst,
    ${field('igstTotal','igstAmount')} igst, ${field('cessTotal','cessAmount')} cess
    FROM ${header} i JOIN ${party} p ON p.id = i.${party.toLowerCase()}Id
    ${lines ? `JOIN ${header}Line l ON l.${lineFk} = i.id` : ''}
    WHERE i.shopId = @shop AND i.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND i.status = 'POSTED' AND ${dateRange('i.' + date)}`;
}

export function gstReport(view: string): ReportQuery {
  const hsn = view === 'hsn';
  const tax = view === 'sales' ? taxSource('sale',false) : view === 'purchase' ? taxSource('purchase',false) :
    view === 'notes' ? `${taxSource('return',false)} UNION ALL
      SELECT n.id, 'note', n.number, substr(n.postedAt,1,10), c.name, c.gstNumber, NULL, NULL, NULL,
        NULL, NULL, NULL, NULL, NULL, NULL
      FROM CommercialNote n JOIN Customer c ON c.id = n.customerId
      WHERE n.shopId = @shop AND n.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND n.status = 'POSTED' AND ${dateRange('n.postedAt')}`
    : [taxSource('sale',true), taxSource('return',true), taxSource('purchase',true)].join(' UNION ALL ');
  const source = `SELECT *, ROUND(cgst + sgst + igst,2) gst,
    CASE WHEN docKind = 'purchase' THEN 'Purchases' ELSE 'Sales and credits' END direction
    FROM (${tax}) WHERE ${matches('party','party')} AND ${search('document','party','gstin','hsn')}`;
  const amounts = [money('taxable','Taxable Amount'), money('cgst','CGST'), money('sgst','SGST'),
    money('utgst','UTGST',false), money('igst','IGST'), money('gst','Total GST'), money('cess','Cess')];
  return {
    sql: hsn ? `SELECT ROUND(SUM(taxable),2) taxable, ${sum('cgst')} cgst, ${sum('sgst')} sgst, NULL utgst,
      ${sum('igst')} igst, ${sum('gst')} gst, ${sum('cess')} cess, hsn, direction
      FROM (${source}) GROUP BY hsn,direction` : source,
    columns: hsn ? [column('direction','Activity'),column('hsn','HSN/SAC'), ...amounts.map((entry) => ({ ...entry, total: false }))]
      : [document('Document No.'),column('date','Date'),column('party','Party'),column('gstin','GSTIN (Party Master)'),
        column('place','Place of Supply'), ...amounts],
    defaultSort: hsn ? 'hsn' : 'date',
    note: view === 'notes'
      ? 'Sales return GST is shown as a credit. Commercial notes store a total only. Their tax amounts are unavailable.'
      : 'Place of supply and separate UTGST are not stored in the current documents. GSTIN is read from the current party master. Cess is reported separately.',
    metrics: hsn ? undefined : {sql: `SELECT COUNT(*) documents, ${sum('taxable')} taxable, ${sum('gst')} gst FROM (${source})`,
      fields: [countMetric('documents','Documents'), cashMetric('taxable','Taxable Amount'),cashMetric('gst','Recorded GST')]},
  };
}

export function returnReport(view: string, product: boolean): ReportQuery {
  const sql = `SELECT r.id docId, 'return' docKind, r.returnNumber document, i.invoiceNumber original,
    r.returnDate date, c.name party, l.productId, l.productNameSnapshot product, l.skuSnapshot sku, l.unitSnapshot unit,
    l.returnedQty quantity, l.returnedQty * COALESCE(il.baseQuantity / il.quantity, 1) baseQty,
    l.itemCondition condition, r.reason, ROUND(l.cgstAmount+l.sgstAmount+l.igstAmount,2) gst,
    ROUND(l.lineTotal+l.roundOff,2) total, r.status
  FROM SalesReturn r JOIN SalesReturnLine l ON l.salesReturnId = r.id JOIN SalesInvoice i ON i.id = r.salesInvoiceId AND i.shopId=r.shopId AND i.branchId=r.branchId
  JOIN SalesInvoiceLine il ON il.id = l.salesInvoiceLineId JOIN Customer c ON c.id = r.customerId
  WHERE r.shopId = @shop AND r.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND r.status IN ('POSTED','CANCELLED') AND (@documentId IS NULL OR r.id = @documentId)
    AND ${dateRange('r.returnDate')}
    AND (@productId IS NULL OR l.productId = @productId)
    AND ${matches('c.name','party')} AND ${search('r.returnNumber','i.invoiceNumber','c.name','l.productNameSnapshot','l.skuSnapshot','r.reason')}`;
  const metrics = { sql: `SELECT COUNT(DISTINCT docId) documents, ${sum('total')} total, ${sum('gst')} gst
    FROM (${sql}) WHERE status='POSTED'`,
    fields: [countMetric('documents','Posted Returns'),cashMetric('total','Posted Credit Value'),cashMetric('gst','Returned GST')] };
  if (view === 'sales' || product) return {
    sql, metrics, defaultSort: 'date', totalPredicate: "status = 'POSTED'",
    note: 'The register includes cancelled notes for reference. Totals count posted credits only.',
    columns: [document('Return No.'),column('original','Original Invoice'), column('date','Date'),column('party','Customer'),
      column('product','Product'),qty('quantity','Return Qty'),column('unit','Unit'),column('condition','Condition'),
      column('reason','Reason'),money('gst','GST'),money('total','Amount'),status],
  };
  const reason = view === 'reason';
  return {
    sql: `SELECT MAX(${reason ? 'reason' : 'product'}) label, MAX(sku) sku, COUNT(DISTINCT docId) documents,
      SUM(baseQty) quantity, ${sum('gst')} gst, ${sum('total')} total FROM (${sql}) WHERE status='POSTED'
      GROUP BY ${reason ? 'reason COLLATE NOCASE' : 'productId'}`,
    metrics, defaultSort: 'total',
    columns: [column('label',reason ? 'Reason' : 'Product'),
      ...(!reason ? [column('sku','SKU'),qty('quantity','Return Qty (Base Unit)')] : []),
      qty('documents','Returns'),money('gst','GST'),money('total','Amount')],
  };
}

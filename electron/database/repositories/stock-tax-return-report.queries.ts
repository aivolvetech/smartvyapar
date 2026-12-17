import { cashMetric, column, countMetric, dateRange, document, matches, money, qty, search, status, sum } from './report-queries';
import type { ReportQuery } from './report-queries';

const stockIdentity = [column('sku', 'SKU'), column('product', 'Product'), column('unit', 'Base Unit'), column('branch', 'Branch'), column('location', 'Warehouse')];

export function stockReport(view: string, productHistory = false): ReportQuery {
  if (view === 'movement-summary') {
    const types = [
      ['openingEntry','Opening Entry','OPENING',1],['purchaseIn','Purchase In','PURCHASE_IN',1],
      ['salesReturn','Sales Return In','SALE_RETURN_IN',1],['adjustIn','Adjustment In','ADJUSTMENT_IN',1],
      ['transferIn','Transfer In','TRANSFER_IN',1],['reversalIn','Reversal In','REVERSAL',1],
      ['salesOut','Sales Out','SALE_OUT',-1],['purchaseReturn','Purchase Return Out','PURCHASE_RETURN_OUT',-1],
      ['adjustOut','Adjustment Out','ADJUSTMENT_OUT',-1],['damage','Damage','DAMAGE_OUT',-1],
      ['expiry','Expiry','EXPIRY_OUT',-1],['loss','Loss','LOSS_OUT',-1],
      ['transferOut','Transfer Out','TRANSFER_OUT',-1],['reversalOut','Reversal Out','REVERSAL',-1],
    ] as const;
    const period = '(@dateFrom IS NULL OR t.occurredAt >= @dateFrom)';
    const fields = types.map(([key,,type,sign]) => `SUM(CASE WHEN ${period} AND t.transactionType='${type}' AND t.quantity*${sign}>0 THEN ABS(t.quantity) ELSE 0 END) ${key}`);
    const sql = `WITH balances AS (
      SELECT t.productId, SUM(CASE WHEN @dateFrom IS NOT NULL AND t.occurredAt < @dateFrom THEN t.quantity ELSE 0 END) opening,
      ${fields.join(',')},
      SUM(CASE WHEN ${period} AND t.quantity>0 THEN t.quantity ELSE 0 END) totalIn,
      SUM(CASE WHEN ${period} AND t.quantity<0 THEN -t.quantity ELSE 0 END) totalOut,
      SUM(t.quantity) closing
      FROM InventoryTransaction t WHERE t.shopId=@shop
      AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND t.stockLocationId IN (SELECT value FROM json_each(@locations))
      AND (@dateTo IS NULL OR t.occurredAt < date(@dateTo,'+1 day')) GROUP BY t.productId
    ) SELECT p.productCode sku,p.name product,u.shortName unit,b.name brand,c.name category,
      COALESCE(m.opening,0) opening,${types.map(([key])=>`COALESCE(m.${key},0) ${key}`).join(',')},
      COALESCE(m.totalIn,0) totalIn,COALESCE(m.totalOut,0) totalOut,COALESCE(m.closing,0) closing,
      COALESCE(m.totalIn,0)-(${types.filter(t=>t[3]===1).map(([key])=>`COALESCE(m.${key},0)`).join('+')}) otherIn,
      COALESCE(m.totalOut,0)-(${types.filter(t=>t[3]===-1).map(([key])=>`COALESCE(m.${key},0)`).join('+')}) otherOut
      FROM Product p LEFT JOIN balances m ON m.productId=p.id LEFT JOIN UnitOfMeasure u ON u.id=p.primaryUnitId
      LEFT JOIN Brand b ON b.id=p.brandId LEFT JOIN ProductCategory c ON c.id=p.categoryId
      WHERE p.productType='GOODS' AND (p.trackInventory=1 OR m.productId IS NOT NULL)
      AND (@productId IS NULL OR p.id=@productId) AND ${search('p.productCode','p.name')}
      AND (@brand='' OR instr(lower(COALESCE(b.name,'')),lower(@brand))>0)
      AND (@category='' OR instr(lower(COALESCE(c.name,'')),lower(@category))>0)
      AND (@movement='ALL' OR (@movement='WITH' AND COALESCE(m.totalIn,0)+COALESCE(m.totalOut,0)>0)
      OR (@movement='WITHOUT' AND COALESCE(m.totalIn,0)+COALESCE(m.totalOut,0)=0))`;
    return {sql,defaultSort:'sku',columns:[column('sku','Item Code'),column('product','Item Name'),column('unit','UOM'),column('brand','Brand'),column('category','Category'),qty('opening','Opening Balance'),
      ...types.filter(t=>t[3]===1).map(([key,label])=>qty(key,label)),qty('otherIn','Other In'),qty('totalIn','Total In'),
      ...types.filter(t=>t[3]===-1).map(([key,label])=>qty(key,label)),qty('otherOut','Other Out'),qty('totalOut','Total Out'),qty('closing','Closing Balance')],
      note:'One row per item, across the selected authorized warehouses. Quantities are base units. Opening Balance precedes From; Opening Entry is stock posted within the period. Reversals are counted on their own movement dates. Internal transfers appear on both sides if both endpoints are in scope.'};
  }
  if (view === 'movement') return {
    sql: `WITH movement AS (
      SELECT t.*, t.rowid AS entrySequence, SUM(t.quantity) OVER (
        PARTITION BY t.branchId,t.stockLocationId,t.productId
        ORDER BY substr(t.occurredAt,1,10),COALESCE(t.postedAt,t.createdAt,t.occurredAt),t.rowid
        ROWS UNBOUNDED PRECEDING) closing
      FROM InventoryTransaction t WHERE t.shopId = @shop
      AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND t.stockLocationId IN (SELECT value FROM json_each(@locations)) AND (@productId IS NULL OR t.productId = @productId)
    )
    SELECT * FROM (SELECT t.transactionType movementCode,t.reasonCode rawReason,t.referenceNumber rawReference,
      CASE WHEN t.transactionType='OPENING' THEN 'Opening Stock'
        ELSE COALESCE(NULLIF(t.referenceNumber,''),t.referenceType,'Stock movement') END document,
      t.id docId, 'movement' docKind, t.entrySequence, COALESCE(t.postedAt,t.createdAt,t.occurredAt) posted,
      substr(t.occurredAt,1,10) date, p.productCode sku, p.name product, u.shortName unit, branch.name branch, sl.name location,
      CASE WHEN t.transactionType='REVERSAL' AND inv.id IS NOT NULL THEN 'Invoice Cancelled'
        WHEN t.referenceType='SALES_RETURN_REVERSAL' THEN 'Return Cancelled'
        WHEN t.transactionType='SALE_OUT' THEN 'Sales Invoice'
        WHEN t.transactionType='SALE_RETURN_IN' THEN 'Sales Return'
        WHEN t.transactionType='PURCHASE_IN' THEN 'Purchase'
        WHEN t.transactionType='PURCHASE_RETURN_OUT' THEN 'Purchase Return'
        WHEN t.transactionType='TRANSFER_IN' THEN 'Transfer In'
        WHEN t.transactionType='TRANSFER_OUT' THEN 'Transfer Out'
        WHEN t.transactionType='OPENING' THEN 'Opening Stock'
        WHEN t.transactionType='REVERSAL' THEN 'Reversal'
        ELSE replace(t.transactionType,'_',' ') END type,
      COALESCE(CASE WHEN t.transactionType='REVERSAL' THEN NULLIF(inv.cancellationReason,'') END,
        CASE WHEN t.referenceType='SALES_RETURN_REVERSAL' THEN NULLIF(sr.cancellationReason,'')
             WHEN t.transactionType='SALE_RETURN_IN' THEN NULLIF(sr.reason,'') END,
        CASE WHEN t.reasonCode='BULK_IMPORT' THEN 'Bulk Import' ELSE NULLIF(t.reasonCode,'') END, NULLIF(t.notes,'')) reason, t.closing - t.quantity opening, MAX(0,t.quantity) stockIn,
      MAX(0,-t.quantity) stockOut, t.closing, t.unitCost cost, COALESCE(t.totalCost, ABS(t.quantity)*t.unitCost) movementValue
    FROM movement t JOIN Product p ON p.id = t.productId JOIN Branch branch ON branch.id = t.branchId AND branch.shopId = t.shopId
    JOIN StockLocation sl ON sl.id=t.stockLocationId AND sl.shopId=t.shopId
    LEFT JOIN UnitOfMeasure u ON u.id = p.primaryUnitId
    LEFT JOIN SalesInvoice inv ON t.referenceType='SALES_INVOICE' AND t.transactionType='REVERSAL'
      AND inv.id=t.referenceId AND inv.shopId=t.shopId AND inv.branchId=t.branchId AND inv.stockLocationId=t.stockLocationId
    LEFT JOIN SalesReturn sr ON t.referenceType IN ('SALES_RETURN','SALES_RETURN_REVERSAL')
      AND sr.id=t.referenceId AND sr.shopId=t.shopId AND sr.branchId=t.branchId AND sr.stockLocationId=t.stockLocationId
    WHERE ${dateRange('t.occurredAt')}) ledger WHERE ${search('sku','product','rawReference','rawReason','movementCode','type','reason','document','location','branch')}`,
    columns: [document('Reference'), column('date', 'Stock Date'), column('posted','Posted At'), ...stockIdentity, column('type', 'Movement'),
      qty('opening', 'Opening'), qty('stockIn', 'Stock In'), qty('stockOut', 'Stock Out'), qty('closing', 'Closing'),
      money('cost', 'Unit Cost', false), money('movementValue', 'Movement Cost', false), column('reason', 'Reason')],
    defaultSort: 'date',
    metrics: productHistory ? {
      sql: `WITH scoped AS (
        SELECT t.*, substr(t.occurredAt,1,10) day FROM InventoryTransaction t
        WHERE t.shopId=@shop AND t.productId=@productId
        AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches))
        AND t.stockLocationId IN (SELECT value FROM json_each(@locations))
      ), period AS (
        SELECT *, CASE WHEN @dateFrom IS NOT NULL AND day<@dateFrom THEN 1 ELSE 0 END prior
        FROM scoped WHERE @dateTo IS NULL OR day<=@dateTo
      )
      SELECT COALESCE(SUM(CASE WHEN prior=1 OR transactionType='OPENING' THEN quantity ELSE 0 END),0) startQty,
        COALESCE(SUM(CASE WHEN prior=0 AND transactionType<>'OPENING' AND quantity>0 THEN quantity ELSE 0 END),0) receipts,
        COALESCE(SUM(CASE WHEN prior=0 AND transactionType<>'OPENING' AND quantity<0 THEN -quantity ELSE 0 END),0) issues,
        COALESCE(SUM(quantity),0) endQty,
        (SELECT MAX(COALESCE(postedAt,createdAt)) FROM scoped) lastPostedAt,
        MAX(CASE WHEN day>@today AND prior=0 THEN 1 ELSE 0 END) futureDate FROM period`,
      fields: [countMetric('startQty','Opening incl. opening entries'), countMetric('receipts','Stock In'),
        countMetric('issues','Stock Out'),countMetric('endQty','Closing Stock')]
    } : undefined,
  };
  const sql = `WITH transactions AS (
    SELECT t.*, EXISTS (SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId = t.id
      AND r.shopId = t.shopId AND r.branchId=t.branchId AND (@dateTo IS NULL OR r.occurredAt < date(@dateTo, '+1 day'))) AS reversed
    FROM InventoryTransaction t WHERE t.shopId = @shop
      AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND t.stockLocationId IN (SELECT value FROM json_each(@locations))
      AND (@productId IS NULL OR t.productId = @productId) AND (@dateTo IS NULL OR t.occurredAt < date(@dateTo, '+1 day'))
  ), balances AS (
    SELECT productId,branchId,stockLocationId,
      SUM(CASE WHEN @dateFrom IS NOT NULL AND occurredAt < @dateFrom THEN quantity ELSE 0 END) opening,
      SUM(CASE WHEN (@dateFrom IS NULL OR occurredAt >= @dateFrom) AND quantity > 0 THEN quantity ELSE 0 END) stockIn,
      SUM(CASE WHEN (@dateFrom IS NULL OR occurredAt >= @dateFrom) AND quantity < 0 THEN -quantity ELSE 0 END) stockOut,
      SUM(quantity) closing,
      SUM(CASE WHEN quantity > 0 AND NOT reversed AND reversalOfTransactionId IS NULL THEN quantity * unitCost ELSE 0 END) /
      NULLIF(SUM(CASE WHEN quantity > 0 AND NOT reversed AND reversalOfTransactionId IS NULL THEN quantity ELSE 0 END), 0) averageCost
    FROM transactions GROUP BY productId,branchId,stockLocationId
  )
  SELECT sl.id locationId, p.productCode sku, p.name product, u.shortName unit, branch.name branch, sl.name location, COALESCE(b.opening,0) opening,
    COALESCE(b.stockIn,0) stockIn, COALESCE(b.stockOut,0) stockOut, COALESCE(b.closing,0) closing,
    CASE WHEN sl.isActive=1 AND sl.allowSales=1 AND sl.locationType NOT IN ('DAMAGED_LOCATION','DAMAGED','QUARANTINE_LOCATION','TRANSIT') THEN COALESCE(b.closing,0) ELSE 0 END available, b.averageCost cost,
    CASE WHEN COALESCE(b.closing,0) = 0 THEN 0 ELSE ROUND(b.closing*b.averageCost,2) END value
  FROM Product p JOIN Shop shop ON shop.id = @shop JOIN Branch branch ON branch.shopId=shop.id AND branch.id IN (SELECT value FROM json_each(@purchaseBranches))
  JOIN StockLocation sl ON sl.branchId=branch.id AND sl.shopId=shop.id AND sl.id IN (SELECT value FROM json_each(@locations))
  LEFT JOIN balances b ON b.productId = p.id AND b.branchId=branch.id AND b.stockLocationId=sl.id
  LEFT JOIN UnitOfMeasure u ON u.id = p.primaryUnitId
  WHERE p.productType = 'GOODS' AND (p.trackInventory = 1 OR b.productId IS NOT NULL)
    AND (@productId IS NULL OR p.id = @productId) AND ${search('p.productCode', 'p.name')}`;
  return {
    sql, defaultSort: 'product', note: 'Available stock excludes inactive and non-sellable locations. On-hand stock excludes in-transit quantities. Valuation uses weighted recorded inbound costs and excludes reversed cost entries. Uncosted balances are shown without a value.',
    columns: [...stockIdentity, qty('opening', 'Opening Stock'), qty('stockIn', 'Stock In'), qty('stockOut', 'Stock Out'),
      qty('closing', 'Closing Stock'), qty('available', 'Available Stock'),
      ...(view === 'product' ? [money('cost', 'Average Unit Cost', false)] : []), money('value', 'Stock Value')],
    metrics: { sql: `SELECT COUNT(*) products, ${sum('value')} value,
      COUNT(CASE WHEN closing <> 0 AND value IS NULL THEN 1 END) uncosted FROM (${sql})`,
      fields: [countMetric('products','Product / Location Balances'), cashMetric('value','Recorded Stock Value'), countMetric('uncosted','Uncosted Balances')] },
  };
}

export function adjustmentReport(): ReportQuery {
  const sql = `SELECT DISTINCT a.id docId, 'adjustment' docKind, a.adjustmentNumber document, substr(a.occurredAt,1,10) date,
    p.productCode sku, p.name product, branch.name branch, sl.name location, a.reasonCode reason, l.systemQuantity previousQty,
    l.differenceQuantity adjustmentQty, l.systemQuantity + l.differenceQuantity newQty,
    ROUND(l.differenceQuantity*l.unitCost,2) value, NULL actor,
    CASE WHEN a.status = 'REVERSED' OR EXISTS (SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId = t.id)
      THEN 'REVERSED' ELSE a.status END status
  FROM InventoryAdjustment a JOIN InventoryAdjustmentLine l ON l.adjustmentId = a.id
  JOIN Product p ON p.id = l.productId JOIN InventoryTransaction t ON t.referenceType = 'INVENTORY_ADJUSTMENT'
    AND t.referenceId = a.id AND t.productId = l.productId
  JOIN Branch branch ON branch.id = t.branchId AND branch.shopId = t.shopId
  JOIN StockLocation sl ON sl.id=t.stockLocationId AND sl.shopId=t.shopId
  WHERE t.shopId = @shop AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND t.stockLocationId IN (SELECT value FROM json_each(@locations))
    AND a.branchId = t.branchId AND a.status IN ('POSTED','REVERSED') AND ${dateRange('a.occurredAt')}
    AND (@productId IS NULL OR p.id = @productId) AND ${search('a.adjustmentNumber', 'p.name', 'p.productCode', 'a.reasonCode')}`;
  return { sql, columns: [document('Adjustment No.'), column('date','Date'), column('product','Product'),
    column('branch','Branch'), column('location','Warehouse'), column('reason','Reason'), qty('previousQty','Previous Qty'),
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
    p.name party, ${purchase ? 'p.gstNumber' : "CASE WHEN json_valid(" + (isReturn?'originalInvoice':'i') + ".taxIdentitySnapshot) THEN json_extract(" + (isReturn?'originalInvoice':'i') + ".taxIdentitySnapshot,'$.customerGstin') END"} gstin, ${purchase ? 'NULL' : "CASE WHEN json_valid(" + (isReturn?'originalInvoice':'i') + ".taxIdentitySnapshot) THEN json_extract(" + (isReturn?'originalInvoice':'i') + ".taxIdentitySnapshot,'$.placeOfSupply') ELSE " + (isReturn?'originalInvoice':'i') + ".placeOfSupply END"} place,
    ${lines ? 'l.productId' : 'NULL'} productId, ${lines ? 'l.' + (isReturn ? 'hsnSnapshot' : 'hsnSacCodeSnapshot') : 'NULL'} hsn,
    ${field('taxableAmount')} taxable, ${field('cgstTotal','cgstAmount')} cgst,
    ${field('sgstTotal','sgstAmount')} sgst, NULL utgst,
    ${field('igstTotal','igstAmount')} igst, ${field('cessTotal','cessAmount')} cess
    FROM ${header} i JOIN ${party} p ON p.id = i.${party.toLowerCase()}Id
    ${isReturn?'JOIN SalesInvoice originalInvoice ON originalInvoice.id=i.salesInvoiceId AND originalInvoice.shopId=i.shopId AND originalInvoice.branchId=i.branchId':''}
    ${lines ? `JOIN ${header}Line l ON l.${lineFk} = i.id` : ''}
    WHERE i.shopId = @shop AND i.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND i.stockLocationId IN (SELECT value FROM json_each(@locations)) AND i.status = 'POSTED' AND ${dateRange('i.' + date)}`;
}

export function gstReport(view: string): ReportQuery {
  const hsn = view === 'hsn';
  const tax = view === 'sales' ? taxSource('sale',false) : view === 'purchase' ? taxSource('purchase',false) :
    view === 'notes' ? `${taxSource('return',false)} UNION ALL
      SELECT n.id, 'note', n.number, substr(n.postedAt,1,10), c.name, NULL, NULL, NULL, NULL,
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
      : [document('Document No.'),column('date','Date'),column('party','Party'),column('gstin','GSTIN (Recorded / Purchase Master)'),
        column('place','Place of Supply'), ...amounts],
    defaultSort: hsn ? 'hsn' : 'date',
    note: view === 'notes'
      ? 'Sales return GST is shown as a credit. Commercial notes are branch-level, store a total only, and have no recorded tax identity or warehouse allocation.'
      : 'Sales and returns use the original invoice tax identity snapshot where available; older missing GSTIN snapshots remain blank. Purchase GSTIN uses the current supplier master; purchase place of supply and separate UTGST are unavailable. Cess is separate.',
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
  WHERE r.shopId = @shop AND r.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND r.stockLocationId IN (SELECT value FROM json_each(@locations)) AND r.status IN ('POSTED','CANCELLED') AND (@documentId IS NULL OR r.id = @documentId)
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

/** Read-only transfer register; both endpoints must be within the authorized report scope. */
export function transferReport(view: string): ReportQuery {
 const received="COALESCE((SELECT SUM(r.quantity) FROM StockTransferReceiptLine r WHERE r.lineId=l.id),0)";
 const settled="COALESCE((SELECT SUM(CAST(json_extract(e.reason,'$.quantity') AS REAL)) FROM StockTransferEvent e JOIN StockTransferDiscrepancyDecision d ON d.reportEventId=e.id AND d.decision='APPROVED' WHERE e.transferId=t.id AND e.action='DISCREPANCY' AND json_extract(e.reason,'$.lineId')=l.id),0)";
 const remaining="CASE WHEN t.status IN ('DISPATCHED','PARTIALLY_RECEIVED') THEN ROUND(l.quantity-"+received+"-"+settled+",l.decimalPlaces) ELSE 0 END";
 const sql=`SELECT t.transferNumber reference, substr(t.createdAt,1,10) date, sb.name sourceBranch, s.name sourceLocation, db.name destinationBranch,d.name destinationLocation,
 l.productCode sku,l.productName product,l.uom unit,l.quantity requested,${received} received,${settled} settled,${remaining} transit, ROUND((${remaining})*l.unitCost,2) transitValue,t.status
 FROM StockTransfer t JOIN StockTransferLine l ON l.transferId=t.id JOIN StockLocation s ON s.id=t.sourceLocationId JOIN StockLocation d ON d.id=t.destinationLocationId
 JOIN Branch sb ON sb.id=s.branchId JOIN Branch db ON db.id=d.branchId
 WHERE t.shopId=@shop AND s.id IN (SELECT value FROM json_each(@locations)) AND d.id IN (SELECT value FROM json_each(@locations))
 AND ${dateRange('t.createdAt')} AND ${search('t.transferNumber','l.productCode','l.productName','sb.name','db.name','s.name','d.name')}
 ${view==='transit'?'AND ('+remaining+')>0':view==='reversal'?"AND t.status='REVERSED'":view==='discrepancy'?"AND EXISTS(SELECT 1 FROM StockTransferEvent e WHERE e.transferId=t.id AND e.action='DISCREPANCY' AND json_extract(e.reason,'$.lineId')=l.id)":''}`;
 return {sql, defaultSort:'date', note:'Current lifecycle status; date filter selects transfer creation dates. Received and settled are historical quantities; reversed transfers have zero transit. Both endpoints must be in scope.',
 columns:[column('reference','Transfer No.'),column('date','Date'),column('sourceBranch','Source Branch'),column('sourceLocation','Source Warehouse'),column('destinationBranch','Destination Branch'),column('destinationLocation','Destination Warehouse'),column('sku','SKU'),column('product','Product'),column('unit','Unit'),qty('requested','Requested'),qty('received','Received'),qty('settled','Settled'),qty('transit','In Transit'),money('transitValue','Transit Value'),status]};
}

import { cashMetric, column, countMetric, dateRange, document, matches, money, qty, salesperson, search, sum } from './report-queries';
import type { ReportQuery } from './report-queries';

// Allocate only the header-to-lines difference. Cumulative paise rounding preserves the invoice total.
function lineShare(invoiceId: string) {
  const ordered = `PARTITION BY ${invoiceId} ORDER BY l.id`;
  const total = `SUM(ROUND(l.lineTotal * 100)) OVER (PARTITION BY ${invoiceId})`;
  const running = `SUM(ROUND(l.lineTotal * 100)) OVER (${ordered} ROWS UNBOUNDED PRECEDING)`;
  const difference = `(ROUND(i.grandTotal * 100) - ${total})`;
  return `(ROUND(l.lineTotal * 100) + COALESCE(
    ROUND(${difference} * ${running} / NULLIF(${total}, 0)) -
    ROUND(${difference} * (${running} - ROUND(l.lineTotal * 100)) / NULLIF(${total}, 0)),
    CASE WHEN ROW_NUMBER() OVER (${ordered}) = 1 THEN ${difference} ELSE 0 END)) / 100.0`;
}

export function salesSource(lines: boolean, withCost = false): string {
  const invoicedItems = lines ? `
    ${withCost ? 'l.inventoryTransactionId AS costId, i.branchId AS costBranch,' : ''}
    l.productId, l.productNameSnapshot AS product, l.productCodeSnapshot AS sku,
    p.brandId, COALESCE(b.name, 'Unassigned') AS brand,
    p.defaultSupplierId AS mappedSupplierId, COALESCE(s.name, 'Unassigned') AS mappedSupplier,
    l.quantity AS quantity, l.unitNameSnapshot AS unit, COALESCE(l.baseQuantity, l.quantity) AS baseQty,
    l.discountAmount + l.invoiceDiscountAllocation AS discount, l.taxableAmount AS taxable,
    l.cgstAmount + l.sgstAmount + l.igstAmount AS gst,
    ${lineShare('i.id')} AS gross, 0 AS returned
  ` : `
    NULL AS productId, NULL AS product, NULL AS sku, NULL AS brandId, NULL AS brand,
    NULL AS mappedSupplierId, NULL AS mappedSupplier, NULL AS quantity, NULL AS unit, NULL AS baseQty,
    i.lineDiscountTotal + i.invoiceDiscountTotal AS discount, i.taxableAmount AS taxable,
    i.cgstTotal + i.sgstTotal + i.igstTotal AS gst, i.grandTotal AS gross, 0 AS returned
  `;
  const returnedItems = lines ? `
    ${withCost ? 'il.inventoryTransactionId, i.branchId,' : ''}
    l.productId, l.productNameSnapshot, l.skuSnapshot, p.brandId, COALESCE(b.name, 'Unassigned'),
    p.defaultSupplierId, COALESCE(s.name, 'Unassigned'), -l.returnedQty, l.unitSnapshot,
    -l.returnedQty * COALESCE(1.0 * il.baseQuantity / il.quantity, 1),
    -l.discountAmount, -l.taxableAmount, -(l.cgstAmount + l.sgstAmount + l.igstAmount), 0, l.lineTotal + l.roundOff
  ` : `NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
    -r.discountTotal, -r.taxableAmount, -(r.cgstTotal + r.sgstTotal + r.igstTotal), 0, r.grandTotal`;
  const productJoin = `LEFT JOIN Product p ON p.id = l.productId
    LEFT JOIN Brand b ON b.id = p.brandId LEFT JOIN Supplier s ON s.id = p.defaultSupplierId`;
  return `
    SELECT * FROM (
      SELECT i.id AS docId, 'sale' AS docKind, i.invoiceNumber AS document, i.invoiceNumber AS original,
        i.invoiceDate AS date, c.id AS partyId, c.name AS party, ${salesperson} AS salesperson, ${invoicedItems}
      FROM SalesInvoice i JOIN Customer c ON c.id = i.customerId LEFT JOIN SalesOrder o ON o.invoiceId = i.id AND o.shopId=i.shopId AND o.branchId=i.branchId
      ${lines ? `JOIN SalesInvoiceLine l ON l.salesInvoiceId = i.id ${productJoin}` : ''}
      WHERE i.shopId = @shop AND i.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND i.stockLocationId IN (SELECT value FROM json_each(@locations)) AND i.status = 'POSTED' AND (@documentId IS NULL OR i.id = @documentId)
        AND ${dateRange('i.invoiceDate')}

      UNION ALL
      SELECT r.id, 'return', r.returnNumber, i.invoiceNumber, r.returnDate, c.id, c.name, ${salesperson}, ${returnedItems}
      FROM SalesReturn r JOIN SalesInvoice i ON i.id = r.salesInvoiceId AND i.shopId=r.shopId AND i.branchId=r.branchId JOIN Customer c ON c.id = r.customerId
      LEFT JOIN SalesOrder o ON o.invoiceId = i.id AND o.shopId=i.shopId AND o.branchId=i.branchId
      ${lines ? `JOIN SalesReturnLine l ON l.salesReturnId = r.id
        JOIN SalesInvoiceLine il ON il.id = l.salesInvoiceLineId ${productJoin}` : ''}
      WHERE r.shopId = @shop AND r.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND r.stockLocationId IN (SELECT value FROM json_each(@locations)) AND r.status = 'POSTED' AND (@documentId IS NULL OR r.id = @documentId)
        AND ${dateRange('r.returnDate')}
    ) WHERE (@productId IS NULL OR productId = @productId)
      AND ${matches('party','party')} AND ${matches('salesperson','salesperson')}
      AND ${search('document', 'original', 'party', 'salesperson', 'product', 'sku', 'brand', 'mappedSupplier')}
  `;
}

// Aggregate the filtered result before pagination. Compare taxable values per base unit.
function productRates(kind: 'sale' | 'purchase') {
  return `CASE WHEN SUM(baseQty)>0 THEN ROUND(SUM(taxable)*1.0/SUM(baseQty),2) END avgRate,
    (SELECT ROUND(SUM(taxable)*1.0/NULLIF(SUM(baseQty),0),2) FROM matched
      WHERE docKind='${kind}' GROUP BY docId, date, document
      ORDER BY date DESC, document DESC, docId DESC LIMIT 1) lastRate`;
}

export function salesReport(view: string, product: boolean): ReportQuery {
  const lines = product || ['product', 'supplier', 'brand', 'item-lines'].includes(view);
  const source = salesSource(lines, product);
  const cost = `CASE WHEN COUNT(*)=COUNT(CASE WHEN unitCost>0 THEN 1 END)
    THEN ROUND(SUM(taxable)-SUM(baseQty*unitCost),2) END`;
  const metrics = {
    sql: `WITH matched AS (${source})
      SELECT ${product ? `${productRates('sale')}, ${cost} gp,
        CASE WHEN SUM(taxable)>0 THEN ROUND(100.0*(${cost})/SUM(taxable),2) END gpPercent,` : ''}
      COALESCE(${sum('gross')}, 0) gross, COALESCE(${sum('returned')}, 0) returned,
      COALESCE(${sum('gross - returned')}, 0) net, COUNT(DISTINCT CASE WHEN docKind = 'sale' THEN docId END) invoices
      FROM matched m ${product ? `LEFT JOIN InventoryTransaction tx
        ON tx.id=m.costId AND tx.productId=m.productId AND tx.shopId=@shop
        AND tx.branchId=m.costBranch AND tx.transactionType='SALE_OUT'` : ''}`,
    fields: [cashMetric('gross', 'Gross Sales'), cashMetric('returned', 'Returns'),
      cashMetric('net', 'Net Sales'), countMetric('invoices', 'Invoices'),
      ...(product ? [cashMetric('avgRate','Avg Sale / Base Unit'),cashMetric('lastRate','Last Sale / Base Unit'),
        cashMetric('gp','Est. Gross Profit'),countMetric('gpPercent','Est. GP %')] : [])],
  };
  const moneyColumns = [money('discount', 'Discount'), money('taxable', 'Taxable Amount'), money('gst', 'GST'),
    money('gross', 'Gross'), money('returned', 'Returns'), money('net', 'Net Total')];

  if (view === 'invoice' || view === 'item-lines') return {
    sql: `SELECT *, ROUND(gross - returned, 2) AS net FROM (${source})`,
    columns: [document('Invoice / Credit Note'), column('date', 'Date'), column('party', 'Customer'),
      column('salesperson', 'Salesperson'), ...(lines ? [column('sku','Item Code'), column('product', 'Product'), qty('quantity', 'Qty'), column('unit', 'Unit'), ...(product && view === 'item-lines' ? [qty('baseQty', 'Qty (Base)', true)] : [])] : []),
      ...moneyColumns],
    defaultSort: 'date', metrics,
    note: product ? 'Rates exclude tax. Average includes returns. Last uses the latest invoice date, then document number. Estimated GP uses recorded sale costs and is unavailable for missing or zero cost.' : 'Invoices are dated by invoice date and credits by return date. Posted returns reduce net sales. Standalone commercial notes appear in the Credit and Debit Note Report.',
  };

  const group = {
    customer: ['partyId', 'party', 'Customer'], salesperson: ['salesperson', 'salesperson', 'Salesperson'],
    product: ['productId', 'product', 'Product'], supplier: ['mappedSupplierId', 'mappedSupplier', 'Mapped Supplier'],
    brand: ['brandId', 'brand', 'Brand'],
  }[view];
  if (!group) throw new Error('Sales report view is unavailable.');
  const [key, label, heading] = group;
  return {
    sql: `SELECT MAX(${label}) AS label, MAX(sku) AS sku, COUNT(DISTINCT CASE WHEN docKind = 'sale' THEN docId END) invoices,
      SUM(baseQty) AS quantity, SUM(CASE WHEN docKind='sale' THEN baseQty ELSE 0 END) soldQty, SUM(CASE WHEN docKind='return' THEN -baseQty ELSE 0 END) returnQty, ${sum('discount')} AS discount, ${sum('taxable')} AS taxable, ${sum('gst')} AS gst,
      ${sum('gross')} AS gross, ${sum('returned')} AS returned, ${sum('gross - returned')} AS net
      FROM (${source}) GROUP BY ${key}`,
    columns: [column('label', heading), ...(view === 'product' ? [column('sku', 'SKU'), qty('soldQty','Sold Qty (Base)'), qty('returnQty','Returned Qty (Base)'), qty('quantity', 'Net Qty (Base Unit)')] : []),
      qty('invoices', 'Invoices'), ...moneyColumns],
    defaultSort: 'net', metrics,
    note: view === 'supplier' ? 'Grouping uses the current supplier tagged on each product master. Supplier-origin stock tracing is pending.'
      : view === 'brand' ? 'Brand grouping uses the current product master assignment.' : undefined,
  };
}

export function purchaseSource(lines: boolean): string {
  return `
    SELECT * FROM (
      SELECT i.id docId, 'purchase' docKind, i.purchaseNumber document, i.supplierInvoiceNumber original,
        i.invoiceDate date, s.id partyId, s.name party,
        ${lines ? `l.productId, l.productCodeSnapshot sku, l.productNameSnapshot product,
          l.quantity quantity, COALESCE(l.baseQuantity,l.quantity) baseQty, l.unitNameSnapshot unit,
          l.taxableAmount taxable, l.cgstAmount + l.sgstAmount + l.igstAmount gst, ${lineShare('i.id')} total`
          : `NULL productId, NULL sku, NULL product, NULL quantity, NULL baseQty, NULL unit,
          i.taxableAmount taxable, i.cgstTotal + i.sgstTotal + i.igstTotal gst, i.grandTotal total`}
      FROM PurchaseInvoice i JOIN Supplier s ON s.id = i.supplierId
      ${lines ? 'JOIN PurchaseInvoiceLine l ON l.purchaseInvoiceId = i.id' : ''}
      WHERE i.shopId = @shop AND i.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND i.stockLocationId IN (SELECT value FROM json_each(@locations)) AND i.status = 'POSTED' AND (@documentId IS NULL OR i.id = @documentId)
        AND ${dateRange('i.invoiceDate')}
    ) WHERE (@productId IS NULL OR productId = @productId) AND ${matches('party','party')}
      AND ${search('document', 'original', 'party', 'sku', 'product')}
  `;
}

export function purchaseReport(view: string, product: boolean): ReportQuery {
  const lines = product || view === 'product' || view === 'item-lines';
  const source = purchaseSource(lines);
  const metrics = {
    sql: `WITH matched AS (${source}), balances AS (
      SELECT supplierId, ${sum('creditAmount - debitAmount')} amount FROM SupplierLedgerEntry
      WHERE shopId = @shop AND branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND supplierId IN (SELECT partyId FROM matched)
      GROUP BY supplierId HAVING amount > 0
    ) SELECT ${product ? productRates('purchase') + ',' : ''} COALESCE(${sum('total')}, 0) gross, NULL returned, COALESCE(${sum('total')}, 0) net,
      COALESCE((SELECT ${sum('amount')} FROM balances), 0) payable FROM matched`,
    fields: [cashMetric('gross', 'Purchases'), cashMetric('returned', 'Purchase Returns (Pending)'),
      cashMetric('net', 'Net Recorded Purchases'), cashMetric('payable', 'Current Supplier Payable'),
      ...(product ? [cashMetric('avgRate','Avg Purchase / Base Unit'), cashMetric('lastRate','Last Purchase / Base Unit')] : [])],
  };
  const amounts = [money('taxable', 'Taxable Amount'), money('gst', 'GST'), money('total', 'Total')];
  const note = (product ? 'Rates exclude tax. Last uses invoice date, then document number. ' : '') + 'Supplier payable is the current branch-level ledger balance (not warehouse allocated) for suppliers in this report. Purchase-return posting is pending.';
  if (view === 'invoice' || view === 'item-lines') return {
    sql: source, defaultSort: 'date', note, metrics,
    columns: [document('Purchase No.'), column('original', 'Supplier Invoice'), column('date', 'Date'), column('party', 'Supplier'),
      ...(lines ? [column('sku','Item Code'), column('product', 'Product'), qty('quantity', 'Qty'), column('unit', 'Unit'), ...(product && view === 'item-lines' ? [qty('baseQty', 'Qty (Base)', true)] : [])] : []), ...amounts],
  };
  const productView = view === 'product';
  return {
    sql: `SELECT MAX(${productView ? 'product' : 'party'}) label, MAX(sku) sku, SUM(baseQty) quantity,
      COUNT(DISTINCT docId) invoices, ${sum('taxable')} taxable, ${sum('gst')} gst, ${sum('total')} total
      FROM (${source}) GROUP BY ${productView ? 'productId' : 'partyId'}`,
    columns: [column('label', productView ? 'Product' : 'Supplier'),
      ...(productView ? [column('sku', 'SKU'), qty('quantity', 'Qty (Base Unit)')] : []), qty('invoices', 'Invoices'), ...amounts],
    defaultSort: 'total', metrics, note,
  };
}


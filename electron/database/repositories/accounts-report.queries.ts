import { cashMetric, column, countMetric, dateRange, document, matches, money, qty, salesperson, search, status, sum } from './report-queries';
import type { ReportQuery } from './report-queries';

function invoiceOutstanding(useDate: boolean): string {
  return `SELECT *, CASE WHEN due IS NULL THEN NULL
    ELSE MAX(0,CAST(julianday(@today)-julianday(due) AS INTEGER)) END overdueDays
  FROM (
    SELECT i.id docId, 'sale' docKind, 'Customer' partyType, c.name party, i.invoiceNumber document,
      i.invoiceDate date, i.dueDate due, i.grandTotal total, i.paidAmount payments,
      COALESCE((SELECT SUM(appliedPaise)/100.0 FROM SalesReturn r WHERE r.salesInvoiceId = i.id AND r.branchId=i.branchId AND r.shopId=i.shopId AND r.status = 'POSTED'),0) adjustments,
      i.outstandingAmount outstanding
    FROM SalesInvoice i JOIN Customer c ON c.id = i.customerId
    WHERE i.shopId=@shop AND i.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND i.status='POSTED' AND i.outstandingAmount > 0 AND c.isWalkIn = 0
    UNION ALL
    SELECT i.id, 'purchase', 'Supplier', s.name, i.purchaseNumber, i.invoiceDate, i.dueDate,
      i.grandTotal, i.paidAmount, NULL, i.outstandingAmount
    FROM PurchaseInvoice i JOIN Supplier s ON s.id=i.supplierId
    WHERE i.shopId=@shop AND i.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND i.status='POSTED' AND i.outstandingAmount > 0
   ) WHERE ${matches('party','party')} AND ${search('party','document','partyType')} ${useDate ? `AND ${dateRange('date')}` : ''}`;
}

export function outstandingReport(view: string): ReportQuery {
  const invoice = view === 'invoice';
  const aging = view === 'aging';
  if (invoice || aging) {
    const source = invoiceOutstanding(invoice);
    const financial = [money('total','Invoice Amount'),money('payments','Payments'),money('adjustments','Adjustments'),money('outstanding','Outstanding')];
    return invoice ? {
      sql: source, defaultSort: 'overdueDays',
      columns: [column('partyType','Party Type'), column('party','Party'), document('Invoice No.'), column('date','Invoice Date'),
        column('due','Due Date'), ...financial, qty('overdueDays','Overdue Days')],
      metrics: {sql: `SELECT COUNT(*) invoices, ${sum('outstanding')} outstanding,
        ${sum('CASE WHEN overdueDays > 0 THEN outstanding ELSE 0 END')} overdue FROM (${source})`,
        fields: [countMetric('invoices','Open Invoices'),cashMetric('outstanding','Invoice Outstanding'),cashMetric('overdue','Overdue')]},
      note: 'Invoice balances are current. The date filter selects invoice dates. Supplier-account payments are reflected in the supplier ledger where they are not allocated to invoices.',
    } : {
      sql: `SELECT partyType, ${sum('CASE WHEN overdueDays = 0 THEN outstanding ELSE 0 END')} current,
        ${sum('CASE WHEN overdueDays BETWEEN 1 AND 30 THEN outstanding ELSE 0 END')} days30,
        ${sum('CASE WHEN overdueDays BETWEEN 31 AND 60 THEN outstanding ELSE 0 END')} days60,
        ${sum('CASE WHEN overdueDays BETWEEN 61 AND 90 THEN outstanding ELSE 0 END')} days90,
        ${sum('CASE WHEN overdueDays > 90 THEN outstanding ELSE 0 END')} days91,
        ${sum('CASE WHEN overdueDays IS NULL THEN outstanding ELSE 0 END')} undated,
        ${sum('outstanding')} outstanding FROM (${source}) GROUP BY partyType`,
      columns: [column('partyType','Party Type'),money('current','Current'),money('days30','1–30 days'),money('days60','31–60 days'),
        money('days90','61–90 days'),money('days91','91+ days'),money('undated','No Due Date'),money('outstanding','Outstanding')],
      defaultSort: 'partyType',
      note: 'Aging uses posted invoice balances and recorded due dates. Unallocated receipts, opening balances and standalone notes remain in the party ledgers.',
    };
  }
  const customer = view === 'customer';
  const entity = customer ? 'Customer' : 'Supplier';
  const fk = entity.toLowerCase() + 'Id';
  const ledgerAmount = customer ? 'l.debitAmount - l.creditAmount' : 'l.creditAmount - l.debitAmount';
  const sql = `WITH ledger AS (
    SELECT l.${fk} partyId, ${sum(ledgerAmount)} outstanding FROM ${entity}LedgerEntry l
    WHERE l.shopId=@shop AND l.branchId IN (SELECT value FROM json_each(@purchaseBranches)) GROUP BY l.${fk}
  ), invoices AS (
    SELECT i.${fk} partyId, ${sum('i.outstandingAmount')} invoiceDue FROM ${customer ? 'SalesInvoice' : 'PurchaseInvoice'} i
    WHERE i.shopId=@shop AND i.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND i.status='POSTED' GROUP BY i.${fk}
  )
  SELECT p.name party, p.${entity.toLowerCase()}Code code, COALESCE(i.invoiceDue,0) invoiceDue,
    ROUND(COALESCE(l.outstanding,0)-COALESCE(i.invoiceDue,0),2) otherBalance, COALESCE(l.outstanding,0) outstanding
  FROM ${entity} p LEFT JOIN ledger l ON l.partyId=p.id LEFT JOIN invoices i ON i.partyId=p.id
  WHERE ${customer ? 'p.shopId=@shop AND p.isWalkIn=0 AND' : ''}
    (COALESCE(l.outstanding,0) <> 0 OR COALESCE(i.invoiceDue,0) <> 0)
    AND ${matches('p.name','party')} AND ${search('p.name', 'p.' + entity.toLowerCase() + 'Code')}`;
  return {
    sql, defaultSort: 'outstanding',
    columns: [column('code','Party Code'),column('party',entity),money('invoiceDue','Invoice Outstanding'),
      money('otherBalance','Account-Level Difference'),money('outstanding','Ledger Balance')],
    note: 'The account-level difference bridges invoice balances to the current ledger. It can include opening balances, receipts, credits or notes without invoice allocation.',
    metrics: {
      sql: `SELECT COUNT(*) parties, ${sum('CASE WHEN outstanding > 0 THEN outstanding ELSE 0 END')} due,
        ${sum('CASE WHEN outstanding < 0 THEN -outstanding ELSE 0 END')} credits FROM (${sql})`,
      fields: [countMetric('parties','Parties'), cashMetric('due',customer ? 'Receivables' : 'Payables'), cashMetric('credits','Credit Balances')],
    },
  };
}

export function collectionReport(view: string): ReportQuery {
  const sql = `SELECT * FROM (
    SELECT p.id docId, 'receipt' docKind, COALESCE(p.referenceNumber,p.id) document, i.invoiceNumber original,
      COALESCE(m.transactionDate,p.paymentDate) date, c.id partyId, c.name party, ${salesperson} salesperson,
      COALESCE(m.mode,p.paymentMode) mode, a.id accountId, a.name account, COALESCE(m.reference,p.referenceNumber) reference,
      COALESCE(m.amountPaise / 100.0,p.amount) amount, p.amount allocated, 0 unallocated
    FROM SalesPayment p JOIN SalesInvoice i ON i.id=p.salesInvoiceId JOIN Customer c ON c.id=i.customerId
    LEFT JOIN SalesOrder o ON o.invoiceId=i.id AND o.shopId=i.shopId AND o.branchId=i.branchId LEFT JOIN BankMovement m ON m.paymentId=p.id AND m.branchId=i.branchId
    LEFT JOIN BankAccount a ON a.id=m.accountId AND a.shopId=i.shopId
    WHERE i.shopId=@shop AND i.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND i.status='POSTED' AND p.status='CAPTURED' AND p.paymentMode <> 'CREDIT'
      AND NOT EXISTS (SELECT 1 FROM BankMovement rev WHERE rev.reversalOf=m.id)
    UNION ALL
    SELECT l.id, 'receipt', COALESCE(l.referenceNumber,l.id), NULL,
      COALESCE(m.transactionDate,substr(l.occurredAt,1,10)), c.id, c.name, 'Unassigned',
      m.mode, a.id, a.name, m.reference, l.creditAmount, 0, l.creditAmount
    FROM CustomerLedgerEntry l JOIN Customer c ON c.id=l.customerId
    LEFT JOIN BankMovement m ON m.customerReceiptId=l.id AND m.branchId=l.branchId LEFT JOIN BankAccount a ON a.id=m.accountId AND a.shopId=l.shopId
    WHERE l.shopId=@shop AND l.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND l.entryType='RECEIPT' AND l.referenceType IN ('CUSTOMER_ADVANCE','ACCOUNT_PAYMENT')
      AND NOT EXISTS (SELECT 1 FROM BankMovement rev WHERE rev.reversalOf=m.id)
    ) WHERE ${dateRange('date')} AND ${matches('party','party')} AND ${matches('salesperson','salesperson')}
    AND (@paymentMode = '' OR mode = @paymentMode) AND ${search('document','original','party','salesperson','mode','account','reference')}`;
  const amounts = [money('amount','Amount'),money('allocated','Allocated'),money('unallocated','Unallocated')];
  const metrics = {sql: `SELECT COUNT(*) receipts, ${sum('amount')} amount, ${sum('allocated')} allocated,
      ${sum('unallocated')} unallocated FROM (${sql})`,
    fields: [countMetric('receipts','Receipts'),cashMetric('amount','Collections'),cashMetric('allocated','Allocated'),cashMetric('unallocated','Unallocated')]};
  const note = 'Collections include active non-credit receipts. Account-level receipts have no invoice allocation. Some older receipts have no bank account or payment mode recorded.';
  if (view === 'payment') return {
    sql, defaultSort: 'date', note, metrics,
    columns: [document('Receipt No.'),column('date','Date'),column('party','Customer'),column('salesperson','Salesperson'),
      column('mode','Payment Mode'),column('account','Bank / Cash Account'),column('reference','Reference'), ...amounts],
  };
  const group = {
    customer: ['partyId','party','Customer'], salesperson: ['salesperson','salesperson','Salesperson'],
    mode: ['mode','mode','Payment Mode'], bank: ['accountId','account','Bank / Cash Account'],
  }[view];
  if (!group) throw new Error('Collection report view is unavailable.');
  const [key,label,heading] = group;
  return {
    sql: `SELECT COALESCE(MAX(${label}), 'Not recorded') label, COUNT(*) receipts,
      ${sum('amount')} amount, ${sum('allocated')} allocated, ${sum('unallocated')} unallocated FROM (${sql}) GROUP BY ${key}`,
    columns: [column('label',heading),qty('receipts','Receipts',true), ...amounts], defaultSort: 'amount', metrics, note,
  };
}

export function notesReport(view: string): ReportQuery {
  const sql = `SELECT * FROM (
    SELECT n.id docId, 'note' docKind, n.number document, substr(COALESCE(n.postedAt,n.createdAt),1,10) date,
      n.kind type, c.id partyId, c.name party, NULL original, n.reason, NULL taxable, NULL gst, n.amountPaise/100.0 total,
      n.status
    FROM CommercialNote n JOIN Customer c ON c.id=n.customerId WHERE n.shopId=@shop AND n.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND n.number IS NOT NULL
    UNION ALL
    SELECT r.id, 'return', r.returnNumber, r.returnDate, 'CREDIT', c.id, c.name, i.invoiceNumber,
      r.reason, r.taxableAmount, ROUND(r.cgstTotal+r.sgstTotal+r.igstTotal,2), r.grandTotal, r.status
    FROM SalesReturn r JOIN SalesInvoice i ON i.id=r.salesInvoiceId AND i.shopId=r.shopId AND i.branchId=r.branchId JOIN Customer c ON c.id=r.customerId
    WHERE r.shopId=@shop AND r.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND r.returnNumber IS NOT NULL
    ) WHERE ${dateRange('date')} AND ${matches('party','party')} AND ${search('document','party','original','reason')}
    ${view === 'credit' ? "AND type='CREDIT'" : view === 'debit' ? "AND type='DEBIT'" : ''}`;
  const count = `SELECT COUNT(*) documents, ${sum("CASE WHEN type='CREDIT' THEN total ELSE 0 END")} credits,
    ${sum("CASE WHEN type='DEBIT' THEN total ELSE 0 END")} debits FROM (${sql}) WHERE status='POSTED'`;
  const metrics = { sql: count, fields: [countMetric('documents','Posted Notes'),cashMetric('credits','Posted Credits'),cashMetric('debits','Posted Debits')] };
  const note = 'Sales return credits and commercial notes are separate documents. Commercial notes store a total without an invoice or a tax breakdown. Summary values include posted notes only.';
  return view === 'customer' ? {
    sql: `SELECT MAX(party) party, COUNT(*) documents,
      ${sum("CASE WHEN type='CREDIT' THEN total ELSE 0 END")} credits,
      ${sum("CASE WHEN type='DEBIT' THEN total ELSE 0 END")} debits
      FROM (${sql}) WHERE status='POSTED' GROUP BY partyId`,
    columns: [column('party','Customer'),qty('documents','Posted Notes',true),money('credits','Credits'),money('debits','Debits')],
    defaultSort: 'party', metrics, note,
  } : {
    sql, columns: [document('Note No.'),column('date','Date'),column('type','Type'),column('party','Party'),
      column('original','Original Invoice'),column('reason','Reason'),money('taxable','Taxable Amount'),
      money('gst','GST'),money('total','Total'),status], defaultSort: 'date', metrics, note, totalPredicate: "status = 'POSTED'",
  };
}

import { getDatabaseConnection } from '../database-connection';
import { inventoryReadBranchIds, type InventoryBranchScope } from './inventory-branch-scope';
import { toPaise } from '../../../shared/models/sales-return';
import type {
  ReturnableInvoice, ReturnableLine, ReturnAmounts, ReturnInvoiceOption, SalesReturn,
  SalesReturnFilter, SalesReturnLine, SalesReturnSummary,
} from '../../../shared/models/sales-return';

export interface ReturnInvoiceRow extends ReturnInvoiceOption {
  customerId: string;
  isWalkIn: number;
  salesOrderId: string | null;
  stockLocationId: string | null;
  outstandingAmount: number;
  grandTotal: number;
  roundOff: number;
}

const invoiceFields = 'i.id, i.invoiceNumber, i.invoiceDate, c.name AS customerName';
const returnFields = 'r.*, i.invoiceNumber, c.name AS customerName, sl.name AS stockLocationName';
const returnJoin = 'FROM SalesReturn r JOIN SalesInvoice i ON i.id = r.salesInvoiceId AND i.shopId=r.shopId AND i.branchId=r.branchId JOIN Customer c ON c.id = r.customerId LEFT JOIN StockLocation sl ON sl.id = r.stockLocationId';
const searchTerm = (search?: string) => '%' + (search || '').trim().replace(/[!%_]/g, '!$&') + '%';

export class SalesReturnRepository {
  constructor(private readonly scope?: InventoryBranchScope) {}
  private branches(shopId: string): string { return JSON.stringify(inventoryReadBranchIds(shopId, this.scope)); }
  private get db() { return getDatabaseConnection(); }

  list(shopId: string, filter: SalesReturnFilter = {}): SalesReturnSummary[] {
    const search = searchTerm(filter.search);
    const status = filter.status === 'ALL' ? null : filter.status ?? null;
    return this.db.prepare(`SELECT ${returnFields} ${returnJoin}
      WHERE r.shopId = @shopId AND r.branchId IN (SELECT value FROM json_each(@branches)) AND (@status IS NULL OR r.status = @status)
      AND (@fromDate IS NULL OR r.returnDate >= @fromDate) AND (@toDate IS NULL OR r.returnDate <= @toDate)
      AND (COALESCE(r.returnNumber, '') LIKE @search ESCAPE '!' OR i.invoiceNumber LIKE @search ESCAPE '!'
        OR c.name LIKE @search ESCAPE '!')
      ORDER BY r.returnDate DESC, r.createdAt DESC, r.id`).all({
      shopId, branches: this.branches(shopId), status, search, fromDate: filter.dateFrom || null, toDate: filter.dateTo || null,
    }) as SalesReturnSummary[];
  }

  get(shopId: string, id: string): SalesReturn {
    const header = this.db.prepare(`SELECT ${returnFields} ${returnJoin} WHERE r.shopId = ? AND r.id = ? AND r.branchId IN (SELECT value FROM json_each(?))`)
      .get(shopId, id, this.branches(shopId)) as Omit<SalesReturn, 'lines'> | undefined;
    if (!header) throw new Error('Sales return not found.');
    const lines = this.db.prepare('SELECT * FROM SalesReturnLine WHERE salesReturnId = ? ORDER BY rowid')
      .all(id) as SalesReturnLine[];
    return { ...header, lines };
  }

  searchInvoices(shopId: string, query: string): ReturnInvoiceOption[] {
    return this.db.prepare(`SELECT ${invoiceFields} FROM SalesInvoice i JOIN Customer c ON c.id = i.customerId
      WHERE i.shopId = @shopId AND i.branchId IN (SELECT value FROM json_each(@branches)) AND i.status = 'POSTED'
      AND (i.invoiceNumber LIKE @search ESCAPE '!' OR c.name LIKE @search ESCAPE '!')
      ORDER BY i.invoiceDate DESC, i.invoiceNumber DESC LIMIT 50`)
      .all({ shopId, branches: this.branches(shopId), search: searchTerm(query) }) as ReturnInvoiceOption[];
  }

  invoice(shopId: string, id: string): ReturnInvoiceRow {
    const invoice = this.db.prepare(`SELECT ${invoiceFields}, i.customerId, c.isWalkIn,
      o.id AS salesOrderId, i.stockLocationId, i.outstandingAmount, i.grandTotal, i.roundOff
      FROM SalesInvoice i JOIN Customer c ON c.id = i.customerId
      LEFT JOIN SalesOrderInvoiceLink k ON k.invoiceId=i.id
      LEFT JOIN SalesOrder o ON o.id=k.orderId AND o.shopId=i.shopId AND o.branchId=i.branchId
        AND o.customerId=i.customerId AND o.stockLocationId=i.stockLocationId
      WHERE i.shopId = ? AND i.id = ? AND i.branchId IN (SELECT value FROM json_each(?)) AND i.status = 'POSTED'`)
      .get(shopId, id, this.branches(shopId)) as ReturnInvoiceRow | undefined;
    if (!invoice) throw new Error('Select a posted sales invoice.');
    return invoice;
  }

  returnableInvoice(shopId: string, id: string): ReturnableInvoice {
    const invoice = this.invoice(shopId, id);
    const items = this.db.prepare(`SELECT id, productId, productNameSnapshot, productCodeSnapshot AS skuSnapshot,
      hsnSacCodeSnapshot AS hsnSnapshot, unitNameSnapshot AS unitSnapshot, quantity AS invoicedQty,
      unitPrice, taxRateSnapshot AS taxRate, round(unitPrice * quantity, 2) AS subtotal,
      round(discountAmount + invoiceDiscountAllocation, 2) AS discountAmount,
      taxableAmount, cgstAmount, sgstAmount, igstAmount, cessAmount, lineTotal
      FROM SalesInvoiceLine WHERE salesInvoiceId = ? ORDER BY rowid`)
      .all(id) as (Omit<ReturnableLine, 'returnableQty' | 'alreadyReturnedQty' | 'original' | 'credited'> &
        Omit<ReturnAmounts, 'roundOff'>)[];
    const credits = this.db.prepare(`SELECT l.salesInvoiceLineId, SUM(l.returnedQty) AS alreadyReturnedQty,
      SUM(l.subtotal) AS subtotal, SUM(l.discountAmount) AS discountAmount, SUM(l.taxableAmount) AS taxableAmount,
      SUM(l.cgstAmount) AS cgstAmount, SUM(l.sgstAmount) AS sgstAmount, SUM(l.igstAmount) AS igstAmount,
      SUM(l.cessAmount) AS cessAmount, SUM(l.lineTotal) AS lineTotal, SUM(l.roundOff) AS roundOff
      FROM SalesReturnLine l JOIN SalesReturn r ON r.id = l.salesReturnId
      WHERE r.shopId = ? AND r.salesInvoiceId = ? AND r.branchId IN (SELECT value FROM json_each(?)) AND r.status = 'POSTED' GROUP BY l.salesInvoiceLineId`)
      .all(shopId, id, this.branches(shopId)) as (ReturnAmounts & { salesInvoiceLineId: string; alreadyReturnedQty: number })[];
    const creditsByLine = new Map(credits.map((credit) => [credit.salesInvoiceLineId, credit]));
    const total = items.reduce((sum, item) => sum + toPaise(item.lineTotal), 0);
    const roundOff = toPaise(invoice.roundOff);
    let cumulative = 0;
    let allocated = 0;
    const lines = items.map((item): ReturnableLine => {
      cumulative += toPaise(item.lineTotal);
      const next = total ? Math.round(roundOff * (cumulative / total)) : 0;
      const original = { subtotal: item.subtotal, discountAmount: item.discountAmount, taxableAmount: item.taxableAmount,
        cgstAmount: item.cgstAmount, sgstAmount: item.sgstAmount, igstAmount: item.igstAmount,
        cessAmount: item.cessAmount, lineTotal: item.lineTotal, roundOff: (next - allocated) / 100 };
      allocated = next;
      const credited = creditsByLine.get(item.id);
      const alreadyReturnedQty = Number((credited?.alreadyReturnedQty ?? 0).toPrecision(15));
      return {
        ...item, alreadyReturnedQty,
        returnableQty: Math.max(0, Number((item.invoicedQty - alreadyReturnedQty).toPrecision(15))),
        original, credited: credited ?? { subtotal: 0, discountAmount: 0, taxableAmount: 0, cgstAmount: 0,
          sgstAmount: 0, igstAmount: 0, cessAmount: 0, lineTotal: 0, roundOff: 0 },
      };
    });
    const accounts = this.db.prepare('SELECT id, name, kind FROM BankAccount WHERE shopId = ? ORDER BY name')
      .all(shopId) as ReturnableInvoice['accounts'];
    return { ...invoice, lines, accounts };
  }
}

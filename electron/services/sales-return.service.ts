import { randomUUID } from 'crypto';
import { getDatabaseConnection } from '../database/database-connection';
import { inventoryWriteBranchId, inventoryWriteLocationId, type InventoryBranchScope } from '../database/repositories/inventory-branch-scope';
import { InventoryTransactionRepository } from '../database/repositories/inventory-transaction.repository';
import { CustomerLedgerRepository } from '../database/repositories/customer-ledger.repository';
import { DocumentSequenceRepository } from '../database/repositories/document-sequence.repository';
import { SalesReturnRepository } from '../database/repositories/sales-return.repository';
import { ProductRepository } from '../database/repositories/product.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { InventoryService } from './inventory.service';
import { resolveEffectiveNegativeStock } from './stock-policy';
import { ensureDefaultBankAccount } from './bank-account.helper';
import { calculateReturnLine, REFUND_MODES, sumReturnLines, toPaise } from '../../shared/models/sales-return';
import type { SalesReturn, SalesReturnInput, SalesReturnLine } from '../../shared/models/sales-return';

const LINE_FIELDS = `id, salesReturnId, salesInvoiceLineId, productId, productNameSnapshot, skuSnapshot, hsnSnapshot,
  unitSnapshot, invoicedQty, returnedQty, unitPrice, taxRate, subtotal, discountAmount, taxableAmount,
  cgstAmount, sgstAmount, igstAmount, cessAmount, lineTotal, roundOff, itemCondition`;
const TOTALS = `subtotal = @subtotal, discountTotal = @discountTotal, taxableAmount = @taxableAmount,
  cgstTotal = @cgstTotal, sgstTotal = @sgstTotal, igstTotal = @igstTotal, cessTotal = @cessTotal,
  roundOff = @roundOff, grandTotal = @grandTotal`;

export class SalesReturnService {
  readonly repository: SalesReturnRepository;
  constructor(private readonly scope?: InventoryBranchScope) { this.repository = new SalesReturnRepository(scope); }
  private branch(shopId: string): string { return inventoryWriteBranchId(shopId, this.scope); }
  private get db() { return getDatabaseConnection(); }

  saveDraft(shopId: string, actor: string, input: SalesReturnInput, id?: string): SalesReturn {
    return this.db.transaction(() => {
      const branchId = this.branch(shopId);
      const now = new Date().toISOString();
      const existing = id ? this.requireState(shopId, id, 'DRAFT', input.version) : undefined;
      const data = this.validate(shopId, input);
      const returnId = existing?.id ?? randomUUID();
      if (existing) {
        this.db.prepare(`UPDATE SalesReturn SET salesInvoiceId = @salesInvoiceId, salesOrderId = @salesOrderId,
          stockLocationId = @stockLocationId, customerId = @customerId, returnDate = @returnDate, reason = @reason, notes = @notes,
          refundMode = @refundMode, refundReference = @refundReference, bankAccountId = @bankAccountId,
          ${TOTALS}, updatedAt = @now, version = version + 1 WHERE id = @id`)
          .run({ ...data.header, id: returnId, now });
      } else {
        this.db.prepare(`INSERT INTO SalesReturn (id, shopId, branchId, stockLocationId, salesInvoiceId, salesOrderId, customerId, returnDate,
          reason, notes, refundMode, refundReference, bankAccountId, subtotal, discountTotal, taxableAmount,
          cgstTotal, sgstTotal, igstTotal, cessTotal, roundOff, grandTotal, createdBy, createdAt, updatedAt)
          VALUES (@id, @shopId, @branchId, @stockLocationId, @salesInvoiceId, @salesOrderId, @customerId, @returnDate, @reason, @notes,
          @refundMode, @refundReference, @bankAccountId, @subtotal, @discountTotal, @taxableAmount,
          @cgstTotal, @sgstTotal, @igstTotal, @cessTotal, @roundOff, @grandTotal, @actor, @now, @now)`)
          .run({ ...data.header, id: returnId, shopId, branchId, actor, now });
      }
      this.replaceLines(returnId, data.lines);
      return this.repository.get(shopId, returnId);
    }).immediate();
  }

  deleteDraft(shopId: string, id: string, version: number): void {
    this.db.transaction(() => {
      this.branch(shopId);
      if (!Number.isInteger(version)) throw new Error('Reopen this draft before deleting it.');
      this.requireState(shopId, id, 'DRAFT', version);
      this.db.prepare('DELETE FROM SalesReturn WHERE id = ?').run(id);
    }).immediate();
  }

  post(shopId: string, actor: string, id: string, version?: number): SalesReturn {
    return this.db.transaction(() => {
      const branchId = this.branch(shopId);
      const draft = this.requireState(shopId, id, 'DRAFT', version);
      const { invoice, header, lines } = this.validate(shopId, draft);
      const now = new Date().toISOString();
      const year = Number(header.returnDate.slice(0, 4)) - (Number(header.returnDate.slice(5, 7)) < 4 ? 1 : 0);
      const period = String(year).slice(-2) + String(year + 1).slice(-2);
      const number = new DocumentSequenceRepository().next(`SALES_RETURN:${shopId}`, period, `SR/${period}/`, 5);
      const amountPaise = toPaise(header.grandTotal);
      const outstanding = toPaise(invoice.outstandingAmount);
      const applied = header.refundMode === 'ADJUST_OUTSTANDING' ? Math.min(outstanding, amountPaise) : 0;
      let accountId = header.bankAccountId;
      if (header.refundMode !== 'ADJUST_OUTSTANDING' && amountPaise) {
        accountId ??= ensureDefaultBankAccount(this.db, shopId, header.refundMode === 'CASH' ? 'CASH' : 'BANK');
      }
      this.replaceLines(id, lines);
      for (const line of lines) {
        if (line.itemCondition === 'RESALEABLE') this.restock(shopId, id, number, header.returnDate, now, line, header.stockLocationId);
      }
      if (applied) this.updateBalance(invoice.id, outstanding - applied, now);
      this.db.prepare(`UPDATE SalesReturn SET status = 'POSTED', returnNumber = @number, salesOrderId = @salesOrderId,
        stockLocationId = @stockLocationId, bankAccountId = @accountId, appliedPaise = @applied, ${TOTALS}, postedAt = @now, updatedAt = @now,
        version = version + 1 WHERE id = @id`).run({ ...header, id, number, accountId, applied, now });
      if (header.refundMode !== 'ADJUST_OUTSTANDING' && amountPaise) {
        this.db.prepare(`INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate,
          salesReturnId, recordedBy, reason, branchId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(randomUUID(), accountId, header.refundMode, -amountPaise, header.returnDate, id, actor,
            header.refundReference ? `${header.reason} (${header.refundReference})` : header.reason, branchId);
      }
      if (!invoice.isWalkIn && amountPaise) this.ledger(shopId, invoice.customerId, draft, number, now, header.grandTotal);
      return this.repository.get(shopId, id);
    }).immediate();
  }

  cancel(shopId: string, actor: string, id: string, reason: string, version: number): SalesReturn {
    return this.db.transaction(() => {
      const branchId = this.branch(shopId);
      if (!Number.isInteger(version)) throw new Error('Reopen this sales return before cancelling it.');
      const note = this.requireState(shopId, id, 'POSTED', version);
      const cancellationReason = this.readText(reason, 500);
      if (!cancellationReason) throw new Error('Enter a cancellation reason.');
      const invoice = this.repository.invoice(shopId, note.salesInvoiceId);
      const shop = new ShopRepository().getShop();
      if (!shop || shop.id !== shopId) throw new Error('Sales return company is unavailable.');
      const stockTx = new InventoryTransactionRepository(this.scope);
      const products = new ProductRepository();
      const restorations = this.db.prepare(`
        SELECT t.productId, t.stockLocationId, SUM(t.quantity) AS quantity
        FROM SalesReturnLine l JOIN InventoryTransaction t ON t.id=l.inventoryTransactionId
        WHERE l.salesReturnId=? AND t.shopId=? AND t.branchId=?
        GROUP BY t.productId, t.stockLocationId
      `).all(id, shopId, branchId) as { productId: string; stockLocationId: string; quantity: number }[];
      for (const restoration of restorations) {
        const product = products.findById(restoration.productId);
        if (!product || (!resolveEffectiveNegativeStock(product, shop) &&
            stockTx.currentStock(shopId, product.id, restoration.stockLocationId) < restoration.quantity - 1e-8)) {
          throw new Error('Insufficient stock in the return location to cancel the return.');
        }
      }
      const now = new Date().toISOString();
      const stored = this.db.prepare('SELECT appliedPaise FROM SalesReturn WHERE id = ?').get(id) as { appliedPaise: number };
      if (stored.appliedPaise) this.updateBalance(invoice.id, toPaise(invoice.outstandingAmount) + stored.appliedPaise, now);
      this.db.prepare(`INSERT INTO InventoryTransaction (id, shopId, branchId, stockLocationId, productId, transactionType, quantity, unitCost,
        totalCost, referenceType, referenceId, referenceNumber, reversalOfTransactionId, notes,
        occurredAt, postedAt, createdAt, updatedAt)
        SELECT lower(hex(randomblob(16))), shopId, branchId, stockLocationId, productId, 'REVERSAL', -quantity, unitCost, totalCost,
          'SALES_RETURN_REVERSAL', referenceId, referenceNumber, id, ?, ?, ?, ?, ?
        FROM InventoryTransaction WHERE shopId=? AND branchId=? AND id IN (SELECT inventoryTransactionId FROM SalesReturnLine WHERE salesReturnId = ?)`)
        .run(cancellationReason, now, now, now, now, shopId, branchId, id);
      this.db.prepare(`INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reversalOf, recordedBy, reason, branchId)
        SELECT ?, accountId, mode, -amountPaise, ?, id, ?, ?, branchId FROM BankMovement WHERE salesReturnId = ? AND branchId=?`)
        .run(randomUUID(), now.slice(0, 10), actor, cancellationReason, id, branchId);
      if (!invoice.isWalkIn && toPaise(note.grandTotal)) {
        this.ledger(shopId, invoice.customerId, note, note.returnNumber!, now, note.grandTotal, cancellationReason);
      }
      this.db.prepare(`UPDATE SalesReturn SET status = 'CANCELLED', cancelledAt = ?, cancellationReason = ?,
        updatedAt = ?, version = version + 1 WHERE id = ?`).run(now, cancellationReason, now, id);
      return this.repository.get(shopId, id);
    }).immediate();
  }

  private requireState(shopId: string, id: string, status: 'DRAFT' | 'POSTED', version?: number) {
    const note = this.repository.get(shopId, id);
    if (note.status !== status) throw new Error('This sales return cannot be changed in its current status.');
    if (version !== undefined && note.version !== version) throw new Error('This sales return changed. Reopen it and try again.');
    return note;
  }

  private readText(value: string | null | undefined, limit: number) {
    if (value == null) return '';
    if (typeof value !== 'string' || value.trim().length > limit) throw new Error(`Enter text of up to ${limit} characters.`);
    return value.trim();
  }

  private validate(shopId: string, input: SalesReturnInput) {
    if (!input || typeof input.salesInvoiceId !== 'string') throw new Error('Select a posted sales invoice.');
    const invoice = this.repository.invoice(shopId, input.salesInvoiceId);
    const available = this.repository.returnableInvoice(shopId, invoice.id);
    const { returnDate, refundMode } = input;
    if (typeof returnDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(returnDate) ||
        !Number.isFinite(Date.parse(returnDate)) || new Date(returnDate).toISOString().slice(0, 10) !== returnDate ||
        returnDate < invoice.invoiceDate.slice(0, 10)) {
      throw new Error('Enter a valid return date on or after the invoice date.');
    }
    if (!REFUND_MODES.includes(refundMode)) throw new Error('Select a refund mode.');
    const reason = this.readText(input.reason, 500);
    if (!reason) throw new Error('Enter a return reason.');
    const bankAccountId = refundMode === 'ADJUST_OUTSTANDING' ? null : input.bankAccountId || null;
    if (bankAccountId && !available.accounts.some((account) =>
      account.id === bankAccountId && account.kind === (refundMode === 'CASH' ? 'CASH' : 'BANK'))) {
      throw new Error('Select a matching cash or bank account.');
    }
    if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > available.lines.length) {
      throw new Error('Enter a quantity for at least one invoice item.');
    }
    const byId = new Map(available.lines.map((line) => [line.id, line]));
    const lines = input.lines.map((item): SalesReturnLine => {
      const { salesInvoiceLineId, returnedQty, itemCondition } = item;
      const source = byId.get(salesInvoiceLineId);
      if (!source) throw new Error('Each returned item must match a different invoice line.');
      byId.delete(salesInvoiceLineId);
      if (!Number.isFinite(returnedQty) || returnedQty <= 0 || returnedQty > source.returnableQty ||
          returnedQty > source.invoicedQty) {
        throw new Error(`${source.productNameSnapshot} has only ${source.returnableQty} available to return.`);
      }
      if (itemCondition !== 'RESALEABLE' && itemCondition !== 'DAMAGED') throw new Error('Select a condition for each returned item.');
      return { ...source, ...calculateReturnLine(source, returnedQty), id: randomUUID(), salesInvoiceLineId, returnedQty, itemCondition };
    });
    const stockLocationId = inventoryWriteLocationId(
      shopId,
      this.scope,
      'allowSalesReturn',
      input.stockLocationId ?? invoice.stockLocationId,
    );
    const header = {
      salesInvoiceId: invoice.id, salesOrderId: invoice.salesOrderId, customerId: invoice.customerId,
      stockLocationId, returnDate, reason, notes: this.readText(input.notes, 2000), refundMode, bankAccountId,
      refundReference: refundMode === 'ADJUST_OUTSTANDING' ? null : this.readText(input.refundReference, 100) || null,
      ...sumReturnLines(lines),
    };
    return { invoice, header, lines };
  }

  private replaceLines(id: string, lines: SalesReturnLine[]) {
    const fields = LINE_FIELDS.split(',').map((field) => field.trim());
    this.db.prepare('DELETE FROM SalesReturnLine WHERE salesReturnId = ?').run(id);
    const insert = this.db.prepare(`INSERT INTO SalesReturnLine (${LINE_FIELDS}) VALUES (${fields.map((field) => '@' + field).join(', ')})`);
    for (const line of lines) insert.run({ ...line, salesReturnId: id });
  }

  private restock(shopId: string, id: string, number: string, date: string, now: string, line: SalesReturnLine, stockLocationId: string) {
    const transactionId = randomUUID();
    const branchId = this.branch(shopId);
    const result = this.db.prepare(`INSERT INTO InventoryTransaction (id, shopId, branchId, stockLocationId, productId, transactionType,
      quantity, unitCost, totalCost, referenceType, referenceId, referenceNumber, sourceTransactionId,
      occurredAt, postedAt, createdAt, updatedAt)
      SELECT @transactionId, @shopId, @branchId, @stockLocationId, p.id, 'SALE_RETURN_IN',
        @qty * COALESCE(ABS(t.quantity) / l.quantity, l.baseQuantity / l.quantity, l.conversionFactor, 1),
        COALESCE(t.unitCost, 0), ROUND(COALESCE(t.totalCost, 0) * @qty / l.quantity, 2),
        'SALES_RETURN', @id, @number, t.id, @date, @now, @now, @now
      FROM SalesInvoiceLine l JOIN Product p ON p.id = l.productId
      LEFT JOIN InventoryTransaction t ON t.id = l.inventoryTransactionId AND t.shopId=@shopId AND t.branchId=@branchId
      WHERE l.id = @lineId AND l.productTypeSnapshot = 'GOODS' AND p.trackInventory = 1`)
      .run({ transactionId, shopId, branchId, stockLocationId, qty: line.returnedQty, id, number, date: date + 'T00:00:00.000Z', now, lineId: line.salesInvoiceLineId });
    if (result.changes) this.db.prepare('UPDATE SalesReturnLine SET inventoryTransactionId = ? WHERE id = ?').run(transactionId, line.id);
  }

  private updateBalance(id: string, outstanding: number, now: string) {
    this.db.prepare(`UPDATE SalesInvoice SET outstandingAmount = @amount,
      paymentStatus = CASE WHEN @amount = 0 THEN 'PAID' WHEN @amount < grandTotal THEN 'PARTIALLY_PAID' ELSE 'UNPAID' END,
      updatedAt = @now, version = version + 1 WHERE id = @id`).run({ id, amount: outstanding / 100, now });
  }

  private ledger(shopId: string, customerId: string, note: SalesReturn, number: string, now: string, amount: number, cancellation?: string) {
    const repository = new CustomerLedgerRepository(this.scope);
    const referenceType = cancellation ? 'SALES_RETURN_REVERSAL' : 'SALES_RETURN';
    const occurredAt = cancellation ? now : note.returnDate + 'T00:00:00.000Z';
    const common = { shopId, customerId, referenceType, referenceId: note.id, referenceNumber: number, occurredAt };
    repository.create({ ...common, entryType: cancellation ? 'ADJUSTMENT' : 'SALES_RETURN',
      debitAmount: cancellation ? amount : 0, creditAmount: cancellation ? 0 : amount,
      notes: cancellation || note.reason, idempotencyKey: `sales-return:${note.id}:${referenceType}` });
    // Paying the credit note out settles its ledger credit independently of the invoice balance.
    if (note.refundMode !== 'ADJUST_OUTSTANDING') {
      repository.create({ ...common, entryType: 'ADJUSTMENT',
        debitAmount: cancellation ? 0 : amount, creditAmount: cancellation ? amount : 0,
        notes: cancellation || 'Credit note refund', idempotencyKey: `sales-return:${note.id}:${referenceType}:refund` });
    }
  }
}

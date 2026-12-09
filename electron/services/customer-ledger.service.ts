import crypto from 'crypto';
import type { CustomerPaymentOptions, RecordCustomerPaymentInput } from '../../shared/types/ipc';
import { ensureDefaultBankAccount, toBankMode } from './bank-account.helper';
import { getDatabaseConnection } from '../database/database-connection';
import { inventoryReadBranchIds, inventoryWriteBranchId, type InventoryBranchScope } from '../database/repositories/inventory-branch-scope';
import { CustomerLedgerRepository } from '../database/repositories/customer-ledger.repository';
import { CustomerRepository } from '../database/repositories/customer.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import {
  CustomerOpeningBalanceInput,
  CustomerLedgerEntry,
  CustomerOutstandingSummary,
} from '../../shared/models/customer';

function money(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error('Invalid monetary value.');
  }
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export class CustomerLedgerService {
  private repo: CustomerLedgerRepository;
  constructor(private readonly scope?: InventoryBranchScope) { this.repo = new CustomerLedgerRepository(scope); }
  private customerRepo = new CustomerRepository();
  private shopRepo = new ShopRepository();

  public postOpeningBalance(input: CustomerOpeningBalanceInput): CustomerLedgerEntry | null {
    const customer = this.customerRepo.findById(input.customerId);
    if (!customer) throw new Error('Customer not found.');
    if (!customer.isActive) throw new Error('Customer is inactive.');
    if (customer.isWalkIn) throw new Error('Walk-In Customer cannot receive ledger entries.');

    const amount = Number(input.amount ?? 0);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error('Opening balance amount cannot be negative.');
    }

    if (input.balanceType === 'NONE' || amount === 0) {
      return null; // NONE balance type or zero amount writes no ledger row
    }

    if (!input.referenceNumber?.trim()) {
      throw new Error('Reference number is required for posting opening balances.');
    }

    const shop = this.shopRepo.getShop();
    if (!shop) throw new Error('Shop profile is required.');

    const normalizedRef = input.referenceNumber.trim().toLowerCase();
    const idempotencyKey = `CUSTOMER_OPENING:${shop.id}:${customer.id}:${normalizedRef}`;

    const db = getDatabaseConnection();
    return db.transaction(() => {
      // 1. Check idempotency
      const duplicateKey = this.repo.findByIdempotencyKey(idempotencyKey);
      if (duplicateKey) {
        throw new Error('An opening balance with this reference number has already been posted.');
      }

      // 2. Check if customer already has any opening balance ledger entry
      const existingOpening = this.repo.findOpeningEntry(customer.id);
      if (existingOpening) {
        throw new Error('An opening balance has already been posted for this customer.');
      }

      const creditAmount = input.balanceType === 'ADVANCE' ? money(amount) : 0;
      const debitAmount = input.balanceType === 'RECEIVABLE' ? money(amount) : 0;

      return this.repo.create({
        customerId: customer.id,
        shopId: shop.id,
        entryType: 'OPENING_BALANCE',
        referenceType: 'CUSTOMER_OPENING',
        referenceId: customer.id,
        referenceNumber: input.referenceNumber.trim(),
        debitAmount,
        creditAmount,
        occurredAt: input.openingDate || new Date().toISOString().split('T')[0],
        idempotencyKey,
        notes: input.notes?.trim() || 'Posted customer opening balance.',
      });
    })();
  }

  public outstanding(customerId: string): CustomerOutstandingSummary {
    if (!customerId?.trim()) throw new Error('Customer ID is required.');
    const customer = this.customerRepo.findById(customerId);
    if (!customer) throw new Error('Customer not found.');

    if (customer.isWalkIn) {
      return {
        customerId,
        totalDebits: 0,
        totalCredits: 0,
        outstanding: 0,
      };
    }

    return this.repo.getOutstanding(customerId);
  }

  public getCustomerLedger(
    customerId: string,
    filter: { page: number; pageSize: number }
  ): { items: CustomerLedgerEntry[]; totalItems: number; totalPages: number } {
    if (!customerId?.trim()) throw new Error('Customer ID is required.');
    const customer = this.customerRepo.findById(customerId);
    if (!customer) throw new Error('Customer not found.');

    if (customer.isWalkIn) {
      return { items: [], totalItems: 0, totalPages: 1 };
    }

    return this.repo.listByCustomer(customerId, filter);
  }

  // Future use methods for billing/sales (re-post on sale posting)
  public recordSale(input: {
    customerId: string;
    shopId: string;
    invoiceId: string;
    invoiceNumber: string;
    amount: number;
    occurredAt: string;
  }): CustomerLedgerEntry {
    const customer = this.customerRepo.findById(input.customerId);
    if (!customer) throw new Error('Customer not found.');
    if (customer.isWalkIn) throw new Error('Walk-In Customer cannot receive ledger entries.');

    const roundedAmt = money(input.amount);
    const idempotencyKey = `SALE:${input.shopId}:${input.invoiceId}`;

    return this.repo.create({
      customerId: input.customerId,
      shopId: input.shopId,
      entryType: 'SALE',
      referenceType: 'SALES_INVOICE',
      referenceId: input.invoiceId,
      referenceNumber: input.invoiceNumber,
      debitAmount: roundedAmt,
      creditAmount: 0,
      occurredAt: input.occurredAt,
      idempotencyKey,
      notes: 'Sales invoice posted.',
    });
  }

  public recordReceipt(input: {
    customerId: string;
    shopId: string;
    paymentId: string;
    invoiceId: string;
    invoiceNumber: string;
    amount: number;
    occurredAt: string;
    paymentMode: string;
  }): CustomerLedgerEntry {
    const customer = this.customerRepo.findById(input.customerId);
    if (!customer) throw new Error('Customer not found.');
    if (customer.isWalkIn) throw new Error('Walk-In Customer cannot receive ledger entries.');

    const roundedAmt = money(input.amount);
    const idempotencyKey = `RECEIPT:${input.shopId}:${input.paymentId}`;

    return this.repo.create({
      customerId: input.customerId,
      shopId: input.shopId,
      entryType: 'RECEIPT',
      referenceType: 'SALES_PAYMENT',
      referenceId: input.paymentId,
      referenceNumber: input.invoiceNumber,
      debitAmount: 0,
      creditAmount: roundedAmt,
      occurredAt: input.occurredAt,
      idempotencyKey,
      notes: `Payment receipt captured via ${input.paymentMode}.`,
    });
  }

  public recordSaleCancellation(input: {
    customerId: string;
    shopId: string;
    invoiceId: string;
    invoiceNumber: string;
    amount: number;
    occurredAt: string;
    reason: string;
  }): CustomerLedgerEntry {
    const customer = this.customerRepo.findById(input.customerId);
    if (!customer) throw new Error('Customer not found.');
    if (customer.isWalkIn) throw new Error('Walk-In Customer cannot receive ledger entries.');

    const roundedAmt = money(input.amount);
    const idempotencyKey = `SALE_CANCEL:${input.shopId}:${input.invoiceId}`;

    return this.repo.create({
      customerId: input.customerId,
      shopId: input.shopId,
      entryType: 'SALE_CANCELLATION',
      referenceType: 'SALES_INVOICE',
      referenceId: input.invoiceId,
      referenceNumber: input.invoiceNumber,
      debitAmount: 0,
      creditAmount: roundedAmt,
      occurredAt: input.occurredAt,
      idempotencyKey,
      notes: `Sales cancellation reversal: ${input.reason}`,
    });
  }

  public recordReceiptReversal(input: {
    customerId: string;
    shopId: string;
    paymentId: string;
    invoiceId: string;
    invoiceNumber: string;
    amount: number;
    occurredAt: string;
    reason: string;
  }): CustomerLedgerEntry {
    const customer = this.customerRepo.findById(input.customerId);
    if (!customer) throw new Error('Customer not found.');
    if (customer.isWalkIn) throw new Error('Walk-In Customer cannot receive ledger entries.');

    const roundedAmt = money(input.amount);
    const idempotencyKey = `RECEIPT_REVERSAL:${input.shopId}:${input.paymentId}`;

    return this.repo.create({
      customerId: input.customerId,
      shopId: input.shopId,
      entryType: 'RECEIPT_REVERSAL',
      referenceType: 'SALES_PAYMENT',
      referenceId: input.paymentId,
      referenceNumber: input.invoiceNumber,
      debitAmount: roundedAmt,
      creditAmount: 0,
      occurredAt: input.occurredAt,
      idempotencyKey,
      notes: `Receipt reversed: ${input.reason}`,
    });
  }

  public paymentOptions(customerId: string): CustomerPaymentOptions {
    const { customer, shop } = this.paymentCustomer(customerId);
    const invoices = getDatabaseConnection().prepare(`
      SELECT id, invoiceNumber, invoiceDate, outstandingAmount FROM SalesInvoice
      WHERE shopId = ? AND customerId = ? AND branchId IN (SELECT value FROM json_each(?)) AND status = 'POSTED' AND outstandingAmount > 0
      ORDER BY invoiceDate, invoiceNumber, id`).all(shop.id, customer.id, JSON.stringify(inventoryReadBranchIds(shop.id, this.scope))) as CustomerPaymentOptions['invoices'];
    const invoiceDue = invoices.reduce((total, invoice) => total + Math.round(invoice.outstandingAmount * 100), 0);
    const ledgerDue = Math.round(this.repo.getOutstanding(customer.id).outstanding * 100);
    return { invoices, accountDue: Math.max(0, ledgerDue - invoiceDue) / 100 };
  }

  public recordCustomerDirectPayment(input: RecordCustomerPaymentInput, actor = 'Desktop'): CustomerLedgerEntry {
    const db = getDatabaseConnection();
    return db.transaction(() => {
      const { customer, shop } = this.paymentCustomer(input.customerId);
      const paise = Math.round(input.amount * 100);
      if (typeof input.amount !== 'number' || !Number.isSafeInteger(paise) || paise <= 0 ||
          Math.abs(input.amount - paise / 100) > 1e-8) {
        throw new Error('Enter a positive amount with up to two decimal places.');
      }
      if (!['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'].includes(input.paymentMode)) throw new Error('Choose a payment method.');
      const amount = paise / 100;
      if (!input.isAdvance && amount > this.paymentOptions(customer.id).accountDue) {
        throw new Error('Amount exceeds the account balance available outside posted invoices.');
      }
      if (input.paymentMode === 'UPI' && (!shop.merchantUpiId?.trim() || !input.paymentContext?.upiConfirmed ||
          input.paymentContext.confirmedUpiAmount !== amount)) {
        throw new Error('Configure the merchant UPI ID and confirm the received amount.');
      }

      const paymentId = crypto.randomUUID();
      const today = new Date().toISOString().slice(0, 10);
      const prefix = input.isAdvance ? 'ADV' : 'REC';
      const reference = input.referenceNumber?.trim() || null;
      const accountId = ensureDefaultBankAccount(db, shop.id, input.paymentMode === 'CASH' ? 'CASH' : 'BANK');
      if (reference && db.prepare('SELECT 1 FROM BankMovement WHERE accountId = ? AND reference = ? AND reversalOf IS NULL').get(accountId, reference)) {
        throw new Error('This payment reference is already recorded for the account.');
      }
      const entry = this.repo.create({
        customerId: customer.id, shopId: shop.id, entryType: 'RECEIPT',
        referenceType: input.isAdvance ? 'CUSTOMER_ADVANCE' : 'ACCOUNT_PAYMENT', referenceId: paymentId,
        referenceNumber: reference || `${prefix}-${paymentId.slice(0, 8).toUpperCase()}`,
        creditAmount: amount, occurredAt: today, idempotencyKey: `${prefix}:${shop.id}:${paymentId}`,
        notes: input.notes?.trim() || `${input.isAdvance ? 'Advance' : 'Account payment'} received via ${input.paymentMode}`,
      });
      db.prepare(`INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate,
        reference, customerReceiptId, recordedBy, branchId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(paymentId, accountId, toBankMode(input.paymentMode), paise, today, reference, entry.id, actor, inventoryWriteBranchId(shop.id, this.scope));
      return entry;
    }).immediate();
  }

  private paymentCustomer(customerId: string) {
    const customer = this.customerRepo.findById(customerId);
    const shop = this.shopRepo.getShop();
    if (!customer || !shop || shop.id !== customer.shopId) throw new Error('Customer is unavailable for this shop.');
    if (!customer.isActive || customer.isWalkIn) throw new Error('Payments require an active customer account.');
    return { customer, shop };
  }
}

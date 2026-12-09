import { inventoryReadBranchIds, inventoryWriteBranchId, legacyInventoryBranchId, type InventoryBranchScope } from '../database/repositories/inventory-branch-scope';
import { randomUUID } from 'crypto';
import { getDatabaseConnection } from '../database/database-connection';
import { ShopRepository } from '../database/repositories/shop.repository';
import { SupplierLedgerRepository } from '../database/repositories/supplier-ledger.repository';
import { SupplierRepository } from '../database/repositories/supplier.repository';
import { BANK_MODES, BankingRequest, BankingWorkspace } from '../../shared/models/dms-banking';
import { CustomerLedgerRepository } from '../database/repositories/customer-ledger.repository';
import { SalesService } from './sales.service';

export interface BankingScope {
  accountIds?: string[];
  accountKinds?: ('CASH' | 'BANK')[];
  customerBalances?: boolean;
  supplierBalances?: boolean;
}

export class DmsBankingService {
  private readonly shops = new ShopRepository();
  private readonly sales: SalesService;
  private readonly suppliers: SupplierRepository;
  private readonly ledger: SupplierLedgerRepository;
  constructor(private readonly branchScope?: InventoryBranchScope) {
    this.sales = new SalesService(branchScope);
    this.suppliers = new SupplierRepository(branchScope);
    this.ledger = new SupplierLedgerRepository(branchScope);
  }

  run(request: BankingRequest, actor: string, scope: BankingScope = {}): BankingWorkspace {
    const shop = this.shops.getShop();
    if (!shop) throw new Error('Set up the distributor profile before recording payments.');
    const db = getDatabaseConnection();
    const branchIds = JSON.stringify(inventoryReadBranchIds(shop.id, this.branchScope));
    const writeBranch = request.action === 'list' ? null : inventoryWriteBranchId(shop.id, this.branchScope);
    const legacy = legacyInventoryBranchId(shop.id);
    if (writeBranch && writeBranch !== legacy && (request.action === 'account' || (request.action === 'payment' && !request.supplierId))) throw new Error('Only supplier payments are enabled in this branch.');
    const assigned = scope.accountIds === undefined ? null : JSON.stringify(scope.accountIds);
    const kinds = scope.accountKinds === undefined ? null : JSON.stringify(scope.accountKinds);
    const scopeParameters = [assigned, assigned, kinds, kinds];
    const accountScope = `
      (? IS NULL OR a.id IN (SELECT value FROM json_each(?)))
      AND (? IS NULL OR a.kind IN (SELECT value FROM json_each(?)))
    `;
    return db.transaction(() => {
      switch (request.action) {
        case 'list':
          break;
        case 'account': {
          if (assigned !== null || (scope.accountKinds && !scope.accountKinds.includes(request.kind))) {
            throw new Error('This account type is outside your banking access.');
          }
          const name = request.name.trim();
          if (!name || name.length > 100 || !['BANK', 'CASH'].includes(request.kind)) throw new Error('Enter a valid account name and type.');
          db.prepare('INSERT INTO BankAccount VALUES (?, ?, ?, ?)').run(randomUUID(), shop.id, name, request.kind);
          break;
        }
        case 'payment': {
          if (assigned !== null || (request.invoiceId && scope.customerBalances === false) ||
              (request.supplierId && scope.supplierBalances === false)) {
            throw new Error('Recording this payment requires access to the corresponding outstanding balances.');
          }
          if (!!request.invoiceId === !!request.supplierId) throw new Error('Choose an invoice or supplier.');
          const account = db.prepare(`SELECT a.kind FROM BankAccount a WHERE a.shopId = ? AND a.id = ? AND ${accountScope}`)
            .get(shop.id, request.accountId, ...scopeParameters) as { kind: string } | undefined;
          if (!account || !BANK_MODES.includes(request.mode) || (account.kind === 'CASH') !== (request.mode === 'CASH')) {
            throw new Error('Choose an account that matches the payment mode.');
          }
          const reference = request.reference?.trim() || null;
          if (request.mode !== 'CASH' && !reference) throw new Error('Bank transactions require a reference.');
          const date = new Date(request.date);
          const today = new Date().toISOString().slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(request.date) || !Number.isFinite(date.getTime()) ||
              date.toISOString().slice(0, 10) !== request.date || request.date > today) throw new Error('Enter a valid transaction date up to today.');
          const paise = Math.round(request.amount * 100);
          if (!Number.isSafeInteger(paise) || paise <= 0 || Math.abs(request.amount - paise / 100) > 1e-8) {
            throw new Error('Enter a positive amount to two decimal places.');
          }
          const id = randomUUID();
          let paymentId: string | null = null;
          if (request.invoiceId) {
            paymentId = randomUUID();
            const legacyMode = request.mode === 'CASH' || request.mode === 'UPI' ? request.mode : 'BANK_TRANSFER';
            this.sales.receiveCustomerPayment(request.invoiceId, legacyMode, paise / 100, reference, undefined,
              { id: paymentId, date: request.date, modeLabel: request.mode });
          } else if (request.supplierId) {
            const supplier = this.suppliers.findById(request.supplierId);
            if (!supplier) throw new Error('Supplier was not found.');
            if (paise > Math.round(this.ledger.outstanding(supplier.id).outstanding * 100)) {
              throw new Error('Payment exceeds supplier outstanding.');
            }
            this.ledger.create({ supplierId: supplier.id, shopId: shop.id, entryType: 'PAYMENT', referenceType: 'BANK_MOVEMENT',
              referenceId: id, referenceNumber: reference, debitAmount: paise / 100, occurredAt: request.date,
              notes: `Manual ${request.mode} payment` });
          }
          db.prepare(`INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reference,
            paymentId, supplierId, recordedBy, branchId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
            id, request.accountId, request.mode, request.invoiceId ? paise : -paise, request.date, reference,
            paymentId, request.supplierId ?? null, actor, writeBranch,
          );
          if (request.supplierId) this.assertSupplierMovement(id, shop.id, request.supplierId, writeBranch!, paise / 100, false);
          break;
        }
        case 'reconcile':
        case 'reverse': {
          const movement = db.prepare(`
            SELECT m.* FROM BankMovement m JOIN BankAccount a ON a.id = m.accountId
            WHERE a.shopId = ? AND m.id = ? AND m.branchId = ? AND ${accountScope} AND m.reversalOf IS NULL
                  AND NOT EXISTS (SELECT 1 FROM BankMovement r WHERE r.reversalOf = m.id)
          `).get(shop.id, request.id, writeBranch, ...scopeParameters) as {
            id: string; accountId: string; mode: string; amountPaise: number; paymentId: string | null;
            supplierId: string | null; salesReturnId: string | null; customerReceiptId: string | null; reconciledAt: string | null; transactionDate: string;
          } | undefined;
          if (!movement) throw new Error('Payment is unavailable or already reversed.');
          if (writeBranch !== legacy && !movement.supplierId) throw new Error('Only supplier payment movements are enabled in this branch.');
          if (movement.supplierId && scope.supplierBalances === false) throw new Error('Supplier balance access is required.');
          const now = new Date().toISOString();
          if (request.action === 'reconcile') {
            if (movement.reconciledAt) throw new Error('Payment is already reconciled.');
            db.prepare('UPDATE BankMovement SET reconciledAt = ?, reconciledBy = ? WHERE id = ?').run(now, actor, movement.id);
            break;
          }
          if (movement.salesReturnId) throw new Error('Cancel the credit note in Sales Returns to reverse this refund.');
          const reason = request.reason.trim();
          if (!reason) throw new Error('Enter a reversal reason.');
          const reversalId = randomUUID();
          if (movement.paymentId) this.sales.reverseDmsReceipt(movement.paymentId, reason);
          if (movement.customerReceiptId) {
            const ledger = new CustomerLedgerRepository(this.branchScope);
            const receipt = ledger.findById(movement.customerReceiptId);
            if (!receipt || receipt.shopId !== shop.id) throw new Error('Customer receipt is unavailable.');
            ledger.create({ customerId: receipt.customerId, shopId: shop.id, entryType: 'RECEIPT_REVERSAL',
              referenceType: 'BANK_MOVEMENT', referenceId: reversalId, referenceNumber: receipt.referenceNumber,
              debitAmount: receipt.creditAmount, occurredAt: now, notes: reason });
          }
          if (movement.supplierId) this.ledger.create({ supplierId: movement.supplierId, shopId: shop.id,
            entryType: 'ADJUSTMENT', referenceType: 'BANK_MOVEMENT', referenceId: reversalId,
            creditAmount: -movement.amountPaise / 100, occurredAt: now, notes: `Payment reversal: ${reason}` });
          db.prepare(`INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reversalOf, recordedBy, reason, branchId)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(reversalId, movement.accountId, movement.mode,
            -movement.amountPaise, now.slice(0, 10), movement.id, actor, reason, writeBranch);
          if (movement.supplierId) this.assertSupplierMovement(reversalId, shop.id, movement.supplierId, writeBranch!, -movement.amountPaise / 100, true);
          break;
        }
        default:
          throw new Error('Unknown banking action.');
      }
      return this.workspace(shop.id, scope, accountScope, scopeParameters, branchIds, JSON.parse(branchIds).includes(legacy));
    }).immediate();
  }

  private assertSupplierMovement(id: string, shopId: string, supplierId: string, branchId: string, amount: number, reverse: boolean): void {
    const row = getDatabaseConnection().prepare(`SELECT COUNT(*) AS n FROM SupplierLedgerEntry l JOIN BankMovement m ON m.id=l.referenceId JOIN BankAccount a ON a.id=m.accountId WHERE m.id=? AND m.branchId=? AND l.branchId=m.branchId AND a.shopId=? AND l.shopId=a.shopId AND l.supplierId=? AND l.referenceType='BANK_MOVEMENT' AND l.entryType=? AND ROUND(l.creditAmount-l.debitAmount,2)=?`).get(id,branchId,shopId,supplierId,reverse?'ADJUSTMENT':'PAYMENT',reverse?amount:-amount) as {n:number};
    if(row.n!==1) throw new Error('Supplier payment ledger does not reconcile with the bank movement.');
  }

  private workspace(shopId: string, scope: BankingScope, accountScope: string, scopeParameters: (string | null)[], branchIds: string, includesLegacy: boolean): BankingWorkspace {
    const db = getDatabaseConnection();
    const accounts = db.prepare(`SELECT a.id, a.name, a.kind, COALESCE(SUM(m.amountPaise), 0) AS balancePaise
      FROM BankAccount a LEFT JOIN BankMovement m ON m.accountId = a.id AND m.branchId IN (SELECT value FROM json_each(?)) WHERE a.shopId = ? AND ${accountScope}
      GROUP BY a.id ORDER BY a.name`).all(branchIds, shopId, ...scopeParameters) as BankingWorkspace['accounts'];
    const invoices = !includesLegacy || scope.accountIds !== undefined || scope.customerBalances === false ? [] : db.prepare(`SELECT i.id, i.invoiceNumber, c.name AS retailer, i.outstandingAmount
      FROM SalesInvoice i JOIN Customer c ON c.id = i.customerId
      WHERE i.shopId = ? AND i.branchId IN (SELECT value FROM json_each(?)) AND i.status = 'POSTED' AND i.outstandingAmount > 0 AND c.isWalkIn = 0
      ORDER BY i.invoiceDate DESC, i.id`).all(shopId, branchIds) as BankingWorkspace['invoices'];
    const suppliers = scope.accountIds !== undefined || scope.supplierBalances === false ? [] : db.prepare(`SELECT s.id, s.name, SUM(l.creditAmount - l.debitAmount) AS outstanding
      FROM Supplier s JOIN SupplierLedgerEntry l ON l.supplierId = s.id WHERE l.shopId = ? AND l.branchId IN (SELECT value FROM json_each(?))
      GROUP BY s.id HAVING outstanding > 0 ORDER BY s.name`).all(shopId, branchIds) as BankingWorkspace['suppliers'];
    const movements = db.prepare(`SELECT m.id, m.transactionDate, m.mode, m.amountPaise, m.reference, m.salesReturnId,
      m.reversalOf, m.reconciledAt, m.recordedBy, COALESCE(m.reference, sr.refundReference) AS displayReference,
      a.name AS account, COALESCE(i.invoiceNumber, s.name, sr.returnNumber, c.name, 'Reversal') AS source,
      EXISTS (SELECT 1 FROM BankMovement r WHERE r.reversalOf = m.id) AS reversed
      FROM BankMovement m JOIN BankAccount a ON a.id = m.accountId
      LEFT JOIN SalesPayment p ON p.id = m.paymentId LEFT JOIN SalesInvoice i ON i.id = p.salesInvoiceId AND i.branchId=m.branchId AND i.shopId=a.shopId
      LEFT JOIN Supplier s ON s.id = m.supplierId LEFT JOIN SalesReturn sr ON sr.id = m.salesReturnId AND sr.branchId=m.branchId AND sr.shopId=a.shopId
      LEFT JOIN CustomerLedgerEntry receipt ON receipt.id = m.customerReceiptId AND receipt.branchId=m.branchId AND receipt.shopId=a.shopId
      LEFT JOIN Customer c ON c.id = receipt.customerId
      WHERE a.shopId = ? AND m.branchId IN (SELECT value FROM json_each(?)) AND ${accountScope}
      ORDER BY m.transactionDate DESC, m.rowid DESC LIMIT 200`).all(shopId, branchIds, ...scopeParameters) as BankingWorkspace['movements'];
    return { accounts, invoices, suppliers, movements };
  }
}

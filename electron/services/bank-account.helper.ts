import { randomUUID } from 'crypto';
import Database from 'better-sqlite3-multiple-ciphers';

export type BankMode = 'CASH' | 'UPI' | 'NEFT' | 'RTGS' | 'IMPS' | 'CHEQUE' | 'BANK_TRANSFER';

/**
 * Maps a sales payment mode to a valid BankMovement mode.
 */
export function toBankMode(paymentMode: string): BankMode {
  if (paymentMode === 'CASH') return 'CASH';
  if (paymentMode === 'UPI') return 'UPI';
  if (
    paymentMode === 'NEFT' ||
    paymentMode === 'RTGS' ||
    paymentMode === 'IMPS' ||
    paymentMode === 'CHEQUE' ||
    paymentMode === 'BANK_TRANSFER'
  ) {
    return paymentMode;
  }
  return 'BANK_TRANSFER';
}

/**
 * Returns the primary CASH or BANK account id for a shop, creating a default
 * account if the shop does not have one yet.
 */
export function ensureDefaultBankAccount(
  db: Database.Database,
  shopId: string,
  kind: 'CASH' | 'BANK',
): string {
  const existing = db
    .prepare('SELECT id FROM BankAccount WHERE shopId = ? AND kind = ? ORDER BY rowid ASC LIMIT 1')
    .get(shopId, kind) as { id: string } | undefined;
  if (existing) return existing.id;

  const id = randomUUID();
  const baseName = kind === 'CASH' ? 'Cash Drawer' : 'Primary Bank Account';
  const nameTaken = db
    .prepare('SELECT 1 FROM BankAccount WHERE shopId = ? AND name = ?')
    .get(shopId, baseName);
  const name = nameTaken ? `${baseName} (${kind})` : baseName;
  db.prepare('INSERT INTO BankAccount (id, shopId, name, kind) VALUES (?, ?, ?, ?)').run(
    id,
    shopId,
    name,
    kind,
  );
  return id;
}

/**
 * Records a BankMovement linked to a captured SalesPayment if one does not already exist.
 */
export function recordSalesBankMovement(
  db: Database.Database,
  params: {
    shopId: string;
    paymentId: string;
    paymentMode: string;
    amountPaise: number;
    transactionDate: string;
    referenceNumber?: string | null;
    recordedBy: string;
  },
): void {
  if (params.amountPaise <= 0 || params.paymentMode === 'CREDIT') return;

  const existing = db
    .prepare('SELECT id FROM BankMovement WHERE paymentId = ?')
    .get(params.paymentId);
  if (existing) return;

  // Derive ownership from the persisted payment/invoice, not renderer input.
  const invoice = db.prepare(`SELECT i.branchId FROM SalesPayment p JOIN SalesInvoice i ON i.id=p.salesInvoiceId
    WHERE p.id=? AND i.shopId=?`).get(params.paymentId, params.shopId) as {branchId:string} | undefined;
  if (!invoice?.branchId) throw new Error('Sales payment branch is unavailable.');
  const kind: 'CASH' | 'BANK' = params.paymentMode === 'CASH' ? 'CASH' : 'BANK';
  const accountId = ensureDefaultBankAccount(db, params.shopId, kind);
  const mode = toBankMode(params.paymentMode);

  let reference = params.referenceNumber?.trim() || null;
  if (reference) {
    const duplicateRef = db
      .prepare('SELECT 1 FROM BankMovement WHERE accountId = ? AND reference = ? AND reversalOf IS NULL')
      .get(accountId, reference);
    if (duplicateRef) {
      reference = null;
    }
  }

  db.prepare(
    `INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reference, paymentId, supplierId, recordedBy, branchId)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  ).run(
    randomUUID(),
    accountId,
    mode,
    params.amountPaise,
    params.transactionDate,
    reference,
    params.paymentId,
    params.recordedBy,
    invoice.branchId,
  );
}

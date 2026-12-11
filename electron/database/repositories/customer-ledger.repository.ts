import crypto from 'crypto';
import { getDatabaseConnection } from '../database-connection';
import { inventoryReadBranchIds, inventoryWriteBranchId, type InventoryBranchScope } from './inventory-branch-scope';
import { CustomerLedgerEntry, CustomerLedgerEntryType, CustomerOutstandingSummary } from '../../../shared/models/customer';
import { RepositoryError } from './repository-errors';

function mapRowToLedger(row: any): CustomerLedgerEntry {
  return {
    id: row.id,
    customerId: row.customerId,
    shopId: row.shopId,
    entryType: row.entryType as CustomerLedgerEntryType,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    referenceNumber: row.referenceNumber || null,
    debitAmount: row.debitAmount ?? 0,
    creditAmount: row.creditAmount ?? 0,
    occurredAt: row.occurredAt,
    notes: row.notes || null,
    idempotencyKey: row.idempotencyKey || null,
    createdAt: row.createdAt,
  };
}

export class CustomerLedgerRepository {
  constructor(private readonly scope?: InventoryBranchScope) {}

  private shopForCustomer(customerId: string): string {
    const row = getDatabaseConnection().prepare('SELECT shopId FROM Customer WHERE id=?').get(customerId) as {shopId:string} | undefined;
    if (!row) throw new Error('Customer not found.');
    return row.shopId;
  }

  private branchBindings(shopId: string): string {
    return JSON.stringify(inventoryReadBranchIds(shopId, this.scope));
  }

  private companyId(): string {
    const row = getDatabaseConnection().prepare('SELECT id FROM Shop LIMIT 1').get() as {id:string} | undefined;
    if (!row) throw new Error('Company profile is required.');
    return row.id;
  }

  public create(input: {
    customerId: string;
    shopId: string;
    entryType: CustomerLedgerEntryType;
    referenceType: string;
    referenceId: string;
    referenceNumber?: string | null;
    debitAmount?: number;
    creditAmount?: number;
    occurredAt?: string;
    notes?: string | null;
    idempotencyKey?: string | null;
  }): CustomerLedgerEntry {
    try {
      const db = getDatabaseConnection();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO CustomerLedgerEntry (
          id, customerId, shopId, entryType, referenceType, referenceId, referenceNumber,
          debitAmount, creditAmount, occurredAt, notes, idempotencyKey, createdAt, branchId
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.customerId,
        input.shopId,
        input.entryType,
        input.referenceType,
        input.referenceId,
        input.referenceNumber ?? null,
        input.debitAmount ?? 0,
        input.creditAmount ?? 0,
        input.occurredAt ?? now,
        input.notes ?? null,
        input.idempotencyKey ?? null,
        now,
        inventoryWriteBranchId(input.shopId, this.scope)
      );
      return this.findById(id)!;
    } catch (err: any) {
      throw new RepositoryError(`Failed to create customer ledger entry: ${err.message}`);
    }
  }

  public findById(id: string): CustomerLedgerEntry | null {
    try {
      const db = getDatabaseConnection();
      const shopId = this.companyId();
      const row = db.prepare('SELECT * FROM CustomerLedgerEntry WHERE id = ? AND shopId = ? AND branchId IN (SELECT value FROM json_each(?))').get(id, shopId, this.branchBindings(shopId));
      return row ? mapRowToLedger(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to find ledger entry by id: ${err.message}`);
    }
  }

  public findByIdempotencyKey(key: string): CustomerLedgerEntry | null {
    try {
      const db = getDatabaseConnection();
      const shopId = this.companyId();
      const row = db.prepare('SELECT * FROM CustomerLedgerEntry WHERE idempotencyKey = ? AND shopId = ? AND branchId IN (SELECT value FROM json_each(?))').get(key, shopId, this.branchBindings(shopId));
      return row ? mapRowToLedger(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to find ledger entry by idempotency key: ${err.message}`);
    }
  }

  public findOpeningEntry(customerId: string): CustomerLedgerEntry | null {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare(`
        SELECT * FROM CustomerLedgerEntry
        WHERE customerId = ? AND shopId = ? AND branchId IN (SELECT value FROM json_each(?)) AND entryType = 'OPENING_BALANCE'
        LIMIT 1
      `).get(customerId, this.shopForCustomer(customerId), this.branchBindings(this.shopForCustomer(customerId)));
      return row ? mapRowToLedger(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to find customer opening ledger entry: ${err.message}`);
    }
  }

  public getOutstanding(customerId: string): CustomerOutstandingSummary {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare(`
        SELECT
          COALESCE(SUM(debitAmount), 0) AS totalDebits,
          COALESCE(SUM(creditAmount), 0) AS totalCredits
        FROM CustomerLedgerEntry
        WHERE customerId = ? AND shopId = ? AND branchId IN (SELECT value FROM json_each(?))
      `).get(customerId, this.shopForCustomer(customerId), this.branchBindings(this.shopForCustomer(customerId))) as { totalDebits: number; totalCredits: number };

      const totalDebits = row.totalDebits ?? 0;
      const totalCredits = row.totalCredits ?? 0;
      return {
        customerId,
        totalDebits,
        totalCredits,
        outstanding: totalDebits - totalCredits,
      };
    } catch (err: any) {
      throw new RepositoryError(`Failed to load customer outstanding summary: ${err.message}`);
    }
  }

  public listByCustomer(
    customerId: string,
    filter: { page: number; pageSize: number }
  ): { items: (CustomerLedgerEntry & {runningBalance?:number})[]; totalItems: number; totalPages: number;hasOpeningBalance?:boolean } {
    try {
      const db = getDatabaseConnection();
      const pageSize = Math.min(Math.max(filter.pageSize || 25, 1), 200);
      const page = Math.max(filter.page || 1, 1);
      const offset = (page - 1) * pageSize;

      const fromSql = `
        FROM CustomerLedgerEntry
        WHERE customerId = ? AND shopId = ? AND branchId IN (SELECT value FROM json_each(?))
      `;
      const shopId = this.shopForCustomer(customerId);
      const bindings = [customerId, shopId, this.branchBindings(shopId)];

      const count = db.prepare(`SELECT count(*) AS total ${fromSql}`).get(...bindings) as { total: number };
      const rows = db.prepare(`
        SELECT id,customerId,shopId,entryType,referenceType,referenceId,referenceNumber,debitAmount,creditAmount,occurredAt,notes,idempotencyKey,createdAt,
          SUM(ROUND(debitAmount*100)-ROUND(creditAmount*100)) OVER (ORDER BY occurredAt,createdAt,id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)/100.0 AS runningBalance
        ${fromSql}
        ORDER BY occurredAt DESC, createdAt DESC, id DESC
        LIMIT ? OFFSET ?
      `).all(...bindings, pageSize, offset) as any[];

      const items = rows.map(row=>({...mapRowToLedger(row),runningBalance:row.runningBalance}));

      return {
        items,
        totalItems: count.total,
        totalPages: Math.max(1, Math.ceil(count.total / pageSize)),
        hasOpeningBalance: Boolean(this.findOpeningEntry(customerId)),
      };
    } catch (err: any) {
      throw new RepositoryError(`Failed to query customer ledger: ${err.message}`);
    }
  }
}

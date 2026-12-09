import { inventoryReadBranchIds, type InventoryBranchScope } from './inventory-branch-scope';
import { getDatabaseConnection } from '../database-connection';
import { AccountBalance, AccountEntry, AccountsRequest, AccountsResult } from '../../../shared/models/accounts';

export class AccountsRepository {
  constructor(private readonly scope?: InventoryBranchScope) {}
  read(shopId: string, request: AccountsRequest): AccountsResult {
    const db = getDatabaseConnection();
    if (request?.party !== 'customer' && request?.party !== 'supplier') throw new Error('Select a customer or supplier account.');
    const customer = request.party === 'customer';
    const branchIds = JSON.stringify(inventoryReadBranchIds(shopId, this.scope));
    const party = customer ? 'Customer' : 'Supplier';
    const key = customer ? 'customerId' : 'supplierId';
    const signed = customer ? '(debitAmount - creditAmount)' : '(creditAmount - debitAmount)';
    const page = request.page ?? 1;
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new Error('Invalid page.');
    const search = typeof request.search === 'string' ? request.search.trim().slice(0, 100).toLowerCase() : '';
    const balances = db.prepare(`
      SELECT p.id, p.name, ROUND(COALESCE(SUM(${signed}),0),2) balance
      FROM ${party} p LEFT JOIN ${party}LedgerEntry l ON l.${key} = p.id AND l.shopId = ? ${customer ? '' : 'AND l.branchId IN (SELECT value FROM json_each(?))'}
      WHERE instr(lower(p.name), ?) > 0 ${customer ? 'AND p.shopId = ? AND p.isWalkIn = 0' : ''}
      GROUP BY p.id ORDER BY p.name COLLATE NOCASE, p.id
    `).all(...(customer ? [shopId, search, shopId] : [shopId, branchIds, search])) as AccountBalance[];
    const partyId = request.partyId;
    if (!partyId) return { balances, entries: [], page, totalEntries: 0 };
    if (typeof partyId !== 'string' || partyId.length > 100) throw new Error('Invalid account.');
    const { total } = db.prepare(`SELECT COUNT(*) total FROM ${party}LedgerEntry WHERE shopId = ? AND ${key} = ? ${customer ? '' : 'AND branchId IN (SELECT value FROM json_each(?))'}`)
      .get(...(customer ? [shopId, partyId] : [shopId, partyId, branchIds])) as { total: number };
    const entries = db.prepare(`
      SELECT id, entryType, referenceType, referenceId, referenceNumber, debitAmount, creditAmount, occurredAt, notes, runningBalance
      FROM (SELECT *, ROUND(SUM(${signed}) OVER (ORDER BY occurredAt, createdAt, id ROWS UNBOUNDED PRECEDING),2) runningBalance
        FROM ${party}LedgerEntry WHERE shopId = ? AND ${key} = ? ${customer ? '' : 'AND branchId IN (SELECT value FROM json_each(?))'})
      ORDER BY occurredAt DESC, createdAt DESC, id DESC LIMIT 25 OFFSET ?
    `).all(...(customer ? [shopId, partyId, (page - 1) * 25] : [shopId, partyId, branchIds, (page - 1) * 25])) as AccountEntry[];
    return { balances, entries, page, totalEntries: total };
  }
}

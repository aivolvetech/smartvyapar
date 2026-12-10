import { randomUUID } from 'crypto';
import { getDatabaseConnection } from '../database/database-connection';
import { inventoryReadBranchIds, inventoryWriteBranchId, type InventoryBranchScope } from '../database/repositories/inventory-branch-scope';
import { CustomerLedgerRepository } from '../database/repositories/customer-ledger.repository';
import { DocumentSequenceRepository } from '../database/repositories/document-sequence.repository';
import type { CommercialNote, CommercialNoteRequest } from '../../shared/models/commercial-note';
import { assertCustomerVisible } from './sales-order-scope.service';

export class CommercialNoteService {
  constructor(private readonly scope?: InventoryBranchScope) {}
  run(shopId: string, actor: string, request: CommercialNoteRequest, customerIds?: readonly string[]): CommercialNote[] {
    const db = getDatabaseConnection();
    const kind = request?.kind;
    if (kind !== 'CREDIT' && kind !== 'DEBIT') throw new Error('Select a note type.');
    return db.transaction(() => {
      const now = new Date().toISOString();
      const branches = JSON.stringify(inventoryReadBranchIds(shopId, this.scope));
      const branchId = request.action === 'list' ? null : inventoryWriteBranchId(shopId, this.scope);
      if (request.action === 'draft') {
        assertCustomerVisible(customerIds, request.customerId);
        const reason = typeof request.reason === 'string' ? request.reason.trim() : '';
        if (!reason || reason.length > 500) throw new Error('Enter a reason of up to 500 characters.');
        if (!Number.isSafeInteger(request.amountPaise) || request.amountPaise <= 0 || request.amountPaise > 100000000000) {
          throw new Error('Enter a valid positive amount.');
        }
        if (typeof request.customerId !== 'string' ||
            !db.prepare('SELECT 1 FROM Customer WHERE id = ? AND shopId = ? AND isActive = 1 AND isWalkIn = 0')
              .get(request.customerId, shopId)) throw new Error('Select an active customer.');
        db.prepare(`INSERT INTO CommercialNote (id, shopId, customerId, kind, amountPaise, reason, createdBy, createdAt, branchId)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), shopId, request.customerId, kind, request.amountPaise, reason, actor, now, branchId);
      } else if (request.action === 'post' || request.action === 'reverse') {
        if (typeof request.id !== 'string') throw new Error('Select a note.');
        const note = db.prepare('SELECT * FROM CommercialNote WHERE id = ? AND shopId = ? AND kind = ? AND branchId = ?').get(request.id, shopId, kind, branchId) as
          (CommercialNote & { customerId: string }) | undefined;
        if (!note) throw new Error('Note not found.');
        assertCustomerVisible(customerIds, note.customerId);
        const reverse = request.action === 'reverse';
        if (note.status !== (reverse ? 'POSTED' : 'DRAFT')) throw new Error('This note cannot be changed in its current status.');
        const reason = request.action === 'reverse' ? (typeof request.reason === 'string' ? request.reason.trim() : '') : note.reason;
        if (!reason || reason.length > 500) throw new Error('Enter a reversal reason of up to 500 characters.');
        const today = new Date();
        const start = today.getFullYear() - (today.getMonth() < 3 ? 1 : 0);
        const period = `${start}-${String(start + 1).slice(-2)}`;
        const number = note.number ?? new DocumentSequenceRepository().next(`COMMERCIAL_${kind}`, period, `${kind === 'CREDIT' ? 'CCN' : 'CDN'}-${period}-`);
        if (reverse) {
          db.prepare("UPDATE CommercialNote SET status = 'REVERSED', reversedAt = ?, reversedBy = ?, reversalReason = ? WHERE id = ?")
            .run(now, actor, reason, note.id);
        } else {
          db.prepare("UPDATE CommercialNote SET status = 'POSTED', number = ?, postedAt = ?, postedBy = ? WHERE id = ?")
            .run(number, now, actor, note.id);
        }
        const isCredit = (kind === 'CREDIT') !== reverse;
        new CustomerLedgerRepository(this.scope).create({
          shopId, customerId: note.customerId, entryType: reverse ? 'ADJUSTMENT' : isCredit ? 'CREDIT_NOTE' : 'DEBIT_NOTE',
          referenceType: reverse ? 'COMMERCIAL_NOTE_REVERSAL' : 'COMMERCIAL_NOTE', referenceId: note.id, referenceNumber: number,
          debitAmount: isCredit ? 0 : note.amountPaise / 100, creditAmount: isCredit ? note.amountPaise / 100 : 0,
          notes: reason, occurredAt: now, idempotencyKey: `commercial-note:${note.id}:${reverse ? 'reverse' : 'post'}`,
        });
      } else if (request.action !== 'list') {
        throw new Error('Unknown note action.');
      }
      const customers = customerIds === undefined ? null : JSON.stringify(customerIds);
      return db.prepare(`SELECT n.*, c.name customerName FROM CommercialNote n JOIN Customer c ON c.id = n.customerId AND c.shopId = n.shopId
        WHERE n.shopId = ? AND n.kind = ? AND n.branchId IN (SELECT value FROM json_each(?))
          AND (? IS NULL OR n.customerId IN (SELECT value FROM json_each(?)))
        ORDER BY n.createdAt DESC, n.id`).all(shopId, kind, branches, customers, customers) as CommercialNote[];
    }).immediate();
  }
}

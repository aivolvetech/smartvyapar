import { randomUUID } from 'crypto';
import { getDatabaseConnection } from '../database/database-connection';
import { CustomerLedgerRepository } from '../database/repositories/customer-ledger.repository';
import { DocumentSequenceRepository } from '../database/repositories/document-sequence.repository';
import type { CommercialNote, CommercialNoteRequest } from '../../shared/models/commercial-note';

export class CommercialNoteService {
  run(shopId: string, actor: string, request: CommercialNoteRequest): CommercialNote[] {
    const db = getDatabaseConnection();
    const kind = request?.kind;
    if (kind !== 'CREDIT' && kind !== 'DEBIT') throw new Error('Select a note type.');
    return db.transaction(() => {
      const now = new Date().toISOString();
      if (request.action === 'draft') {
        const reason = typeof request.reason === 'string' ? request.reason.trim() : '';
        if (!reason || reason.length > 500) throw new Error('Enter a reason of up to 500 characters.');
        if (!Number.isSafeInteger(request.amountPaise) || request.amountPaise <= 0 || request.amountPaise > 100000000000) {
          throw new Error('Enter a valid positive amount.');
        }
        if (typeof request.customerId !== 'string' ||
            !db.prepare('SELECT 1 FROM Customer WHERE id = ? AND shopId = ? AND isActive = 1 AND isWalkIn = 0')
              .get(request.customerId, shopId)) throw new Error('Select an active customer.');
        db.prepare(`INSERT INTO CommercialNote (id, shopId, customerId, kind, amountPaise, reason, createdBy, createdAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), shopId, request.customerId, kind, request.amountPaise, reason, actor, now);
      } else if (request.action === 'post' || request.action === 'reverse') {
        if (typeof request.id !== 'string') throw new Error('Select a note.');
        const note = db.prepare('SELECT * FROM CommercialNote WHERE id = ? AND shopId = ? AND kind = ?').get(request.id, shopId, kind) as
          (CommercialNote & { customerId: string }) | undefined;
        if (!note) throw new Error('Note not found.');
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
        new CustomerLedgerRepository().create({
          shopId, customerId: note.customerId, entryType: reverse ? 'ADJUSTMENT' : isCredit ? 'CREDIT_NOTE' : 'DEBIT_NOTE',
          referenceType: reverse ? 'COMMERCIAL_NOTE_REVERSAL' : 'COMMERCIAL_NOTE', referenceId: note.id, referenceNumber: number,
          debitAmount: isCredit ? 0 : note.amountPaise / 100, creditAmount: isCredit ? note.amountPaise / 100 : 0,
          notes: reason, occurredAt: now, idempotencyKey: `commercial-note:${note.id}:${reverse ? 'reverse' : 'post'}`,
        });
      } else if (request.action !== 'list') {
        throw new Error('Unknown note action.');
      }
      return db.prepare(`SELECT n.*, c.name customerName FROM CommercialNote n JOIN Customer c ON c.id = n.customerId
        WHERE n.shopId = ? AND n.kind = ? ORDER BY n.createdAt DESC, n.id`).all(shopId, kind) as CommercialNote[];
    }).immediate();
  }
}

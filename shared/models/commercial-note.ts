export type NoteKind = 'CREDIT' | 'DEBIT';
export interface CommercialNote {
  id: string; customerName: string; kind: NoteKind; status: 'DRAFT' | 'POSTED' | 'REVERSED';
  number: string | null; amountPaise: number; reason: string; createdAt: string;
  postedAt: string | null; reversedAt: string | null; reversalReason: string | null;
}
export type CommercialNoteRequest =
  | { action: 'list'; kind: NoteKind }
  | { action: 'draft'; kind: NoteKind; customerId: string; amountPaise: number; reason: string }
  | { action: 'post'; kind: NoteKind; id: string }
  | { action: 'reverse'; kind: NoteKind; id: string; reason: string };

import { FormEvent, useEffect, useState } from 'react';
import type { AccountBalance } from '../../../shared/models/accounts';
import type { CommercialNote, CommercialNoteRequest, NoteKind } from '../../../shared/models/commercial-note';
import { SummaryCards } from '../workspace/Workspace';
import { saveCsv } from '../import/saveCsv';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export default function CommercialNotesModule({ kind, readOnly = false, canExport = true }: {
  kind: NoteKind; readOnly?: boolean; canExport?: boolean;
}) {
  const [notes, setNotes] = useState<CommercialNote[]>([]);
  const [customers, setCustomers] = useState<AccountBalance[]>([]);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [reversal, setReversal] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([window.smartVyapar.commercialNotes({ action: 'list', kind }),
      readOnly ? undefined : window.smartVyapar.accounts({ party: 'customer' })])
      .then(([result, accounts]) => {
        if (!active) return;
        if (!result.success || accounts?.success === false) throw new Error(result.error || accounts?.error || 'Could not load notes.');
        setNotes(result.data ?? []);
        setCustomers(accounts?.data?.balances ?? []);
      }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [kind, readOnly]);

  async function save(request: CommercialNoteRequest) {
    setError('');
    setBusy(true);
    try {
      const response = await window.smartVyapar.commercialNotes(request);
      if (!response.success) throw new Error(response.error || 'The note could not be saved.');
      setNotes(response.data ?? []);
      setReversal('');
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally { setBusy(false); }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void save({ action: 'draft', kind, customerId: String(values.get('customer')),
      amountPaise: Math.round(Number(values.get('amount')) * 100), reason: String(values.get('reason')) })
      .then(ok => { if (ok) form.reset(); });
  }
  const filtered = notes.filter(note => `${note.number ?? ''} ${note.customerName} ${note.reason}`.toLowerCase().includes(search.toLowerCase().trim()));
  const active = notes.filter(note => note.status === 'POSTED');
  return <section>
    <SummaryCards metrics={[
      { label: 'Total notes', value: notes.length },
      { label: 'Draft notes', value: notes.filter(note => note.status === 'DRAFT').length },
      { label: 'Posted notes', value: active.length },
      { label: 'Posted adjustment value', value: currency.format(active.reduce((sum, note) => sum + note.amountPaise, 0) / 100) },
    ]} />
    {!readOnly && <div className="card-surface">
      <h2>New Commercial {kind === 'CREDIT' ? 'Credit' : 'Debit'} Note</h2>
      <p>Account adjustment with no stock movement or GST change.</p>
      <form className="module-toolbar" onSubmit={create}>
        <label>Customer <select className="form-input" name="customer" required defaultValue=""><option value="">Select customer</option>
          {customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
        </select></label>
        <label>Amount <input className="form-input" name="amount" type="number" min="0.01" step="0.01" required /></label>
        <label>Reason <input className="form-input" name="reason" required maxLength={500} /></label>
        <button className="app-btn btn-primary" disabled={busy}>Save Draft</button>
      </form>
    </div>}
    <div className="card-surface">
      <div className="module-toolbar">
        <label>Search notes <input className="form-input" value={search} onChange={event => setSearch(event.target.value)} /></label>
        {canExport && <button className="app-btn" onClick={() => saveCsv(`commercial-${kind.toLowerCase()}-notes.csv`, [
          ['Number', 'Customer', 'Amount', 'Status', 'Reason'],
          ...filtered.map(note => [note.number ?? '', note.customerName, note.amountPaise / 100, note.status, note.reason]),
        ])}>Export CSV</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="table-scroll"><table className="data-table">
        <thead><tr>{['Note', 'Customer', 'Date', 'Amount', 'Reason', 'Status', 'Actions'].map(value => <th key={value}>{value}</th>)}</tr></thead>
        <tbody>{filtered.map(note => <tr key={note.id}>
          <td>{note.number ?? 'Draft'}</td><td>{note.customerName}</td><td>{note.createdAt.slice(0, 10)}</td>
          <td>{currency.format(note.amountPaise / 100)}</td><td>{note.reason}{note.reversalReason && <div>Reversal: {note.reversalReason}</div>}</td>
          <td>{note.status.toLowerCase()}</td>
          <td>{!readOnly && note.status === 'DRAFT' && <button className="app-btn" disabled={busy} onClick={() => {
            if (window.confirm('Post this note to the customer ledger?')) void save({ action: 'post', kind, id: note.id });
          }}>Post Note</button>}
          {!readOnly && note.status === 'POSTED' && <button className="app-btn" disabled={busy} onClick={() => setReversal(note.id)}>Reverse</button>}</td>
        </tr>)}</tbody>
      </table></div>
      {!filtered.length && <p>No notes match your search.</p>}
      {reversal && <form className="module-toolbar" onSubmit={event => {
        event.preventDefault();
        const reason = String(new FormData(event.currentTarget).get('reason'));
        void save({ action: 'reverse', kind, id: reversal, reason });
      }}>
        <label>Reversal reason <input className="form-input" name="reason" maxLength={500} required /></label>
        <button className="app-btn btn-primary" disabled={busy}>Confirm Reversal</button>
        <button className="app-btn" type="button" onClick={() => setReversal('')}>Keep Note</button>
      </form>}
    </div>
  </section>;
}

import { FormEvent, useEffect, useState } from 'react';
import { BANK_MODES, BankingRequest, BankingWorkspace, BankMode } from '../../../shared/models/dms-banking';

const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);

export default function BankingModule() {
  const [data, setData] = useState<BankingWorkspace>();
  const [tab, setTab] = useState<'collections' | 'accounts' | 'ledger'>('collections');
  const [party, setParty] = useState('retailer');
  const [mode, setMode] = useState<BankMode>('CASH');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [reversal, setReversal] = useState<{ id: string; reason: string }>();

  async function send(request: BankingRequest) {
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      const result = await window.smartVyapar.banking(request);
      if (!result.success || !result.data) throw new Error(result.error || 'Banking action failed.');
      setData(result.data);
      if (request.action === 'reverse') setReversal(undefined);
      if (request.action !== 'list') setFeedback({
        account: 'Account created.', payment: 'Manual payment recorded.', reconcile: 'Transaction marked reconciled.',
        reverse: 'Reversal recorded.',
      }[request.action]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void send({ action: 'list' }); }, []);

  function payment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const selected = String(form.get('party') || '');
    void send({
      action: 'payment', invoiceId: party === 'retailer' ? selected : undefined,
      supplierId: party === 'supplier' ? selected : undefined, accountId: String(form.get('account')),
      mode, date: String(form.get('date')), reference: String(form.get('reference') || ''),
      amount: Number(form.get('amount')),
    });
  }

  return <section className="product-module" aria-label="Banking">
    <div className="sub-nav">
      <button className="sub-nav-btn" onClick={() => setTab('collections')}>Payment Collection</button>
      <button className="sub-nav-btn" onClick={() => setTab('accounts')}>Accounts</button>
      <button className="sub-nav-btn" onClick={() => setTab('ledger')}>Bank Ledger</button>
      <button className="sub-nav-btn" disabled={busy} onClick={() => void send({ action: 'list' })}>Refresh</button>
    </div>
    <div className="module-body">
      {error && <p role="alert">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}
      {busy && <p role="status">Processing…</p>}
      {tab === 'collections' && data && <form onSubmit={payment}>
        <h2>Record Manual Payment</h2>
        <fieldset disabled={busy} className="form-grid">
          <label>Payment for <select value={party} onChange={e => setParty(e.target.value)}>
            <option value="retailer">Retailer Invoice</option><option value="supplier">Supplier Outstanding</option>
          </select></label>
          <label>{party === 'retailer' ? 'Invoice' : 'Supplier'} <select key={party} name="party" required defaultValue="">
            <option value="">Select</option>
            {party === 'retailer' ? data.invoices.map(invoice => <option key={invoice.id} value={invoice.id}>
              {invoice.invoiceNumber} · {invoice.retailer} · {money(invoice.outstandingAmount)}
            </option>) : data.suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>
              {supplier.name} · {money(supplier.outstanding)}
            </option>)}
          </select></label>
          <label>Mode <select value={mode} onChange={e => setMode(e.target.value as BankMode)}>
            {BANK_MODES.map(value => <option key={value}>{value}</option>)}
          </select></label>
          <label>Account <select key={mode} required name="account" defaultValue="">
            <option value="">Select</option>
            {data.accounts.filter(account => (account.kind === 'CASH') === (mode === 'CASH')).map(account =>
              <option key={account.id} value={account.id}>{account.name}</option>)}
          </select></label>
          <label>Amount <input name="amount" type="number" step="0.01" min="0.01" required /></label>
          <label>Transaction Date <input name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></label>
          <label>Reference <input name="reference" required={mode !== 'CASH'} /></label>
          <button type="submit">Record Payment</button>
        </fieldset>
      </form>}
      {tab === 'accounts' && data && <>
        <h2>Cash and Bank Accounts</h2>
        <form onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void send({ action: 'account', name: String(form.get('name')), kind: form.get('kind') === 'BANK' ? 'BANK' : 'CASH' });
        }}>
          <label>Account Name <input name="name" required /></label>
          <label> Type <select name="kind"><option value="BANK">Bank</option><option value="CASH">Cash</option></select></label>
          <button disabled={busy}>Add Account</button>
        </form>
        <table className="data-table"><thead><tr><th>Account</th><th>Type</th><th>Recorded Balance</th></tr></thead>
          <tbody>{data.accounts.map(account => <tr key={account.id}><td>{account.name}</td><td>{account.kind}</td>
            <td>{money(account.balancePaise / 100)}</td></tr>)}</tbody></table>
      </>}
      {tab === 'ledger' && data && <>
        <h2>Bank and Cash Ledger</h2>
        <p>Reconciliation records a manual review of the transaction.</p>
        <div style={{ overflow: 'auto' }}><table className="data-table"><thead><tr>
          {['Date', 'Account', 'Source', 'Mode', 'Amount', 'Reference', 'Recorded By', 'Status', 'Actions'].map(heading => <th key={heading}>{heading}</th>)}
        </tr></thead><tbody>{data.movements.map(movement => <tr key={movement.id}>
          <td>{movement.transactionDate}</td><td>{movement.account}</td><td>{movement.source}</td><td>{movement.mode}</td>
          <td>{money(movement.amountPaise / 100)}</td><td>{movement.reference}</td><td>{movement.recordedBy}</td>
          <td>{movement.reversalOf ? 'Reversal' : movement.reversed ? 'Reversed' : movement.reconciledAt ? 'Manually reconciled' : 'Recorded'}</td>
          <td>{!movement.reversalOf && !movement.reversed && <>
            {!movement.reconciledAt && <button disabled={busy} onClick={() => void send({ action: 'reconcile', id: movement.id })}>Reconcile</button>}
            <button disabled={busy} onClick={() => setReversal({ id: movement.id, reason: '' })}>Reverse</button>
          </>}</td>
        </tr>)}</tbody></table></div>
        {reversal && <form onSubmit={event => {
          event.preventDefault();
          void send({ action: 'reverse', id: reversal.id, reason: reversal.reason });
        }}>
          <label>Reversal reason <input required value={reversal.reason}
            onChange={event => setReversal({ ...reversal, reason: event.target.value })} /></label>
          <button type="submit" disabled={busy || !reversal.reason.trim()}>Confirm Reversal</button>
          <button type="button" disabled={busy} onClick={() => setReversal(undefined)}>Cancel</button>
        </form>}
        {!data.movements.length && <p>No bank or cash movements recorded.</p>}
      </>}
    </div>
  </section>;
}

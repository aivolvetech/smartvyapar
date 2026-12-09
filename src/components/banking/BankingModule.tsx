import type { Capability } from '../../../shared/models/feature-control';
import { FormEvent, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { BANK_MODES, BankingRequest, BankingWorkspace, BankMode } from '../../../shared/models/dms-banking';
import { Button, ErrorState, FormField, FormSection, Input, LoadingState, Select, StatusBadge, Tabs, formatDateDisplay } from '../ui';

const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);

export default function BankingModule({
  initialTab = 'collections',
  initialParty = 'retailer',
  capabilities,
  assignedAccountsOnly = false,
  readOnly = false,
  supplierOnly = false,
  scopeLabel,
}: {
  initialTab?: 'collections' | 'accounts' | 'ledger';
  initialParty?: 'retailer' | 'supplier';
  capabilities?: Capability[];
  assignedAccountsOnly?: boolean;
  readOnly?: boolean;
  supplierOnly?: boolean;
  scopeLabel?: string;
}) {
  const canViewCustomers = !supplierOnly && (!capabilities || capabilities.includes('outstanding.customerBalance'));
  const canViewSuppliers = !capabilities || capabilities.includes('outstanding.supplierBalance');
  const canCollect = !readOnly && !assignedAccountsOnly && (!capabilities || capabilities.includes('banking.post')) &&
    (canViewCustomers || canViewSuppliers);
  const canAddAccount = !readOnly && !supplierOnly && !assignedAccountsOnly && (!capabilities || capabilities.includes('banking.manageSettings'));
  const canReverse = !readOnly && (!capabilities || capabilities.includes('banking.reverse'));
  const canReconcile = !readOnly && (!capabilities || capabilities.includes('banking.editDraft'));
  const effectiveTab = initialTab === 'collections' && !canCollect ? 'ledger' : initialTab;
  const effectiveParty = initialParty === 'retailer' && !canViewCustomers ? 'supplier'
    : initialParty === 'supplier' && !canViewSuppliers ? 'retailer' : initialParty;

  const [data, setData] = useState<BankingWorkspace>();
  const [tab, setTab] = useState<'collections' | 'accounts' | 'ledger'>(effectiveTab);
  const [party, setParty] = useState<string>(effectiveParty);

  useEffect(() => {
    setTab(effectiveTab);
    setParty(effectiveParty);
  }, [effectiveTab, effectiveParty]);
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

  return <section className="sv-card" aria-label="Banking">
    {scopeLabel && <p className="sv-section-title">{scopeLabel} — recorded movements {readOnly ? '(read only)' : ''}</p>}
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
      <Tabs<'collections' | 'accounts' | 'ledger'>
        active={tab}
        onChange={setTab}
        items={[
          ...(canCollect ? [{ key: 'collections' as const, label: 'Payment Collection' }] : []),
          { key: 'accounts', label: 'Accounts' },
          { key: 'ledger', label: 'Bank Ledger' },
        ]}
      />
      <Button disabled={busy} onClick={() => void send({ action: 'list' })}>
        <RefreshCw size={14} />
        <span>Refresh</span>
      </Button>
    </div>
    <div>
      <ErrorState message={error} />
      {feedback && <div className="sv-alert sv-alert-success" role="status">{feedback}</div>}
      {busy && <LoadingState message="Processing…" />}
      {tab === 'collections' && canCollect && data && <form onSubmit={payment}>
        <FormSection title="Record Manual Payment" description="Collect retailer invoice payments or pay supplier outstanding balances.">
        <fieldset disabled={busy} className="sv-form-grid" style={{ border: 0, margin: 0, padding: 0 }}>
          <FormField label="Payment For"><Select value={party} onChange={e => setParty(e.target.value)}>
            {canViewCustomers && <option value="retailer">Retailer Invoice</option>}
            {canViewSuppliers && <option value="supplier">Supplier Outstanding</option>}
          </Select></FormField>
          <FormField label={party === 'retailer' ? 'Invoice' : 'Supplier'} required><Select key={party} name="party" required defaultValue="">
            <option value="">Select</option>
            {party === 'retailer' ? data.invoices.map(invoice => <option key={invoice.id} value={invoice.id}>
              {invoice.invoiceNumber} · {invoice.retailer} · {money(invoice.outstandingAmount)}
            </option>) : data.suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>
              {supplier.name} · {money(supplier.outstanding)}
            </option>)}
          </Select></FormField>
          <FormField label="Mode"><Select value={mode} onChange={e => setMode(e.target.value as BankMode)}>
            {BANK_MODES.map(value => <option key={value}>{value}</option>)}
          </Select></FormField>
          <FormField label="Account" required><Select key={mode} required name="account" defaultValue="">
            <option value="">Select</option>
            {data.accounts.filter(account => (account.kind === 'CASH') === (mode === 'CASH')).map(account =>
              <option key={account.id} value={account.id}>{account.name}</option>)}
          </Select></FormField>
          <FormField label="Amount" required><Input name="amount" type="number" step="0.01" min="0.01" required /></FormField>
          <FormField label="Transaction Date" required><Input name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></FormField>
          <FormField label="Reference"><Input name="reference" required={mode !== 'CASH'} /></FormField>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <Button type="submit" variant="primary" disabled={busy}>Submit Payment</Button>
          </div>
        </fieldset>
        </FormSection>
      </form>}
      {tab === 'accounts' && data && <>
        <h2 className="sv-section-title">Cash and Bank Accounts</h2>
        {canAddAccount && <form className="sv-filter-bar" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void send({ action: 'account', name: String(form.get('name')), kind: form.get('kind') === 'BANK' ? 'BANK' : 'CASH' });
        }}>
          <FormField label="Account Name" required><Input name="name" required /></FormField>
          <FormField label="Type"><Select name="kind"><option value="BANK">Bank</option><option value="CASH">Cash</option></Select></FormField>
          <Button type="submit" variant="primary" disabled={busy}>Add Account</Button>
        </form>}
        <div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Account</th><th>Type</th><th className="sv-num">Recorded Balance</th></tr></thead>
          <tbody>{data.accounts.map(account => <tr key={account.id}><td><strong>{account.name}</strong></td><td><StatusBadge status={account.kind} /></td>
            <td className="sv-num"><strong>{money(account.balancePaise / 100)}</strong></td></tr>)}</tbody></table></div>
      </>}
      {tab === 'ledger' && data && <>
        <h2 className="sv-section-title">Bank and Cash Ledger</h2>
        <p className="sv-section-sub">Reconciliation records a manual review of the transaction.</p>
        <div className="sv-table-wrap"><table className="sv-table"><thead><tr>
          {['Date', 'Account', 'Source', 'Mode', 'Amount', 'Reference', 'Recorded By', 'Status', 'Actions'].map(heading => <th key={heading}>{heading}</th>)}
        </tr></thead><tbody>{data.movements.map(movement => <tr key={movement.id}>
          <td>{formatDateDisplay(movement.transactionDate)}</td><td>{movement.account}</td><td>{movement.source}</td><td>{movement.mode}</td>
          <td className="sv-num"><strong>{money(movement.amountPaise / 100)}</strong></td><td>{movement.displayReference ?? movement.reference}</td><td>{movement.recordedBy}</td>
          <td><StatusBadge status={movement.reversalOf ? 'REVERSAL' : movement.reversed ? 'REVERSED' : movement.reconciledAt ? 'RECONCILED' : 'RECORDED'} /></td>
          <td>{!movement.reversalOf && !movement.reversed && <div style={{ display: 'flex', gap: 6 }}>
            {canReconcile && !movement.reconciledAt && <Button size="sm" disabled={busy} onClick={() => void send({ action: 'reconcile', id: movement.id })}>Reconcile</Button>}
            {canReverse && !movement.salesReturnId && <Button size="sm" variant="danger" disabled={busy} onClick={() => setReversal({ id: movement.id, reason: '' })}>Reverse</Button>}
          </div>}</td>
        </tr>)}</tbody></table></div>
        {reversal && <form onSubmit={event => {
          event.preventDefault();
          void send({ action: 'reverse', id: reversal.id, reason: reversal.reason });
        }}>
          <label>Reversal reason <Input required value={reversal.reason}
            onChange={event => setReversal({ ...reversal, reason: event.target.value })} /></label>
          <button type="submit" disabled={busy || !reversal.reason.trim()}>Confirm Reversal</button>
          <button type="button" disabled={busy} onClick={() => setReversal(undefined)}>Cancel</button>
        </form>}
        {!data.movements.length && <p>No bank or cash movements recorded.</p>}
      </>}
    </div>
  </section>;
}

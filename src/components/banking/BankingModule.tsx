import {allocate} from '../../../shared/models/distributor';
import type { Capability } from '../../../shared/models/feature-control';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { BANK_MODES, BankingRequest, BankingWorkspace, BankMode } from '../../../shared/models/dms-banking';
import { Button, ErrorState, FormField, FormSection, Input, LoadingState, Modal, Select, StatusBadge, Tabs, formatDateDisplay, formatDateTimeDisplay } from '../ui';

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
  const [reconcile,setReconcile]=useState<string>();
  const [confirmed,setConfirmed]=useState(false);
  const [audit,setAudit]=useState<string>();
  const [order,setOrder]=useState<'single'|'newest'|'oldest'>('single');
  const [anchor,setAnchor]=useState('');
  const [amount,setAmount]=useState('');
  const [base,setBase]=useState('');
  const chosen=data?.invoices.find(i=>i.id===anchor);
  const [automatic,auto]=useState(false);
  const taxBase=Math.round(Number(base)*100);
  const tax=party==='retailer'&&order==='single'&&chosen?Math.round(taxBase*Math.round(chosen.tdsRate*10000)/1000000):0;
  const available=Math.min(chosen?.availableAdvance??0,Math.round((chosen?.outstandingAmount??0)*100));
  const split=party==='retailer'&&order!=='single';
  const plan=order==='single'?[]:allocate(data?.invoices??[],anchor,Number(amount),order);
  const excess=Math.round(Number(amount)*100)-plan.reduce((s,r)=>s+r.paise,0);
  const requestLock=useRef(false);
  const selectedMovement=data?.movements.find(m=>m.id===(reversal?.id??reconcile??audit));
  const closeAction=()=>{if(requestLock.current)return;setReversal(undefined);setReconcile(undefined);setAudit(undefined);setConfirmed(false);setError('');};

  async function send(request: BankingRequest) {
    if(requestLock.current)return;
    requestLock.current=true;
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      const result = await window.smartVyapar.banking(request);
      if (!result.success || !result.data) throw new Error(result.error || 'Banking action failed.');
      setData(result.data);
      if(request.action==='payment'){auto(false);setBase('');setAmount('');setAnchor('');}
      if (request.action === 'reverse') setReversal(undefined);
      if (request.action === 'reconcile') setReconcile(undefined);
      setConfirmed(false);
      if (request.action !== 'list') setFeedback({
        account: 'Account created.', payment: request.action==='payment'&&request.applyAdvance?'Advance applied.':'Payment recorded.', reconcile: 'Transaction marked reconciled.',
        reverse: 'Reversal recorded.',
      }[request.action]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      requestLock.current=false;
      setBusy(false);
    }
  }

  useEffect(() => { void send({ action: 'list' }); }, []);

  function payment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if(party==='retailer'&&order==='single'&&chosen?.tdsRate&&Number(base)>0&&!(tax>0)){setError('Check withholding amount.');return}
    if(tax>0&&!window.confirm('Confirm actual receipt '+money(Number(amount))+' plus retailer withholding '+money(tax/100)+'? Only the receipt enters the bank.'))return;
    if(split&&excess>0&&!window.confirm('Save '+money(excess/100)+' as '+(automatic?'automatically applied':'manually applied')+' advance for '+chosen?.retailer+'?'))return;
    const selected = String(form.get('party') || '');
    void send({
      action: 'payment', ...(tax>0?{tds:{base:taxBase,paise:tax}}:{}), ...(split&&excess>0?{excess:{paise:excess,automatic}}:{}), ...(party==='retailer'&&order!=='single'?{order,preview:plan}:{}), invoiceId: party === 'retailer' ? selected : undefined,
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
          <FormField label="Payment For"><Select value={party} onChange={e => {setParty(e.target.value);setAnchor('');setBase('')}}>
            {canViewCustomers && <option value="retailer">Retailer Invoice</option>}
            {canViewSuppliers && <option value="supplier">Supplier Outstanding</option>}
          </Select></FormField>
          <FormField label={party === 'retailer' ? 'Invoice' : 'Supplier'} required><Select key={party} name="party" required value={anchor} onChange={e=>{setAnchor(e.target.value);setBase('');auto(false)}}>
            <option value="">Select</option>
            {party === 'retailer' ? data.invoices.map(invoice => <option key={invoice.id} value={invoice.id}>
              {invoice.invoiceNumber} · {invoice.retailer} · {money(invoice.outstandingAmount)}
            </option>) : data.suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>
              {supplier.name} · {money(supplier.outstanding)}
            </option>)}
          </Select></FormField>
          {party==='retailer'&&<FormField label="Allocation"><Select value={order} onChange={e=>{setOrder(e.target.value as typeof order);setBase('');auto(false)}}>
            <option value="single">Selected invoice</option><option value="newest">Retailer · Latest first</option><option value="oldest">Retailer · Oldest first</option>
          </Select></FormField>}
          {party==='retailer'&&chosen&&order==='single'&&chosen.tdsRate>0&&<FormField label={'TDS · '+chosen.tdsRate+'% · confirmed base'}>
            <Input type="number" min="0" step="0.01" value={base} onChange={e=>setBase(e.target.value)}/>
            <small>TDS receivable {money(tax/100)} · Leave blank unless deducted. Enter actual cash/bank receipt below.</small>
          </FormField>}
          {party==='retailer'&&chosen&&available>0&&<Button type="button" disabled={busy} onClick={()=>{
            if(window.confirm('Apply '+money(available/100)+' existing advance to '+chosen.invoiceNumber+'? No bank movement.'))
              void send({action:'payment',invoiceId:chosen.id,applyAdvance:available,amount:0,accountId:'',mode:'CASH',date:new Date().toISOString().slice(0,10)});
          }}>Apply advance {money(available/100)}</Button>}
          {split&&<div style={{gridColumn:'1 / -1',background:'#eff6ff',padding:12}}>
            <strong>{chosen?.retailer} · One movement per invoice. Unique reference required. Reverse each part separately.</strong>
            {plan.map(p=><div key={p.id}>{data.invoices.find(i=>i.id===p.id)?.invoiceNumber} · {money(p.paise/100)}</div>)}
            {excess>0&&<label><input type="checkbox" checked={automatic} onChange={e=>auto(e.target.checked)}/> Excess {money(excess/100)} · Automatically apply to new invoices. Leave unchecked for manual allocation.</label>}
          </div>}
          <FormField label="Mode"><Select value={mode} onChange={e => setMode(e.target.value as BankMode)}>
            {BANK_MODES.map(value => <option key={value}>{value}</option>)}
          </Select></FormField>
          <FormField label="Account" required><Select key={mode} required name="account" defaultValue="">
            <option value="">Select</option>
            {data.accounts.filter(account => (account.kind === 'CASH') === (mode === 'CASH')).map(account =>
              <option key={account.id} value={account.id}>{account.name}</option>)}
          </Select></FormField>
          <FormField label="Amount" required><Input name="amount" value={amount} onChange={e=>setAmount(e.target.value)} type="number" step="0.01" min="0.01" required /></FormField>
          <FormField label="Transaction Date" required><Input name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></FormField>
          <FormField label="Reference"><Input name="reference" required={mode !== 'CASH'} /></FormField>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <Button type="submit" variant="primary" disabled={busy||(split&&(!plan.length||excess<0))}>Submit Payment</Button>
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
          <td>{formatDateDisplay(movement.transactionDate)}</td><td>{movement.account}</td><td>{movement.source}{!!movement.tdsPaise&&<div>TDS {money(movement.tdsPaise/100)} {movement.reversed?'· reversed':''}</div>}{movement.advancePaise!=null&&<div>Advance left {money(movement.advancePaise/100)}</div>}</td><td>{movement.mode}</td>
          <td className="sv-num"><strong>{money(movement.amountPaise / 100)}</strong></td><td>{movement.displayReference ?? movement.reference}</td><td>{movement.recordedBy}</td>
          <td><StatusBadge status={movement.reversalOf ? 'REVERSAL' : movement.reversed ? 'REVERSED' : movement.reconciledAt ? 'RECONCILED' : 'RECORDED'} /></td>
          <td>{!movement.reversalOf && !movement.reversed && <div style={{ display: 'flex', gap: 6 }}>
            {canReconcile && !movement.reconciledAt && <Button size="sm" disabled={busy} onClick={() => {setError('');setConfirmed(false);setReconcile(movement.id);}}>Reconcile</Button>}
            {canReverse && !movement.salesReturnId && <Button size="sm" variant="danger" disabled={busy} onClick={() => {setError('');setConfirmed(false);setReversal({ id: movement.id, reason: '' });}}>Reverse</Button>}
          </div>}<Button size="sm" disabled={busy} onClick={()=>{setError('');setAudit(movement.id);}}>Details</Button></td>
        </tr>)}</tbody></table></div>
        {(reversal||reconcile||audit)&&selectedMovement&&<Modal open title={reversal?'Reverse Transaction':reconcile?'Confirm Reconciliation':'Transaction Audit Details'} maxWidth={540} dismissible={!busy} onClose={closeAction}>
          <ErrorState message={error}/>
          <div className="sv-card" style={{display:'grid',gap:8,marginBottom:14}}>
            <div><strong>Source:</strong> {selectedMovement.source}</div>
            <div><strong>Account:</strong> {selectedMovement.account}</div>
            <div><strong>Amount:</strong> {money(selectedMovement.amountPaise/100)}</div>
            <div><strong>Mode:</strong> {selectedMovement.mode}</div>
            <div><strong>Reference:</strong> {selectedMovement.displayReference??selectedMovement.reference??'—'}</div>
            <div><strong>Transaction date:</strong> {formatDateDisplay(selectedMovement.transactionDate)}</div>
            <div><strong>Recorded by:</strong> {selectedMovement.recordedBy}</div>
            {selectedMovement.reconciledAt&&<div><strong>Reconciled:</strong> {selectedMovement.reconciledBy||'—'} · {formatDateTimeDisplay(selectedMovement.reconciledAt)}</div>}
            {selectedMovement.reversed&&<><div><strong>Reversed by:</strong> {selectedMovement.reversedBy||'—'}</div><div><strong>Reversal date:</strong> {formatDateDisplay(selectedMovement.reversedDate||'')}</div><div><strong>Reason:</strong> {selectedMovement.reversalReason||'—'}</div></>}
            {selectedMovement.reversalOf&&<><div><strong>Original movement:</strong> {selectedMovement.reversalOf}</div><div><strong>Reason:</strong> {selectedMovement.reason||'—'}</div></>}
          </div>
          {reconcile&&<><p>Verify this entry against the bank statement or cash records. Reconciliation does not change bank balances or customer/supplier outstanding.</p><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I verified this transaction against the actual records.</label></>}
          {reversal&&<><div className="sv-alert">This creates an opposite bank movement and reverses the linked financial effects. The original record is retained. It does not initiate an external bank refund.</div><FormField label="Reversal reason" required><Input value={reversal.reason} disabled={busy} maxLength={500} onChange={e=>setReversal({...reversal,reason:e.target.value})}/></FormField><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I confirm the original transaction must be reversed.</label></>}
          <div className="sv-page-actions" style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:16}}><Button disabled={busy} onClick={closeAction}>{audit?'Close':'Cancel'}</Button>
            {reconcile&&<Button variant="primary" disabled={busy||!confirmed||!canReconcile} onClick={()=>void send({action:'reconcile',id:reconcile})}>Confirm Reconciliation</Button>}
            {reversal&&<Button variant="danger" disabled={busy||!confirmed||!reversal.reason.trim()||!canReverse} onClick={()=>void send({action:'reverse',id:reversal.id,reason:reversal.reason})}>Confirm Reversal</Button>}
          </div>
        </Modal>}
        {!data.movements.length && <p>No bank or cash movements recorded.</p>}
      </>}
    </div>
  </section>;
}

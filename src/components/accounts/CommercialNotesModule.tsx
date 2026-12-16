import { FormEvent, useEffect, useState } from 'react';
import type { AccountBalance } from '../../../shared/models/accounts';
import type { CommercialNote, CommercialNoteRequest, NoteKind } from '../../../shared/models/commercial-note';
import { Button, Input, Select, FormField, SummaryCard, SummaryGrid, RecordHeader, RecordDetailsCard, BackToListButton, StatusBadge, EmptyState, LoadingState, Pagination, Modal } from '../ui';
import { Download, Plus, FileText, RefreshCw } from 'lucide-react';
import {useEscapeLayer} from '../../utils/escapeNavigation';
import { saveCsv } from '../import/saveCsv';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export default function CommercialNotesModule({ kind, readOnly = false, canExport = true }: {
  kind: NoteKind; readOnly?: boolean; canExport?: boolean;
}) {
  const [selected,setSelected]=useState('');
  const [page,setPage]=useState(1);
  const [status,setStatus]=useState('ALL');
  const [creating,setCreating]=useState(false);
  const [loading,setLoading]=useState(true);
  const [revision,refresh]=useState(0);
  const [notes, setNotes] = useState<CommercialNote[]>([]);
  const [customers, setCustomers] = useState<AccountBalance[]>([]);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [reversal, setReversal] = useState('');

  useEscapeLayer('detail',!!selected&&!creating&&!reversal,()=>setSelected(''));
  useEffect(() => {
    setLoading(true);setError('');setNotes([]);setCustomers([]);
    let active = true;
    Promise.all([window.smartVyapar.commercialNotes({ action: 'list', kind }),
      readOnly ? undefined : window.smartVyapar.accounts({ party: 'customer' })])
      .then(([result, accounts]) => {
        if (!active) return;
        if (!result.success || accounts?.success === false) throw new Error(result.error || accounts?.error || 'Could not load notes.');
        setNotes(result.data ?? []);
        setCustomers(accounts?.data?.balances ?? []);
      }).catch(failure => { if (active) setError(String(failure)); }).finally(()=>{if(active)setLoading(false);});
    return () => { active = false; };
  }, [kind, readOnly, revision]);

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
      .then(ok => { if (ok) { form.reset(); setCreating(false); } });
  }
  const filtered=notes.filter(n=>(status==='ALL'||n.status===status)&&`${n.number??''} ${n.customerName} ${n.reason}`.toLowerCase().includes(search.toLowerCase().trim()));
  const active=notes.filter(n=>n.status==='POSTED'),note=notes.find(n=>n.id===selected),title=kind==='CREDIT'?'Credit Note':'Debit Note';
  const date=(s:string|null)=>s?new Date(s).toLocaleString('en-IN'):'—';
  const totalPages=Math.max(1,Math.ceil(filtered.length/15)),safePage=Math.min(page,totalPages);
  if(loading)return <LoadingState message="Loading commercial notes…"/>;
  return <section className="sv-dash sv-account-workspace">
    {error&&<p className="sv-field-error" role="alert">{error}</p>}
    {note?<><div className="sv-record-navigation"><div><span className="sv-page-desc">Accounts / {title}s / Details</span><h1 className="sv-page-title">{title} Details</h1></div><BackToListButton label="Back to notes" onClick={()=>{setSelected('');setReversal('');}}/></div>
      <RecordHeader avatar={kind==='CREDIT'?'CN':'DN'} title={note.number||'Draft '+title} subtitle={note.customerName} status={note.status} statusTone={note.status==='POSTED'?'success':note.status==='REVERSED'?'neutral':'warning'} actions={<>{!readOnly&&note.status==='DRAFT'&&<Button variant="primary" disabled={busy} onClick={()=>{if(window.confirm('Post this note to the customer ledger?'))void save({action:'post',kind,id:note.id});}}>Post Note</Button>}{!readOnly&&note.status==='POSTED'&&<Button variant="danger" disabled={busy} onClick={()=>setReversal(note.id)}>Reverse Note</Button>}</>}/>
      <SummaryGrid><SummaryCard label="Adjustment amount" value={currency.format(note.amountPaise/100)} icon={<FileText size={18}/>}/><SummaryCard label="Status" value={note.status}/><SummaryCard label="Ledger effect" value={note.status==='DRAFT'?'Not posted':note.status==='REVERSED'?'Reversed':kind==='CREDIT'?'Credit':'Debit'}/></SummaryGrid>
      <RecordDetailsCard title="Document Information" columns={2} items={[{label:'Customer',value:note.customerName},{label:'Document number',value:note.number||'Draft'},{label:'Reason',value:note.reason},{label:'Created',value:date(note.createdAt)},{label:'Posted',value:date(note.postedAt)},{label:'Reversed',value:date(note.reversedAt)},{label:'Reversal reason',value:note.reversalReason||'—'}]}/>
      <div className="sv-dash-panel"><h2 className="sv-dash-panel-title">Commercial adjustment</h2><p className="sv-page-desc">Account adjustment only. No stock movement or GST change. {note.status==='DRAFT'?'No ledger entry has been posted.':note.status==='REVERSED'?'The original adjustment has been reversed.':'Posted to customer ledger.'}</p></div>
    </>:<>
    <div className="sv-dash-head"><div><h1 className="sv-page-title">{title}s</h1><p className="sv-page-desc">Commercial account adjustments · authorized branch scope</p></div><div className="sv-report-actions"><Button onClick={()=>refresh(v=>v+1)}><RefreshCw size={15}/> Refresh</Button>{!readOnly&&<Button variant="primary" onClick={()=>setCreating(true)}><Plus size={15}/> New {title}</Button>}</div></div>
    <SummaryGrid><SummaryCard label="Total notes" value={notes.length}/><SummaryCard label="Draft notes" value={notes.filter(n=>n.status==='DRAFT').length}/><SummaryCard label="Posted notes" value={active.length}/><SummaryCard label="Posted adjustment value" value={currency.format(active.reduce((s,n)=>s+n.amountPaise,0)/100)}/></SummaryGrid>
    <div className="sv-dash-panel"><div className="sv-dash-panel-head"><h2 className="sv-dash-panel-title">Documents</h2>{canExport&&<Button onClick={()=>saveCsv('commercial-'+kind.toLowerCase()+'-notes.csv',[['Number','Customer','Amount','Status','Reason'],...filtered.map(n=>[n.number??'',n.customerName,n.amountPaise/100,n.status,n.reason])])}><Download size={15}/> Export CSV</Button>}</div>
    <div className="sv-report-filters"><FormField label="Search notes"><Input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Number, customer or reason"/></FormField><FormField label="Status"><Select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="ALL">All statuses</option><option value="DRAFT">Draft</option><option value="POSTED">Posted</option><option value="REVERSED">Reversed</option></Select></FormField></div>
    <div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Note','Customer','Date','Amount','Reason','Status'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{filtered.slice((safePage-1)*15,safePage*15).map(n=><tr key={n.id}><td><button className="sv-account-link" onClick={()=>setSelected(n.id)}>{n.number||'Draft '+title}</button></td><td>{n.customerName}</td><td>{date(n.createdAt)}</td><td className="sv-num">{currency.format(n.amountPaise/100)}</td><td>{n.reason}</td><td><StatusBadge status={n.status}/></td></tr>)}{!filtered.length&&<tr><td colSpan={6}><EmptyState title="No matching notes"/></td></tr>}</tbody></table></div><Pagination page={safePage} totalPages={totalPages} totalItems={filtered.length} onPageChange={setPage}/></div></>}
    {creating&&!readOnly&&<Modal open title={'New '+title} onClose={()=>setCreating(false)}><form className="sv-master-form" onSubmit={create}><p>Commercial adjustment only; no GST or stock change.</p><FormField label="Customer"><Select name="customer" required defaultValue=""><option value="">Select customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Select></FormField><FormField label="Amount"><Input name="amount" type="number" min="0.01" step="0.01" required/></FormField><FormField label="Reason"><Input name="reason" maxLength={500} required/></FormField>{error&&<p role="alert">{error}</p>}<div className="sv-master-footer"><Button type="button" onClick={()=>setCreating(false)}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Save Draft</Button></div></form></Modal>}
    {reversal&&!readOnly&&<Modal open title="Reverse commercial note" onClose={()=>setReversal('')}><form className="sv-master-form" onSubmit={e=>{e.preventDefault();void save({action:'reverse',kind,id:reversal,reason:String(new FormData(e.currentTarget).get('reason'))});}}><FormField label="Reversal reason"><Input name="reason" required maxLength={500}/></FormField>{error&&<p role="alert">{error}</p>}<div className="sv-master-footer"><Button type="button" onClick={()=>setReversal('')}>Keep Note</Button><Button type="submit" variant="danger" disabled={busy}>Confirm Reversal</Button></div></form></Modal>}
  </section>;
}

import {useState} from 'react';
import {assets,liabilities,expenseNames,modes,type FinanceCommand,type FinanceKind} from '../../../shared/models/finance-entry';
import type {ReportRow} from '../../../shared/models/report-workspace';
type Row=ReportRow['values'];
const label=(kind:string)=>kind[0]+kind.slice(1).toLowerCase();
const rupees=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
export function FinanceRegister({rows,branchId,from,to,balance,refresh,editable}:{
  rows:Row[];branchId:string;from:string;to:string;balance:boolean;refresh:()=>void;editable:boolean;
}){
 const [draft,setDraft]=useState<FinanceCommand>();
 const [amount,setAmount]=useState('');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [history,setHistory]=useState('');
 const [opening,setOpening]=useState(false);
 const saved=rows.filter(r=>r.kind && r.latest===r.revision);
 const categories=[...expenseNames,...new Set(saved.filter(r=>r.kind==='CATEGORY').map(r=>String(r.category)))];
 const listing=saved.filter(r=>balance?r.kind==='OPENING'||r.kind==='BALANCE':r.kind==='INCOME'||r.kind==='EXPENSE');
 const snapshot=draft?.kind==='OPENING'||draft?.kind==='BALANCE';
 const choices=snapshot?[...liabilities,...assets]:draft?.kind==='INCOME'?['Other income']:categories;
 function begin(kind:FinanceKind,row?:Row,cancel=false){
   setError('');setHistory('');
   setAmount(row?(Number(row.amountPaise)/100).toFixed(2):'');
   setDraft({id:row?String(row.id):crypto.randomUUID(),revision:Number(row?.revision||0),kind,branchId,
     category:String(row?.category??(kind==='EXPENSE'?expenseNames[0]:kind==='INCOME'?'Other income':kind==='CATEGORY'?'':liabilities[0])),
     day:String(row?.day??(kind==='OPENING'?from:to)),description:String(row?.description??''),mode:String(row?.mode??modes[0]),cancel,amountPaise:0});
 }
 async function save(){
   if(!draft||busy)return;
   if(draft.kind!=='CATEGORY'&&!/^-?\d{1,12}(\.\d{1,2})?$/.test(amount)){setError('Use up to two decimal places.');return;}
   if(!snapshot && draft.kind!=='CATEGORY' && (draft.day<from||draft.day>to) || draft.day>to){
     setError('Choose a date within the report period.');return;
   }
   setBusy(true);setError('');
   try{
     const result=await window.smartVyapar.saveFinanceEntry?.({...draft,amountPaise:Math.round(Number(amount)*100)});
     if(!result?.success)throw Error(result?.error||'Saving requires the desktop app.');
     setDraft(undefined);refresh();
   }catch(e){setError(String(e));}finally{setBusy(false);}
 }
 return <section className="fin-box fin-register">
   <div className="fin-head"><h3>{balance?'Opening & closing balances':'Expense & income register'}</h3>
   {editable&&!draft&&(balance?<><button onClick={()=>begin('OPENING')}>+ Opening balance</button><button className="fin-action" onClick={()=>begin('BALANCE')}>+ Closing balance</button></>:<>
    <button className="fin-action" onClick={()=>begin('EXPENSE')}>+ Add expense</button><button onClick={()=>begin('INCOME')}>+ Add income</button>
    <button onClick={()=>begin('CATEGORY')}>+ Category</button><button onClick={()=>setOpening(!opening)}>Categories</button></>)}</div>
   {opening&&<p>{categories.join(' · ')}</p>}
   {!editable&&<p>Only Company Owner or Company Admin can enter amounts. Select one branch in the application header.</p>}
   <p>{balance?'Opening figures are recorded for reference. Enter confirmed closing values for the exact as-of date, including retained earnings once.':'Use zero only to confirm no expense or income. Entries affect management reports only. No bank or payment ledger is posted.'}</p>
   {draft&&<form onSubmit={e=>{e.preventDefault();void save();}}>
    <fieldset disabled={busy}><legend>{draft.cancel?'Cancel':draft.revision?'Edit':'New'} {label(draft.kind)}</legend>
    {draft.cancel?<label>Reason<input required maxLength={300} value={draft.reason||''} onChange={e=>setDraft({...draft,reason:e.target.value})}/></label>:<>
      {draft.kind==='CATEGORY'?<label>Category name<input required maxLength={60} value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}/></label>:<>
      <label>Date<input type="date" required value={draft.day} max={to} min={snapshot?undefined:from} onChange={e=>setDraft({...draft,day:e.target.value})}/></label>
      <label>Category<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}>{choices.map(n=><option key={n}>{n}</option>)}</select></label>
      <label>Amount (₹)<input type="number" required step="0.01" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      {!snapshot&&<label>Mode<select value={draft.mode} onChange={e=>setDraft({...draft,mode:e.target.value})}>{modes.map(n=><option key={n}>{n}</option>)}</select></label>}
      <label>Description<input maxLength={300} required={!snapshot} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
      </>}
    </>}
    <button className="fin-action" type="submit">{draft.cancel?'Confirm cancellation':'Save'}</button>
    <button type="button" onClick={()=>{setDraft(undefined);setError('');}}>Discard</button></fieldset>
    {error&&<p role="alert">{error}</p>}
   </form>}
   <div className="fin-table"><table><thead><tr>{['Date','Trade name','Type','Category','Description','Mode','Amount','Actions'].map(h=><th key={h}>{h}</th>)}</tr></thead>
   <tbody>{listing.map(r=><tr key={String(r.id)} className={r.cancelled?'fin-cancelled':''}><td>{r.day}</td><td>{rows.find(b=>b.branch&&b.bid===r.bid)?.branch}</td>
     <td>{r.cancelled?'Cancelled':label(String(r.kind))}</td><td>{r.category}</td><td>{r.description}</td><td>{r.mode}</td>
     <td>{rupees.format(Number(r.amountPaise)/100)}</td><td>
       <button onClick={()=>setHistory(history===r.id?'':String(r.id))}>History</button>
       {editable&&!draft&&!r.cancelled&&<><button onClick={()=>begin(r.kind as FinanceKind,r)}>Edit</button>
       <button onClick={()=>begin(r.kind as FinanceKind,r,true)}>Cancel</button></>}
     </td></tr>)}</tbody></table>{!listing.length&&<p>No saved entries for this selection.</p>}</div>
   {history&&rows.filter(r=>r.id===history).map(r=><p key={String(r.revision)}>v{r.revision} · {r.day} · {r.category} · {r.description} · {r.mode} · {rupees.format(Number(r.amountPaise)/100)} · {r.actor} · {new Date(String(r.changedAt)).toLocaleString()} {r.cancelled?' · Cancelled · '+r.reason:''}</p>)}
 </section>;
}

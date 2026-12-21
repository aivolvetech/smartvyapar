import {useEffect,useState} from 'react';
import type {ResetOptions,ResetPreview,ResetResult,ResetHistory} from '../../../shared/models/transaction-reset';

export default function TransactionResetSection({standalone=false}:{standalone?:boolean}={}){
 const [history,setHistory]=useState<ResetHistory[]>([]);
 const [visible,setVisible]=useState(false),[checked,setChecked]=useState(false),[options,setOptions]=useState<ResetOptions>({mode:'FULL',resetInvoice:false,resetPurchase:false});
 const [preview,setPreview]=useState<ResetPreview|null>(null),[result,setResult]=useState<ResetResult|null>(null);
 const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{let live=true;window.smartVyapar.dmsSession().then(res=>{
   const u=res.data?.user;if(live){setVisible(Boolean(u&&(u.standardRole??u.roleTemplate)==='COMPANY_OWNER'));setChecked(true);}
 }).catch(()=>{if(live)setChecked(true);});return()=>{live=false;};},[]);
 const change=(next:ResetOptions)=>{setOptions(next);setPreview(null);setPassword('');setConfirmation('');setResult(null);};
 async function run(execute:boolean){
   setBusy(true);setMessage('');
   try{
     const res=await window.smartVyapar.transactionReset?.(execute&&preview?
       {action:'execute',options,fingerprint:preview.fingerprint,password,confirmation}:{action:'preview',options});
     if(!res?.success||!res.data||typeof res.data==='boolean'||Array.isArray(res.data))throw Error(res?.error||'Reset unavailable.');
     if('fingerprint' in res.data){setPreview(res.data);setResult(null);}else{setResult(res.data);setPreview(null);}
   }catch(e){setMessage(e instanceof Error?e.message:'Reset failed.');if(execute)setPreview(null);}
   finally{setBusy(false);setPassword('');setConfirmation('');}
 }
 async function loadHistory(){
   setMessage('');
   try{const res=await window.smartVyapar.transactionReset?.({action:'history'});
     if(!res?.success||!Array.isArray(res.data))throw Error(res?.error||'Reset history unavailable.');
     setHistory(res.data);
   }catch(e){setMessage(e instanceof Error?e.message:'History unavailable.');}
 }
 if(!visible)return standalone?<section className="sv-card"><h2>Transaction Data Reset</h2><p>{checked?'Company Owner access is required. Sign in as the Company Owner to preview or reset company transactions.':'Checking access…'}</p></section>:null;
 return <details open={standalone||undefined} className="sv-card"><summary>Transaction Data Reset — Company Owner Only</summary>
   <p><strong>Danger:</strong> Permanently removes business transactions across the entire company. Select All Branches first. Master data stays; verified encrypted backup is mandatory. Do not use on statutory or live records requiring retention.</p>
   <fieldset disabled={busy} style={{display:'grid',gap:8}}>
     <label>Reset mode<select className="form-input" value={options.mode} onChange={e=>change({...options,mode:e.target.value as ResetOptions['mode']})}>
       <option value="FULL">Full Transaction Reset (including opening stock)</option><option value="KEEP_OPENING_STOCK">Preserve Opening Stock</option></select></label>
     <label><input type="checkbox" checked={options.resetInvoice} onChange={e=>change({...options,resetInvoice:e.target.checked})}/> Reset invoice counter</label>
     <label><input type="checkbox" checked={options.resetPurchase} onChange={e=>change({...options,resetPurchase:e.target.checked})}/> Reset purchase counter</label>
     <button className="app-btn btn-secondary" onClick={()=>void run(false)}>Preview Reset</button>
     {preview&&<><h3>{preview.company} — {preview.total} transaction records</h3><p>Supplier opening balances will also be cleared; all master identities and configuration remain.</p>
       <div className="sv-table-wrap" style={{maxHeight:250,overflow:'auto'}}><table className="data-table"><thead><tr><th>Transaction table</th><th>Records</th></tr></thead><tbody>{preview.counts.filter(r=>r.count>0).map(r=><tr key={r.name}><td>{r.name}</td><td>{r.count}</td></tr>)}</tbody></table></div>
       <label>Owner password<input type="password" autoComplete="current-password" className="form-input" value={password} onChange={e=>setPassword(e.target.value)}/></label>
       <label>Type RESET TRANSACTIONS<input className="form-input" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
       <button className="app-btn btn-danger" disabled={!password||confirmation!=='RESET TRANSACTIONS'} onClick={()=>void run(true)}>Create Verified Backup &amp; Reset Transactions</button>
     </>}
   </fieldset>
   {busy&&<p>Working… do not close the application.</p>}
   {message&&<p role="alert">{message}</p>}
   {result&&<div role="status"><strong>{result.deleted} records removed.</strong><p>Encrypted backup: {result.backupPath}</p><p>Company sessions were signed out. Sign in again before continuing.</p><button className="app-btn btn-primary" onClick={()=>window.location.reload()}>Sign In Again</button></div>}
   <details><summary>Reset audit history</summary><button className="app-btn btn-secondary" onClick={()=>void loadHistory()}>Load History</button>
     {history.map(h=><div key={h.checksum}><strong>{h.completedAt} · {h.actor} · {h.deleted} records · {h.mode}</strong><p>{h.backupPath}</p><p>SHA-256: {h.checksum}</p></div>)}
   </details>
 </details>;
}

import {useEffect,useRef,useState} from 'react';
import {AlertTriangle,CheckCircle2,ShieldCheck,DatabaseBackup,LockKeyhole,LoaderCircle} from 'lucide-react';
import {Button,Input,Select,SummaryCard,SummaryGrid,Modal} from '../ui';
import {formatDateTimeDisplay} from '../../utils/formatters';
import type {ResetOptions,ResetPreview,ResetResult,ResetHistory,ResetProgress} from '../../../shared/models/transaction-reset';
const groups:Record<string,string>={
 AdvanceUse:'Accounting & settlements',RetailerWithholding:'Accounting & settlements',RetailerExcess:'Accounting & settlements',CommissionApproval:'Accounting & settlements',InvoiceRepSnapshot:'Sales & billing',
 SalesOrderInvoiceAllocation:'Sales & billing',SalesOrderInvoiceLink:'Sales & billing',SalesOrderFulfillmentMigrationIssue:'Sales & billing',SalesOrderEvent:'Sales & billing',SalesOrderLine:'Sales & billing',SalesOrder:'Sales & billing',SalesInvoiceLine:'Sales & billing',SalesInvoice:'Sales & billing',
 StockTransferDiscrepancyDecision:'Stock transfers',StockTransferReceiptLine:'Stock transfers',StockTransferLine:'Stock transfers',StockTransferEvent:'Stock transfers',StockTransfer:'Stock transfers',
 BankMovement:'Banking & payments',SalesPayment:'Banking & payments',SalesReturnLine:'Returns',SalesReturn:'Returns',PurchaseInvoiceLine:'Purchases',PurchaseInvoice:'Purchases',CommercialNote:'Credit & debit notes',
 CustomerLedgerEntry:'Accounting & settlements',SupplierLedgerEntry:'Accounting & settlements',InventoryAdjustmentLine:'Inventory adjustments',InventoryAdjustment:'Inventory adjustments',InventoryOpeningBalance:'Opening stock records',InventoryTransaction:'Inventory ledger',FinanceRevision:'Expenses & other finance',
};
const stages:ResetProgress[]=['CHECKING','BACKUP','VERIFYING_BACKUP','RESETTING','VERIFYING_RESET'];
const stageLabels:Record<ResetProgress,string>={CHECKING:'Checking data and authorization',BACKUP:'Creating encrypted backup',VERIFYING_BACKUP:'Verifying encrypted backup and fingerprint',RESETTING:'Resetting transactions atomically',VERIFYING_RESET:'Validating master data and database integrity'};
const num=(n:number)=>n.toLocaleString('en-IN');
export default function TransactionResetSection({standalone=false}:{standalone?:boolean}={}){
 const [history,setHistory]=useState<ResetHistory[]>([]),[historyLoaded,setHistoryLoaded]=useState(false);
 const [visible,setVisible]=useState(false),[checked,setChecked]=useState(false),[options,setOptions]=useState<ResetOptions>({mode:'FULL',resetInvoice:false,resetPurchase:false});
 const [preview,setPreview]=useState<ResetPreview|null>(null),[result,setResult]=useState<ResetResult|null>(null);
 const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState<'preview'|'execute'|null>(null),[message,setMessage]=useState(''),[stage,setStage]=useState<ResetProgress>('CHECKING');
 const running=useRef(false);
 useEffect(()=>{let live=true;window.smartVyapar.dmsSession().then(res=>{
   const u=res.data?.user;if(live){setVisible(Boolean(u&&(u.standardRole??u.roleTemplate)==='COMPANY_OWNER'));setChecked(true);}
 }).catch(()=>{if(live)setChecked(true);});return()=>{live=false;};},[]);
 useEffect(()=>window.smartVyapar.onTransactionResetProgress?.(next=>{if(running.current)setStage(next);}),[]);
 const change=(next:ResetOptions)=>{setOptions(next);setPreview(null);setPassword('');setConfirmation('');setResult(null);setMessage('');};
 async function run(execute:boolean){
   if(running.current||result||(execute&&(!preview||!password||confirmation!=='RESET TRANSACTIONS')))return;
   running.current=true;setBusy(execute?'execute':'preview');setStage('CHECKING');setMessage('');
   if(!execute)setPreview(null);
   try{
     const res=await window.smartVyapar.transactionReset?.(execute&&preview?
       {action:'execute',options,fingerprint:preview.fingerprint,password,confirmation}:{action:'preview',options});
     if(!res?.success||!res.data||typeof res.data==='boolean'||Array.isArray(res.data))throw Error(res?.error||'Reset unavailable.');
     if('fingerprint' in res.data){setPreview(res.data);setResult(null);}else{setResult(res.data);setPreview(null);}
   }catch(e){setMessage(e instanceof Error?e.message:'Reset failed.');if(execute)setPreview(null);}
   finally{running.current=false;setBusy(null);setPassword('');setConfirmation('');}
 }
 async function loadHistory(){
   if(running.current)return;setMessage('');
   try{const res=await window.smartVyapar.transactionReset?.({action:'history'});
     if(!res?.success||!Array.isArray(res.data))throw Error(res?.error||'Reset history unavailable.');
     setHistory(res.data);setHistoryLoaded(true);
   }catch(e){setMessage(e instanceof Error?e.message:'History unavailable.');}
 }
 if(!visible)return standalone?<section className="sv-card"><h2>Transaction Data Reset</h2><p>{checked?'Company Owner access is required. Sign in as the Company Owner to preview or reset company transactions.':'Checking access…'}</p></section>:null;
 const counts=new Map<string,number>();
 for(const r of preview?.counts??[]){const name=groups[r.name]??'Other transaction records';counts.set(name,(counts.get(name)??0)+r.count);}
 const content=<div className="sv-reset-layout">
   <div className="sv-reset-warning" role="note"><AlertTriangle size={22}/><div><strong>Permanent company-wide data deletion</strong><p>All branches are affected. Master identities and configuration are preserved, but supplier opening financial balances are cleared. Use only on a disposable or approved company with no statutory retention requirement.</p></div></div>
   <div className="sv-reset-columns">
     <section className="sv-card sv-reset-section">
       <h3>1. Configure reset</h3>
       <p className="sv-reset-muted">Select All Branches in the top bar before continuing.</p>
       <label>Reset mode<Select disabled={!!busy||!!result} value={options.mode} onChange={e=>change({...options,mode:e.target.value as ResetOptions['mode']})}><option value="FULL">Full reset — including opening stock</option><option value="KEEP_OPENING_STOCK">Preserve opening stock</option></Select></label>
       <label className="sv-reset-checkbox"><input type="checkbox" disabled={!!busy||!!result} checked={options.resetInvoice} onChange={e=>change({...options,resetInvoice:e.target.checked})}/> Reset invoice number series</label>
       <label className="sv-reset-checkbox"><input type="checkbox" disabled={!!busy||!!result} checked={options.resetPurchase} onChange={e=>change({...options,resetPurchase:e.target.checked})}/> Reset purchase number series</label>
       <div className="sv-reset-actions"><Button variant="primary" disabled={!!busy||!!result} onClick={()=>void run(false)}>{busy==='preview'?'Preparing preview…':'Preview affected transactions'}</Button></div>
     </section>
     <section className="sv-card sv-reset-section">
       <h3><ShieldCheck size={18}/> Safety controls</h3>
       <ul className="sv-reset-safety"><li>Owner password and typed confirmation required.</li><li>Unique encrypted backup and checksum verified before deletion.</li><li>Data changes after preview reject the reset.</li><li>Atomic cleanup, master integrity check and audit history.</li></ul>
       <p className="sv-reset-muted">Backup restore requires a separate verified recovery procedure; do not replace a live database manually.</p>
     </section>
   </div>
   {busy==='preview'&&<section className="sv-card sv-reset-section" role="status" aria-live="polite"><h3><LoaderCircle className="sv-reset-spinner" size={19}/> Preparing transaction preview</h3>
     <p className="sv-reset-muted">Checking counts and data fingerprint in the background.</p>
     <p className="sv-reset-muted">Please wait. Do not close the application or switch workspaces.</p>
   </section>}
   <Modal open={busy==='execute'} title="Transaction reset in progress" onClose={()=>{}} dismissible={false} maxWidth={520}><div className="sv-reset-section" role="status" aria-live="polite"><h3><LoaderCircle size={19} className="sv-reset-spinner"/> {stageLabels[stage]}</h3><ol className="sv-reset-steps">{stages.map((s,i)=><li key={s} className={i<stages.indexOf(stage)?'done':i===stages.indexOf(stage)?'current':''}>{i<stages.indexOf(stage)?<CheckCircle2 size={16}/>:i===stages.indexOf(stage)?<LoaderCircle size={16} className="sv-reset-spinner"/>:<span className="sv-reset-step-number">{i+1}</span>}{stageLabels[s]}</li>)}</ol><p className="sv-reset-muted">Please wait. Company operations are temporarily locked until the reset finishes.</p></div></Modal>
   {preview&&<section className="sv-card sv-reset-section">
     <h3>2. Review affected records</h3>
     <SummaryGrid className="sv-reset-summary"><SummaryCard label="Company" value={preview.company}/><SummaryCard label="Database records affected" value={num(preview.total)}/><SummaryCard label="Master identities" value="Preserved" icon={<ShieldCheck size={18}/>}/></SummaryGrid>
     <p className="sv-reset-muted">Counts include linked database rows, not distinct invoices or orders. Opening financial balances are cleared in both modes.</p>
     <div className="sv-table-wrap"><table className="data-table"><thead><tr><th>Business module</th><th className="sv-num">Records affected</th></tr></thead><tbody>{[...counts].filter(([,n])=>n>0).map(([name,count])=><tr key={name}><td>{name}</td><td className="sv-num">{num(count)}</td></tr>)}{preview.total===0&&<tr><td colSpan={2}>No transaction rows to remove. Selected counters and supplier balances may still be reset.</td></tr>}</tbody><tfoot><tr><th>Total database records</th><th className="sv-num">{num(preview.total)}</th></tr></tfoot></table></div>
     <details><summary>Technical breakdown</summary><div className="sv-table-wrap" style={{maxHeight:200,overflow:'auto'}}><table className="data-table"><tbody>{preview.counts.filter(r=>r.count>0).map(r=><tr key={r.name}><td>{r.name}</td><td className="sv-num">{num(r.count)}</td></tr>)}</tbody></table></div></details>
   </section>}
   {preview&&<section className="sv-card sv-reset-section">
     <h3><LockKeyhole size={18}/> 3. Confirm backup and reset</h3>
     <div className="sv-reset-columns"><label>Owner password<Input type="password" disabled={!!busy} autoComplete="current-password" maxLength={200} value={password} onChange={e=>setPassword(e.target.value)}/></label><label>Type RESET TRANSACTIONS<Input disabled={!!busy} value={confirmation} placeholder="RESET TRANSACTIONS" onChange={e=>setConfirmation(e.target.value)}/></label></div>
     <div className="sv-reset-actions"><Button disabled={!!busy} onClick={()=>{setPreview(null);setPassword('');setConfirmation('');}}>Cancel preview</Button><Button variant="danger" disabled={!!busy||!password||confirmation!=='RESET TRANSACTIONS'} onClick={()=>void run(true)}><DatabaseBackup size={16}/> Create verified backup & reset</Button></div>
   </section>}
   {message&&<div className="form-error-msg" role="alert">{message}</div>}
   {result&&<section className="sv-card sv-reset-section" role="status"><h3><CheckCircle2 size={20}/> Reset completed</h3><strong>{num(result.deleted)} records removed.</strong><p className="sv-reset-path">Encrypted backup: {result.backupPath}</p><p className="sv-reset-path">SHA-256: {result.checksum}</p><p>Company sessions were signed out. Sign in again before continuing.</p><div className="sv-reset-actions"><Button variant="primary" onClick={()=>window.location.reload()}>Sign in again</Button></div></section>}
   <details className="sv-card sv-reset-section"><summary>Reset audit history</summary><div className="sv-reset-actions"><Button disabled={!!busy||!!result} onClick={()=>void loadHistory()}>Load history</Button></div>
     {historyLoaded&&!history.length&&<p>No reset history found.</p>}
     {history.map(h=><div key={h.checksum} className="sv-reset-audit"><strong>{formatDateTimeDisplay(h.completedAt)} · {h.actor} · {num(h.deleted)} records · {h.mode==='FULL'?'Full reset':'Preserve opening stock'}</strong><p className="sv-reset-path">{h.backupPath}</p><p className="sv-reset-path">SHA-256: {h.checksum}</p></div>)}
   </details>
 </div>;
 return standalone?content:<details className="sv-card"><summary>Transaction Data Reset — Company Owner Only</summary>{content}</details>;
}

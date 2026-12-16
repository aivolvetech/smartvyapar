import {useState,useEffect} from 'react';
import {Download,Database,FileSpreadsheet,ShieldCheck,CalendarDays,ClipboardCheck,Check,AlertCircle,Package,Building2,ShoppingBag,ShoppingCart,Boxes,Wallet,Users} from 'lucide-react';
import {Button,Input,Select,FormField,PageLayout,PageSection,FormGrid,SummaryGrid,SummaryCard,StatusBadge,FormActionFooter} from '../ui';
import {EXPORT_GROUPS,EXPORT_GROUP_RIGHTS,GST_EXPORT_RIGHTS,type ExportGroup} from '../../../shared/models/export-center';
import type {Capability} from '../../../shared/models/feature-control';
import type {BranchContextState} from '../../../shared/models/branch';

const icons={MASTERS:Package,ORGANIZATION:Building2,PURCHASE:ShoppingBag,SALES:ShoppingCart,INVENTORY:Boxes,FINANCE:Wallet,ACCESS:Users};
const steps=['Select period','Review requirements','Download CA workbook'];
export default function ExportCenterModule({gst=false,capabilities,branchContext}:{gst?:boolean;capabilities?:readonly Capability[];branchContext?:BranchContextState|null}){
 const has=(right:Capability)=>!capabilities||capabilities.includes(right);
 const allowed=EXPORT_GROUPS.filter(([id])=>EXPORT_GROUP_RIGHTS[id].every(has)).map(([id])=>id);
 const allowedKey=allowed.join(',');
 const [groups,setGroups]=useState<ExportGroup[]>(()=>allowed);
 useEffect(()=>{setGroups(old=>old.filter(id=>allowed.includes(id)));},[allowedKey]);
 const selected=groups.filter(id=>allowed.includes(id));
 const [format,setFormat]=useState('XLSX');
 const [month,setMonth]=useState(()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');});
 const [step,setStep]=useState(0);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState<{ok:boolean;text:string}|null>(null);
 const valid=/^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
 const missingGST=GST_EXPORT_RIGHTS.filter(right=>!has(right));
 const scopeReady=!!branchContext&&(branchContext.isAllBranches||(branchContext.branches.length===1&&(branchContext.isAllLocations||branchContext.locations.length===1)));
 const scopeLabel=branchContext?.isAllBranches?'All branches':branchContext?.activeBranch?.name??'No branch';
 async function download(){
   setBusy(true);setMessage(null);
   try{
     const result=await window.smartVyapar.exportBusinessData(gst?'GST:'+month:'CENTER:'+format+':'+selected.join(','));
     if(result.success)setMessage({ok:true,text:gst?'Draft CA workbook saved. Share securely with your CA for review.':'Export saved successfully.'});
     else if(result.error!=='Export cancelled')setMessage({ok:false,text:result.error||'Export failed.'});
   }catch(e){setMessage({ok:false,text:e instanceof Error?e.message:'Export failed.'});}
   finally{setBusy(false);}
 }
 return <PageLayout>
   <SummaryGrid>
     <SummaryCard label="Company" value={branchContext?.companyName??'Active company'} icon={<Building2 size={18}/>}/>
     <SummaryCard label="Selected scope" value={scopeLabel} hint="Complete company scope required" icon={<Database size={18}/>}/>
     <SummaryCard label={gst?'Return period':'Available modules'} value={gst?month:allowed.length+' / '+EXPORT_GROUPS.length} icon={gst?<CalendarDays size={18}/>:<Package size={18}/>}/>
     <SummaryCard label={gst?'Preparation status':'Selected modules'} value={gst?'Draft':selected.length} icon={<ShieldCheck size={18}/>}/>
   </SummaryGrid>
   {!scopeReady&&<div className="sv-card sv-export-notice" role="status"><AlertCircle size={20}/><div><strong>Company-wide scope required</strong><p>Select All Branches in the top bar. For a single branch, select all warehouses if more than one exists. Backend validates complete scope.</p></div></div>}
   {gst?<>
     <PageSection title="GST Return Preparation" description="Guided draft preparation for your chartered accountant.">
       <div className="sv-export-steps">{steps.map((label,i)=><div key={label} className={'sv-export-step'+(i===step?' active':'')}><span>{i<step?<Check size={16}/>:i+1}</span><strong>{label}</strong></div>)}</div>
     </PageSection>
     <PageSection title={steps[step]} description={step===0?'Choose the month for which the CA working file is required.':step===1?'Review the available evidence and remaining statutory checks.':'Download one draft Excel workbook.'}>
       {step===0?<FormGrid columns={2}><FormField label="Return month" required><Input type="month" value={month} onChange={e=>{setMonth(e.target.value);setMessage(null);}}/></FormField><FormField label="Output"><div className="sv-export-inline"><FileSpreadsheet size={18}/> Excel working file</div></FormField></FormGrid>:step===1?<div className="sv-export-review">
         {['Sales and purchase registers','Sales return and commercial note registers','Sales tax exceptions and CA checklist'].map(x=><div key={x}><ClipboardCheck size={18}/><span>{x}</span><StatusBadge status="Included" tone="info"/></div>)}
         {['Historical purchase GST identity','GSTR-2B reconciliation and eligible ITC','Statutory GSTR-1 / GSTR-3B / HSN'].map(x=><div key={x}><AlertCircle size={18}/><span>{x}</span><StatusBadge status="CA review required" tone="warning"/></div>)}
       </div>:<div className="sv-export-inline"><FileSpreadsheet size={24}/><div><strong>SmartVyapar_CA_Draft_{month}.xlsx</strong><p>Draft only — not a portal-ready GST return.</p></div></div>}
       {!!missingGST.length&&<div className="sv-export-notice" role="alert"><AlertCircle size={18}/><div><strong>Missing GST export permissions</strong><p>{missingGST.join(', ')}</p></div></div>}
       <FormActionFooter left={<Button disabled={busy||step===0} onClick={()=>setStep(s=>s-1)}>Back</Button>}>{step<2?<Button variant="primary" disabled={!valid||busy} onClick={()=>setStep(s=>s+1)}>Continue</Button>:<Button variant="primary" disabled={busy||!valid||!scopeReady||!!missingGST.length} onClick={download}><Download size={16}/>{busy?'Exporting…':'Download CA Working File'}</Button>}</FormActionFooter>
     </PageSection>
   </>:<>
     <PageSection title="Export configuration" description="Choose the output format. All dates are included.">
       <FormGrid columns={2}><FormField label="Export format"><Select value={format} disabled={busy} onChange={e=>setFormat(e.target.value)}><option value="XLSX">Excel workbook (.xlsx)</option><option value="JSON">JSON data package (.json)</option></Select></FormField><FormField label="Data scope"><div className="sv-export-inline"><ShieldCheck size={18}/> All company branches and warehouses</div></FormField></FormGrid>
     </PageSection>
     <PageSection title="Select modules" description="Unavailable modules show the exact required permissions." actions={<><Button disabled={busy} onClick={()=>setGroups(allowed)}>Select available</Button><Button disabled={busy} onClick={()=>setGroups([])}>Clear all</Button></>}>
       <div className="sv-export-grid">{EXPORT_GROUPS.map(([id,label])=>{const Icon=icons[id],missing=EXPORT_GROUP_RIGHTS[id].filter(right=>!has(right)),checked=selected.includes(id);return <label key={id} className={'sv-export-tile'+(checked?' selected':'')+(missing.length?' unavailable':'')}><input type="checkbox" checked={checked} disabled={busy||!!missing.length} onChange={e=>setGroups(g=>e.target.checked?[...g,id]:g.filter(x=>x!==id))}/><Icon size={22}/><div><strong>{label}</strong><p>{missing.length?'Missing: '+missing.join(', '):'Available for export'}</p></div></label>;})}</div>
       <FormActionFooter left={<span>{selected.length} modules selected</span>}><Button variant="primary" disabled={busy||!selected.length||!scopeReady} onClick={download}><Download size={16}/>{busy?'Exporting…':'Download Export'}</Button></FormActionFooter>
     </PageSection>
   </>}
   <PageSection title="Data protection"><div className="sv-export-inline"><ShieldCheck size={20}/><p>{gst?'CA must verify statutory figures and file the return.':'Read-only business export, not a database backup. Credentials, encryption keys and raw audit details are excluded.'}</p></div></PageSection>
   {message&&<div className="sv-card sv-export-notice" role={message.ok?'status':'alert'}>{message.ok?<Check size={20}/>:<AlertCircle size={20}/>}<div><strong>{message.ok?'Completed':'Export not completed'}</strong><p>{message.text}</p></div></div>}
 </PageLayout>;
}

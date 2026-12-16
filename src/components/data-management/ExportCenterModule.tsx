import {useState} from 'react';
import {Download} from 'lucide-react';
import {Button,Input,Select,FormField,PageLayout,PageSection,FormGrid} from '../ui';
import {EXPORT_GROUPS,type ExportGroup} from '../../../shared/models/export-center';

export default function ExportCenterModule({gst=false}:{gst?:boolean}){
 const [groups,setGroups]=useState<ExportGroup[]>(EXPORT_GROUPS.map(x=>x[0]));
 const [format,setFormat]=useState('XLSX');
 const [month,setMonth]=useState(()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');});
 const [step,setStep]=useState(0);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState<{ok:boolean;text:string}|null>(null);
 const valid=/^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
 async function download(){
   setBusy(true);setMessage(null);
   try{
     const result=await window.smartVyapar.exportBusinessData(gst?'GST:'+month:'CENTER:'+format+':'+groups.join(','));
     if(result.success)setMessage({ok:true,text:gst?'Draft CA workbook saved. Share securely with your CA for review.':'Export saved successfully.'});
     else if(result.error!=='Export cancelled')setMessage({ok:false,text:result.error||'Export failed.'});
   }catch(e){setMessage({ok:false,text:e instanceof Error?e.message:'Export failed.'});}
   finally{setBusy(false);}
 }
 return <PageLayout>
   <PageSection title={gst?'GST Return Preparation — CA working files':'Centralized Data Export'} description="Select All Branches in the company workspace before exporting. Company administrator and source-data permissions are required.">
     {gst?<>
       <p>Step {step+1} of 3 — {['Select return month','Review required CA checks','Download draft workbook'][step]}</p>
       {step===0?<FormField label="Return month"><Input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></FormField>:step===1?<div>
         <p>The workbook contains sales, purchases, return and note registers plus a CA checklist.</p>
         <p>Historical purchase GST identity, GSTR-2B reconciliation, statutory GSTR-1/3B and HSN generation are not yet supported. Your CA must verify these separately.</p>
       </div>:<p>Download a single Excel working file for {month}. It is not a portal-ready return and does not file GST.</p>}
       <div className="sv-page-actions"><Button disabled={busy||step===0} onClick={()=>setStep(s=>s-1)}>Back</Button>{step<2?<Button variant="primary" disabled={!valid||busy} onClick={()=>setStep(s=>s+1)}>Continue</Button>:<Button variant="primary" disabled={busy||!valid} onClick={download}><Download size={16}/>{busy?'Exporting…':'Download CA Working File'}</Button>}</div>
     </>:<>
       <FormGrid columns={2}><FormField label="Export format"><Select value={format} disabled={busy} onChange={e=>setFormat(e.target.value)}><option value="XLSX">Excel workbook</option><option value="JSON">JSON data package</option></Select></FormField><FormField label="Scope"><p>All company branches and warehouses · all dates</p></FormField></FormGrid>
       <div className="sv-page-actions"><Button disabled={busy} onClick={()=>setGroups(EXPORT_GROUPS.map(x=>x[0]))}>Select all</Button><Button disabled={busy} onClick={()=>setGroups([])}>Clear all</Button></div>
       <FormGrid columns={2}>{EXPORT_GROUPS.map(([id,label])=><label key={id} style={{display:'flex',gap:10,padding:12,alignItems:'center'}}><input type="checkbox" checked={groups.includes(id)} disabled={busy} onChange={e=>setGroups(g=>e.target.checked?[...g,id]:g.filter(x=>x!==id))}/>{label}</label>)}</FormGrid>
       <p>{groups.length} modules selected. Read-only business data; not a database backup. Credentials, encryption keys and raw security audit details are excluded.</p>
       <Button variant="primary" disabled={busy||!groups.length} onClick={download}><Download size={16}/>{busy?'Exporting…':'Download Export'}</Button>
     </>}
     {message&&<p role={message.ok?'status':'alert'}>{message.text}</p>}
   </PageSection>
 </PageLayout>;
}

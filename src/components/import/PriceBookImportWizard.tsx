import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Download, FileSpreadsheet, Trash2, UploadCloud } from 'lucide-react';
import type { PriceBookImportResult } from '../../../shared/models/price-book';
import { Button, ErrorState, EmptyState, Input, LoadingState, Modal, Select, StatusBadge, StickyActionFooter, SummaryCard, Pagination } from '../ui';
import { saveCsv } from './saveCsv';

const HEADERS=['Price Book Code','Product Code','UOM','Selling Price','Wholesale Price','MRP','Effective From','Effective To'];
const STEPS=['1. Upload File','2. Validate & Preview','3. Import Result'];
const PAGE_SIZE=20;
export default function PriceBookImportWizard({selectedBookId,onClose,onImported}:{selectedBookId:string;onClose:()=>void;onImported:()=>void}){
  const input=useRef<HTMLInputElement>(null);
  const lock=useRef(false);
  const [step,setStep]=useState(1),[csv,setCsv]=useState(''),[name,setName]=useState(''),[size,setSize]=useState(0);
  const [phase,setPhase]=useState('');
  const [busy,setBusy]=useState(false),[drag,setDrag]=useState(false),[error,setError]=useState('');
  const [preview,setPreview]=useState<PriceBookImportResult>(),[page,setPage]=useState(1),[filter,setFilter]=useState('ALL'),[search,setSearch]=useState('');
  const invalid=preview?.rows.filter(r=>r.error).length??0;
  const rows=useMemo(()=> (preview?.rows??[]).filter(r=>(filter==='ALL'||(filter==='INVALID'?!!r.error:!r.error))&&[r.priceBookCode,r.productCode,r.error??'',String(r.row)].join(' ').toLowerCase().includes(search.trim().toLowerCase())),[preview,filter,search]);
  const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
  function reset(){setCsv('');setName('');setSize(0);setPreview(undefined);setError('');setStep(1);setPage(1);setFilter('ALL');setSearch('');}
  async function read(file:File){
    if(lock.current)return;
    reset();lock.current=true;setBusy(true);setPhase('Reading CSV file…');
    try{if(!file.name.toLowerCase().endsWith('.csv'))throw new Error('Choose a CSV file.');if(file.size>5000000)throw new Error('File exceeds 5 MB.');const content=await file.text();if(!content.trim())throw new Error('File is empty.');setCsv(content);setName(file.name);setSize(file.size);}
    catch(e){setError(e instanceof Error?e.message:'Could not read file.');}
    finally{lock.current=false;setBusy(false);}
  }
  async function run(commit:boolean){
    if(lock.current||!csv||(commit&&!preview?.valid))return;
    lock.current=true;setBusy(true);setPhase(commit?'Importing validated records…':'Validating price book rows…');setError('');
    try{await new Promise<void>(resolve=>window.setTimeout(resolve,0));const res=await window.smartVyapar.importPriceBook({id:selectedBookId,csv,commit});if(!res.success||!res.data)throw new Error(res.error||'Import failed.');setPreview(res.data);setPage(1);setFilter('ALL');setSearch('');
      if(commit&&res.data.imported>0){setStep(3);onImported();}else{setStep(2);if(commit&&!res.data.valid)setError('Data changed since validation. Review errors before importing again.');}}
    catch(e){setError(e instanceof Error?e.message:'Import failed.');}
    finally{lock.current=false;setBusy(false);}
  }
  return <Modal open title="Import Price Book Items" onClose={onClose} dismissible={!busy} maxWidth={1080}>
    <div className="sv-wizard-steps-5" style={{gridTemplateColumns:'repeat(3,minmax(0,1fr))'}} aria-label="Import wizard steps">{STEPS.map((label,i)=><div key={label} className={'sv-step'+(step===i+1?' is-active':'')+(step>i+1?' is-done':'')}>{step>i+1&&<CheckCircle2 size={14}/>}<span>{label}</span></div>)}</div>
    <ErrorState message={error}/>
    {step===1&&<div className="sv-card">
      <div className="sv-section-head"><div><h2 className="sv-section-title">Upload Spreadsheet</h2><p className="sv-section-sub">Use Price Book Code to assign items to existing active non-default books.</p></div><Button disabled={busy} onClick={()=>saveCsv('PriceBook-Import.csv',[HEADERS])}><Download size={15}/> Download CSV Template</Button></div>
      <input ref={input} type="file" accept=".csv" style={{display:'none'}} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f);}}/>
      {!name?<div className={'sv-dropzone'+(drag?' is-dragover':'')} onDragOver={e=>{e.preventDefault();if(!busy)setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);const f=e.dataTransfer.files?.[0];if(f&&!busy)void read(f);}}>
      <UploadCloud size={34} color="#2563EB"/><h3 className="sv-section-title">Drag and drop your CSV file here</h3><p className="sv-section-sub">CSV · Maximum 5 MB · Maximum 20,000 rows</p><Button variant="primary" disabled={busy} onClick={()=>input.current?.click()}>Browse Files</Button></div>:<div className="sv-card sv-section-head"><div style={{display:'flex',gap:12,alignItems:'center'}}><FileSpreadsheet size={24}/><div><strong>{name}</strong><p className="sv-section-sub">{(size/1024).toFixed(1)} KB · CSV</p></div></div><div className="sv-page-actions"><Button size="sm" disabled={busy} onClick={()=>input.current?.click()}>Replace File</Button><Button size="sm" variant="danger" disabled={busy} onClick={reset}><Trash2 size={14}/> Remove File</Button></div></div>}
      <p className="sv-section-sub">Required: Price Book Code, Product Code, Selling Price, MRP, Effective From. Base UOM only. All-or-nothing import; duplicate or overlapping rates are rejected.</p>
      <StickyActionFooter left={<Button disabled={busy} onClick={onClose}>Cancel</Button>} right={<Button variant="primary" disabled={!csv||busy} onClick={()=>void run(false)}>Validate & Preview <ArrowRight size={15}/></Button>}/>
    </div>}
    {step===2&&preview&&<div className="sv-card">
      <div className="sv-kpi-grid"><SummaryCard label="Total Rows" value={preview.rows.length}/><SummaryCard label="Valid Rows" value={preview.rows.length-invalid}/><SummaryCard label="Invalid Rows" value={invalid}/></div>
      <div className="sv-section-head"><h2 className="sv-section-title">Row Validation Table</h2>{invalid>0&&<Button disabled={busy} onClick={()=>saveCsv('PriceBook-Import-Errors.csv',[['Row','Price Book Code','Product Code','Error'],...preview.rows.filter(r=>r.error).map(r=>[r.row,r.priceBookCode,r.productCode,r.error??''])])}><Download size={15}/> Download Error Report</Button>}</div>
      <div className="sv-master-toolbar"><Input aria-label="Search validation rows" placeholder="Search book, product or error" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/><Select aria-label="Validation status" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option value="ALL">All rows</option><option value="VALID">Valid</option><option value="INVALID">Invalid</option></Select></div>
      {rows.length?<div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>CSV Row</th><th>Price Book Code</th><th>Product Code</th><th className="sv-num">Selling Price</th><th>Status</th><th>Error / Details</th></tr></thead><tbody>{rows.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE).map(r=><tr key={r.row}><td>{r.row}</td><td>{r.priceBookCode}</td><td>{r.productCode}</td><td className="sv-num">{r.sellingPrice??'—'}</td><td><StatusBadge status={r.error?'INVALID':'VALID'}/></td><td>{r.error||'Ready'}</td></tr>)}</tbody></table></div>:<EmptyState title="No matching rows"/>}
      {pages>1&&<Pagination page={page} totalPages={pages} totalItems={rows.length} onPageChange={setPage}/>}
      <StickyActionFooter left={<Button disabled={busy} onClick={()=>{setStep(1);setPreview(undefined);}}><ArrowLeft size={15}/> Back to Upload</Button>} right={<Button variant="primary" disabled={busy||!preview.valid} onClick={()=>void run(true)}>Import {preview.rows.length} Items</Button>}/>
    </div>}
    {step===3&&preview&&<div className="sv-card"><CheckCircle2 size={32} color="#16A34A"/><h2 className="sv-section-title">Import Completed</h2><p className="sv-section-sub">{preview.imported} price entries imported successfully across {new Set(preview.rows.map(r=>r.priceBookCode)).size} price books.</p><StickyActionFooter right={<Button variant="primary" onClick={onClose}>Done</Button>}/></div>}
    {busy&&<LoadingState message={phase}/>}
  </Modal>;
}

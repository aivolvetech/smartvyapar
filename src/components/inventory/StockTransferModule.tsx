
import {useEffect,useRef,useState} from 'react';
import {Button,Input,Select,FormField,Modal,ErrorState,LoadingState,StatusBadge,formatDateDisplay} from '../ui';
import type {TransferRequest,TransferResponse,TransferPage,TransferLocation,TransferProduct,TransferDetail,TransferStatus,TransferCsvResult,TransferReport} from '../../../shared/models/stock-transfer';
import {Plus,RefreshCw,Trash2} from 'lucide-react';
const statuses:TransferStatus[]=['DRAFT','CONFIRMED','DISPATCHED','PARTIALLY_RECEIVED','COMPLETED','CANCELLED','REVERSED'];
async function call<T extends TransferResponse>(request:TransferRequest):Promise<T>{
 const r=await window.smartVyapar.stockTransfer(request);if(!r.success||!r.data)throw new Error(r.error||'Stock transfer request failed.');return r.data as T;
}
export default function StockTransferModule({ capabilities }: { capabilities?: import('../../../shared/models/feature-control').Capability[] }) {
 const can = (action: 'create'|'editDraft'|'import'|'confirm'|'post'|'reverse'|'discrepancy'|'cancel') =>
   !capabilities || capabilities.includes(`stockTransfers.${action}`);
 const [page,setPage]=useState(1),[search,setSearch]=useState(''),[status,setStatus]=useState<TransferStatus|''>('');
 const [result,setResult]=useState<TransferPage>(),[locations,setLocations]=useState<TransferLocation[]>([]);
 const [error,setError]=useState(''),[formError,setFormError]=useState(''),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [creating,setCreating]=useState(false),[detail,setDetail]=useState<TransferDetail>();
 const [source,setSource]=useState(''),[destination,setDestination]=useState(''),[reason,setReason]=useState('');
 const [query,setQuery]=useState(''),[products,setProducts]=useState<TransferProduct[]>([]),[searching,setSearching]=useState(false);
 const [lines,setLines]=useState<(TransferProduct&{quantity:string})[]>([]);
 const lock=useRef(false);
 const fileInput=useRef<HTMLInputElement>(null);
 const [editing,setEditing]=useState<{id:string;version:number}>();
 const [csvPreview,setCsvPreview]=useState<TransferCsvResult>();
 const [action,setAction]=useState<'confirm'|'dispatch'|'receive'|'cancel'|'reverse'|'discrepancy'>();
 const [reportMode,setReportMode]=useState<''|'TRANSIT'|'HISTORY'|'DISCREPANCY'|'REVERSAL'>(''),[report,setReport]=useState<TransferReport>(),[reportPage,setReportPage]=useState(1);
 const [reportSearch,setReportSearch]=useState(''),[reportError,setReportError]=useState('');
 const [decisionId,setDecisionId]=useState(''),[decisionReason,setDecisionReason]=useState(''),[damageId,setDamageId]=useState(''),[damageLocations,setDamageLocations]=useState<TransferLocation[]>([]);
 const [issueLine,setIssueLine]=useState(''),[issueQty,setIssueQty]=useState(''),[issueKind,setIssueKind]=useState<'SHORTAGE'|'DAMAGE'>('SHORTAGE');
 useEffect(()=>{if(!reportMode)return;let active=true;setReport(undefined);setReportError('');call<TransferReport>({action:'report',page:reportPage,search:reportSearch,mode:reportMode}).then(r=>{if(active)setReport(r);}).catch(e=>{if(active)setReportError(e.message);});return()=>{active=false;};},[reportMode,reportPage,reportSearch,reload]);
 const [actionReason,setActionReason]=useState(''),[actionError,setActionError]=useState('');
 const [receipt,setReceipt]=useState<Record<string,string>>({});
 const remaining=(l:TransferDetail['lines'][number])=>Number((l.quantity-l.received-l.settled).toFixed(l.decimalPlaces));
 const receivable=(l:TransferDetail['lines'][number])=>Math.max(0,Number((remaining(l)-l.pending).toFixed(l.decimalPlaces)));
 async function edit(){
  if(!detail||lock.current)return;lock.current=true;setBusy(true);setActionError('');
  try{const t=detail;const products=await call<TransferProduct[]>({action:'stock',sourceLocationId:t.sourceLocationId,productIds:t.lines.map(l=>l.productId)});
   setEditing({id:t.id,version:t.version});setSource(t.sourceLocationId);setDestination(t.destinationLocationId);setReason(t.reason);setQuery('');setFormError('');
   setLines(t.lines.map(l=>({...products.find(p=>p.id===l.productId)!,quantity:String(l.quantity)})));setDetail(undefined);setCreating(true);
  }catch(e){setActionError(e instanceof Error?e.message:'Unable to edit.');}finally{lock.current=false;setBusy(false);}
 }
 function template(){const url=URL.createObjectURL(new Blob(['ProductCode,Quantity\r\n'],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='stock-transfer-template.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function upload(file:File){
  if(lock.current||!source)return;lock.current=true;setBusy(true);setFormError('');
  try{if(!/\.csv$/i.test(file.name)||file.size>2_000_000)throw new Error('Choose a CSV file up to 2 MB.');
   const preview=await call<TransferCsvResult>({action:'csv',sourceLocationId:source,csv:await file.text()});setCsvPreview(preview);
  }catch(e){setFormError(e instanceof Error?e.message:'CSV import failed.');}finally{lock.current=false;setBusy(false);}
 }
 function addCsv(){
  if(!csvPreview)return;
  const next=lines.map(l=>({...l}));
  for(const row of csvPreview.rows){if(row.error||!row.product)continue;const p=row.product,old=next.find(l=>l.id===p.id);
   if(old){const sum=Number((Number(old.quantity)+Number(row.quantity)).toFixed(p.decimalPlaces));if(!Number.isFinite(sum)||sum<=0||sum>1e9){setFormError('Invalid combined quantity for '+p.productCode);return;}Object.assign(old,p,{quantity:String(sum)});}
   else next.push({...p,quantity:row.quantity});
  }
  if(next.length>500){setFormError('Maximum 500 distinct products.');return;}setLines(next);setCsvPreview(undefined);setFormError('');
 }
 function prepareAction(next:'confirm'|'dispatch'|'receive'|'cancel'|'reverse'|'discrepancy'){if(!detail)return;setAction(next);setIssueLine('');setIssueQty('');setActionReason('');setActionError('');setReceipt(Object.fromEntries(detail.lines.map(l=>[l.id,String(receivable(l))])));}
 async function decide(decision:'APPROVE'|'REJECT'){
  if(!detail||!decisionId||!decisionReason.trim()||lock.current)return;
  if(!window.confirm(decision==='APPROVE'?'Approve physical shortage/damage settlement? Shortage consumes transit; damaged stock is received into non-sellable location.':'Reject reported discrepancy? Quantity remains in transit.'))return;
  lock.current=true;setBusy(true);setActionError('');
  try{setDetail(await call<TransferDetail>({action:'settle',id:detail.id,version:detail.version,eventId:decisionId,decision,reason:decisionReason,damageLocationId:damageId||undefined}));setDecisionId('');setDecisionReason('');setDamageId('');setReload(v=>v+1);}
  catch(e){setActionError(e instanceof Error?e.message:'Settlement failed.');}finally{lock.current=false;setBusy(false);}
 }
 async function execute(){
  if(!detail||!action||lock.current)return;lock.current=true;setBusy(true);setActionError('');
  try{const base={id:detail.id,version:detail.version};const request:TransferRequest=action==='receive'?{action,...base,items:detail.lines.filter(l=>Number(receipt[l.id])>0).map(l=>({lineId:l.id,quantity:Number(receipt[l.id])}))}:action==='discrepancy'?{action,...base,lineId:issueLine,quantity:Number(issueQty),kind:issueKind,reason:actionReason}:action==='cancel'||action==='reverse'?{action,...base,reason:actionReason}:{action,...base};
   setDetail(await call<TransferDetail>(request));setAction(undefined);setReload(v=>v+1);
  }catch(e){setActionError(e instanceof Error?e.message:'Transfer action failed.');}finally{lock.current=false;setBusy(false);}
 }
 useEffect(()=>{let active=true;setLoading(true);setError('');setResult(undefined);
  call<TransferPage>({action:'list',page,search,status:status||undefined}).then(r=>{if(active)setResult(r);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[page,search,status,reload]);
 useEffect(()=>{let active=true;call<TransferLocation[]>({action:'locations'}).then(r=>{if(active)setLocations(r);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[reload]);
 useEffect(()=>{setProducts([]);setSearching(false);if(!creating||!source)return;let active=true;setSearching(true);const timer=setTimeout(()=>{
  call<TransferProduct[]>({action:'products',sourceLocationId:source,search:query}).then(r=>{if(active)setProducts(r);}).catch(e=>{if(active)setFormError(e.message);}).finally(()=>{if(active)setSearching(false);});
 },250);return()=>{active=false;clearTimeout(timer);};},[creating,source,query]);
 function open(){setEditing(undefined);setCsvPreview(undefined);setSource('');setDestination('');setReason('');setLines([]);setQuery('');setFormError('');setCreating(true);}
 function close(){if(lock.current)return;if((lines.length||reason)&&!window.confirm('Discard unsaved transfer?'))return;setCreating(false);setEditing(undefined);setCsvPreview(undefined);}
 async function save(){
  if(lock.current)return;lock.current=true;setBusy(true);setFormError('');
  try{const input={sourceLocationId:source,destinationLocationId:destination,reason,lines:lines.map(l=>({productId:l.id,quantity:Number(l.quantity)}))};const t=await call<TransferDetail>(editing?{action:'edit',...editing,input}:{action:'create',input});setCreating(false);setEditing(undefined);setActionError('');setDetail(t);setPage(1);setReload(v=>v+1);}
  catch(e){setFormError(e instanceof Error?e.message:'Unable to save draft.');}finally{lock.current=false;setBusy(false);}
 }
 async function view(id:string){if(lock.current)return;lock.current=true;setBusy(true);setError('');setActionError('');try{setDecisionId('');setDetail(await call<TransferDetail>({action:'get',id}));}catch(e){setError(e instanceof Error?e.message:'Unable to load transfer.');}finally{lock.current=false;setBusy(false);}}
 const name=(id:string)=>locations.find(l=>l.id===id)?.name??id;
 return <section className="sv-card">
  <div style={{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}><div><h2 className="sv-section-title">Stock Transfer Register</h2><p className="sv-section-sub">Select All Branches for cross-branch transfers. Matching explicit GST registration required. Drafts do not change inventory.</p></div><div style={{display:'flex',gap:8}}><Button disabled={busy||loading} onClick={()=>setReload(v=>v+1)}><RefreshCw size={14}/> Refresh</Button><Button variant="primary" disabled={!can('create')||busy||locations.length<2} onClick={open}><Plus size={16}/> New Transfer</Button></div></div>
  <ErrorState message={error}/><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Button onClick={()=>{setReportPage(1);setReportMode('TRANSIT');}}>In Transit / Pending Receipts</Button><Button onClick={()=>{setReportPage(1);setReportMode('HISTORY');}}>Product & Branch History</Button><Button onClick={()=>{setReportPage(1);setReportMode('DISCREPANCY');}}>Discrepancy Report</Button><Button onClick={()=>{setReportPage(1);setReportMode('REVERSAL');}}>Reversal Report</Button></div>
  {locations.length<2&&<p className="sv-section-sub">At least two eligible active stock locations are required.</p>}
  <div className="sv-filter-bar"><FormField label="Search"><Input value={search} maxLength={200} placeholder="Transfer number or location" onChange={e=>{setSearch(e.target.value);setPage(1);}}/></FormField><FormField label="Status"><Select value={status} onChange={e=>{setStatus(e.target.value as TransferStatus|'');setPage(1);}}><option value="">All statuses</option>{statuses.map(s=><option key={s}>{s}</option>)}</Select></FormField></div>
  {loading?<LoadingState message="Loading transfers…"/>:<div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Transfer Number','Date','Source','Destination','Product Lines','Status','Actions'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{result?.items.map(t=><tr key={t.id}><td>{t.transferNumber}</td><td>{formatDateDisplay(t.createdAt)}</td><td>{t.sourceBranch} / {t.sourceName}</td><td>{t.destinationBranch} / {t.destinationName}</td><td className="sv-num">{t.lineCount}</td><td><StatusBadge status={t.status}/></td><td><Button size="sm" disabled={busy} onClick={()=>void view(t.id)}>View</Button></td></tr>)}</tbody></table>{result?.total===0&&<p>No stock transfers found.</p>}</div>}
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:12}}><span>{result?.total??0} records · Page {page}</span><div style={{display:'flex',gap:8}}><Button disabled={loading||page<=1} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button disabled={loading||!result||page*25>=result.total} onClick={()=>setPage(p=>p+1)}>Next</Button></div></div>
  <Modal open={creating} title={editing?'Edit Stock Transfer':'New Stock Transfer'} maxWidth={1050} dismissible={!busy} onClose={close}>
   <ErrorState message={formError}/>
   <div className="sv-form-grid">
    <FormField label="Source Location" required><Select disabled={busy||Boolean(csvPreview)} value={source} onChange={e=>{if(lines.length&&!window.confirm('Changing source clears selected products. Continue?'))return;setSource(e.target.value);setDestination('');setLines([]);setQuery('');setFormError('');}}><option value="">Select source</option>{locations.map(l=><option key={l.id} value={l.id}>{l.branchName} / {l.code} — {l.name}</option>)}</Select></FormField>
    <FormField label="Destination Location" required><Select disabled={busy||!source||Boolean(csvPreview)} value={destination} onChange={e=>setDestination(e.target.value)}><option value="">Select destination</option>{locations.filter(l=>l.id!==source).map(l=><option key={l.id} value={l.id}>{l.branchName} / {l.code} — {l.name}</option>)}</Select></FormField>
    <FormField label="Transfer Reason" required><Input disabled={busy} value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></FormField>
   </div>
   <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12}}>
    <Button disabled={busy||Boolean(csvPreview)} onClick={template}>Download CSV Template</Button><Button disabled={!can('import')||!source||busy||Boolean(csvPreview)} onClick={()=>fileInput.current?.click()}>Upload CSV</Button>
    <input ref={fileInput} type="file" accept=".csv" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file);}}/>
   </div>
   {csvPreview&&<div className="sv-card"><strong>CSV Preview — {csvPreview.rows.filter(r=>!r.error&&r.product).length} valid / {csvPreview.rows.length} rows</strong><div className="sv-table-wrap" style={{maxHeight:230,overflow:'auto'}}><table className="sv-table"><thead><tr><th>Row</th><th>Product</th><th>Qty</th><th>Stock</th><th>Validation</th></tr></thead><tbody>{csvPreview.rows.map(r=><tr key={r.rowNumber}><td>{r.rowNumber}</td><td>{r.productCode}</td><td>{r.quantity}</td><td>{r.product?.available??'—'}</td><td>{r.error??(Number(r.quantity)>(r.product?.available??0)?'Valid draft; insufficient stock':'Valid')}</td></tr>)}</tbody></table></div><p>Valid products merge with existing lines. No stock changes until dispatch.</p><Button onClick={()=>setCsvPreview(undefined)}>Discard CSV</Button> <Button variant="primary" disabled={!csvPreview.rows.some(r=>!r.error&&r.product)} onClick={addCsv}>{csvPreview.rows.some(r=>r.error)?'Skip Invalid & Add Valid':'Add Products'}</Button></div>}
   <FormField label="Search Product"><Input disabled={!source||busy} value={query} maxLength={200} placeholder="Product code or name" onChange={e=>setQuery(e.target.value)}/></FormField>
   {searching?<LoadingState message="Searching source stock…"/>:<Select value="" disabled={!source||busy||lines.length>=500} onChange={e=>{const p=products.find(p=>p.id===e.target.value);if(p&&!lines.some(l=>l.id===p.id))setLines(old=>[...old,{...p,quantity:'1'}]);}}><option value="">Select product to add</option>{products.filter(p=>!lines.some(l=>l.id===p.id)).map(p=><option key={p.id} value={p.id}>{p.productCode} — {p.name} | Stock: {p.available} {p.uom}</option>)}</Select>}
   <div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Product Code','Product','Available Stock','UOM','Quantity','Action'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{lines.map(l=><tr key={l.id}><td>{l.productCode}</td><td>{l.name}</td><td className="sv-num">{l.available}</td><td>{l.uom}</td><td><Input type="number" min={10**(-l.decimalPlaces)} step={10**(-l.decimalPlaces)} disabled={busy} value={l.quantity} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,quantity:e.target.value}:x))}/></td><td><Button size="sm" disabled={busy} onClick={()=>setLines(old=>old.filter(x=>x.id!==l.id))}><Trash2 size={14}/></Button></td></tr>)}</tbody></table></div>
   {lines.some(l=>Number(l.quantity)>l.available)&&<p className="sv-section-sub">Some quantities exceed current stock. Draft can be saved; confirmation requires sufficient stock.</p>}
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginTop:12}}><span>{lines.length} product lines</span><div style={{display:'flex',gap:8}}><Button disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" disabled={busy||Boolean(csvPreview)||!source||!destination||!reason.trim()||!lines.length||lines.some(l=>!Number.isFinite(Number(l.quantity))||Number(l.quantity)<=0)} onClick={()=>void save()}>Save Draft</Button></div></div>
  </Modal>
  <Modal open={Boolean(detail)} title="Stock Transfer Details" maxWidth={1050} dismissible={!busy} onClose={()=>{if(!lock.current){setDetail(undefined);setAction(undefined);setDecisionId('');}}}>
   {detail&&<><ErrorState message={actionError}/><p><strong>{detail.transferNumber}</strong> · <StatusBadge status={detail.status}/></p><p>{name(detail.sourceLocationId)} → {name(detail.destinationLocationId)}</p><p>{formatDateDisplay(detail.createdAt)} · {detail.reason}</p>
    <div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Product','UOM','Requested','Received','Settled','Pending Review','In Transit',...(action==='receive'?['Receive Now']:[])].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{detail.lines.map(l=><tr key={l.id}><td>{l.productCode} — {l.productName}</td><td>{l.uom}</td><td className="sv-num">{l.quantity}</td><td className="sv-num">{l.received}</td><td className="sv-num">{l.settled}</td><td className="sv-num">{l.pending}</td><td className="sv-num">{['DISPATCHED','PARTIALLY_RECEIVED'].includes(detail.status)?remaining(l):0}</td>{action==='receive'&&<td><Input type="number" min={0} max={receivable(l)} step={10**(-l.decimalPlaces)} disabled={busy||receivable(l)===0} value={receipt[l.id]??'0'} onChange={e=>setReceipt(old=>({...old,[l.id]:e.target.value}))}/></td>}</tr>)}</tbody></table></div>
    {action&&<div className="sv-card" style={{marginTop:12}}><strong>{action==='confirm'?'Confirm transfer':action==='dispatch'?'Dispatch stock':action==='receive'?'Confirm receipt':action==='reverse'?'Reverse transfer':action==='discrepancy'?'Record discrepancy':'Cancel transfer'}</strong><p>{action==='confirm'?'Validate stock. No stock is reserved or deducted.':action==='dispatch'?'This deducts stock from the source and places it in transit. Verify physical dispatch before continuing.':action==='receive'?'Only enter quantities physically received. Remaining stock stays in transit.':action==='reverse'?'Confirm all transferred goods have physically returned to source. This reverses original ledger entries and requires sufficient destination stock.':action==='discrepancy'?'Report an observation for administrator decision. Pending quantities cannot be received until rejected or approved.':'Cancellation is permanent. No inventory movements are posted.'}</p>
     {action==='receive'&&<Button disabled={busy} onClick={()=>setReceipt(Object.fromEntries(detail.lines.map(l=>[l.id,String(receivable(l))])))}>Receive All Remaining</Button>}
     {action==='discrepancy'&&<><FormField label="Product"><Select value={issueLine} onChange={e=>setIssueLine(e.target.value)}><option value="">Select line</option>{detail.lines.filter(l=>receivable(l)>0).map(l=><option key={l.id} value={l.id}>{l.productCode} / {receivable(l)} {l.uom}</option>)}</Select></FormField><FormField label="Type"><Select value={issueKind} onChange={e=>setIssueKind(e.target.value as 'SHORTAGE'|'DAMAGE')}><option>SHORTAGE</option><option>DAMAGE</option></Select></FormField><FormField label="Quantity"><Input type="number" min={0} value={issueQty} onChange={e=>setIssueQty(e.target.value)}/></FormField></>}
     {['cancel','reverse','discrepancy'].includes(action)&&<FormField label="Reason" required><Input disabled={busy} maxLength={500} value={actionReason} onChange={e=>setActionReason(e.target.value)}/></FormField>}
     <div style={{display:'flex',gap:8,justifyContent:'flex-end',marginTop:12}}><Button disabled={busy} onClick={()=>{setAction(undefined);setActionError('');}}>Back</Button><Button variant={action==='cancel'?'danger':'primary'} disabled={busy||(['cancel','reverse','discrepancy'].includes(action)&&!actionReason.trim())||(action==='discrepancy'&&(!issueLine||!Number.isFinite(Number(issueQty))||Number(issueQty)<=0))||(action==='receive'&&(!detail.lines.some(l=>Number(receipt[l.id])>0)||detail.lines.some(l=>{const n=Number(receipt[l.id]);return !Number.isFinite(n)||n<0||n>receivable(l)||n!==Number(n.toFixed(l.decimalPlaces));})))} onClick={()=>void execute()}>Confirm {action==='receive'?'Receipt':action==='dispatch'?'Dispatch':action==='cancel'?'Cancellation':action==='reverse'?'Reversal':action==='discrepancy'?'Discrepancy':'Transfer'}</Button></div></div>}
    {!action&&<div style={{display:'flex',gap:8,flexWrap:'wrap',justifyContent:'flex-end',marginTop:12}}>
     <Button disabled={busy} onClick={()=>setDetail(undefined)}>Close</Button>
     {detail.status==='DRAFT'&&<><Button disabled={!can('editDraft')||busy} onClick={()=>void edit()}>Edit Draft</Button><Button variant="primary" disabled={!can('confirm')||busy} onClick={()=>prepareAction('confirm')}>Confirm Transfer</Button></>}
     {detail.status==='CONFIRMED'&&<Button variant="primary" disabled={!can('post')||busy} onClick={()=>prepareAction('dispatch')}>Dispatch Stock</Button>}
     {['DISPATCHED','PARTIALLY_RECEIVED'].includes(detail.status)&&<Button variant="primary" disabled={!can('post')||busy} onClick={()=>prepareAction('receive')}>Receive Stock</Button>}
     {['DISPATCHED','PARTIALLY_RECEIVED','COMPLETED'].includes(detail.status)&&!detail.discrepancies.some(d=>d.status!=='REJECTED')&&<Button variant="danger" disabled={!can('reverse')||busy} onClick={()=>prepareAction('reverse')}>Reverse Transfer</Button>}
     {['DISPATCHED','PARTIALLY_RECEIVED'].includes(detail.status)&&<Button disabled={!can('discrepancy')||busy} onClick={()=>prepareAction('discrepancy')}>Report Shortage / Damage</Button>}
     {['DRAFT','CONFIRMED'].includes(detail.status)&&<Button variant="danger" disabled={!can('cancel')||busy} onClick={()=>prepareAction('cancel')}>Cancel Transfer</Button>}
    </div>}
    <h3>Discrepancies</h3><div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Product</th><th>Type</th><th>Quantity</th><th>Reason</th><th>Status</th><th>Decision</th></tr></thead><tbody>{detail.discrepancies.map(d=><tr key={d.id}><td>{detail.lines.find(l=>l.id===d.lineId)?.productCode}</td><td>{d.kind}</td><td>{d.quantity}</td><td>{d.reason}</td><td>{d.status}</td><td>{d.status==='PENDING'?<Button disabled={!can('post')||busy||Boolean(action)} onClick={()=>{setDecisionId(d.id);setDecisionReason('');setDamageId('');setDamageLocations([]);if(d.kind==='DAMAGE')call<TransferLocation[]>({action:'damageLocations',id:detail.id}).then(setDamageLocations).catch(e=>setActionError(e.message));}}>Review</Button>:d.decisionReason}</td></tr>)}</tbody></table></div>
    {decisionId&&detail.discrepancies.some(d=>d.id===decisionId&&d.status==='PENDING')&&<div className="sv-card"><FormField label="Decision Reason" required><Input value={decisionReason} disabled={busy} maxLength={500} onChange={e=>setDecisionReason(e.target.value)}/></FormField>{detail.discrepancies.find(d=>d.id===decisionId)?.kind==='DAMAGE'&&<FormField label="Non-sellable Damage Location"><Select value={damageId} disabled={busy} onChange={e=>setDamageId(e.target.value)}><option value="">Select location</option>{damageLocations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</Select></FormField>}<Button disabled={busy||!decisionReason.trim()} onClick={()=>void decide('REJECT')}>Reject</Button> <Button variant="primary" disabled={busy||!decisionReason.trim()||(detail.discrepancies.find(d=>d.id===decisionId)?.kind==='DAMAGE'&&!damageId)} onClick={()=>void decide('APPROVE')}>Approve Settlement</Button> <Button disabled={busy} onClick={()=>setDecisionId('')}>Close</Button></div>}
    <h3>Activity History</h3><div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Action</th><th>User</th><th>Date / Time</th><th>Reason</th></tr></thead><tbody>{detail.events.map(e=><tr key={e.id}><td>{e.action}</td><td>{e.actorName}</td><td>{new Date(e.occurredAt).toLocaleString()}</td><td>{e.action==='EDIT'?'Draft updated (prior values retained in audit)':e.reason??'—'}</td></tr>)}</tbody></table></div>
   </>}
  </Modal>
  <Modal open={Boolean(reportMode)} title="Stock Transfer Report" maxWidth={1200} onClose={()=>setReportMode('')}>
   <FormField label="Search product, transfer, branch or warehouse"><Input value={reportSearch} maxLength={200} onChange={e=>{setReportSearch(e.target.value);setReportPage(1);}}/></FormField><ErrorState message={reportError}/>
   {!report&&!reportError?<LoadingState/>:<div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Transfer','Source','Destination','Product','UOM','Requested','Received (historical)','Settled','Transit','Issues','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{report?.items.map((t,i)=><tr key={t.id+':'+i}><td>{t.transferNumber}</td><td>{t.sourceBranch} / {t.sourceName}</td><td>{t.destinationBranch} / {t.destinationName}</td><td>{t.productCode}</td><td>{t.uom}</td><td>{t.quantity}</td><td>{t.received}</td><td>{t.settled}</td><td>{t.inTransit}</td><td>{t.discrepancyCount}</td><td>{t.status}</td></tr>)}</tbody></table></div>}
   <Button disabled={reportPage<=1} onClick={()=>setReportPage(p=>p-1)}>Previous</Button> <Button disabled={!report||reportPage*25>=report.total} onClick={()=>setReportPage(p=>p+1)}>Next</Button> <span>{report?.total??0} lines</span>
  </Modal>
 </section>;
}

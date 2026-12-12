
import {useEffect,useRef,useState} from 'react';
import {Button,Input,Select,FormField,Modal,ErrorState,LoadingState,StatusBadge,formatDateDisplay} from '../ui';
import type {TransferRequest,TransferResponse,TransferPage,TransferLocation,TransferProduct,TransferDetail,TransferStatus} from '../../../shared/models/stock-transfer';
import {Plus,RefreshCw,Trash2} from 'lucide-react';
const statuses:TransferStatus[]=['DRAFT','CONFIRMED','DISPATCHED','PARTIALLY_RECEIVED','COMPLETED','CANCELLED','REVERSED'];
async function call<T extends TransferResponse>(request:TransferRequest):Promise<T>{
 const r=await window.smartVyapar.stockTransfer(request);if(!r.success||!r.data)throw new Error(r.error||'Stock transfer request failed.');return r.data as T;
}
export default function StockTransferModule(){
 const [page,setPage]=useState(1),[search,setSearch]=useState(''),[status,setStatus]=useState<TransferStatus|''>('');
 const [result,setResult]=useState<TransferPage>(),[locations,setLocations]=useState<TransferLocation[]>([]);
 const [error,setError]=useState(''),[formError,setFormError]=useState(''),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [creating,setCreating]=useState(false),[detail,setDetail]=useState<TransferDetail>();
 const [source,setSource]=useState(''),[destination,setDestination]=useState(''),[reason,setReason]=useState('');
 const [query,setQuery]=useState(''),[products,setProducts]=useState<TransferProduct[]>([]),[searching,setSearching]=useState(false);
 const [lines,setLines]=useState<(TransferProduct&{quantity:string})[]>([]);
 const lock=useRef(false);
 useEffect(()=>{let active=true;setLoading(true);setError('');setResult(undefined);
  call<TransferPage>({action:'list',page,search,status:status||undefined}).then(r=>{if(active)setResult(r);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[page,search,status,reload]);
 useEffect(()=>{let active=true;call<TransferLocation[]>({action:'locations'}).then(r=>{if(active)setLocations(r);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[reload]);
 useEffect(()=>{setProducts([]);setSearching(false);if(!creating||!source)return;let active=true;setSearching(true);const timer=setTimeout(()=>{
  call<TransferProduct[]>({action:'products',sourceLocationId:source,search:query}).then(r=>{if(active)setProducts(r);}).catch(e=>{if(active)setFormError(e.message);}).finally(()=>{if(active)setSearching(false);});
 },250);return()=>{active=false;clearTimeout(timer);};},[creating,source,query]);
 function open(){setSource('');setDestination('');setReason('');setLines([]);setQuery('');setFormError('');setCreating(true);}
 function close(){if(lock.current)return;if((lines.length||reason)&&!window.confirm('Discard unsaved transfer?'))return;setCreating(false);}
 async function save(){
  if(lock.current)return;lock.current=true;setBusy(true);setFormError('');
  try{const t=await call<TransferDetail>({action:'create',input:{sourceLocationId:source,destinationLocationId:destination,reason,lines:lines.map(l=>({productId:l.id,quantity:Number(l.quantity)}))}});setCreating(false);setDetail(t);setPage(1);setReload(v=>v+1);}
  catch(e){setFormError(e instanceof Error?e.message:'Unable to save draft.');}finally{lock.current=false;setBusy(false);}
 }
 async function view(id:string){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{setDetail(await call<TransferDetail>({action:'get',id}));}catch(e){setError(e instanceof Error?e.message:'Unable to load transfer.');}finally{lock.current=false;setBusy(false);}}
 const name=(id:string)=>locations.find(l=>l.id===id)?.name??id;
 return <section className="sv-card">
  <div style={{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}><div><h2 className="sv-section-title">Stock Transfer Register</h2><p className="sv-section-sub">Same-branch warehouse transfers. Drafts do not change inventory.</p></div><div style={{display:'flex',gap:8}}><Button disabled={busy||loading} onClick={()=>setReload(v=>v+1)}><RefreshCw size={14}/> Refresh</Button><Button variant="primary" disabled={busy||locations.length<2} onClick={open}><Plus size={16}/> New Transfer</Button></div></div>
  <ErrorState message={error}/>
  {locations.length<2&&<p className="sv-section-sub">At least two eligible active stock locations are required.</p>}
  <div className="sv-filter-bar"><FormField label="Search"><Input value={search} maxLength={200} placeholder="Transfer number or location" onChange={e=>{setSearch(e.target.value);setPage(1);}}/></FormField><FormField label="Status"><Select value={status} onChange={e=>{setStatus(e.target.value as TransferStatus|'');setPage(1);}}><option value="">All statuses</option>{statuses.map(s=><option key={s}>{s}</option>)}</Select></FormField></div>
  {loading?<LoadingState message="Loading transfers…"/>:<div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Transfer Number','Date','Source','Destination','Product Lines','Status','Actions'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{result?.items.map(t=><tr key={t.id}><td>{t.transferNumber}</td><td>{formatDateDisplay(t.createdAt)}</td><td>{t.sourceName}</td><td>{t.destinationName}</td><td className="sv-num">{t.lineCount}</td><td><StatusBadge status={t.status}/></td><td><Button size="sm" disabled={busy} onClick={()=>void view(t.id)}>View</Button></td></tr>)}</tbody></table>{result?.total===0&&<p>No stock transfers found.</p>}</div>}
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:12}}><span>{result?.total??0} records · Page {page}</span><div style={{display:'flex',gap:8}}><Button disabled={loading||page<=1} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button disabled={loading||!result||page*25>=result.total} onClick={()=>setPage(p=>p+1)}>Next</Button></div></div>
  <Modal open={creating} title="New Stock Transfer" maxWidth={1050} dismissible={!busy} onClose={close}>
   <ErrorState message={formError}/>
   <div className="sv-form-grid">
    <FormField label="Source Location" required><Select disabled={busy} value={source} onChange={e=>{if(lines.length&&!window.confirm('Changing source clears selected products. Continue?'))return;setSource(e.target.value);setDestination('');setLines([]);setQuery('');setFormError('');}}><option value="">Select source</option>{locations.map(l=><option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}</Select></FormField>
    <FormField label="Destination Location" required><Select disabled={busy||!source} value={destination} onChange={e=>setDestination(e.target.value)}><option value="">Select destination</option>{locations.filter(l=>l.id!==source).map(l=><option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}</Select></FormField>
    <FormField label="Transfer Reason" required><Input disabled={busy} value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></FormField>
   </div>
   <FormField label="Search Product"><Input disabled={!source||busy} value={query} maxLength={200} placeholder="Product code or name" onChange={e=>setQuery(e.target.value)}/></FormField>
   {searching?<LoadingState message="Searching source stock…"/>:<Select value="" disabled={!source||busy||lines.length>=500} onChange={e=>{const p=products.find(p=>p.id===e.target.value);if(p&&!lines.some(l=>l.id===p.id))setLines(old=>[...old,{...p,quantity:'1'}]);}}><option value="">Select product to add</option>{products.filter(p=>!lines.some(l=>l.id===p.id)).map(p=><option key={p.id} value={p.id}>{p.productCode} — {p.name} | Stock: {p.available} {p.uom}</option>)}</Select>}
   <div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Product Code','Product','Available Stock','UOM','Quantity','Action'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{lines.map(l=><tr key={l.id}><td>{l.productCode}</td><td>{l.name}</td><td className="sv-num">{l.available}</td><td>{l.uom}</td><td><Input type="number" min={10**(-l.decimalPlaces)} step={10**(-l.decimalPlaces)} disabled={busy} value={l.quantity} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,quantity:e.target.value}:x))}/></td><td><Button size="sm" disabled={busy} onClick={()=>setLines(old=>old.filter(x=>x.id!==l.id))}><Trash2 size={14}/></Button></td></tr>)}</tbody></table></div>
   {lines.some(l=>Number(l.quantity)>l.available)&&<p className="sv-section-sub">Some quantities exceed current stock. Draft can be saved; confirmation requires sufficient stock.</p>}
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginTop:12}}><span>{lines.length} product lines</span><div style={{display:'flex',gap:8}}><Button disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" disabled={busy||!source||!destination||!reason.trim()||!lines.length||lines.some(l=>!Number.isFinite(Number(l.quantity))||Number(l.quantity)<=0)} onClick={()=>void save()}>Save Draft</Button></div></div>
  </Modal>
  <Modal open={Boolean(detail)} title="Stock Transfer Details" maxWidth={1050} onClose={()=>setDetail(undefined)}>
   {detail&&<><p><strong>{detail.transferNumber}</strong> · <StatusBadge status={detail.status}/></p><p>{name(detail.sourceLocationId)} → {name(detail.destinationLocationId)}</p><p>{formatDateDisplay(detail.createdAt)} · {detail.reason}</p><div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Product','UOM','Requested','Received'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{detail.lines.map(l=><tr key={l.id}><td>{l.productCode} — {l.productName}</td><td>{l.uom}</td><td className="sv-num">{l.quantity}</td><td className="sv-num">{l.received}</td></tr>)}</tbody></table></div><p className="sv-section-sub">Dispatch and receipt actions are not enabled in this checkpoint.</p><Button onClick={()=>setDetail(undefined)}>Close</Button></>}
  </Modal>
 </section>;
}

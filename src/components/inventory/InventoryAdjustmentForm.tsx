import { useEffect, useState } from 'react';
import type { InventoryStockSummary, BulkInventoryAdjustmentInput } from '../../../shared/models/inventory';
import type { BranchContextState } from '../../../shared/models/branch';

type Mode = BulkInventoryAdjustmentInput['adjustmentType'];
type Line = { product: InventoryStockSummary; qty: string; cost: string; expiryDate: string };
const labels: Record<Mode,string> = {ADJUSTMENT_IN:'Adjustment In',ADJUSTMENT_OUT:'Adjustment Out',DAMAGE_OUT:'Record Damage',EXPIRY_OUT:'Record Expiry',LOSS_OUT:'Record Loss'};
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
export default function InventoryAdjustmentForm({mode,onPosted}:{mode:Mode;onPosted:()=>void}) {
  const api=(window as any).smartVyapar;
  const [context,setContext]=useState<BranchContextState|null>(null);
  const [location,setLocation]=useState('');
  const [search,setSearch]=useState('');
  const [results,setResults]=useState<InventoryStockSummary[]>([]);
  const [lines,setLines]=useState<Line[]>([]);
  const [reason,setReason]=useState('');
  const [notes,setNotes]=useState('');
  const [date,setDate]=useState(today);
  const [busy,setBusy]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const [error,setError]=useState('');
  const [page,setPage]=useState(1);
  const [pages,setPages]=useState(1);
  const inbound=mode==='ADJUSTMENT_IN';
  const locations=context?.locations.filter(l=>l.branchId===context.operationalBranchId && l.isActive && l.allowStockAdjustment)??[];
  useEffect(()=>{let live=true;api.getBranchContext().then((r:any)=>{
    if(!live)return;
    if(!r.success||!r.data||r.data.isAllBranches){setError(r.error||'Select an individual branch.');return;}
    const c=r.data as BranchContextState;setContext(c);
    const eligible=c.locations.filter(l=>l.branchId===c.operationalBranchId && l.isActive && l.allowStockAdjustment);
    setLocation(eligible.some(l=>l.id===c.activeLocationId)?c.activeLocationId:'');
  }).catch((e:Error)=>{if(live)setError(e.message);});return()=>{live=false;};},[]);
  useEffect(()=>{setResults([]);setPage(1);},[location,search]);
  useEffect(()=>{
    if(!location||!context?.operationalBranchId)return;
    let live=true;
    const timer=setTimeout(()=>{api.searchAdjustmentProducts({branchId:context.operationalBranchId,stockLocationId:location,search:search.trim(),isActive:true,page,pageSize:50,sortBy:'productCode',sortDirection:'ASC'}).then((r:any)=>{
      if(!live)return;
      if(r.success){setResults(r.data.items);setPages(r.data.pagination.totalPages);}else setError(r.error);
    }).catch((e:Error)=>{if(live)setError(e.message);});},200);
    return()=>{live=false;clearTimeout(timer);};
  },[location,context,search,page]);
  const changeLocation=async(id:string)=>{
    setLocation(id);setError('');setRefreshing(true);setResults([]);
    try{
      if(!id){setLines([]);return;}
      const updated=await Promise.all(lines.map(async line=>{
        const r=await api.getAdjustmentProductStock({branchId:context?.operationalBranchId,stockLocationId:id,productId:line.product.productId});
        if(!r.success)throw new Error(r.error);return {...line,product:r.data};
      }));setLines(updated);
    }catch(e){setLines([]);setError(e instanceof Error?e.message:'Could not refresh stock.');}
    finally{setRefreshing(false);}
  };
  const add=(id:string)=>{
    const product=results.find(p=>p.productId===id);
    if(product&&!lines.some(l=>l.product.productId===id))setLines(old=>[...old,{product,qty:'',cost:'',expiryDate:''}]);
  };
  const patch=(i:number,p:Partial<Line>)=>setLines(old=>old.map((l,j)=>i===j?{...l,...p}:l));
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();if(busy||refreshing)return;setError('');
    if(!location||!context?.operationalBranchId||!lines.length||!reason.trim())return setError('Select location, products and reason.');
    if(lines.some(l=>!Number.isFinite(Number(l.qty))||Number(l.qty)<=0||(inbound&&(!l.cost.trim()||!Number.isFinite(Number(l.cost))||Number(l.cost)<0))||(mode==='EXPIRY_OUT'&&!l.expiryDate)))return setError('Complete all quantities, costs and expiry dates.');
    if(!window.confirm('Post '+labels[mode]+' for '+lines.length+' products at '+locations.find(l=>l.id===location)?.name+'? All lines post together.'))return;
    setBusy(true);
    try{
      const r=await api.postBulkStockAdjustment({branchId:context.operationalBranchId,stockLocationId:location,adjustmentType:mode,reason:reason.trim(),notes,occurredAt:new Date(date+'T00:00:00').toISOString(),lines:lines.map(l=>({productId:l.product.productId,quantity:Number(l.qty),unitCost:inbound?Number(l.cost):undefined,expiryDate:mode==='EXPIRY_OUT'?l.expiryDate:undefined}))});
      if(!r.success)throw new Error(r.error||'Posting failed.');
      setLines([]);onPosted();
    }catch(e){setError(e instanceof Error?e.message:'Posting failed.');}finally{setBusy(false);}
  };
  return <form className="card-surface form-layout sv-bulk-adjustment" onSubmit={submit}>
    <h3>{labels[mode]} — Multiple Products</h3>
    {error&&<div className="form-error-msg" role="alert">{error}</div>}
    <fieldset disabled={busy||refreshing} style={{border:0,padding:0,minWidth:0}}>
      <div className="form-grid">
        <div className="form-group"><label>Branch</label><input className="form-input" readOnly value={context?.activeBranch?.name??''}/></div>
        <div className="form-group"><label>Stock Location *</label><select required className="form-input" value={location} onChange={e=>void changeLocation(e.target.value)}><option value="">Select location</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}</select></div>
        <div className="form-group"><label>Effective Date *</label><input required type="date" className="form-input" value={date} onChange={e=>setDate(e.target.value)}/></div>
        <div className="form-group"><label>Reason *</label><input required className="form-input" value={reason} onChange={e=>setReason(e.target.value)}/></div>
      </div>
      <div className="form-group"><label>Find Product — Code, Name or Barcode</label><input className="form-input" disabled={!location} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search inventory products"/></div>
      <div className="form-group"><label>Add Product</label><select id="inventory-product-select" className="form-input" value="" disabled={!location} onChange={e=>add(e.target.value)}><option value="">Select a product to add</option>{results.map(p=><option key={p.productId} value={p.productId} disabled={lines.some(l=>l.product.productId===p.productId)}>{p.productCode} — {p.productName} | Stock: {p.quantityOnHand} {p.primaryUnit}</option>)}</select>
      <div style={{display:'flex',gap:8,alignItems:'center'}}><button type="button" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page} / {pages}</span><button type="button" disabled={page>=pages} onClick={()=>setPage(p=>p+1)}>Next</button></div></div>
      <div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Product</th><th>UOM</th><th>Current Stock</th><th>Quantity *</th>{inbound&&<th>Unit Cost *</th>}{mode==='EXPIRY_OUT'&&<th>Expiry Date *</th>}<th>After Posting</th><th>Action</th></tr></thead><tbody>
      {lines.map((l,i)=><tr key={l.product.productId}><td>{l.product.productCode} — {l.product.productName}</td><td>{l.product.primaryUnit}</td><td>{l.product.quantityOnHand}</td><td><input required aria-label={'Quantity '+l.product.productCode} id={i===0?'inventory-quantity':undefined} type="number" min="0.001" step="0.001" className="form-input" value={l.qty} onChange={e=>patch(i,{qty:e.target.value})}/></td>{inbound&&<td><input required aria-label={'Unit cost '+l.product.productCode} id={i===0?'inventory-unit-cost':undefined} type="number" min="0" step="0.01" className="form-input" value={l.cost} onChange={e=>patch(i,{cost:e.target.value})}/></td>}{mode==='EXPIRY_OUT'&&<td><input required aria-label={'Expiry '+l.product.productCode} type="date" className="form-input" value={l.expiryDate} onChange={e=>patch(i,{expiryDate:e.target.value})}/></td>}<td>{Number((l.product.quantityOnHand+(inbound?1:-1)*Number(l.qty||0)).toFixed(3))}</td><td><button type="button" className="app-btn" onClick={()=>setLines(old=>old.filter((_,j)=>i!==j))}>Remove</button></td></tr>)}
      {!lines.length&&<tr><td colSpan={8}>Search and add products to begin.</td></tr>}</tbody></table></div>
      <div className="form-group"><label>Notes</label><textarea className="form-input" value={notes} onChange={e=>setNotes(e.target.value)}/></div>
      <div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center'}}><strong>{lines.length} product lines</strong><button type="button" className="app-btn" disabled={!lines.length} onClick={()=>{if(window.confirm('Clear all product lines?'))setLines([]);}}>Clear All</button></div>
    </fieldset>
    <button className="app-btn btn-primary" type="submit" disabled={busy||refreshing||!lines.length||!location}>{busy?'Posting...':refreshing?'Refreshing stock...':'Review & Post '+labels[mode]}</button>
  </form>;
}

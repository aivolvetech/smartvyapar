import { useEffect, useState } from 'react';
import { matchingMoq, type MoqReport } from '../../../shared/models/moq-reorder';
import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { Rules, useRules } from '../accounts/DistributorRules';

export default function MoqReorderSection({initialSupplier=null}:{initialSupplier?:string|null}={}){
  const [report,setReport]=useState<MoqReport|null>(null),[supplier,setSupplier]=useState<string|null>(initialSupplier);
  const [search,setSearch]=useState(''),[productSearch,setProductSearch]=useState(''),[page,setPage]=useState(1);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [mappingSearch,setMappingSearch]=useState(''),[selected,setSelected]=useState<string[]>([]),[mappingTarget,setMappingTarget]=useState('DEFAULT');
  const rules=useRules('moq'), can=useWorkspaceAccess();
  async function load(){
    setReport(null);setSelected([]);setSupplier(initialSupplier);setBusy(true);setMessage('');
    try{const res=await window.smartVyapar.moqReorder?.({action:'read'});
      if(!res?.success||!res.data||typeof res.data==='boolean')throw Error(res?.error||'Report unavailable.');
      setReport(res.data);setPage(1);
    }catch(e){setMessage(e instanceof Error?e.message:'Report unavailable.');}finally{setBusy(false);}
  }
  useEffect(()=>{void load();},[rules.data?.version]);
  const all=report?.products??[], below=matchingMoq(all,null,''), rows=matchingMoq(all,supplier,search);
  const suppliers=new Map(below.map(p=>[p.supplierId??'',p.supplierName??'Unassigned Supplier']));
  const mappingRows=all.filter(p=>(p.productCode+' '+p.productName).toLowerCase().includes(mappingSearch.trim().toLowerCase())).slice(0,200);
  async function saveMapping(){
    if(!report?.canMap||!selected.length)return;
    setBusy(true);setMessage('');
    try{
      const res=await window.smartVyapar.moqReorder?.({action:'map',branchId:report.branchId,productIds:selected,
        mode:mappingTarget==='DEFAULT'?'DEFAULT':'BRANCH',supplierId:['DEFAULT','UNASSIGNED'].includes(mappingTarget)?null:mappingTarget});
      if(!res?.success||!res.data||typeof res.data==='boolean')throw Error(res?.error||'Mapping failed.');
      setReport(res.data);setSelected([]);setSupplier(null);setPage(1);setMessage('Branch supplier mapping saved.');
    }catch(e){setMessage(e instanceof Error?e.message:'Mapping failed.');}finally{setBusy(false);}
  }
  async function exportList(){
    if(!report||!can('reports.export'))return;
    setBusy(true);setMessage('');
    try{const res=await window.smartVyapar.moqReorder?.({action:'export',branchId:report.branchId,supplierId:supplier,search});
      if(!res?.success)throw Error(res?.error||'Export unavailable.');
      setMessage('Supplier-wise Excel exported.');
    }catch(e){setMessage(e instanceof Error?e.message:'Export failed.');}finally{setBusy(false);}
  }
  return <section className="sv-card" style={{display:'grid',gap:12,marginBottom:12}}>
    <div><h2>Smart Reorder — Below Minimum Stock</h2><p>{report?.branchName??'Active branch'} · Authorized branch warehouses</p></div>
    <div className="dashboard-grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))'}}>
      <div className="card-surface">Below Minimum Stock <h3>{below.length}</h3></div>
      <div className="card-surface">Out of Stock <h3>{below.filter(p=>p.stock<=0).length}</h3></div>
      <div className="card-surface">Suppliers <h3>{suppliers.size}</h3></div>
    </div>
    <div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'end'}}>
      <label>Supplier<select className="form-input" value={supplier===null?'ALL':supplier} onChange={e=>{setSupplier(e.target.value==='ALL'?null:e.target.value);setPage(1);}}>
        <option value="ALL">All Suppliers</option>{[...suppliers].map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Product search<input className="form-input" value={search} placeholder="Product name / code" onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
      <button className="app-btn btn-secondary" disabled={busy} onClick={()=>void load()}>Refresh</button>
      {can('reports.export')&&<button className="app-btn btn-primary" disabled={busy||!rows.length} onClick={()=>void exportList()}>Export Excel</button>}
    </div>
    {message&&<p role="status">{message}</p>}
    <div className="sv-table-wrap"><table className="data-table"><thead><tr>{['Supplier','Product Code','Product Name','Unit','Stock','Minimum','MOQ','Shortage','Order Qty'].map(c=><th key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.slice((page-1)*50,page*50).map(p=><tr key={p.productId}><td>{p.supplierName??'Unassigned Supplier'}<div style={{fontSize:11,opacity:.7}}>{p.supplierSource==='BRANCH'?'Branch mapping':'Company default'}</div></td><td>{p.productCode}</td><td>{p.productName}</td><td>{p.unit}</td>{[p.stock,p.minimum,p.moq,p.shortage,p.orderQty].map((v,i)=><td className="sv-num" key={i}>{v??'—'}</td>)}</tr>)}</tbody></table></div>
    {!rows.length&&<p>{busy?'Loading…':'No below-minimum products match these filters.'}</p>}
    <div style={{display:'flex',gap:8,alignItems:'center'}}><button className="app-btn" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button><span>{rows.length} items · Page {page}</span><button className="app-btn" disabled={page*50>=rows.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>
    {report?.canMap&&<details><summary>Branch Supplier Mapping — {report.branchName}</summary>
      <p>Map products to a preferred supplier for this branch only. Other branches remain unchanged. Company default is used until a branch override is saved.</p>
      <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}}>
        <label>Find products<input className="form-input" placeholder="Product code / name" value={mappingSearch} onChange={e=>setMappingSearch(e.target.value)}/></label>
        <label>Preferred supplier<select className="form-input" value={mappingTarget} onChange={e=>setMappingTarget(e.target.value)}>
          <option value="DEFAULT">Use company default</option><option value="UNASSIGNED">Unassign in this branch</option>
          {(report.suppliers??[]).map(s=><option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
        </select></label>
        <button className="app-btn btn-primary" disabled={busy||!selected.length} onClick={()=>void saveMapping()}>Save Mapping ({selected.length})</button>
        <button className="app-btn btn-secondary" disabled={busy||!selected.length} onClick={()=>setSelected([])}>Clear Selection</button>
      </div>
      <div className="sv-table-wrap" style={{maxHeight:320,overflow:'auto'}}><table className="data-table"><thead><tr><th><input type="checkbox" aria-label="Select visible products" disabled={busy||!mappingRows.length} checked={mappingRows.length>0&&mappingRows.every(p=>selected.includes(p.productId))} onChange={e=>setSelected(e.target.checked?[...new Set([...selected,...mappingRows.map(p=>p.productId)])].slice(0,500):selected.filter(id=>!mappingRows.some(p=>p.productId===id)))}/></th><th>Product code</th><th>Product</th><th>Effective supplier</th><th>Source</th></tr></thead>
      <tbody>{mappingRows.map(p=><tr key={p.productId}><td><input type="checkbox" aria-label={p.productCode} disabled={busy||(!selected.includes(p.productId)&&selected.length>=500)} checked={selected.includes(p.productId)} onChange={e=>setSelected(e.target.checked?[...selected,p.productId]:selected.filter(id=>id!==p.productId))}/></td><td>{p.productCode}</td><td>{p.productName}</td><td>{p.supplierName??'Unassigned'}</td><td>{p.supplierSource==='BRANCH'?'Branch':'Company default'}</td></tr>)}</tbody></table></div>
      <p>{mappingRows.length} shown (up to 200; search to narrow) · {selected.length} selected (maximum 500)</p>
    </details>}
    <details><summary>Minimum stock &amp; MOQ configuration</summary>
      <input className="form-input" value={productSearch} placeholder="Search product for rule configuration" onChange={e=>setProductSearch(e.target.value)}/>
      <Rules state={rules} options={all.filter(p=>(p.productCode+' '+p.productName).toLowerCase().includes(productSearch.toLowerCase())).slice(0,200).map(p=>({id:p.productId,label:p.productCode+' · '+p.productName}))}/>
    </details>
  </section>;
}

import { useEffect, useState } from 'react';
import { matchingMoq, type MoqReport } from '../../../shared/models/moq-reorder';
import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { Rules, useRules } from '../accounts/DistributorRules';

export default function MoqReorderSection(){
  const [report,setReport]=useState<MoqReport|null>(null),[supplier,setSupplier]=useState<string|null>(null);
  const [search,setSearch]=useState(''),[productSearch,setProductSearch]=useState(''),[page,setPage]=useState(1);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const rules=useRules('moq'), can=useWorkspaceAccess();
  async function load(){
    setReport(null);setBusy(true);setMessage('');
    try{const res=await window.smartVyapar.moqReorder?.({action:'read'});
      if(!res?.success||!res.data||typeof res.data==='boolean')throw Error(res?.error||'Report unavailable.');
      setReport(res.data);setPage(1);
    }catch(e){setMessage(e instanceof Error?e.message:'Report unavailable.');}finally{setBusy(false);}
  }
  useEffect(()=>{void load();},[rules.data?.version]);
  const all=report?.products??[], below=matchingMoq(all,null,''), rows=matchingMoq(all,supplier,search);
  const suppliers=new Map(below.map(p=>[p.supplierId??'',p.supplierName??'Unassigned Supplier']));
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
      <tbody>{rows.slice((page-1)*50,page*50).map(p=><tr key={p.productId}><td>{p.supplierName??'Unassigned Supplier'}</td><td>{p.productCode}</td><td>{p.productName}</td><td>{p.unit}</td>{[p.stock,p.minimum,p.moq,p.shortage,p.orderQty].map((v,i)=><td className="sv-num" key={i}>{v??'—'}</td>)}</tr>)}</tbody></table></div>
    {!rows.length&&<p>{busy?'Loading…':'No below-minimum products match these filters.'}</p>}
    <div style={{display:'flex',gap:8,alignItems:'center'}}><button className="app-btn" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button><span>{rows.length} items · Page {page}</span><button className="app-btn" disabled={page*50>=rows.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>
    <details><summary>Minimum stock &amp; MOQ configuration</summary>
      <input className="form-input" value={productSearch} placeholder="Search product for rule configuration" onChange={e=>setProductSearch(e.target.value)}/>
      <Rules state={rules} options={all.filter(p=>(p.productCode+' '+p.productName).toLowerCase().includes(productSearch.toLowerCase())).slice(0,200).map(p=>({id:p.productId,label:p.productCode+' · '+p.productName}))}/>
    </details>
  </section>;
}

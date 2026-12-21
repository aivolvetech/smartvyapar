import {useEffect,useState} from 'react';
import {type Rule,type RuleKind,type RuleSet,validateRules} from '../../../shared/models/distributor';

export function useRules(kind:RuleKind){
  const [data,set]=useState<RuleSet>();
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const [refresh,reload]=useState(0);
  useEffect(()=>{
    let active=true;
    const api=window.smartVyapar.distributorRules;
    if(!api)return;
    set(undefined);fail('');
    api({kind}).then(res=>{
      if(!active)return;
      if(res.success&&res.data)set(res.data);
      else fail(res.error||'Rules unavailable');
    }).catch(e=>{if(active)fail(String(e))});
    return ()=>{active=false};
  },[kind,refresh]);
  async function save(rules:Rule[]){
    if(!data?.editable||busy)return false;
    wait(true);fail('');
    try{
      validateRules(kind,rules);
      const res=await window.smartVyapar.distributorRules?.({kind,branch:data.branch,version:data.version,rules});
      if(!res?.success||!res.data)throw Error(res?.error||'Unable to save rules.');
      set(res.data);return true;
    }catch(e){fail(String(e));return false}finally{wait(false)}
  }
  return {kind,data,error,busy,save,retry:()=>reload(v=>v+1)};
}
export function Rules({state,options}:{state:ReturnType<typeof useRules>;options:{id:string;label:string}[]}){
  const {kind,data,busy,save,error}=state;
  const [target,choose]=useState('');
  const [threshold,min]=useState('');
  const [rate,percent]=useState('');
  const [extra,qty]=useState('');
  const [start,from]=useState('');
  const [end,to]=useState('');
  const rules=data?.rules??[];
  const scheme=kind==='scheme',stock=kind==='moq';
  const label=scheme?'Supplier schemes':stock?'Minimum stock & order quantity':'DSR commission slabs';
  const fields=[stock?'Minimum stock':scheme?'Paid qty per line':'Net sales from ₹',stock?'':scheme?'Discount %':'Commission %',stock?'Minimum order qty':scheme?'Free per slab':'Sales target ₹'];
  const disabled=busy||!target||!threshold||(!stock&&!scheme&&!rate)||((stock||!scheme)&&!extra);
  async function add(){
    const next={kind,target,threshold:Number(threshold),rate:Number(rate),extra:Number(extra),start,end};
    if(await save([...rules,next])){min('');percent('');qty('')}
  }
  return <details style={{padding:12,border:'1px solid #dbe5f1',borderRadius:8,background:'white',fontSize:13}}>
    <summary style={{cursor:'pointer',fontWeight:600,color:'#154e9e'}}>{label} · {rules.length} rules {error?'· Check access':''}</summary>
    {error&&<p role="alert">{error} <button type="button" onClick={state.retry}>Reload</button></p>}
    <p>{scheme?'Highest eligible slab per product line. Free units repeat for each full slab.':'Rules apply to this branch. '+(stock?'At or below minimum, suggested quantity is at least the minimum order.':'Highest achieved slab applies to total net sales for the report period. Use the same target for all slabs.')}</p>
    {data?.editable&&<div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}}>
      <label>{stock?'Product':scheme?'Supplier':'Salesperson'}<br/><select style={{maxWidth:255,padding:6}} value={target} onChange={e=>choose(e.target.value)}>
        <option value="">Select</option>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
      </select></label>
      {fields.map((f,i)=>f&&<label key={f}>{f}<br/><input style={{width:112,padding:6}} type="number" min="0" step="any" value={[threshold,rate,extra][i]} onChange={e=>[min,percent,qty][i](e.target.value)}/></label>)}
      {scheme&&<><label>From<br/><input type="date" value={start} onChange={e=>from(e.target.value)}/></label><label>Through<br/><input type="date" value={end} onChange={e=>to(e.target.value)}/></label></>}
      <button type="button" disabled={disabled} onClick={()=>void add()}>Save rule</button>
    </div>}
    <div style={{maxHeight:200,overflow:'auto'}}>{rules.map((r,i)=><div key={i} style={{padding:8,borderBottom:'1px solid #eee'}}>
      <strong>{options.find(o=>o.id===r.target)?.label||r.target}</strong> · {fields[0]} {r.threshold} {!stock&&' · '+r.rate+'%'} · {fields[2]} {r.extra} {scheme&&r.start+' – '+r.end}
      {data?.editable&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm('Remove this rule for future calculations?'))void save(rules.filter(x=>x!==r))}}>Remove</button>}
    </div>)}</div>
  </details>
}

export function SupplierSchemes(){
  const state=useRules('scheme');
  const [options,setOptions]=useState<{id:string;label:string}[]>([]);
  const [error,fail]=useState('');
  useEffect(()=>{
    let live=true;
    async function load(){
      const list:{id:string;label:string}[]=[];
      for(let page=1;live;page++){
        const res=await (window as any).smartVyapar.getSuppliers({page,pageSize:200,sortBy:'name',sortDirection:'ASC',isActive:true});
        if(!res.success)throw Error(res.error||'Suppliers unavailable');
        for(const s of res.data.items)list.push({id:s.id,label:s.supplierCode+' · '+s.name});
        if(!res.data.items.length||page>=(res.data.pagination?.totalPages??1))break;
      }
      if(live)setOptions(list);
    }
    void load().catch(e=>{if(live)fail(String(e))});
    return ()=>{live=false};
  },[]);
  return <section className="sv-card"><h2>Supplier schemes</h2>
    <p>Set branch rules here. Apply them in Purchase before saving the draft.</p>
    {error&&<p role="alert">{error}</p>}<Rules state={state} options={options}/>
  </section>
}

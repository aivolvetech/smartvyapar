import {useEffect,useState,useRef} from 'react';
import {Bar,BarChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis,Legend,Pie,PieChart,Cell} from 'recharts';
import {Boxes,PackageSearch,AlertTriangle,Wallet,RefreshCw,Download,ArrowRight,Clock,ChartColumn} from 'lucide-react';
import {Button,SummaryCard,SummaryGrid,StatusBadge} from '../ui';
import {formatINR,formatCompactINR,formatDateDisplay} from '../../utils/formatters';
import {useWorkspaceAccess} from '../../navigation/workspaceAccess';
import type {IntelligenceDashboard,IntelligenceFilter,IntelligenceRequest} from '../../../shared/models/inventory-intelligence';

type Action='STOCK_LIST'|'MOVEMENTS'|'ADJUSTMENT'|'DAMAGE'|'EXPIRY'|'LOSS'|'SMART_REORDER';
interface Props {canAdjust?:boolean;canReorder?:boolean;onAction:(page:Action,supplier?:string|null)=>void;onProduct:(id:string)=>void}
const labels:Record<IntelligenceFilter,string>={ALL:'All tracked products',HEALTHY:'Healthy stock',LOW:'Low stock',ZERO:'Out of stock',NEGATIVE:'Negative stock',OVER:'Overstock',DEAD:'Inactive stock (90+ days)',FAST:'Sold in period',SLOW:'Positive stock, no sales',UNCOSTED:'Uncosted balances',UNCONFIGURED:'Minimum not configured',FUTURE:'Future-dated stock only',UNKNOWN_DATE:'Unknown movement date'};
const colors=['#16a34a','#f59e0b','#ef4444','#9f1239','#2563eb','#94a3b8'];
const num=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:3});
export default function InventoryOverview({onAction,onProduct,canAdjust=true,canReorder=true}:Props){
 const [days,setDays]=useState<30|60|90>(30),[filter,setFilter]=useState<IntelligenceFilter>('ALL'),[brand,setBrand]=useState<string|null>(null);
 const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
 const [data,setData]=useState<IntelligenceDashboard|null>(null),[busy,setBusy]=useState(true),[exporting,setExporting]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const detail=useRef<HTMLElement>(null),can=useWorkspaceAccess();
 const request: IntelligenceRequest={action:'read',days,filter,search:query,brand,page};
 useEffect(()=>{
   let active=true;setBusy(true);setError('');
   window.smartVyapar.inventoryIntelligence?.(request).then(res=>{
     if(!active)return;if(!res?.success||!res.data||typeof res.data==='boolean')throw Error(res?.error||'Inventory dashboard unavailable.');
     setData(res.data);
   }).catch(e=>{if(active){setError(e.message);setData(null);}}).finally(()=>{if(active)setBusy(false);});
   if(!window.smartVyapar.inventoryIntelligence){setBusy(false);setError('Inventory dashboard requires the updated desktop package.');}
   return()=>{active=false;};
 },[days,filter,query,brand,page,revision]);
 const drill=(next:IntelligenceFilter)=>{setFilter(next);setPage(1);setBrand(null);setQuery('');setSearch('');detail.current?.scrollIntoView({behavior:'smooth',block:'start'});};
 async function exportRows(){
   setExporting(true);setNotice('');setError('');
   try{const res=await window.smartVyapar.inventoryIntelligence?.({...request,action:'export'});if(!res?.success)throw Error(res?.error||'Export unavailable.');setNotice('Filtered inventory exported.');}
   catch(e){setError(e instanceof Error?e.message:'Export failed.');}finally{setExporting(false);}
 }
 const count=(status:IntelligenceFilter)=>data?.health.find(p=>p.label===status)?.count??0;
 const kpi=(label:string,value:React.ReactNode,icon:React.ReactNode,action?:()=>void,hint?:string)=>
   <div key={label} className={action?'sv-inventory-kpi-action':''}>{action?<button type="button" className="sv-inventory-kpi-button" onClick={action} disabled={!data||busy}><SummaryCard label={label} value={busy?'…':value} icon={icon} hint={hint}/></button>:<SummaryCard label={label} value={busy?'…':value} icon={icon} hint={hint}/>}</div>;
 const chartTitle=(title:string,subtitle:string)=><div className="sv-dash-panel-head" style={{display:'block'}}><h2 className="sv-dash-panel-title">{title}</h2><small>{subtitle}</small></div>;
 return <div className="sv-inventory-intelligence">
  <div className="sv-dash-panel-head" style={{flexWrap:'wrap',gap:10}}>
    <div><h2 style={{margin:'0 0 4px'}}>Inventory Intelligence</h2><small>{data?.scope??'Authorized stock scope'} · Active tracked goods · Current balances</small></div>
    <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}><label>Activity period <select className="form-input" value={days} onChange={e=>{setDays(Number(e.target.value) as 30|60|90);setPage(1);}}><option value={30}>Last 30 days</option><option value={60}>Last 60 days</option><option value={90}>Last 90 days</option></select></label><Button onClick={()=>setRevision(r=>r+1)} disabled={busy}><RefreshCw size={15}/> Refresh</Button></div>
  </div>
  {error&&<div className="form-error-msg" role="alert">{error}</div>}
  {notice&&<p role="status">{notice}</p>}
  {!data&&busy&&<p role="status">Loading inventory…</p>}
  <section className="sv-card sv-inventory-actions">
    <strong>Inventory actions</strong><div className="sv-inventory-action-buttons">
    {canReorder&&<Button variant="primary" onClick={()=>onAction('SMART_REORDER')}>Smart Reorder</Button>}
    {canAdjust&&<><Button onClick={()=>onAction('ADJUSTMENT')}>Stock Adjustment</Button><Button onClick={()=>onAction('DAMAGE')}>Record Damage</Button><Button onClick={()=>onAction('EXPIRY')}>Record Expiry</Button><Button onClick={()=>onAction('LOSS')}>Record Loss</Button></>}
    <Button onClick={()=>onAction('MOVEMENTS')}>View Movements</Button><Button onClick={()=>onAction('STOCK_LIST')}>Stock List</Button>
    </div>
  </section>
  {data&&<>
  <SummaryGrid className="sv-inventory-kpis">
    {kpi('Tracked products',num(data.totalProducts),<Boxes size={18}/>,()=>drill('ALL'))}
    {kpi('Total stock quantity',num(data.totalStock),<Boxes size={18}/>,()=>drill('ALL'),'Mixed base units')}
    {kpi('Recorded stock value',<span title={formatINR(data.stockValue)}>{formatCompactINR(data.stockValue)}</span>,<Wallet size={18}/>,()=>drill('ALL'),data.uncosted?data.uncosted+' products have uncosted balances':formatINR(data.stockValue))}
    {kpi('Low stock',num(count('LOW')),<AlertTriangle size={18}/>,()=>drill('LOW'),'Positive stock at/below master minimum')}
    {kpi('Out of stock',num(count('ZERO')),<PackageSearch size={18}/>,()=>drill('ZERO'))}
    {kpi('Negative stock',num(count('NEGATIVE')),<AlertTriangle size={18}/>,()=>drill('NEGATIVE'))}
    {kpi('Inactive stock 90+ days',num(data.dead),<Clock size={18}/>,()=>drill('DEAD'),'Positive stock; last movement ≥90 days')}
    {kpi('No sales in period',num(data.slow),<Clock size={18}/>,()=>drill('SLOW'),'Positive stock only')}
    {data.reorder&&kpi('Branch reorder required',num(data.reorder.total),<ChartColumn size={18}/>,canReorder?()=>onAction('SMART_REORDER'):undefined,'All authorized branch warehouses')}
    {kpi('Minimum not configured',num(count('UNCONFIGURED')),<AlertTriangle size={18}/>,()=>drill('UNCONFIGURED'),'Positive stock without a minimum')}
    {data.uncosted>0&&kpi('Uncosted balances',num(data.uncosted),<AlertTriangle size={18}/>,()=>drill('UNCOSTED'))}
  </SummaryGrid>
  {(data.futureOnly>0||data.unknownDate>0)&&<section className="sv-card sv-inventory-scope-note"><AlertTriangle size={18}/><div><strong>Stock date reconciliation</strong><p>Recorded balances include future-dated ledger entries. Those entries do not contribute to past activity or aging.</p><div className="sv-inventory-action-buttons">{data.futureOnly>0&&<Button size="sm" onClick={()=>drill('FUTURE')}>Future-dated only: {num(data.futureOnly)}</Button>}{data.unknownDate>0&&<Button size="sm" onClick={()=>drill('UNKNOWN_DATE')}>Unknown movement date: {num(data.unknownDate)}</Button>}</div></div></section>}
  <div className="sv-inventory-panels sv-inventory-health-panels">
    <section className="sv-dash-panel">{chartTitle('Stock health','Stock levels vs configured master thresholds')}
      <div className="sv-inventory-health"><div style={{height:200,minWidth:0}}><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data.health.filter(h=>h.count>0).map(h=>({...h,name:labels[h.label]}))} dataKey="count" nameKey="name" innerRadius={52} outerRadius={78}>{data.health.filter(h=>h.count>0).map(h=><Cell key={h.label} fill={colors[data.health.findIndex(x=>x.label===h.label)]}/>)}</Pie><Tooltip formatter={v=>num(Number(v))}/></PieChart></ResponsiveContainer></div>
      <div>{data.health.map((h,i)=><button key={h.label} className="sv-inventory-health-row" onClick={()=>drill(h.label)}><span style={{background:colors[i],width:9,height:9,borderRadius:99,display:'inline-block'}}/><span>{labels[h.label]}</span><strong>{num(h.count)}</strong><ArrowRight size={13}/></button>)}</div></div>
    </section>
    <section className="sv-dash-panel">{chartTitle('Brand-wise recorded value','Top 8 brands · INR · click brand to filter details')}
      <div style={{height:Math.max(100,Math.min(240,data.brands.slice(0,8).length*30+48)),minWidth:0}}><ResponsiveContainer width="100%" height="100%"><BarChart data={data.brands.slice(0,8)} layout="vertical" margin={{left:15,right:20}}><CartesianGrid horizontal={false} strokeDasharray="3 3"/><XAxis type="number" tickFormatter={v=>formatCompactINR(Number(v))}/><YAxis dataKey="name" type="category" width={100} tick={{fontSize:11}}/><Tooltip formatter={v=>formatINR(Number(v))}/><Bar dataKey="value" fill="#2563eb" name="Recorded value" onClick={row=>{setBrand(row.name??null);setPage(1);detail.current?.scrollIntoView({behavior:'smooth'});}}/></BarChart></ResponsiveContainer></div>
      <div className="sv-table-wrap" style={{maxHeight:130,overflow:'auto'}}><table className="data-table"><thead><tr><th>Brand</th><th className="sv-num">Products</th><th className="sv-num">Qty*</th><th className="sv-num">Recorded value</th></tr></thead><tbody>{data.brands.map(b=><tr key={b.name}><td><button className="sv-inventory-product-link" onClick={()=>{setBrand(b.name);setPage(1);detail.current?.scrollIntoView({behavior:'smooth'});}}>{b.name}</button></td><td className="sv-num">{num(b.products)}</td><td className="sv-num">{num(b.stock)}</td><td className="sv-num">{formatINR(b.value)}</td></tr>)}</tbody></table></div><small>*Mixed base units</small>
    </section>
    <section className="sv-dash-panel">{chartTitle('Stock movement activity','Effective date · non-reversed postings · mixed base units')}
      <div style={{height:240,minWidth:0}}><ResponsiveContainer width="100%" height="100%"><BarChart data={data.trend}><CartesianGrid vertical={false} strokeDasharray="3 3"/><XAxis dataKey="day" minTickGap={24} tickFormatter={v=>formatDateDisplay(String(v)).slice(0,6)} tick={{fontSize:11}}/><YAxis/><Tooltip labelFormatter={v=>formatDateDisplay(String(v))}/><Legend/><Bar dataKey="purchase" name="Purchases" fill="#2563eb"/><Bar dataKey="sales" name="Sales" fill="#16a34a"/><Bar dataKey="adjustments" name="Adjustments" fill="#f59e0b"/></BarChart></ResponsiveContainer></div>
    </section>
    <section className="sv-dash-panel">{chartTitle('Stock aging & sales activity','Positive stock by last movement age (not FIFO lot age)')}
      <div style={{height:210,minWidth:0}}><ResponsiveContainer width="100%" height="100%"><BarChart data={data.aging} layout="vertical" margin={{left:8,right:15}}><XAxis type="number" allowDecimals={false} tickFormatter={v=>num(Number(v))}/><YAxis type="category" dataKey="label" width={115} tick={{fontSize:11}}/><Tooltip/><Bar dataKey="count" name="Products" fill="#64748b"/></BarChart></ResponsiveContainer></div>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Button onClick={()=>drill('FAST')}>Sold in period: {num(data.fast)}</Button><Button onClick={()=>drill('SLOW')}>No sales: {num(data.slow)}</Button></div>
    </section>
  </div>
  <div className={data.reorder?"sv-inventory-panels":"sv-inventory-single-panel"}>
    {data.reorder&&<section className="sv-dash-panel">{chartTitle('Supplier-wise reorder',data.reorder?data.reorder.branch+' · All authorized branch warehouses':'Select a single branch for MOQ decisions')}
    {data.reorder&&<><div className="sv-table-wrap" style={{maxHeight:240,overflow:'auto'}}><table className="data-table"><thead><tr><th>Supplier</th><th className="sv-num">Items</th><th className="sv-num">Order qty*</th>{canReorder&&<th/>}</tr></thead><tbody>{data.reorder.suppliers.map(s=><tr key={s.id??'unassigned'}><td>{s.name}</td><td className="sv-num">{num(s.count)}</td><td className="sv-num">{num(s.orderQty)}</td>{canReorder&&<td><Button size="sm" onClick={()=>onAction('SMART_REORDER',s.id??'')}>View</Button></td>}</tr>)}</tbody></table>{!data.reorder.suppliers.length&&<p>No products below minimum.</p>}</div><small>*Mixed base units. Supplier export is available in Smart Reorder.</small></>}
    </section>}
    <section className="sv-dash-panel">{chartTitle('Damage, expiry & loss','Recorded non-reversed postings within the selected period')}
      <table className="data-table"><thead><tr><th>Movement</th><th className="sv-num">Quantity*</th><th className="sv-num">Recorded cost</th></tr></thead><tbody>
      {(['damage','expiry','loss'] as const).map(k=><tr key={k}><td style={{textTransform:'capitalize'}}>{k}</td><td className="sv-num">{num(data.alerts[k])}</td><td className="sv-num">{formatINR(data.alerts[k==='damage'?'damageValue':k==='expiry'?'expiryValue':'lossValue'])}</td></tr>)}
      </tbody></table><small>{!data.reorder&&"Select a single branch for supplier-wise reorder. "}*Mixed base units. Upcoming expiry forecast unavailable without lot expiry balances.</small>
    </section>
  </div>
  <section className="sv-card" ref={detail}>
    <div className="sv-dash-panel-head"><h3 style={{margin:0}}>Inventory details</h3><span>{num(data.filteredCount)} products</span></div>
    <div style={{display:'flex',gap:8,alignItems:'end',flexWrap:'wrap',margin:'12px 0'}}>
      <label>Status<select className="form-input" value={filter} onChange={e=>{setFilter(e.target.value as IntelligenceFilter);setPage(1);}}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>Brand<select className="form-input" value={brand??''} onChange={e=>{setBrand(e.target.value||null);setPage(1);}}><option value="">All brands</option>{data.brands.map(b=><option key={b.name}>{b.name}</option>)}</select></label>
      <form style={{display:'flex',gap:6,alignItems:'end'}} onSubmit={e=>{e.preventDefault();setQuery(search);setPage(1);}}><label>Product search<input className="form-input" value={search} maxLength={200} onChange={e=>setSearch(e.target.value)} placeholder="Code / name"/></label><Button type="submit">Search</Button></form>
      {can('reports.export')&&<Button variant="primary" disabled={busy||exporting||!data.filteredCount} onClick={()=>void exportRows()}><Download size={15}/> {exporting?'Exporting…':'Export filtered Excel'}</Button>}
      <Button onClick={()=>drill('ALL')}>Clear filters</Button>
    </div>
    <div className="sv-table-wrap"><table className="data-table"><thead><tr>{['Code','Product','Brand','Unit','Stock','Minimum','Value (₹)','Status','Sold in period','Last movement'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
      {data.rows.map(p=><tr key={p.productId}><td><button className="sv-inventory-product-link" onClick={()=>onProduct(p.productId)}>{p.code}</button></td><td>{p.name}</td><td>{p.brand}</td><td>{p.unit}</td><td className="sv-num">{num(p.stock)}</td><td className="sv-num">{p.minimum===null?'—':num(p.minimum)}</td><td className="sv-num">{p.value===null?'—':formatINR(p.value)}{p.incompleteCost?' *':''}</td><td><StatusBadge status={labels[p.status]} tone={p.status==='HEALTHY'?'success':p.status==='NEGATIVE'||p.status==='ZERO'?'danger':'warning'}/></td><td className="sv-num">{num(p.sold)}</td><td>{p.lastMovement?formatDateDisplay(p.lastMovement):p.nextMovement?'Future: '+formatDateDisplay(p.nextMovement):'—'}</td></tr>)}
    </tbody></table>{!data.rows.length&&<p>No matching products.</p>}</div>
    <div style={{display:'flex',gap:8,justifyContent:'end',alignItems:'center',marginTop:10}}><Button disabled={busy||data.page<=1} onClick={()=>setPage(data.page-1)}>Previous</Button><span>Page {data.page} of {Math.max(1,Math.ceil(data.filteredCount/data.pageSize))}</span><Button disabled={busy||data.page*data.pageSize>=data.filteredCount} onClick={()=>setPage(data.page+1)}>Next</Button></div>
    <small>*Recorded value may be incomplete when a warehouse balance has no recorded cost. Detail filters do not change scope-wide KPIs.</small>
  </section>
  </>}
 </div>;
}

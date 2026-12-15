import {useEffect,useState} from 'react';
import {Users,ShoppingCart,CheckCircle2,Truck,Package,AlertTriangle,Wallet,Building2,Landmark,RefreshCw,Plus,Layers,FileText,ChevronRight,BarChart3} from 'lucide-react';
import {Bar,BarChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis,Legend} from 'recharts';
import {Button,ErrorState,LoadingState,StatusBadge} from './ui';
import DmsDashboard from './reports/DmsDashboard';
import {useWorkspaceAccess} from '../navigation/workspaceAccess';
import type {DashboardFacts} from '../../shared/models/live-access';
import type {StandardRoleId} from '../../shared/models/standard-role-migration';
import type {DmsRouteId} from '../navigation/dmsNavigation';
const headings={COMPANY_OWNER:'Company Business Overview',COMPANY_ADMIN:'Business Overview',BRANCH_MANAGER_ADMIN:'Branch Operations Overview',BRANCH_SALES_USER:'Sales Performance Overview',BRANCH_ACCOUNTING_USER:'Financial Overview'};
const tiles=[
  ['activeUsers','Active company users','settings-users',false,Users,'blue'],
  ['orders','Sales orders','sales-orders-all',false,ShoppingCart,'blue'],
  ['confirmed','Confirmed orders','sales-orders-confirmed',false,CheckCircle2,'green'],
  ['invoiced','Invoiced or later','sales-orders-invoiced',false,Truck,'indigo'],
  ['lowStock','Low stock items','inventory-summary',false,AlertTriangle,'amber'],
  ['outOfStock','Out of stock','inventory-summary',false,Package,'rose'],
  ['receivable','Receivables','accounts-customer-outstanding',true,Users,'amber'],
  ['payable','Payables','accounts-supplier-outstanding',true,Building2,'rose'],
  ['cash','Cash balance','banking-cash',true,Wallet,'green'],
  ['bank','Bank balance','banking-accounts',true,Landmark,'blue'],
] as const;
const money=(n:number)=>n.toLocaleString('en-IN',{style:'currency',currency:'INR'});
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export default function StandardDashboard({role,canOpen,open}:{role:StandardRoleId;canOpen:(id:DmsRouteId)=>boolean;open:(id:DmsRouteId)=>void}){
  const can=useWorkspaceAccess();
  const [data,setData]=useState<DashboardFacts>();
  const [error,setError]=useState('');
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    let current=true;setError('');setData(undefined);
    void window.smartVyapar.standardDashboard().then(r=>{if(current)r.success&&r.data?setData(r.data):setError(r.error||'Dashboard unavailable');}).catch(()=>{if(current)setError('Dashboard unavailable');});
    return()=>{current=false;};
  },[revision]);
  if(error)return <ErrorState message={error} onRetry={()=>refresh(v=>v+1)}/>;
  if(!data)return <LoadingState message="Loading authorized business overview…"/>;
  // The main process evaluates the SAME full report authorization before exposing this flag.
  // The existing full report IPC independently rechecks permission and scope on every request.
  if(data.fullOverview)return <DmsDashboard canOpen={canOpen} onNavigate={open}/>;
  const visible=tiles.filter(([key])=>data[key]!==undefined);
  const renderTiles=(items:typeof visible)=><div className="sv-dash-kpi-6">{items.map(([key,label,route,currency,Icon,tone])=><button type="button" disabled={!canOpen(route)} onClick={()=>open(route)} key={key} className={'sv-kpi-tinted sv-kpi-'+tone+' sv-standard-kpi'}><span className="sv-kpi-icon-box"><Icon size={19}/></span><span className="sv-standard-kpi-body"><span className="sv-kpi-tinted-label">{label}</span><strong className="sv-kpi-tinted-val">{currency?money(data[key]!):data[key]!.toLocaleString('en-IN')}</strong>{canOpen(route)&&<span className="sv-kpi-tinted-sub">View details <ChevronRight size={12}/></span>}</span></button>)}</div>;
  const operational=visible.filter(t=>!t[3]&&t[0]!=='lowStock'&&t[0]!=='outOfStock'),finance=visible.filter(t=>t[3]),inventory=visible.filter(t=>t[0]==='lowStock'||t[0]==='outOfStock');
  const actions=[['salesOrders.create','sales-orders-all','New Sales Order',Plus],['purchase.create','purchases-all','New Purchase',ShoppingCart],['banking.post','banking-receive','Receive Payment',Wallet],['stockAdjustments.post','inventory-adjustment','Stock Adjustment',Layers]] as const;
  const quick=actions.filter(([right,route])=>can(right)&&canOpen(route));
  return <section className="sv-dash sv-standard-dashboard" aria-label={headings[role]}>
    <div className="sv-dash-head"><div><h1 className="sv-page-title">{headings[role]}</h1><p className="sv-page-desc">Authorized branch and warehouse · Orders: calendar year {data.year} · Balances and stock: current</p></div><Button onClick={()=>refresh(v=>v+1)}><RefreshCw size={15}/> Refresh</Button></div>
    {quick.length>0&&<div className="sv-quick-actions"><span className="sv-quick-actions-label">Quick Actions</span>{quick.map(([,route,label,Icon],i)=><Button key={route} size="sm" variant={i===0?'primary':'secondary'} onClick={()=>open(route)}><Icon size={15}/>{label}</Button>)}</div>}
    {operational.length>0&&<><h2 className="sv-section-title">Business Operations</h2>{renderTiles(operational)}</>}
    {finance.length>0&&<div className="sv-dash-panel"><h2 className="sv-dash-panel-title">Financial Overview · Current balances</h2>{renderTiles(finance)}</div>}
    {inventory.length>0&&<div className="sv-dash-panel"><h2 className="sv-dash-panel-title">Inventory Overview · Current stock</h2>{renderTiles(inventory)}</div>}
    {data.orderMonths&&<div className="sv-dash-panel"><div className="sv-dash-panel-head"><h2 className="sv-dash-panel-title"><BarChart3 size={16}/> Monthly Order Activity · {data.year}</h2>{canOpen('sales-orders-all')&&<Button size="sm" onClick={()=>open('sales-orders-all')}>View orders</Button>}</div><div style={{height:250,minWidth:0}}><ResponsiveContainer width="100%" height="100%"><BarChart data={data.orderMonths.map(m=>({...m,label:months[m.month-1]}))}><CartesianGrid vertical={false} strokeDasharray="3 3"/><XAxis dataKey="label" tick={{fontSize:11}}/><YAxis allowDecimals={false}/><Tooltip/><Legend/><Bar dataKey="draft" name="Draft" stackId="orders" fill="#94A3B8"/><Bar dataKey="confirmed" name="Confirmed" stackId="orders" fill="#2563EB"/><Bar dataKey="invoiced" name="Invoiced or later" stackId="orders" fill="#10B981"/><Bar dataKey="cancelled" name="Cancelled" stackId="orders" fill="#F59E0B"/></BarChart></ResponsiveContainer></div></div>}
    {(data.draft!==undefined||data.lowStock!==undefined||data.outOfStock!==undefined)&&<div className="sv-dash-panel"><h2 className="sv-dash-panel-title">Needs Your Attention</h2><div className="sv-attention-list">{([['Draft orders',data.draft,'sales-orders-draft',FileText],['Low stock items',data.lowStock,'inventory-summary',AlertTriangle],['Out of stock',data.outOfStock,'inventory-summary',Package]] as const).filter(x=>x[1]!==undefined).map(([label,value,route,Icon])=><button key={label} disabled={!canOpen(route)} className="sv-attention-item" onClick={()=>open(route)}><Icon size={17}/><span>{label}</span><strong>{value}</strong>{canOpen(route)&&<ChevronRight size={15}/>}</button>)}</div></div>}
    {data.recentOrders&&<div className="sv-dash-panel"><div className="sv-dash-panel-head"><h2 className="sv-dash-panel-title">Recent Sales Orders · All dates</h2>{canOpen('sales-orders-all')&&<Button size="sm" onClick={()=>open('sales-orders-all')}>View all</Button>}</div><div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Order</th><th>Retailer</th><th>Date</th><th className="sv-num">Amount</th><th>Status</th></tr></thead><tbody>{data.recentOrders.map(o=><tr key={o.id}><td>{o.reference}</td><td>{o.retailerName}</td><td>{o.orderDate}</td><td className="sv-num">{money(o.totalPaise/100)}</td><td><StatusBadge status={o.status}/></td></tr>)}{!data.recentOrders.length&&<tr><td colSpan={5}>No authorized orders found.</td></tr>}</tbody></table></div></div>}
    {!visible.length&&<div className="sv-dash-panel">No dashboard metrics are granted. Use the authorized modules in the sidebar.</div>}
  </section>;
}

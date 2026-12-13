import {useEffect,useState} from 'react';
import type {DashboardFacts} from '../../shared/models/live-access';
import type {StandardRoleId} from '../../shared/models/standard-role-migration';
import type {DmsRouteId} from '../navigation/dmsNavigation';

const headings = {
  COMPANY_OWNER:'Company overview', COMPANY_ADMIN:'Administration overview',
  BRANCH_MANAGER_ADMIN:'Branch operations', BRANCH_SALES_USER:'Sales overview',
  BRANCH_ACCOUNTING_USER:'Accounts overview',
};
const tiles: [Exclude<keyof DashboardFacts,'year'>,string,DmsRouteId,boolean?][]=[
  ['activeUsers','Active company users','settings-users'],
  ['orders','Sales orders','sales-orders-all'],['confirmed','Confirmed orders','sales-orders-confirmed'],
  ['invoiced','Invoiced or later','sales-orders-all'],
  ['lowStock','Low stock items','inventory-summary'],['outOfStock','Out of stock','inventory-summary'],
  ['receivable','Receivables','accounts-customer-outstanding',true],['payable','Payables','accounts-supplier-outstanding',true],
  ['cash','Cash balance','banking-cash',true],['bank','Bank balance','banking-accounts',true],
];
export default function StandardDashboard({role,canOpen,open}:{role:StandardRoleId;canOpen:(id:DmsRouteId)=>boolean;open:(id:DmsRouteId)=>void}){
  const [data,setData]=useState<DashboardFacts>();
  const [error,setError]=useState('');
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    let current=true;
    setError(''); setData(undefined);
    void window.smartVyapar.standardDashboard().then(r=>{
      if(current) r.success && r.data ? setData(r.data) : setError(r.error || 'Dashboard unavailable');
    }).catch(()=>{if(current)setError('Dashboard unavailable');});
    return ()=>{current=false;};
  },[revision]);
  const visible=tiles.filter(([key])=>data?.[key]!==undefined);
  if(role==='BRANCH_ACCOUNTING_USER') visible.sort((a,b)=>Number(!!b[3])-Number(!!a[3]));
  if(role==='BRANCH_MANAGER_ADMIN') visible.sort((a,b)=>Number(b[2]==='inventory-summary')-Number(a[2]==='inventory-summary'));
  return <section>
    <button className="sv-btn" style={{float:'right'}} onClick={()=>refresh(v=>v+1)}>Refresh</button>
    <h1>{headings[role]}</h1>
    {error ? <p role="alert">{error}</p> : !data ? <p>Loading dashboard...</p> : <>
      <p>{visible.length ? 'Current selection' : 'No metrics assigned.'}{data.orders!==undefined && ' · Orders for calendar year '+data.year}</p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,215px),1fr))',gap:16}}>
        {visible.map(([key,label,route,money])=><article className="sv-card" style={{padding:18,overflowWrap:'anywhere'}} key={key}>
          {label}<h2>{data[key]!.toLocaleString('en-IN',money?{style:'currency',currency:'INR'}:undefined)}</h2>
          {canOpen(route) && <button className="sv-btn" onClick={()=>open(route)}>Open {label.toLowerCase()}</button>}
        </article>)}
      </div>
    </>}
  </section>;
}

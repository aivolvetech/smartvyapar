import {Button,Select,DataTable,LoadingState} from './index';
import {ChevronRight,RefreshCw,ArrowLeft} from 'lucide-react';
import type {MonthlyTransactionRow} from '../../../shared/models/monthly-transactions';
const names=Array.from({length:12},(_,i)=>new Date(2020,i,1).toLocaleString('en-IN',{month:'long'}));
const money=(p:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(p/100);
export const monthlyCount=(r:MonthlyTransactionRow,status:string)=>status==='DRAFT'?r.draft:status==='CONFIRMED'?r.confirmed:status==='CANCELLED'?r.cancelled:status==='INVOICED'||status==='POSTED'?r.invoiced:r.total;
export function MonthlyTransactionOverview({year,month,onYear,onMonth,rows,status,purchase=false,refresh,loading}:{year:number;month:number|null;onYear:(n:number)=>void;onMonth:(n:number|null)=>void;rows:MonthlyTransactionRow[]|undefined;status:string;purchase?:boolean;refresh:()=>void;loading:boolean}){
 const now=new Date();const years=Array.from({length:Math.max(12,now.getFullYear()-2019)},(_,i)=>now.getFullYear()+1-i);
 return <><div className="sv-page-actions" style={{display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8,margin:'12px 0'}}>
 <div>{month!==null&&<Button onClick={()=>onMonth(null)}><ArrowLeft size={14}/> All Months</Button>} <strong>{month===null?'Monthly '+(purchase?'Purchase':'Sales Order')+' Summary':names[month-1]+' '+year}</strong></div>
 <div style={{display:'flex',gap:8}}><Select aria-label="Calendar year" value={year} onChange={e=>onYear(Number(e.target.value))}>{years.map(y=><option key={y} value={y}>{y}</option>)}</Select>{month!==null&&<Select aria-label="Month" value={month} onChange={e=>onMonth(Number(e.target.value))}>{names.map((n,i)=><option key={n} value={i+1}>{n}</option>)}</Select>}<Button onClick={refresh}><RefreshCw size={14}/> Refresh</Button></div></div>
 {month===null&&(loading?<LoadingState message="Loading monthly totals…"/>:rows&&<><DataTable rows={rows} rowKey={r=>String(r.month)} columns={[
 {key:'month',header:'Month',render:r=><button type="button" className="sv-doc-link" onClick={()=>onMonth(r.month)}>{names[r.month-1]}{year===now.getFullYear()&&r.month===now.getMonth()+1?' · Current':''}</button>},
 {key:'count',header:'Records',align:'right',render:r=>monthlyCount(r,status)},
 {key:'amount',header:purchase?'Submitted Amount':'Linked Posted Invoice Amount',align:'right',render:r=>money(r.amountPaise)},
 {key:'open',header:'',render:r=><Button size="sm" onClick={()=>onMonth(r.month)} aria-label={'Open '+names[r.month-1]}><ChevronRight size={14}/></Button>}
 ]}/><p className="sv-section-sub">Record counts use {purchase?'invoice':'order'} date and selected status. Amounts use posted invoice date, independent of status tab. {purchase?'':'POS-only invoices are excluded.'}</p></>)}</>;
}

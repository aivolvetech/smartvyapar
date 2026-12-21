import {Rules,useRules} from './DistributorRules';
import {tier} from '../../../shared/models/distributor';
import { Modal } from '../ui';
import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import { FinanceRegister } from './FinanceRegister';
import {assets,liabilities,expenseNames} from '../../../shared/models/finance-entry';
import { Download, Printer, RefreshCw, BarChart2, Wallet, Receipt, TrendingUp } from 'lucide-react';
import type { ReportRow } from '../../../shared/models/report-workspace';
import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { DocumentDialog } from '../reports/ReportLayout';
import './financial.css';

type Page = 'expenses'|'overview'|'profit'|'balance';
type Amount = number|null;
type Line = [string,Amount];
type Row = ReportRow['values'];
const titles = {expenses:'Expenses & Other Income',overview:'Financial Overview',profit:'Profit & Loss',balance:'Balance Sheet'};
const extras = [...expenseNames,'Other income'];
const hues = ['#1476ec','#f89b37','#12a979','#90c4fd','#8564db'];
const fmt = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2,minimumFractionDigits:0});
const money = (n:Amount) => n===null?'—':fmt.format(n);
const round = (n:number)=>Math.round(n*100)/100;
function sum(a:Amount[]):Amount {
  return a.includes(null)?null:round(a.reduce<number>((s,n)=>s+(n??0),0));
}
function ratio(n:Amount,d:number){return n===null||d<=0?'—':(n/d*100).toFixed(2)+'%';}
const localDay=(date:Date)=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const compact=(s:string)=>new Date(s+'-01T12:00:00').toLocaleDateString('en-IN',{month:'short',year:'2-digit'});
function Card({title,value,color}:{title:string;value:Amount|string;color:string}){
  const Icon=title.includes('Sales')?BarChart2:title.includes('Expense')?Receipt:title.includes('Profit')?TrendingUp:Wallet;
  if(value===null)color='#866227';
  if(typeof value==='string'&&value.startsWith('-'))color='#b91c1c';
  return <div className="fin-card"  style={{borderLeftColor:color}}><Icon size={19} color={color}/><span>{title}</span><strong style={{color:typeof value==='number'&&value<0?'#b91c1c':color}}>{typeof value==='string'?value:money(value)}</strong></div>;
}
function Ledger({heading,lines,total,amount,warm=false,onLine}:{heading:string;lines:Line[];total:string;amount:Amount;warm?:boolean;onLine:(s:string)=>void}){
  return <section className={'fin-box fin-ledger'+(warm?' warm':'')}><h3>{heading}</h3>
    {lines.map(([name,n])=><button key={name} onClick={()=>onLine(name)}><span>{name}</span><b>{money(n)}</b></button>)}
    <footer><span>{total}</span><strong>{money(amount)}</strong></footer></section>;
}
export default function FinancialWorkspace({initial,company,month}:{initial:Page;company:string;month:number}) {
  const can=useWorkspaceAccess();
  const now=new Date();
  const startMonth=month>=1&&month<=12?month-1:3;
  const fy=localDay(new Date(now.getFullYear()-(now.getMonth()<startMonth?1:0),startMonth,1));
  const [from,setFrom]=useState(fy);
  const [to,setTo]=useState(localDay(now));
  const [branch,setBranch]=useState('');
  const [tab,setTab]=useState('Summary');
  const [refresh,setRefresh]=useState(0);
  const [loaded,setLoaded]=useState<{key:string;rows:Row[]}>();
  const [error,setError]=useState('');
  const [showIssues,showProducts]=useState(false);
  const [sheet,setSheet]=useState(false);
  const [documents,setDocuments]=useState<Row[]>();
  const [detailError,setDetailError]=useState('');
  const [doc,setDoc]=useState<{kind:'sale'|'return';id:string}>();
  const [details,setDetails]=useState('');
  const [exportError,setExportError]=useState('');
  const key=JSON.stringify([from,to,refresh]);
  const balance=initial==='balance';
  useEffect(()=>{setDetails('');setSheet(initial==='expenses');setTab('Summary');},[initial]);
  useEffect(()=>{
    let live=true;
    setError(''); setDetails(''); setExportError('');
    if (!from||!to||from>to) return;
    window.smartVyapar.readReportWorkspace({report:'sales',view:'financial-summary',dateFrom:from,dateTo:to})
      .then(r=>{
        if(!live)return;
        if(!r.success||!r.data)throw Error(r.error||'Report unavailable');
        setLoaded({key,rows:r.data.rows.map(x=>x.values)});
      }).catch(e=>{if(live)setError(String(e));});
    return ()=>{live=false;};
  },[from,to,key]);
  useEffect(()=>{
    if (!details || balance) return;
    let live=true;
    setDocuments(undefined);setDetailError('');
    window.smartVyapar.readReportWorkspace({report:'sales',view:'financial-documents',dateFrom:from,dateTo:to})
      .then(r=>{
        if (!live) return;
        if(!r.success||!r.data)throw Error(r.error||'Document details unavailable');
        setDocuments(r.data.rows.map(row=>row.values).filter(row=>(!branch||row.bid===branch)&&
          (details==='Missing costs'?row.cost===null:details==='Sales returns'?row.kind==='return':details==='Gross sales'||details==='Discounts'?row.kind==='sale':true)));
      }).catch(e=>{if(live)setDetailError(String(e));});
    return ()=>{live=false;};
  },[details,branch,from,to,balance]);
  const rows=loaded?.key===key?loaded.rows:[];
  const branches=rows.filter(r=>r.branch!=null);
  const selected=branches.filter(r=>!branch||r.bid===branch);
  const activity=rows.filter(r=>r.month!=null&&(!branch||r.bid===branch));
  const scope=branch||branches.length===1?String(selected[0]?.branch||'Select trade name'):'All assigned trade names';
  const scopedRows=rows.filter(r=>!branch||r.bid===branch);
  const records=scopedRows.filter(r=>r.kind && r.revision===r.latest && !r.cancelled);
  function manual(id:string,name:string):Amount {
    const data=records.filter(r=>r.bid===id);
    if(!extras.includes(name)){
      const closing=data.find(r=>r.kind==='BALANCE'&&r.day===to&&r.category===name);
      return closing?Number(closing.amountPaise)/100:null;
    }
    const selectedKind=data.filter(r=>r.kind===(name==='Other income'?'INCOME':'EXPENSE'));
    if(!selectedKind.length)return null;
    return selectedKind.filter(r=>r.category===name || (name==='Other expenses'&&!expenseNames.includes(String(r.category))))
      .reduce((a,r)=>a+Number(r.amountPaise),0)/100;
  }
  function totals(records:Row[]){
    const field=(name:string)=>round(records.reduce((s,r)=>s+Number(r[name]??0),0));
    const sales=field('sales'),discount=field('discount'),returns=field('returns');
    const net=round(sales-returns),cost=sum(records.map(r=>typeof r.cost==='number'?r.cost:null));
    return {gross:round(sales+discount),returns,discount,net,cost,gp:cost===null?null:round(net-cost)};
  }
  const current=totals(activity);
  const inputTotal=(name:string)=>sum(selected.map(r=>manual(String(r.bid),name)));
  const pay:Line[]=expenseNames.map(name=>[name,inputTotal(name)]);
  const expenses=sum(pay.map(x=>x[1])),income=inputTotal('Other income');
  const profit=sum([current.gp,income,expenses===null?null:-expenses]);
  const auto=(name:string)=>sum(selected.map(r=>typeof r[name]==='number'?r[name] as number:null));
  const left:Line[]=[...liabilities.map((name):Line=>[name,inputTotal(name)]),['Supplier payable',auto('payable')],['Customer advances',auto('customerAdv')]];
  const right:Line[]=[['Inventory',auto('inventory')],['TDS receivable',auto('tdsReceivable')],['Customer receivables',auto('receivable')],['Supplier advances',auto('supplierAdv')],...assets.map((name):Line=>[name,inputTotal(name)])];
  const total=(a:Line[])=>sum(a.map(x=>x[1]));
  const equity=total(left.slice(0,2)),debt=total(left.slice(2)),funds=total(left),owned=total(right);
  type Issue={name:string;code:string;qty:number;cost:number|null;warehouse:string};
  const issues=balance?selected.flatMap(b=>(JSON.parse(String(b.issueDetails||'[]')) as Issue[]).map(i=>({...i,branch:b.branch}))):[];
  const missing=balance?selected.flatMap(b=>[...liabilities,...assets].filter(n=>manual(String(b.bid),n)===null)
    .map(n=>({label:b.branch+' · '+n,estimate:b[n+'Estimate']}))):[];
  const diff=owned===null||funds===null?null:round(owned-funds);
  const revenue:Line[]=[['Gross sales',current.gross],['Sales returns',-current.returns],['Discounts',-current.discount],['Net sales',current.net],['Cost of goods sold',current.cost===null?null:-current.cost]];
  const periods:string[]=[];
  if(from&&to&&from<=to) {
    let cursor=new Date(from.slice(0,7)+'-01T00:00:00Z');
    while(cursor.toISOString().slice(0,7)<=to.slice(0,7) && periods.length<1200){
      periods.push(cursor.toISOString().slice(0,7));cursor.setUTCMonth(cursor.getUTCMonth()+1);
    }
  }
  const months=periods.map(m=>({label:compact(m),...totals(activity.filter(r=>r.month===m))}));
  const byBranch=selected.map(r=>{
    const id=String(r.bid),t=totals(activity.filter(x=>x.bid===id));
    const exp=sum(expenseNames.map(name=>manual(id,name))),other=manual(id,'Other income');
    return {label:String(r.branch),...t,exp,other,pbt:sum([t.gp,other,exp===null?null:-exp])};
  });
  const branchRows=[['Trade name','Net sales','Est. GP','Expenses','Other income','Est. profit before tax'],...byBranch.map(r=>[r.label,r.net,r.gp,r.exp,r.other,r.pbt])];
  const monthlyRows=[['Month','Gross sales','Returns','Discounts','Net sales','Cost','Est. GP'],...months.map(m=>[m.label,m.gross,m.returns,m.discount,m.net,m.cost,m.gp])];
  function table(matrix:(string|Amount)[][]){
    return <div className="fin-table"><table><thead><tr>{matrix[0].map(k=><th key={String(k)}>{k}</th>)}</tr></thead><tbody>
      {matrix.slice(1).map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{typeof v==='string'?v:money(v)}</td>)}</tr>)}
    </tbody></table>{matrix.length===1&&<p>No posted sales in this period.</p>}</div>;
  }
  const exportable=can('reports.export')&&!!selected.length&&!error;
  async function excel(){
    try{
      const x=await import('xlsx');
      const wb=x.utils.book_new();
      const add=(title:string,data:(string|Amount)[][])=>{
        const ws=x.utils.aoa_to_sheet([[company,scope],[balance?'As of':'Period',balance?to:from+' to '+to],['Management report • amounts in INR • blanks are unavailable'],...data]);
        ws['!cols']=Array.from({length:7},()=>({wch:28}));x.utils.book_append_sheet(wb,ws,title);
      };
      if(balance)add('Balance Sheet',[...left,['Liabilities and equity',funds],...right,['Assets',owned],['Difference',diff]]);
      else {
        add('Profit and Loss',[...revenue,['Estimated GP',current.gp],...pay,['Total expenses',expenses],['Other income',income],['Estimated profit before tax',profit]]);
        add('Entries',[['Trade name','Date','Type','Category','Mode','Description','Amount','Entered by'],...records.filter(r=>r.kind==='EXPENSE'||r.kind==='INCOME').map(r=>[branches.find(b=>b.bid===r.bid)?.branch as string,String(r.day),String(r.kind),String(r.category),String(r.mode),String(r.description),Number(r.amountPaise)/100,String(r.actor)])]);
        add('Monthly',monthlyRows);add('Trade names',branchRows);
      }
      x.writeFile(wb,'SmartVyapar-'+initial+'-'+to+'.xlsx');
    }catch{setExportError('Could not save Excel workbook.');}
  }
  function inspect(name:string){
    if(name==='TDS receivable'){const el=document.getElementById('tds-register');el?.setAttribute('open','');el?.scrollIntoView({block:'nearest'});return;}
    if([...extras,...assets,...liabilities].includes(name)){setSheet(true);setDetails('');requestAnimationFrame(()=>document.querySelector('.fin-inputs')?.scrollIntoView({block:'nearest'}));}
    else {setDocuments(undefined);setDetails(old=>old===name?'':name);requestAnimationFrame(()=>document.querySelector('.fin-detail')?.scrollIntoView({block:'nearest'}));}
  }
  const colors=['#1866ce','#087b51','#c26509','#087b51'];
  const cards:[string,Amount|string][] = initial==='expenses'?
    [['Expenses',expenses],['Other Income',income],['Net Expenses',expenses===null||income===null?null:round(expenses-income)]]:balance?
    [['Total Assets',owned],['Total Liabilities',debt],['Equity',equity],[diff===null?'Check pending':diff===0?'Balanced':'Difference',diff]]:
    initial==='profit'?[['Net Sales',current.net],['Est. Gross Margin',ratio(current.gp,current.net)],['Est. Pre-tax Margin',ratio(profit,current.net)]]:
    [['Net Sales',current.net],['Est. Gross Profit',current.gp],['Expenses',expenses],['Est. Profit Before Tax',profit]];
  return <div className="fin">
    <div className="fin-head"><h2>{titles[initial]}</h2><span className="fin-badge">Management report</span>
      <div className="fin-controls">
        <select aria-label="Trade name" value={branch} onChange={e=>{setBranch(e.target.value);setDetails('');}}>
          <option value="">{branches.length===1?String(branches[0].branch):'All assigned trade names'}</option>{branches.length>1&&branches.map(r=><option key={String(r.bid)} value={String(r.bid)}>{r.branch}</option>)}
        </select>
        {!balance&&<label>From <input type="date" value={from} onChange={e=>setFrom(e.target.value)} /></label>}
        <label>{balance?'As of':'To'} <input type="date" value={to} onChange={e=>{setTo(e.target.value);if(balance&&(!from||from>e.target.value))setFrom(e.target.value);}} /></label>
        <button title="Refresh" onClick={()=>setRefresh(r=>r+1)}><RefreshCw size={15}/></button>
        {exportable&&<><button onClick={()=>void excel()}><Download size={15}/> Excel</button><button onClick={()=>window.print()}><Printer size={15}/> Print / PDF</button></>}
      </div>
    </div>
    {!from||!to||from>to?<p>Choose a valid date range.</p>:error?<p role="alert">{error}</p>:loaded?.key!==key?<p>Loading financial records…</p>:!selected.length?<p>No authorised branch available.</p>:<>
      <div className="fin-head"><span>{company} · {scope} · {balance?'As of '+to:from+' to '+to} · All warehouses</span>
        <button className="fin-action" onClick={()=>setSheet(!sheet)}>{sheet?'Hide register':balance?'Manage balances':'Expenses & other income'}</button>
      </div>
      {exportError&&<p role="alert">{exportError}</p>}
      {balance&&scopedRows.some(r=>r.taxInvoice)&&<details id="tds-register" style={{padding:12,background:'white'}}>
        <summary>Retailer TDS register · through {to}</summary>
        <div style={{maxHeight:290,overflow:'auto'}}><table style={{width:'100%',textAlign:'left'}}>
          <thead><tr>{['Date','Invoice','Retailer','Base','Rate','TDS','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{scopedRows.filter(r=>r.taxInvoice).map((r,i)=><tr key={i}><td>{r.taxDay}</td><td>{r.taxInvoice}</td><td>{r.taxRetailer}</td>
          <td>{money(Number(r.basePaise)/100)}</td><td>{r.taxRate}%</td><td>{money(Number(r.taxPaise)/100)}</td><td>{r.reversedDay?'Reversed':'Receivable'}</td></tr>)}</tbody>
        </table></div></details>}
      {initial==='profit'&&selected.length===1&&<Performance start={from} end={to} reload={()=>setRefresh(n=>n+1)} key={String(selected[0].bid)} bid={String(selected[0].bid)} rows={scopedRows.filter(r=>r.rep!=null)}/>}
      {sheet&&<FinanceRegister key={JSON.stringify([branch,key,balance])} rows={scopedRows} branchId={String(selected[0].bid)}
        from={from} to={to} balance={balance} editable={selected.length===1&&selected[0].editable===1}
        refresh={()=>setRefresh(v=>v+1)} />}
      {balance && diff!==0 && <>
        <div className="fin-cards">
          <div className="fin-card"><span>Closing balances</span><strong>{missing.length ? missing.length+' missing':'Complete'}</strong>
            <button onClick={()=>setSheet(true)}>Review balances</button></div>
          <div className="fin-card"><span>Inventory valuation</span><strong>{issues.length ? issues.length+' affected balances':'Ready'}</strong>
            {!!issues.length&&<button onClick={()=>showProducts(true)}>View products</button>}</div>
          <div className="fin-card"><span>Negative stock</span><strong>{issues.filter(i=>i.qty<0).length}</strong></div>
          <div className="fin-card"><span>Missing cost</span><strong>{issues.filter(i=>i.cost===null).length}</strong></div>
        </div>
        {!!missing.length&&<details className="fin-warning" open={sheet}><summary>Missing closing amounts · {to}</summary>
          <ul>{missing.map(m=><li key={m.label}>{m.label}{typeof m.estimate==='number'?' · Estimate '+money(m.estimate)+' (opening + recorded movements, verify before entry)':''}</li>)}</ul>
          Choose + Closing balance for this date. Confirm zero only where applicable.</details>}
        {diff!==null&&<div className="fin-warning">Assets less liabilities and equity · {money(diff)}</div>}
        {showIssues&&<Modal open title={'Inventory review · '+to} maxWidth={1040} onClose={()=>showProducts(false)}>
          <p>Check future openings in Inventory → Stock Transactions. One balance can have both issues.</p>
          <div style={{maxHeight:'55vh',overflow:'auto'}}><table style={{width:'100%',textAlign:'left',fontSize:13}}>
            <thead><tr>{['Trade name','Warehouse','Code','Product','Qty','Unit cost','Reason'].map(t=><th key={t}>{t}</th>)}</tr></thead>
            <tbody>{issues.map((i,k)=><tr key={k}><td>{i.branch}</td><td>{i.warehouse}</td><td>{i.code}</td><td>{i.name}</td>
              <td>{i.qty}</td><td>{money(i.cost)}</td><td style={{color:'#a34705',padding:8}}>{[i.qty<0&&'Negative stock',i.cost===null&&'Missing cost'].filter(Boolean).join(' · ')}</td></tr>)}</tbody>
          </table></div></Modal>}
      </>}
      {!balance && initial!=='expenses' && (current.gp===null||profit===null) && <div className="fin-warning">
        {current.gp===null&&<button onClick={()=>inspect('Missing costs')}>Review missing sale costs</button>}
        {(income===null||expenses===null)&&<button onClick={()=>setSheet(true)}>Record or confirm missing expenses / income</button>}
        <span>Missing figures show —. Confirm zero only if no activity occurred.</span></div>}
      {initial==='profit'&&<div className="fin-tabs">{['Summary','Detailed','Monthly','By Trade Name'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>}
      <div className="fin-cards">{cards.map(([name,v],i)=><Card key={name} title={name} value={v} color={initial==='expenses'?(i===0?'#b55d04':i===1?'#087b51':'#1866ce'):balance&&i===3&&diff!==0?'#a75a00':colors[i]}/>)}</div>
      {initial==='expenses'?<Ledger heading="Operating expenses" lines={pay} total="Total Expenses" amount={expenses} warm onLine={inspect}/>:initial==='overview'?<>
        <div className="fin-split">
          <section className="fin-box"><h3>Monthly Sales &amp; Profit</h3>
            {months.length?<ResponsiveContainer width="100%" height={220}><BarChart data={months}>
              <CartesianGrid vertical={false} stroke="#e7eef7"/><XAxis dataKey="label" fontSize={11}/>
              <YAxis width={74} fontSize={11} tickFormatter={n=>new Intl.NumberFormat('en-IN',{notation:'compact'}).format(n)}/>
              <Tooltip formatter={v=>money(Number(v))}/><Bar maxBarSize={48} dataKey="net" name="Net Sales" fill={hues[0]}/><Bar maxBarSize={48} dataKey="gp" name="Est. GP" fill={hues[2]}/>
            </BarChart></ResponsiveContainer>:<p>No posted sales in this period.</p>}
            <p><i style={{background:hues[0]}}/> Net sales　<i style={{background:hues[2]}}/> Est. gross profit</p>
          </section>
          <section className="fin-box"><h3>Expense Breakdown</h3><div className="fin-ring">
            {expenses!==null&&expenses>0&&pay.every(x=>(x[1]??0)>=0)?<ResponsiveContainer width="50%" height={218}><PieChart>
              <Pie data={pay.map(([name,value])=>({name,value}))} dataKey="value" innerRadius="55%" outerRadius="90%">
                {pay.map(([name],i)=><Cell key={name} fill={hues[i]}/>)}
              </Pie><Tooltip formatter={v=>money(Number(v))}/>
            </PieChart></ResponsiveContainer>:<p>{expenses===null?'Enter expenses to see the breakdown.':'No positive expense breakdown.'}</p>}
            <div>{pay.map(([name,n],i)=><p key={name}><i style={{background:hues[i]}}/>{name}　<b>{expenses&&expenses>0?ratio(n,expenses):money(n)}</b></p>)}</div>
          </div></section>
        </div><section className="fin-box"><h3>Trade Name Performance</h3>{table(branchRows)}</section>
      </>:balance?<div className="fin-split">
        <Ledger heading="Liabilities & Equity" lines={left} total="Total Liabilities & Equity" amount={funds} onLine={inspect}/>
        <Ledger heading="Assets" lines={right} total="Total Assets" amount={owned} onLine={inspect}/>
      </div>:<>
        {tab==='Monthly'?table(monthlyRows):tab==='By Trade Name'?table(branchRows):<>
          <div className="fin-split">
            <Ledger heading="Revenue and cost" lines={revenue} total="Est. Gross Profit" amount={current.gp} onLine={inspect}/>
            <Ledger heading="Operating expenses" lines={pay} total="Total Expenses" amount={expenses} warm onLine={inspect}/>
          </div>
          {tab==='Detailed'&&<section className="fin-box"><h3>Monthly breakdown</h3>{table(monthlyRows)}<h3>Trade names</h3>{table(branchRows)}</section>}
        </>}
        <div className={'fin-formula'+(profit!==null&&profit<0?' negative':'')}>
          <span>Est. Gross Profit<strong>{money(current.gp)}</strong></span>+
          <span>Other Income<strong>{money(income)}</strong></span>−
          <span>Expenses<strong>{money(expenses)}</strong></span>=
          <span>Est. Profit Before Tax<strong>{money(profit)}</strong></span>
        </div>
      </>}
      {details&&<section className="fin-box fin-detail"><h3>{details} · supporting figures</h3>{balance?
        table([['Trade name','Inventory','Receivables','Payables','Customer advances','Supplier advances'],...selected.map(r=>[String(r.branch),...['inventory','receivable','payable','customerAdv','supplierAdv'].map(k=>typeof r[k]==='number'?r[k] as number:null)])]):detailError?<p role="alert">{detailError}</p>:!documents?<p>Loading…</p>:
        <div className="fin-table"><table><thead><tr>{['Document','Date','Trade name','Sales','Returns','Discount','Est. cost'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{documents.map(r=><tr key={String(r.kind)+r.docId}>
          <td><button onClick={()=>setDoc({kind:r.kind==='sale'?'sale':'return',id:String(r.docId)})}>{r.document}</button></td>
          <td>{String(r.day).slice(0,10)}</td><td>{branches.find(b=>b.bid===r.bid)?.branch}</td>
          {['sales','returns','discount','cost'].map(k=><td key={k}>{money(typeof r[k]==='number'?r[k] as number:null)}</td>)}
        </tr>)}</tbody></table>{!documents.length&&<p>No matching documents.</p>}</div>}</section>}
      {doc&&<DocumentDialog reference={doc} onClose={()=>setDoc(undefined)}/>}
      <small>{balance?'Ledger balances use posting dates. Stock uses weighted inbound cost. Negative or uncosted stock requires review. Equal totals only check arithmetic.':'Posted item values exclude GST. Returns reduce sales. Estimated cost uses recorded sale costs. Monthly figures include months without sales. Custom categories roll up under Other expenses. Separate adjustments and freight need review.'} A dash means incomplete data. Saved entries follow branch and transaction date. Management figures do not post to the general ledger.</small>
    </>}
  </div>;
}

function Performance({bid,rows,start,end,reload}:{bid:string;rows:Row[];start:string;end:string;reload:()=>void}){
  const [message,notify]=useState('');
  const [busy,wait]=useState(false);
  async function approve(repId:string,name:string,paise:number){
    if(!window.confirm('Post '+money(paise/100)+' commission expense for '+name+' from '+start+' to '+end+'? Check manual expenses first. No bank payment will be made.'))return;
    wait(true);
    try{
      const result=await window.smartVyapar.distributorRules?.({kind:'commission',branch:bid,version:state.data?.version,approve:{repId,start,end,paise}});
      if(!result?.success)throw Error(result?.error||'Approval failed.');
      reload();
    }catch(e){notify(String(e))}finally{wait(false)}
  }
  const state=useRules('commission');
  const rules=state.data?.branch===bid?state.data.rules:[];
  return <details style={{background:'white',padding:12,borderRadius:8}}>
    <summary style={{cursor:'pointer',fontWeight:600}}>Salesperson · Targets, commission & gross profit</summary>
    <Rules state={state} options={rows.filter(r=>r.repId).map(r=>({id:'user:'+r.repId,label:String(r.rep)}))}/>
    <p>Posted sales less returns, excluding GST. Grouped by order owner ID. Recreate legacy name-based slabs before approval. Unassigned orders are excluded from commission.</p>
    {message&&<p role="alert">{message}</p>}
    <div style={{overflow:'auto'}}><table style={{width:'100%',textAlign:'right'}}>
      <thead><tr>{['Salesperson','Net sales','Target','Achievement','Rate','Est. commission','Est. GP','GP %','Approval'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(r=>{
        const net=Number(r.netSales),name=String(r.rep),gp=typeof r.grossProfit==='number'?r.grossProfit:null;
        const id='user:'+r.repId;
        const target=rules.find(s=>s.target===id)?.extra;
        const rate=tier(rules,id,net)?.rate??(target!==undefined?0:null);
        return <tr key={id}><td>{name}</td><td>{money(net)}</td><td>{money(target??null)}</td>
          <td>{target?(100*net/target).toFixed(1)+'%':'—'}</td><td>{rate===null?'—':rate+'%'}</td>
          <td>{money(rate===null?null:round(Math.max(0,net)*rate/100))}</td><td>{money(gp)}</td>
          <td>{gp!==null&&net>0?(100*gp/net).toFixed(2)+'%':'—'}</td>
          <td>{r.approvedPaise?'Approved · overlapping period':state.data?.editable&&r.repId&&rate!==null&&net*rate>0?<button type="button" disabled={busy} onClick={()=>void approve(String(r.repId),name,Math.round(net*rate))}>Approve expense</button>:'—'}</td></tr>
      })}</tbody>
    </table></div>
  </details>
}

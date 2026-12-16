import {useEffect,useMemo,useState} from 'react';
import {ArrowDownLeft,ArrowUpRight,ChevronRight,Download,RefreshCw,Users,Wallet,FileText} from 'lucide-react';
import type {AccountParty,AccountsResult} from '../../../shared/models/accounts';
import {saveCsv} from '../import/saveCsv';
import {Button,Input,Select,FormField,LoadingState,ErrorState,EmptyState,SummaryCard,SummaryGrid,Pagination,RecordHeader,BackToListButton} from '../ui';
import {useEscapeLayer} from '../../utils/escapeNavigation';
const format=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const allParties:AccountParty[]=['customer','supplier'];
const label=(s:string)=>s.toLowerCase().replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
const date=(s:string)=>{const d=new Date(s);return Number.isFinite(d.getTime())?d.toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}):s;};
const PAGE_SIZE=15;
export default function AccountsModule({initialParty='customer',parties=allParties,canExport=true,mode='outstanding'}:{initialParty?:AccountParty;parties?:AccountParty[];canExport?:boolean;mode?:'ledger'|'outstanding'}){
 const firstParty=parties.includes(initialParty)?initialParty:parties[0];
 const [party,setParty]=useState<AccountParty>(firstParty??'customer');
 const [search,setSearch]=useState(''),[selected,setSelected]=useState(''),[page,setPage]=useState(1),[listPage,setListPage]=useState(1);
 const [filter,setFilter]=useState('ALL'),[sort,setSort]=useState('NAME'),[revision,refresh]=useState(0);
 const [data,setData]=useState<AccountsResult>(),[error,setError]=useState('');
 const back=()=>{setSelected('');setPage(1);setData(undefined);};
 useEscapeLayer('detail',!!selected,back);
 useEffect(()=>{if(firstParty)setParty(firstParty);setSelected('');setPage(1);setListPage(1);},[firstParty,mode]);
 useEffect(()=>{let active=true;setData(undefined);setError('');void window.smartVyapar.accounts({party,search:selected?'':search,partyId:selected||undefined,page:selected?page:1}).then(r=>{if(!active)return;if(r.success&&r.data)setData(r.data);else setError(r.error||'Could not load accounts.');}).catch(()=>{if(active)setError('Could not load accounts.');});return()=>{active=false;};},[party,search,selected,page,revision]);
 const balances=data?.balances??[];
 const rows=useMemo(()=>balances.filter(r=>filter==='ALL'||(filter==='DUE'&&r.balance>0)||(filter==='ADVANCE'&&r.balance<0)||(filter==='ZERO'&&r.balance===0)).sort((a,b)=>sort==='HIGH'?b.balance-a.balance:sort==='LOW'?a.balance-b.balance:a.name.localeCompare(b.name)),[balances,filter,sort]);
 const account=balances.find(r=>r.id===selected);
 const due=balances.reduce((s,r)=>s+Math.max(0,r.balance),0),adv=balances.reduce((s,r)=>s+Math.max(0,-r.balance),0);
 const dueLabel=party==='customer'?'Receivable':'Payable';
 const status=(n:number)=>n>0?dueLabel:n<0?'Advance':'Settled';
 const badge=(n:number)=><span className={'sv-account-status '+(n>0?'is-due':n<0?'is-advance':'is-settled')}>{status(n)}</span>;
 const totalPages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE)),safePage=Math.min(listPage,totalPages);
 if(error)return <section className="sv-dash">{selected&&<BackToListButton label="Back to accounts" onClick={back}/>}<ErrorState message={error} onRetry={()=>refresh(v=>v+1)}/></section>;
 if(!data)return <LoadingState message="Loading authorized accounts…"/>;
 if(selected&&!account)return <section className="sv-dash"><BackToListButton label="Back to accounts" onClick={back}/><EmptyState title="Account unavailable"/></section>;
 if(selected&&account)return <section className="sv-dash sv-account-workspace">
 <div className="sv-record-navigation"><div><span className="sv-page-desc">Accounts / {label(party)} {mode} / Account details</span><h1 className="sv-page-title">{label(party)} Account 360</h1></div><BackToListButton label="Back to accounts" onClick={back}/></div>
 <RecordHeader avatar={account.name.trim().split(/\s+/).slice(0,2).map(w=>w[0]?.toUpperCase()).join('')||'A'} title={account.name} subtitle={label(party)+' account · authorized branch scope'} status={status(account.balance)} statusTone={account.balance>0?'warning':account.balance<0?'success':'neutral'} actions={<Button onClick={()=>refresh(v=>v+1)}><RefreshCw size={15}/> Refresh</Button>}/>
 <SummaryGrid><SummaryCard label={'Current '+dueLabel.toLowerCase()} value={format.format(Math.max(0,account.balance))} icon={<ArrowUpRight size={18}/>}/><SummaryCard label="Advance balance" value={format.format(Math.max(0,-account.balance))} icon={<ArrowDownLeft size={18}/>}/><SummaryCard label="Ledger transactions" value={data.totalEntries} icon={<FileText size={18}/>}/></SummaryGrid>
 <div className="sv-dash-panel"><div className="sv-dash-panel-head"><div><h2 className="sv-dash-panel-title">Transaction Ledger</h2><p className="sv-page-desc">{party==='customer'?'Debits increase receivables.':'Credits increase payables.'} All dates · newest first.</p></div>{canExport&&<Button onClick={()=>saveCsv(party+'-ledger-page-'+page+'.csv',[['Date','Transaction','Reference','Debit','Credit','Balance','Remarks'],...data.entries.map(r=>[r.occurredAt,label(r.entryType),r.referenceNumber||r.referenceType,r.debitAmount,r.creditAmount,r.runningBalance,r.notes??''])])}><Download size={15}/> Export current page</Button>}</div>
 <div className="sv-table-wrap"><table className="sv-table"><thead><tr>{['Date','Transaction','Reference','Debit','Credit','Balance','Remarks'].map((v,i)=><th key={v} className={i>=3&&i<=5?'sv-num':undefined}>{v}</th>)}</tr></thead><tbody>{data.entries.map(r=><tr key={r.id}><td>{date(r.occurredAt)}</td><td>{label(r.entryType)}</td><td>{r.referenceNumber||label(r.referenceType)}</td><td className="sv-num">{format.format(r.debitAmount)}</td><td className="sv-num">{format.format(r.creditAmount)}</td><td className="sv-num"><strong>{format.format(r.runningBalance)}</strong></td><td>{r.notes||'—'}</td></tr>)}{!data.entries.length&&<tr><td colSpan={7}><EmptyState title="No transactions for this account"/></td></tr>}</tbody></table></div>
 <Pagination page={page} totalPages={Math.max(1,Math.ceil(data.totalEntries/25))} totalItems={data.totalEntries} onPageChange={setPage}/>
 </div></section>;
 return <section className="sv-dash sv-account-workspace">
 <div className="sv-dash-head"><div><h1 className="sv-page-title">{label(party)} {mode==='ledger'?'Ledger':'Outstanding'}</h1><p className="sv-page-desc">Authorized account balances · selected branch scope · all dates</p></div><Button onClick={()=>refresh(v=>v+1)}><RefreshCw size={15}/> Refresh</Button></div>
 {parties.length>1&&<div className="sv-quick-actions">{parties.map(p=><Button key={p} variant={p===party?'primary':'secondary'} onClick={()=>{setParty(p);setSelected('');setSearch('');setListPage(1);setPage(1);}}>{label(p)} Accounts</Button>)}</div>}
 <SummaryGrid><SummaryCard label={label(party)+' accounts'} value={balances.length} icon={<Users size={18}/>}/><SummaryCard label={dueLabel+' in search results'} value={format.format(due)} icon={<Wallet size={18}/>}/><SummaryCard label="Advances in search results" value={format.format(adv)} icon={<ArrowDownLeft size={18}/>}/><SummaryCard label="Accounts with outstanding" value={balances.filter(r=>r.balance>0).length} icon={<FileText size={18}/>}/></SummaryGrid>
 <div className="sv-dash-panel"><div className="sv-dash-panel-head"><h2 className="sv-dash-panel-title">{mode==='ledger'?'Select account to view ledger':'Account balances'}</h2>{canExport&&<Button onClick={()=>saveCsv(party+'-outstanding.csv',[['Account','Balance','Status'],...rows.map(r=>[r.name,r.balance,status(r.balance)])])}><Download size={15}/> Export CSV</Button>}</div>
 <div className="sv-report-filters"><FormField label="Search account"><Input placeholder="Search account name…" value={search} onChange={e=>{setSearch(e.target.value);setListPage(1);}}/></FormField><FormField label="Balance status"><Select value={filter} onChange={e=>{setFilter(e.target.value);setListPage(1);}}><option value="ALL">All accounts</option><option value="DUE">{dueLabel}</option><option value="ADVANCE">Advance</option><option value="ZERO">Settled</option></Select></FormField><FormField label="Sort by"><Select value={sort} onChange={e=>{setSort(e.target.value);setListPage(1);}}><option value="NAME">Account name</option><option value="HIGH">Highest balance</option><option value="LOW">Lowest balance</option></Select></FormField></div>
 <div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Account</th><th className="sv-num">Outstanding / (Credit)</th><th>Status</th><th>Action</th></tr></thead><tbody>{rows.slice((safePage-1)*PAGE_SIZE,safePage*PAGE_SIZE).map(r=><tr key={r.id}><td><button className="sv-account-link" onClick={()=>{setSelected(r.id);setPage(1);}}>{r.name}</button></td><td className="sv-num"><strong>{format.format(r.balance)}</strong></td><td>{badge(r.balance)}</td><td><Button size="sm" variant="ghost" onClick={()=>{setSelected(r.id);setPage(1);}}>View ledger <ChevronRight size={14}/></Button></td></tr>)}{!rows.length&&<tr><td colSpan={4}><EmptyState title="No matching accounts"/></td></tr>}</tbody></table></div>
 <Pagination page={safePage} totalPages={totalPages} totalItems={rows.length} onPageChange={setListPage}/></div></section>;
}

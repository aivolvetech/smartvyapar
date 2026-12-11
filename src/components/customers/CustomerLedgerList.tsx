import {useEffect,useState} from 'react';
import type {CustomerLedgerPage} from '../../../shared/models/customer';
import {Button,DataTable,EmptyState,ErrorState,PageSection,Pagination,formatDateDisplay,formatINR} from '../ui';
export default function CustomerLedgerList({customerId}:{customerId:string}){
 const [page,setPage]=useState(1),[data,setData]=useState<CustomerLedgerPage>(),[error,setError]=useState(''),[busy,setBusy]=useState(true),[refresh,setRefresh]=useState(0);
 useEffect(()=>{let alive=true;setBusy(true);setError('');setData(undefined);window.smartVyapar.getCustomerLedger(customerId,{page,pageSize:25}).then(r=>{if(!alive)return;if(!r.success||!r.data)throw new Error(r.error||'Could not load ledger.');setData(r.data);}).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Could not load ledger.');}).finally(()=>{if(alive)setBusy(false);});return()=>{alive=false;};},[customerId,page,refresh]);
 return <PageSection title="Receivable / Activity Statement" description="Branch-level ledger; balances calculated from all authorized entries." actions={<Button disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Refresh</Button>}>
 {error&&<ErrorState message={error}/>}
 {busy?<p role="status">Loading statement…</p>:data&&<>
 <DataTable rows={data.items} rowKey={r=>r.id} empty={<EmptyState title="No ledger activity"/>} columns={[
 {key:'date',header:'Date',render:r=>formatDateDisplay(r.occurredAt)},
 {key:'type',header:'Type',render:r=>r.entryType.replaceAll('_',' ')},
 {key:'ref',header:'Reference',render:r=>r.referenceNumber||'—'},
 {key:'debit',header:'Debit',align:'right',render:r=>formatINR(r.debitAmount)},
 {key:'credit',header:'Credit',align:'right',render:r=>formatINR(r.creditAmount)},
 {key:'balance',header:'Running Balance',align:'right',render:r=>r.runningBalance==null?'Unavailable':formatINR(Math.abs(r.runningBalance))+(r.runningBalance<0?' (Advance)':'')},
 {key:'notes',header:'Notes',render:r=>r.notes||'—'}]}/>
 <Pagination page={page} totalPages={data.totalPages} totalItems={data.totalItems} onPageChange={setPage}/>
 </>}
 </PageSection>;
}

import {useEffect,useState} from 'react';
import type {CustomerRelatedKind,CustomerRelatedResult,CustomerRelatedRow} from '../../../shared/models/customer';
import {Button,DataTable,EmptyState,ErrorState,PageSection,Pagination,RecordDetailsCard,StatusBadge,formatDateDisplay,formatINR,Modal} from '../ui';
const labels={orders:'Sales Orders',invoices:'Sales Invoices',returns:'Sales Returns',credit:'Credit Notes',debit:'Debit Notes',payments:'Payments'} as const;
export default function CustomerRelatedList({customerId,kind}:{customerId:string;kind:CustomerRelatedKind}){
 const [page,setPage]=useState(1),[data,setData]=useState<CustomerRelatedResult>(),[error,setError]=useState(''),[busy,setBusy]=useState(true),[record,setRecord]=useState<CustomerRelatedRow>();
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{let alive=true;setBusy(true);setError('');setData(undefined);window.smartVyapar.getCustomerRelated(customerId,kind,page).then(r=>{if(!alive)return;if(!r.success||!r.data)throw new Error(r.error||'Could not load records.');setData(r.data);}).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Could not load records.');}).finally(()=>{if(alive)setBusy(false);});return()=>{alive=false;};},[customerId,kind,page,refresh]);
 return <PageSection title={labels[kind]} description={['credit','debit','payments'].includes(kind)?'Branch-level financial history':'Authorized branch and stock-location history'} actions={<Button disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Refresh</Button>}>
 {error&&<ErrorState message={error}/>}
 {busy?<p role="status">Loading records…</p>:data&&<>
 <DataTable rows={data.items} rowKey={r=>r.id} empty={<EmptyState title="No related records found"/>} columns={[
 {key:'ref',header:'Reference',render:r=><Button variant="ghost" size="sm" onClick={()=>setRecord(r)}>{r.reference||'View record'}</Button>},
 {key:'date',header:'Date',render:r=>formatDateDisplay(r.date)},
 {key:'branch',header:'Branch',render:r=>r.branchName||'—'},
 {key:'location',header:'Location',render:r=>r.locationName||'—'},
 {key:'status',header:'Status',render:r=><StatusBadge status={r.status}/>},
 {key:'amount',header:'Amount',align:'right',render:r=>formatINR(r.amount)}]}/>
 <Pagination page={page} totalPages={data.totalPages} totalItems={data.totalItems} onPageChange={setPage}/>
 </>}
 {record&&<Modal open title={record.reference||labels[kind]} onClose={()=>setRecord(undefined)}><RecordDetailsCard title="Saved transaction summary" items={[{label:'Date',value:formatDateDisplay(record.date)},{label:'Status',value:record.status},{label:'Branch',value:record.branchName},{label:'Location',value:record.locationName},{label:'Amount',value:formatINR(record.amount)},{label:'Notes',value:record.description}]}/></Modal>}
 </PageSection>;
}

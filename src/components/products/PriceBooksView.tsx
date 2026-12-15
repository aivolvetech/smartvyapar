import { useEffect, useState } from 'react';
import { Plus, Upload, Download } from 'lucide-react';
import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import type { NewPriceBookInput, PriceBookImportResult, PriceBookItemInput } from '../../../shared/models/price-book';
import type { PriceBook, PriceBookPricePage } from '../../../shared/models/price-book';
import { Button, Modal, Textarea, Toast, EmptyState, ErrorState, FormField, Input, LoadingState, Pagination, Select, StatusBadge } from '../ui';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export default function PriceBooksView() {
  const can=useWorkspaceAccess();
  const [modal,setModal]=useState<'new'|'import'|'item'|null>(null);
  const [draft,setDraft]=useState<NewPriceBookInput>({name:'',code:''});
  const [item,setItem]=useState<PriceBookItemInput>({bookId:'',productCode:'',sellingPrice:0,mrp:0,effectiveFrom:''});
  const [csv,setCsv]=useState('');
  const [preview,setPreview]=useState<PriceBookImportResult>();
  const [busy,setBusy]=useState(false);
  const [actionError,setActionError]=useState('');
  const [notice,setNotice]=useState('');
  const [books, setBooks] = useState<PriceBook[]>();
  const [id, setId] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [prices, setPrices] = useState<PriceBookPricePage>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const book = books?.find((item) => item.id === id);

  useEffect(() => {
    let active = true;
    setError('');
    window.smartVyapar.listPriceBooks().then((response) => {
      if (!active) return;
      if (!response.success || !response.data) throw new Error(response.error || 'Could not load price books.');
      const available = response.data;
      setBooks(available);
      setId((current) => current || available[0]?.id || '');
    }).catch((err: Error) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setPrices(undefined);
    setError('');
    const timer = window.setTimeout(() => {
      window.smartVyapar.listPriceBookPrices(id, search, page).then((response) => {
        if (!active) return;
        if (!response.success || !response.data) throw new Error(response.error || 'Could not load prices.');
        setPrices(response.data);
      }).catch((err: Error) => { if (active) setError(err.message); });
    }, 150);
    return () => { active = false; window.clearTimeout(timer); };
  }, [id, search, page, retry]);

  const open=(kind:'new'|'import')=>{setActionError('');setDraft({name:'',code:''});setCsv('');setPreview(undefined);setModal(kind);};
  const save=async()=>{setBusy(true);setActionError('');try{const r=await window.smartVyapar.createPriceBook(draft);if(!r.success||!r.data)throw new Error(r.error);setId(r.data.id);setPage(1);setRetry(n=>n+1);setModal(null);setNotice('Price book created.');}catch(e){setActionError(e instanceof Error?e.message:'Save failed.');}finally{setBusy(false);}};
  const runImport=async(commit:boolean)=>{setBusy(true);setActionError('');try{const r=await window.smartVyapar.importPriceBook({id,csv,commit});if(!r.success||!r.data)throw new Error(r.error);setPreview(r.data);if(commit&&r.data.imported){setModal(null);setRetry(n=>n+1);setNotice(r.data.imported+' items imported.');}}catch(e){setActionError(e instanceof Error?e.message:'Import failed.');}finally{setBusy(false);}};
  const openItem=(row?:PriceBookPricePage['items'][number])=>{setActionError('');setItem({bookId:id,productCode:row?.productCode||'',sellingPrice:row?.sellingPrice??0,mrp:row?.mrp??0,wholesalePrice:row?.wholesalePrice??undefined,effectiveFrom:'',effectiveTo:row?.effectiveTo??undefined,replaceId:row?.id});setModal('item');};
  const saveItem=async()=>{setBusy(true);setActionError('');try{const r=await window.smartVyapar.savePriceBookItem(item);if(!r.success)throw new Error(r.error);setModal(null);setRetry(n=>n+1);setNotice('Price saved.');}catch(e){setActionError(e instanceof Error?e.message:'Save failed.');}finally{setBusy(false);}};
  const exportBook=async()=>{setBusy(true);try{const r=await window.smartVyapar.exportPriceBook(id);if(!r.success||typeof r.data!=='string')throw new Error(r.error);const a=document.createElement('a');const url=URL.createObjectURL(new Blob(['\uFEFF',r.data],{type:'text/csv'}));a.href=url;a.download='PriceBook-'+book?.code+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setNotice(e instanceof Error?e.message:'Export failed.');}finally{setBusy(false);}};
  const template=()=>{const a=document.createElement('a');const url=URL.createObjectURL(new Blob(['Price Book Code,Product Code,UOM,Selling Price,Wholesale Price,MRP,Effective From,Effective To\r\n'],{type:'text/csv'}));a.href=url;a.download='PriceBook-Import.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  if (error) return <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />;
  if (!books) return <LoadingState message="Loading price books…" />;


  return <section className="sv-master-workspace">
    <div className="sv-master-toolbar-actions" style={{justifyContent:'flex-end'}}>
      {can('priceBooks.create')&&<Button variant="primary" onClick={()=>open('new')}><Plus size={16}/> New Price Book</Button>}
      {can('priceBooks.editDraft')&&<Button disabled={!book?.isActive||book.isDefault||busy} onClick={()=>openItem()}><Plus size={16}/> Add Product</Button>}
      {can('priceBooks.export')&&<Button disabled={!book||busy} onClick={()=>void exportBook()}><Download size={16}/> Export</Button>}
      {can('priceBooks.import')&&<Button disabled={busy} onClick={()=>open('import')}><Upload size={16}/> Import Items</Button>}
      {can('priceBooks.import')&&<Button onClick={template}><Download size={16}/> Template</Button>}
    </div>
    <div className="sv-master-toolbar">
      <FormField label="Price book" htmlFor="active-price-book">
        <Select id="active-price-book" value={id} onChange={(event) => {
          setPrices(undefined); setId(event.target.value); setPage(1);
        }}>
          {books.map((item) => <option key={item.id} value={item.id}>{item.name}{item.isDefault ? ' (Default)' : ''}</option>)}
        </Select>
      </FormField>
      <FormField label="Find a product" htmlFor="price-book-search">
        <Input id="price-book-search" placeholder="Name or product code" value={search} onChange={(event) => {
          setPrices(undefined); setSearch(event.target.value); setPage(1);
        }} />
      </FormField>
      {book&&<StatusBadge status={book.isActive ? 'ACTIVE' : 'INACTIVE'} />}
    </div>
    {!book ? <EmptyState title="No price books found"/> : !prices ? <LoadingState message="Loading prices…" /> : !prices.items.length
      ? <EmptyState title={search.trim() ? 'No matching prices' : 'This price book has no prices'} />
      : <>
        <div className="sv-table-wrap sv-master-table"><table className="sv-table">
          <thead><tr><th>Product</th><th>Unit</th><th className="sv-num">Selling Price</th>
            <th className="sv-num">Wholesale Price</th><th className="sv-num">MRP</th><th>Effective Dates</th><th>Status</th>{can('priceBooks.editDraft')&&!book.isDefault&&<th>Action</th>}</tr></thead>
          <tbody>{prices.items.map((item) => <tr key={item.id}>
            <td><strong>{item.productName}</strong><br /><small>{item.productCode}</small></td><td>{item.unit}</td>
            <td className="sv-num">{rupees.format(item.sellingPrice)}</td>
            <td className="sv-num">{item.wholesalePrice == null ? '—' : rupees.format(item.wholesalePrice)}</td>
            <td className="sv-num">{rupees.format(item.mrp)}</td>
            <td>{item.effectiveFrom.slice(0, 10)}{item.effectiveTo && ` to ${item.effectiveTo.slice(0, 10)}`}</td>
            <td><StatusBadge status={item.status} /></td>{can('priceBooks.editDraft')&&!book.isDefault&&<td><Button size="sm" disabled={!book.isActive||!['ACTIVE','SCHEDULED'].includes(item.status)} onClick={()=>openItem(item)}>New Rate</Button></td>}
          </tr>)}</tbody>
        </table></div>
        {(page > 1 || prices.hasNext) && <Pagination page={page} hasNext={prices.hasNext}
          onPageChange={(next) => { setPrices(undefined); setPage(next); }} />}
      </>}
    <Toast message={notice} onDismiss={()=>setNotice('')}/>
    <Modal open={modal==='item'} title={item.replaceId?'Schedule New Rate':'Add Product to Price Book'} onClose={()=>setModal(null)} dismissible={!busy}>
      {actionError&&<ErrorState message={actionError}/>}
      <form onSubmit={e=>{e.preventDefault();void saveItem();}}><fieldset className="sv-adjust-header-grid" disabled={busy}>
      <FormField label="Product Code" required><Input required readOnly={!!item.replaceId} value={item.productCode} onChange={e=>setItem({...item,productCode:e.target.value})}/></FormField>
      <FormField label="Selling Price" required><Input required type="number" min="0" step=".01" value={item.sellingPrice} onChange={e=>setItem({...item,sellingPrice:Number(e.target.value)})}/></FormField>
      <FormField label="MRP" required><Input required type="number" min="0" step=".01" value={item.mrp} onChange={e=>setItem({...item,mrp:Number(e.target.value)})}/></FormField>
      <FormField label="Wholesale Price"><Input type="number" min="0" step=".01" value={item.wholesalePrice??''} onChange={e=>setItem({...item,wholesalePrice:e.target.value===''?undefined:Number(e.target.value)})}/></FormField>
      <FormField label="Effective From" required><Input required type="date" value={item.effectiveFrom} onChange={e=>setItem({...item,effectiveFrom:e.target.value})}/></FormField>
      <FormField label="Effective To"><Input type="date" readOnly={!!item.replaceId} value={item.effectiveTo||''} onChange={e=>setItem({...item,effectiveTo:e.target.value||undefined})}/></FormField>
      </fieldset><p className="sv-section-sub">Base UOM only. A replacement preserves the previous rate through the day before the new rate starts.</p><Button type="submit" variant="primary" disabled={busy}>Save Rate</Button></form>
    </Modal>
    <Modal open={modal==='new'} title="New Price Book" onClose={()=>setModal(null)} dismissible={!busy}>
      {actionError&&<ErrorState message={actionError}/>}
      <form onSubmit={e=>{e.preventDefault();void save();}}><fieldset disabled={busy} className="sv-adjust-header-grid">
        <FormField label="Name" required><Input required value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></FormField>
        <FormField label="Code" required><Input required value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value})}/></FormField>
        <FormField label="Effective From"><Input type="date" value={draft.effectiveFrom||''} onChange={e=>setDraft({...draft,effectiveFrom:e.target.value})}/></FormField>
        <FormField label="Effective To"><Input type="date" value={draft.effectiveTo||''} onChange={e=>setDraft({...draft,effectiveTo:e.target.value})}/></FormField>
        <FormField label="Description"><Textarea value={draft.description||''} onChange={e=>setDraft({...draft,description:e.target.value})}/></FormField>
      </fieldset><p className="sv-section-sub">New books are active, non-default and do not change current billing rates.</p><Button variant="primary" type="submit" disabled={busy}>Save Price Book</Button></form>
    </Modal>
    <Modal open={modal==='import'} title="Import Price Book Items" onClose={()=>setModal(null)} dismissible={!busy} maxWidth={850}>
      {actionError&&<ErrorState message={actionError}/>}
      <FormField label="CSV file"><Input type="file" accept=".csv" disabled={busy} onChange={async e=>{const f=e.target.files?.[0];setPreview(undefined);setCsv('');if(f){if(f.size>5000000){setActionError('File exceeds 5 MB.');return;}try{setCsv(await f.text());}catch{setActionError('Could not read CSV.');}}}}/></FormField>
      <p className="sv-section-sub">Use the Price Book Code column to target existing active non-default books. Existing active products, base UOM, non-overlapping effective dates. All rows must validate before import. Standard rates are protected.</p>
      <Button onClick={()=>void runImport(false)} disabled={!csv||busy}>Validate & Preview</Button>{busy&&<LoadingState message="Processing price book rows… Do not close the application."/>}
      {preview&&<><p>{preview.rows.length} rows · {preview.rows.filter(r=>r.error).length} invalid</p><div className="sv-table-wrap" style={{maxHeight:300,overflow:'auto'}}><table className="sv-table"><thead><tr><th>Row</th><th>Price Book Code</th><th>Product Code</th><th>Selling Price</th><th>Validation</th></tr></thead><tbody>{preview.rows.slice(0,200).map(r=><tr key={r.row}><td>{r.row}</td><td>{r.priceBookCode}</td><td>{r.productCode}</td><td>{r.sellingPrice??'—'}</td><td>{r.error||'Valid'}</td></tr>)}</tbody></table></div>{preview.rows.length>200&&<p>Showing first 200 rows; all rows were validated.</p>}<Button variant="primary" disabled={!preview.valid||busy} onClick={()=>void runImport(true)}>Import {preview.rows.length} Items</Button></>}
    </Modal>
  </section>;
}

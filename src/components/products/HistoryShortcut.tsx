import { useEffect, useId, useState } from 'react';
import { History } from 'lucide-react';
import { Modal, SidebarItem } from '../ui';
import { DocumentDialog, reportValue } from '../reports/ReportLayout';
import type { ReportPage, ReportRequest, ReportReference } from '../../../shared/models/report-workspace';
import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import './history-shortcut.css';

type Item = { id: string; name: string; productCode: string };
type Access = { sales: boolean; purchase: boolean };

export default function HistoryShortcut({ collapsed, sales, purchase }: Access & { collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  const allowed = sales || purchase;
  useEffect(() => {
    if (!allowed) return;
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || !event.altKey ||
          event.ctrlKey || event.shiftKey || event.metaKey || event.code !== 'KeyH' ||
          document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [allowed]);
  if (!allowed) return null;
  return <>
    <SidebarItem icon={<History size={17} />} label="Product History" collapsed={collapsed}
      active={open} onClick={() => setOpen(true)} />
    {open && <Modal open title="Product History · Alt + H" className="ph-modal" maxWidth={1900} onClose={() => setOpen(false)}>
      <Lookup sales={sales} purchase={purchase} />
    </Modal>}
  </>;
}

function Lookup({ sales, purchase }: Access) {
  const list = useId();
  const [query, setQuery] = useState('');
  const [selected, select] = useState<Item | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [message, setMessage] = useState('');
  const [index, setIndex] = useState(0);
  const term = query.trim();
  useEffect(() => {
    if (!term || selected) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const result = await window.smartVyapar.listProducts({
          search: term, page: 1, pageSize: 50, sortBy: 'name', sortDirection: 'ASC'
        });
        if (!current) return;
        if (!result.success || !result.data) throw new Error();
        const rows = [...result.data.items];
        const exact = (p: Item) => Number(p.productCode.toLowerCase() === term.toLowerCase());
        rows.sort((a,b) => exact(b) - exact(a));
        setItems(rows);
        setMessage(rows.length ? '' : 'No matching products. Try another code or name.');
      } catch {
        if (current) setMessage('Product search failed. Please try again.');
      }
    }, 180);
    return () => { current = false; window.clearTimeout(timer); };
  }, [term, selected]);
  useEffect(() => {
    if (items.length) document.getElementById(list + index)?.scrollIntoView({ block: 'nearest' });
  }, [items, index, list]);
  function choose(item: Item) {
    select(item);
    setQuery(item.productCode + ' · ' + item.name);
    setItems([]);
    setMessage('');
  }
  const [from, setFrom] = useState('');
  const [through, setThrough] = useState('');
  const [range, setRange] = useState({ from: '', through: '', revision: 0 });
  const dirty = range.from !== from || range.through !== through;
  const invalid = !!from && !!through && through < from;
  return <div className="ph-root">
    <div className="ph-tools">
    <div className="ph-search">
    <input type="search" autoFocus role="combobox" aria-label="Product code or name"
      placeholder="Type product code or name" value={query} aria-autocomplete="list"
      aria-expanded={!!items.length} aria-controls={items.length ? list : undefined}
      aria-activedescendant={items.length ? list + index : undefined}
      style={{ width:'100%', padding:12, border:'1px solid #94a3b8', borderRadius:6 }}
      onFocus={e => e.currentTarget.select()}
      onClick={e => { if (selected) e.currentTarget.select(); }}
      onChange={e => {
        const value = e.currentTarget.value;
        setQuery(value);
        if (!selected && value.trim() === term) return;
        select(null); setItems([]); setIndex(0);
        setMessage(value.trim() ? 'Searching…' : '');
      }}
      onKeyDown={e => {
        if (!items.length || e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); choose(items[index]); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        }
      }} />
    {message && <p role="status">{message}</p>}
    {!!items.length && <div role="listbox" id={list} aria-label="Matching products"
      style={{ maxHeight:240, overflowY:'auto', border:'1px solid #cbd5e1', borderRadius:6 }}>
      {items.map((item,i) => <div role="option" aria-selected={index === i} id={list + i} key={item.id}
        style={{ padding:10, background:index === i ? '#dbeafe' : '#fff', color:'#142841', cursor:'pointer' }}
        onMouseDown={e => e.preventDefault()} onClick={() => choose(item)}>
        <strong>{item.productCode}</strong> · {item.name}
      </div>)}
    </div>}
    </div>
    <label>From <input type="date" value={from} max={through || undefined} onChange={e=>setFrom(e.target.value)} /></label>
    <label>To <input type="date" value={through} min={from || undefined} onChange={e=>setThrough(e.target.value)} /></label>
    <button className="ph-primary" disabled={invalid} onClick={()=>setRange({from,through,revision:range.revision+1})}>{dirty ? 'Apply' : 'Refresh'}</button>
    <button onClick={()=>{setFrom('');setThrough('');setRange({from:'',through:'',revision:range.revision+1});}}>All dates</button>
    </div>
    {dirty && <small role="status">{invalid ? 'End date must be on or after start date.' : 'Apply dates to update both histories.'}</small>}
    {!selected && !term && <p>Choose a product by name or code. Use ↑ ↓ and Enter to select.</p>}
    {selected && <Overview key={JSON.stringify([selected.id,range,sales,purchase])} product={selected}
      sales={sales} purchase={purchase} dirty={dirty} dateFrom={range.from || undefined} dateTo={range.through || undefined} />}
  </div>;
}
type Kind = 'purchase' | 'sales';
type Dates = Pick<ReportRequest, 'dateFrom' | 'dateTo'>;
function useHistory(report: Kind, enabled: boolean, productId: string, dateFrom?: string, dateTo?: string) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ReportPage>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(enabled);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    setLoading(true);
    setError('');
    window.smartVyapar.readReportWorkspace({ report, view: 'item-lines', productId, dateFrom, dateTo, page })
      .then(r => {
        if (!current) return;
        if (!r.success || !r.data || r.data.pending) throw new Error(r.error || r.data?.pending || 'Report unavailable');
        setData(r.data);
      }).catch(e => { if (current) { setData(undefined); setError(String(e)); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [report, enabled, productId, dateFrom, dateTo, page]);
  return { report, page, setPage, data, error, loading };
}

const money = (n: number | null | undefined) => reportValue(n, 'money');
const quantity = (n: number | null | undefined) => reportValue(n, 'quantity');
function Overview({product, sales, purchase, dirty, dateFrom, dateTo}: Access & Dates & {product:Item;dirty:boolean}) {
  const can = useWorkspaceAccess();
  const buys = useHistory('purchase', purchase, product.id, dateFrom, dateTo);
  const sells = useHistory('sales', sales, product.id, dateFrom, dateTo);
  const [stock, setStock] = useState<{qty:number;unit:string}>();
  const [doc, setDoc] = useState<ReportReference>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let current = true;
    window.smartVyapar.getProductStock(product.id).then(r => {
      if (current && r.success && r.data?.trackInventory)
        setStock({qty:r.data.quantityOnHand, unit:r.data.primaryUnit});
    }).catch(()=>{ /* Unavailable stock is distinct from a zero balance. */ });
    return () => { current = false; };
  }, [product.id]);
  const metric = (data:ReportPage | undefined, label:string) => data?.metrics.find(m=>m.label===label)?.value;
  const margin = metric(sells.data,'Est. GP %');
  const tables = [buys, sells].filter(t=>t.report==='purchase' ? purchase : sales);
  async function download() {
    setBusy(true); setNotice('');
    try {
      const response = await window.smartVyapar.exportReportWorkspace({
        report: purchase ? 'purchase' : 'sales', view:'item-lines', productId:product.id,
        dateFrom, dateTo, combinedProductHistory: purchase && sales
      }, 'xlsx');
      if (!response.success) throw new Error(response.error || 'Export failed');
      if (response.data?.saved) setNotice('Workbook saved.');
    } catch (e) { setNotice(String(e)); } finally { setBusy(false); }
  }
  return <>
    <div className="ph-cards">
      <div>Current Stock<strong>{stock ? <>{quantity(stock.qty)} {stock.unit}</> : '—'}</strong></div>
      {purchase && <><div>Avg Purchase<strong>{money(metric(buys.data,'Avg Purchase / Base Unit'))}</strong></div>
        <div>Last Purchase<strong>{money(metric(buys.data,'Last Purchase / Base Unit'))}</strong></div></>}
      {sales && <><div>Avg Sale<strong>{money(metric(sells.data,'Avg Sale / Base Unit'))}</strong></div>
        <div>Last Sale<strong>{money(metric(sells.data,'Last Sale / Base Unit'))}</strong></div>
        <div>Est. Gross Profit<strong>{money(metric(sells.data,'Est. Gross Profit'))}</strong></div>
        <div>Est. GP %<strong>{margin == null ? '—' : margin.toFixed(2)+'%'}</strong></div></>}
    </div>
    <div className="ph-grid">
      {tables.map(t=><HistoryPanel key={t.report} table={t} unit={stock?.unit || 'base units'} open={setDoc} />)}
    </div>
    <div className="ph-foot">
      <small>Rates exclude GST. Cards use base units. Sales include returns. GP uses recorded sale costs.</small>
      <span role="status">{notice}</span>
      {can('reports.export') && <button onClick={()=>void download()} disabled={busy || dirty || tables.some(t=>t.loading || t.error) || !tables.some(t=>t.data?.totalRows)}>
        {busy ? 'Exporting…' : 'Export Excel'}</button>}
    </div>
    {doc && <DocumentDialog reference={doc} onClose={()=>setDoc(undefined)} />}
  </>;
}

function HistoryPanel({table,unit,open}:{table:ReturnType<typeof useHistory>;unit:string;open:(doc:ReportReference)=>void}) {
  const {report,data,page,setPage,loading,error}=table;
  const buying=report==='purchase';
  const pages=data ? Math.max(1,Math.ceil(data.totalRows/data.pageSize)) : 1;
  const total=data && data.totalRows>0 ? <span>{quantity(data.totals.baseQty)} {unit} · {money(data.totals.taxable)}</span> : null;
  return <section className={'ph-panel ph-'+report} aria-busy={loading}>
    <header><strong>{buying?'Purchase':'Sales'} History</strong>{total}</header>
    <div className="ph-scroll" key={page}>
    {loading ? <p>Loading…</p> : error ? <p role="alert">{error}</p> : !data?.rows.length ?
      <p>No {buying?'purchases':'sales'} for this period.</p> :
      <table>
        <thead><tr><th>Date</th><th>{buying?'Purchase':'Invoice / CN'}</th><th>{buying?'Supplier':'Customer'}</th>
          <th>Qty</th><th>Rate</th><th>Taxable</th></tr></thead>
        <tbody>{data.rows.map(({values:v,reference},i)=>{
          const rate=typeof v.taxable==='number' && typeof v.quantity==='number' && v.quantity ? v.taxable/v.quantity : null;
          return <tr key={i}>
            <td>{reportValue(v.date)}</td>
            <td>{reference ? <button className="ph-doc" onClick={()=>open(reference)}>{v.document}</button> : v.document}</td>
            <td>{v.party}</td><td>{typeof v.quantity==='number'?quantity(v.quantity):'—'} {v.unit}</td>
            <td>{money(rate)}</td><td>{money(typeof v.taxable==='number'?v.taxable:null)}</td>
          </tr>;
        })}</tbody>
      </table>}
    </div>
    <footer><b>Total</b>{total || '—'}</footer>
    {pages>1 && <div className="ph-pages">
      <button disabled={loading || page<=1} onClick={()=>setPage(page-1)}>Previous</button>
      {page} / {pages}
      <button disabled={loading || page>=pages} onClick={()=>setPage(page+1)}>Next</button>
    </div>}
  </section>;
}

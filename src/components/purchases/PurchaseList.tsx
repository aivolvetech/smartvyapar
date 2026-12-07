import { useEffect, useState } from 'react';
import { PurchaseListResult } from '../../../shared/models/supplier-purchase';
import PurchaseStatusBadge from './PurchaseStatusBadge';
import { saveCsv } from '../import/saveCsv';

export default function PurchaseList({ onCreate, onView, onEdit }: { onCreate: () => void; onView: (id: string) => void; onEdit: (id: string) => void }) {
  const [result, setResult] = useState<PurchaseListResult | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const filter = { search: search || undefined, status: status || undefined, dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined, sortBy: 'invoiceDate', sortDirection: 'DESC' };
  const load = async (page = 1) => {
    setError('');
    const res = await (window as any).smartVyapar.getPurchases({ ...filter, page, pageSize: 50 });
    if (res.success) setResult(res.data); else setError(res.error || 'Failed to load purchases.');
  };
  const exportPurchases = async () => {
    setBusy(true);
    setError('');
    try {
      const rows: (string | number)[][] = [['Purchase', 'Supplier', 'Supplier Invoice', 'Date', 'Status', 'Taxable', 'Tax', 'Total']];
      let page = 1;
      let pages = 1;
      do {
        const res = await (window as any).smartVyapar.getPurchases({ ...filter, page, pageSize: 200 });
        if (!res.success) throw new Error(res.error || 'Purchase export failed.');
        const data: PurchaseListResult = res.data;
        rows.push(...data.items.map(item => [item.purchaseNumber, item.supplierName, item.supplierInvoiceNumber ?? '', item.invoiceDate,
          item.status, item.taxableAmount, item.taxTotal, item.grandTotal]));
        pages = data.pagination.totalPages;
      } while (++page <= pages);
      saveCsv('purchases.csv', rows);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setBusy(false); }
  };
  useEffect(() => { load(); }, []);
  return (
    <div className="card-surface">
      <div className="module-toolbar"><input className="form-input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search purchase, supplier, invoice" /><select aria-label="Purchase status filter" className="form-input" value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option><option>DRAFT</option><option>POSTED</option><option>CANCELLED</option></select><button className="app-btn" onClick={() => void load()}>Refresh</button><button className="app-btn" disabled={busy} onClick={() => void exportPurchases()}>Export Purchases</button><button className="app-btn btn-primary" onClick={onCreate}>Create Purchase</button></div>
      <div className="module-toolbar">
        <label>From <input className="form-input" type="date" value={dateFrom} max={dateTo || undefined} onChange={event => setDateFrom(event.target.value)} /></label>
        <label>To <input className="form-input" type="date" value={dateTo} min={dateFrom || undefined} onChange={event => setDateTo(event.target.value)} /></label>
        <button className="app-btn" onClick={() => void load()}>Apply Date Filter</button>
      </div>
      {error && <div className="inline-error">{error}</div>}
      <div className="table-scroll"><table className="data-table"><thead><tr><th>No.</th><th>Supplier</th><th>Supplier Inv.</th><th>Date</th><th>Due</th><th>Status</th><th>Taxable</th><th>Tax</th><th>Total</th><th>Outstanding</th><th>Actions</th></tr></thead><tbody>
        {result?.items.map(p => <tr key={p.id}><td>{p.purchaseNumber}</td><td>{p.supplierName}</td><td>{p.supplierInvoiceNumber || '-'}</td><td>{p.invoiceDate}</td><td>{p.dueDate || '-'}</td><td><PurchaseStatusBadge status={p.status} /></td><td>Rs {p.taxableAmount.toFixed(2)}</td><td>Rs {p.taxTotal.toFixed(2)}</td><td>Rs {p.grandTotal.toFixed(2)}</td><td>Rs {p.outstandingAmount.toFixed(2)}</td><td><button className="app-btn" onClick={() => onView(p.id)}>View</button> {p.status === 'DRAFT' && <button className="app-btn" onClick={() => onEdit(p.id)}>Edit</button>}</td></tr>)}
        {result?.items.length === 0 && <tr><td colSpan={11}>No purchases found.</td></tr>}
      </tbody></table></div>
      {result && result.pagination.totalPages > 1 && <div className="module-toolbar">
        <button disabled={result.pagination.page <= 1} onClick={() => void load(result.pagination.page - 1)}>Previous</button>
        <span>Page {result.pagination.page} of {result.pagination.totalPages}</span>
        <button disabled={result.pagination.page >= result.pagination.totalPages} onClick={() => void load(result.pagination.page + 1)}>Next</button>
      </div>}
    </div>
  );
}

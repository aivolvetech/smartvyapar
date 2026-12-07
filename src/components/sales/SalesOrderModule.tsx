import { FormEvent, useEffect, useState } from 'react';
import { SalesOrderDetail, SalesOrderInput, SalesOrderLine, SalesOrderLineInput, SalesOrderRequest, SalesOrderStatus, SalesOrderSummary } from '../../../shared/models/sales-order';
import TransactionCsvWizard from '../import/TransactionCsvWizard';
import { saveCsv } from '../import/saveCsv';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const emptyLine = (): SalesOrderLineInput => ({ productCode: '', uom: '', quantity: 1 });
const emptyOrder = (): SalesOrderInput => ({ retailerCode: '', reference: '', orderDate: new Date().toLocaleDateString('en-CA'), lines: [emptyLine()] });
const actions: Partial<Record<SalesOrderStatus, [SalesOrderStatus, string][]>> = {
  DRAFT: [['CONFIRMED', 'Confirm'], ['CANCELLED', 'Cancel Draft']],
  CONFIRMED: [['INVOICED', 'Post Credit Invoice'], ['CANCELLED', 'Cancel Order']],
  INVOICED: [['DISPATCHED', 'Mark Dispatched']],
  DISPATCHED: [['CLOSED', 'Close Order']],
};
const statuses = ['DRAFT', 'CONFIRMED', 'INVOICED', 'DISPATCHED', 'CLOSED', 'CANCELLED'];

async function call<T>(request: SalesOrderRequest): Promise<T> {
  const response = await window.smartVyapar.salesOrders(request);
  if (!response.success) throw new Error(response.error || 'Sales order action failed.');
  return response.data as T;
}

export default function SalesOrderModule({ onPos, onInvoices, orderEntryOnly = false }: {
  onPos?: () => void; onInvoices?: () => void; orderEntryOnly?: boolean;
}) {
  const [route, setRoute] = useState<'LIST' | 'FORM' | 'DETAIL' | 'IMPORT'>('LIST');
  const [details, setDetails] = useState<SalesOrderDetail>();
  const [form, setForm] = useState<SalesOrderInput>(emptyOrder);
  const [quote, setQuote] = useState<{ totalPaise: number; lines: SalesOrderLine[] }>();
  const [rows, setRows] = useState<SalesOrderSummary[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');

  useEffect(() => {
    if (route !== 'LIST') return;
    let current = true;
    call<SalesOrderSummary[]>({ action: 'list', page, search, status }).then(data => {
      if (current) setRows(data);
    }).catch(failure => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [route, page, search, status, refresh]);

  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await work(); } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setBusy(false); }
  }

  function navigate(next: typeof route) {
    setCancelling(false);
    setError('');
    setRoute(next);
  }

  function open(id: string) {
    void perform(async () => {
      setDetails(await call<SalesOrderDetail>({ action: 'get', id }));
      navigate('DETAIL');
    });
  }

  function edit(order?: SalesOrderDetail) {
    setDetails(order);
    setForm(order ?? emptyOrder());
    setQuote(undefined);
    navigate('FORM');
  }

  function update(update: Partial<SalesOrderInput>) {
    setForm(previous => ({ ...previous, ...update }));
    setQuote(undefined);
  }

  function updateLine(index: number, change: Partial<SalesOrderLineInput>) {
    update({ lines: form.lines.map((line, position) => position === index ? { ...line, ...change } : line) });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      setDetails(await call<SalesOrderDetail>({ action: 'save', id: details?.id, input: form }));
      navigate('DETAIL');
    });
  }

  function exportOrders() {
    void perform(async () => {
      const records: (string | number)[][] = [['Reference', 'Retailer', 'Order Date', 'Status', 'Quoted Total', 'Invoice']];
      let page = 1;
      let batch: SalesOrderSummary[];
      do {
        batch = await call<SalesOrderSummary[]>({ action: 'list', page, search, status });
        records.push(...batch.map(order => [order.reference, order.retailerName, order.orderDate,
          order.status, order.totalPaise / 100, order.invoiceNumber ?? '']));
        page++;
      } while (batch.length === 25);
      saveCsv('sales_orders.csv', records);
    });
  }

  return <section className="product-module">
    <div className="sub-nav">
      <button className="sub-nav-btn" disabled={busy} onClick={() => navigate('LIST')}>Order List</button>
      <button className="sub-nav-btn" disabled={busy} onClick={() => edit()}>New Sales Order</button>
      <button className="sub-nav-btn" disabled={busy} onClick={() => navigate('IMPORT')}>Import Sales CSV</button>
      {onPos && <button className="sub-nav-btn" onClick={onPos}>POS Billing</button>}
      {onInvoices && <button className="sub-nav-btn" onClick={onInvoices}>Sales Invoices</button>}
    </div>
    <div className="module-body">
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Processing…</p>}
      {route === 'IMPORT' && <TransactionCsvWizard kind="sales" onOpen={open} />}
      {route === 'LIST' && <>
        <label>Search orders <input value={search} onChange={event => { setPage(1); setSearch(event.target.value); }} /></label>
        <label> Status <select value={status} onChange={event => { setPage(1); setStatus(event.target.value); }}>
          <option value="">All statuses</option>{statuses.map(value => <option key={value}>{value}</option>)}
        </select></label>
        <button onClick={() => setRefresh(value => value + 1)}>Refresh</button>
        {!orderEntryOnly && <button disabled={busy} onClick={exportOrders}>Export Sales Orders</button>}
        {rows.length ? <table className="data-table"><thead><tr>
          {['Reference', 'Retailer', 'Date', 'Status', 'Quoted Total', 'Invoice'].map(label => <th key={label}>{label}</th>)}
        </tr></thead><tbody>{rows.map(row => <tr key={row.id}>
          <td><button onClick={() => open(row.id)}>{row.reference}</button></td>
          <td>{row.retailerName}</td><td>{row.orderDate}</td><td>{row.status}</td>
          <td>{currency.format(row.totalPaise / 100)}</td><td>{row.invoiceNumber}</td>
        </tr>)}</tbody></table> : <p>No orders match these filters.</p>}
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span> Page {page} </span>
        <button disabled={rows.length < 25} onClick={() => setPage(page + 1)}>Next</button>
      </>}
      {route === 'FORM' && <form onSubmit={save}>
        <h2>{details ? 'Edit Draft Order' : 'New Sales Order'}</h2>
        <fieldset disabled={busy}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <label>Retailer Code <input required value={form.retailerCode} onChange={e => update({ retailerCode: e.target.value })} /></label>
            <label>Order Reference <input required maxLength={100} value={form.reference} onChange={e => update({ reference: e.target.value })} /></label>
            <label>Order Date <input required type="date" value={form.orderDate} onChange={e => update({ orderDate: e.target.value })} /></label>
            <label>Delivery Date <input type="date" min={form.orderDate} value={form.deliveryDate ?? ''} onChange={e => update({ deliveryDate: e.target.value })} /></label>
            <label>Salesperson <input value={form.salesperson ?? ''} onChange={e => update({ salesperson: e.target.value })} /></label>
            <label>Payment Terms <input value={form.paymentTerms ?? ''} onChange={e => update({ paymentTerms: e.target.value })} /></label>
          </div>
          <label>Remarks <textarea value={form.notes ?? ''} onChange={e => update({ notes: e.target.value })} /></label>
          <table className="data-table"><thead><tr>{['Product Code', 'UOM', 'Quantity', 'Available Base Stock', 'Rate', 'Amount', ''].map(label => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{form.lines.map((line, index) => <tr key={index}>
              <td><input aria-label={`Product code ${index + 1}`} required value={line.productCode} onChange={e => updateLine(index, { productCode: e.target.value })} /></td>
              <td><input aria-label={`UOM ${index + 1}`} required value={line.uom} onChange={e => updateLine(index, { uom: e.target.value })} /></td>
              <td><input aria-label={`Quantity ${index + 1}`} required type="number" min="0.000001" step="any" value={line.quantity || ''} onChange={e => updateLine(index, { quantity: e.target.valueAsNumber })} /></td>
              <td>{quote?.lines[index]?.available}</td>
              <td>{quote && currency.format(quote.lines[index].pricePaise / 100)}</td>
              <td>{quote && currency.format(quote.lines[index].amount)}</td>
              <td><button type="button" disabled={form.lines.length === 1} onClick={() => update({ lines: form.lines.filter((_, position) => index !== position) })}>Remove</button></td>
            </tr>)}</tbody>
          </table>
          <button type="button" onClick={() => update({ lines: [...form.lines, emptyLine()] })}>Add Product</button>
          <button type="button" onClick={() => void perform(async () => setQuote(await call({ action: 'preview', input: form, id: details?.id })))}>Check Price and Stock</button>
          {quote && <p>Quoted total {currency.format(quote.totalPaise / 100)}</p>}
          <button type="submit">Save Draft</button>
        </fieldset>
      </form>}
      {route === 'DETAIL' && details && <>
        <h2>Order {details.reference}</h2>
        <p>{details.retailerName} · {details.orderDate} · {details.status} · Quote {currency.format(details.totalPaise / 100)}</p>
        {details.invoiceNumber && <p>Invoice {onInvoices ? <button onClick={onInvoices}>{details.invoiceNumber}</button> : details.invoiceNumber}</p>}
        {details.status === 'DRAFT' && <button disabled={busy} onClick={() => edit(details)}>Edit Draft</button>}
        {actions[details.status]?.filter(([next]) => !orderEntryOnly || next === 'CONFIRMED').map(([next, label]) => <button key={next} disabled={busy} onClick={() => {
          if (next === 'CANCELLED') {
            setCancellationReason('');
            setCancelling(true);
            return;
          }
          if (next === 'INVOICED' && !window.confirm(`${label} for ${details.reference}?`)) return;
          void perform(async () => setDetails(await call<SalesOrderDetail>({ action: 'advance', id: details.id, status: next })));
        }}>{label}</button>)}
        <table className="data-table"><thead><tr><th>Product Code</th><th>UOM</th><th>Quantity</th></tr></thead>
          <tbody>{details.lines.map((line, index) => <tr key={index}><td>{line.productCode}</td><td>{line.uom}</td><td>{line.quantity}</td></tr>)}</tbody>
        </table>
        {cancelling && ['DRAFT', 'CONFIRMED'].includes(details.status) && <form onSubmit={event => {
          event.preventDefault();
          void perform(async () => {
            setDetails(await call<SalesOrderDetail>({ action: 'advance', id: details.id, status: 'CANCELLED', reason: cancellationReason }));
            setCancelling(false);
          });
        }}>
          <label>Cancellation reason <input required maxLength={500} value={cancellationReason}
            onChange={event => setCancellationReason(event.target.value)} /></label>
          <button disabled={busy || !cancellationReason.trim()}>Confirm Cancellation</button>
          <button type="button" onClick={() => setCancelling(false)}>Keep Order</button>
        </form>}
        <h3>Order History</h3>
        <ul>{details.history.map((event, index) => <li key={index}>{event.status} · {event.occurredAt} UTC
          {event.actor && ` · ${event.actor}`}{event.reason && ` · ${event.reason}`}</li>)}</ul>
      </>}
    </div>
  </section>;
}

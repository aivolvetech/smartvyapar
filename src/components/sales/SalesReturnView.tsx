import './sales-workflow.css';
import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useEffect, useRef, useState } from 'react';
import { calculateReturnLine, sumReturnLines } from '../../../shared/models/sales-return';
import type {
  ReturnableInvoice, ReturnInvoiceOption, SalesReturn, SalesReturnFilter, SalesReturnInput, SalesReturnSummary,
} from '../../../shared/models/sales-return';
import type { IPCResponse, ShopData } from '../../../shared/types/ipc';
import { Printer, XCircle } from 'lucide-react';
import {
  ActivityTimeline,
  BackToListButton,
  Button,
  EmptyState,
  ErrorState,
  FilterToolbar,
  FinancialSummary,
  FormActionFooter,
  FormField,
  Input, Textarea,
  LoadingState,
  PageHeader,
  PageLayout,
  PageSection,
  RecordDetailsCard,
  RecordHeader,
  Select,
  StatusBadge,
  formatDateDisplay,
  formatDateTimeDisplay,
} from '../ui';
import { useEscapeLayer } from '../../utils/escapeNavigation';

const api = () => window.smartVyapar;
const money = (amount: number) => amount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
const refundLabels: Record<SalesReturnInput['refundMode'], string> = {
  ADJUST_OUTSTANDING: 'Adjust Against Invoice / Ledger',
  CASH: 'Cash Refund',
  UPI: 'UPI Refund',
  BANK_TRANSFER: 'Bank Transfer',
};

function unwrap<T>(response: IPCResponse<T>): T {
  if (!response.success) throw new Error(response.error || 'Sales return action failed.');
  return response.data as T;
}

function newDraft(): SalesReturnInput {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return { salesInvoiceId: '', returnDate: localDate, reason: '', notes: '', refundMode: 'ADJUST_OUTSTANDING', lines: [] };
}

function ReturnTotals({ totals }: { totals: ReturnType<typeof sumReturnLines> }) {
  return (
    <FinancialSummary
      title="Credit Note Summary"
      rows={[
        { label: 'Subtotal', value: totals.subtotal },
        { label: 'Discount', value: totals.discountTotal, muted: true },
        { label: 'Taxable Amount', value: totals.taxableAmount },
        { label: 'CGST', value: totals.cgstTotal },
        { label: 'SGST', value: totals.sgstTotal },
        { label: 'IGST', value: totals.igstTotal },
        { label: 'Cess', value: totals.cessTotal },
        { label: 'Round Off', value: totals.roundOff, muted: true },
        { label: 'Credit Note Total', value: totals.grandTotal, highlight: true },
      ]}
    />
  );
}

export default function SalesReturnView({ shop, initialInvoiceId }: { shop: Pick<ShopData, 'name'> & Partial<ShopData>; initialInvoiceId?: string }) {
  const can = useWorkspaceAccess();
  const [rows, setRows] = useState<SalesReturnSummary[]>([]);
  const [filter, setFilter] = useState<SalesReturnFilter>({ status: 'ALL' });
  const [revision, setRevision] = useState(0);
  const [note, setNote] = useState<SalesReturn>();
  const [draft, setDraft] = useState<SalesReturnInput>(() => ({ ...newDraft(), salesInvoiceId: initialInvoiceId || '' }));
  const [editing, setEditing] = useState(Boolean(initialInvoiceId));
  const [invoice, setInvoice] = useState<ReturnableInvoice>();
  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [invoiceOptions, setInvoiceOptions] = useState<ReturnInvoiceOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      api().listSalesReturns(filter).then(unwrap).then((items) => {
        if (active) setRows(items);
      }).catch((err: Error) => { if (active) setError(err.message); })
        .finally(() => { if (active) setLoading(false); });
    }, 150);
    return () => { active = false; window.clearTimeout(timer); };
  }, [filter, revision]);

  useEffect(() => {
    if (!editing || !draft.salesInvoiceId) {
      setInvoice(undefined);
      return;
    }
    let active = true;
    setInvoice(undefined);
    api().getReturnableInvoice(draft.salesInvoiceId).then(unwrap).then((result) => {
      if (active) setInvoice(result);
    }).catch((err: Error) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [editing, draft.salesInvoiceId, revision]);

  useEffect(() => {
    if (!editing || note) return;
    let active = true;
    const timer = window.setTimeout(() => {
      api().searchSalesReturnInvoices(invoiceQuery).then(unwrap).then((items) => {
        if (active) setInvoiceOptions(items);
      }).catch((err: Error) => { if (active) setError(err.message); });
    }, 150);
    return () => { active = false; window.clearTimeout(timer); };
  }, [editing, note, invoiceQuery]);

  const patch = (changes: Partial<SalesReturnInput>) => setDraft((current) => ({ ...current, ...changes }));
  const selected = new Map(draft.lines.map((line) => [line.salesInvoiceLineId, line]));
  const allocations = (invoice?.lines ?? []).flatMap((line) => {
    const qty = selected.get(line.id)?.returnedQty ?? 0;
    return qty > 0 && qty <= line.returnableQty ? [{ id: line.id, ...calculateReturnLine(line, qty) }] : [];
  });
  const preview = sumReturnLines(allocations);
  const valid = !!invoice && draft.lines.length > 0 && draft.lines.every((line) =>
    line.returnedQty >= 0 && (!line.returnedQty || allocations.some((allocation) => allocation.id === line.salesInvoiceLineId))) &&
    allocations.length > 0 && Boolean(draft.reason.trim());

  function reset() {
    setNote(undefined);
    setDraft(newDraft());
    setInvoiceQuery('');
    setEditing(false);
    setCancelReason(null);
    setError('');
    setSuccess('');
  }

  async function run(action: () => Promise<void>) {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sales return action failed.');
    } finally {
      setBusy(false);
    }
  }

  function open(id: string) {
    void run(async () => {
      const current = unwrap(await api().getSalesReturnById(id));
      setNote(current);
      setDraft(current);
      setEditing(current.status === 'DRAFT' && (can('salesReturns.editDraft') || can('salesReturns.deleteDraft')));
    });
  }

  function save(post: boolean) {
    void run(async () => {
      const input = { ...draft, lines: draft.lines.filter((line) => line.returnedQty > 0) };
      const saved = unwrap(await (note ? api().updateSalesReturnDraft(note.id, input) : api().createSalesReturnDraft(input)));
      setNote(saved);
      setDraft(saved);
      setRevision((value) => value + 1);
      if (post) {
        setNote(unwrap(await api().postSalesReturn(saved.id, saved.version)));
        setEditing(false);
        setSuccess('Sales return posted.');
        setRevision((value) => value + 1);
      } else {
        setSuccess('Draft saved.');
      }
    });
  }

  const cancelReasonOpen = cancelReason !== null;
  useEscapeLayer('detail', Boolean(note && !editing && !cancelReasonOpen), reset);
  useEscapeLayer('edit', editing, () => {
    if (window.confirm('Discard unsaved sales return changes and return to list?')) {
      reset();
    }
  });

  function changeLine(id: string, changes: Partial<SalesReturnInput['lines'][number]>) {
    const line = selected.get(id) ?? { salesInvoiceLineId: id, returnedQty: 0, itemCondition: 'RESALEABLE' };
    patch({ lines: [...draft.lines.filter((item) => item.salesInvoiceLineId !== id), { ...line, ...changes }] });
  }

  return <PageLayout>
    <PageHeader group="Sales" title={editing ? (note ? 'Edit Sales Return' : 'Create Sales Return') : note?.returnNumber || 'Sales Returns'}
      description={note ? 'Structured credit note and restock breakdown.' : 'Customer sales return and restock workflow.'}
      actions={editing || note
        ? <BackToListButton label="Back to Returns" disabled={busy} onClick={reset} />
        : <Button variant="primary" disabled={busy || !can('salesReturns.create')} onClick={() => { reset(); setEditing(true); }}>Create Sales Return</Button>} />
    {error && <ErrorState message={error} />}
    {success && <div className="sv-alert sv-alert-success" role="status">{success}</div>}

    {!editing && !note && <PageSection>
      <FilterToolbar>
        <FormField label="Search"><Input placeholder="Return, invoice or customer" value={filter.search ?? ''}
          onChange={(event) => setFilter({ ...filter, search: event.target.value })} style={{ minWidth: 220 }} /></FormField>
        <FormField label="Status"><Select value={filter.status}
          onChange={(event) => setFilter({ ...filter, status: event.target.value as SalesReturnFilter['status'] })}>
          <option value="ALL">All statuses</option><option value="DRAFT">Draft</option>
          <option value="POSTED">Posted</option><option value="CANCELLED">Cancelled</option>
        </Select></FormField>
        <FormField label="From"><Input type="date" value={filter.dateFrom ?? ''}
          onChange={(event) => setFilter({ ...filter, dateFrom: event.target.value })} /></FormField>
        <FormField label="To"><Input type="date" value={filter.dateTo ?? ''}
          onChange={(event) => setFilter({ ...filter, dateTo: event.target.value })} /></FormField>
      </FilterToolbar>
      {loading ? <LoadingState message="Loading sales returns…" /> : rows.length === 0
        ? <EmptyState title="No sales returns found" description="Create a sales return from any posted sales invoice." />
        : <div className="sv-table-wrap"><table className="sv-table">
          <thead><tr><th>Return</th><th>Invoice</th><th>Customer</th><th>Date</th><th>Status</th>
            <th className="sv-num">Total</th><th className="sv-num">Action</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td style={{ fontWeight: 600 }}>{row.returnNumber || 'Draft'}</td><td>{row.invoiceNumber}</td><td>{row.customerName}</td>
            <td>{formatDateDisplay(row.returnDate)}</td><td><StatusBadge status={row.status} /></td>
            <td className="sv-num">{money(row.grandTotal)}</td>
            <td className="sv-num"><Button size="sm" disabled={busy} onClick={() => open(row.id)}>{row.status === 'DRAFT' ? 'Edit Draft' : 'View'}</Button></td>
          </tr>)}</tbody>
        </table></div>}
    </PageSection>}

    {editing && <form className="sv-return-editor" onSubmit={(event) => { event.preventDefault(); if (valid && !busy && can(note ? 'salesReturns.editDraft' : 'salesReturns.create')) save(false); }}>
      <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <PageSection title="Source Invoice">
        <div className="sv-source-grid">
        {!note && <>
          <FormField label="Find posted invoices"><Input disabled={busy} placeholder="Invoice number or customer" value={invoiceQuery}
            onChange={(event) => setInvoiceQuery(event.target.value)} /></FormField>
          <FormField label="Sales invoice"><Select disabled={busy} value={draft.salesInvoiceId} onChange={(event) => {
            setError('');
            setInvoice(undefined);
            patch({ salesInvoiceId: event.target.value, lines: [], bankAccountId: null });
          }}>
            <option value="">Select an invoice</option>
            {draft.salesInvoiceId && !invoiceOptions.some((option) => option.id === draft.salesInvoiceId) &&
              <option value={draft.salesInvoiceId}>{invoice?.invoiceNumber || 'Selected invoice'}</option>}
            {invoiceOptions.map((option) => <option key={option.id} value={option.id}>
              {option.invoiceNumber} · {option.customerName} · {option.invoiceDate}
            </option>)}
          </Select></FormField>
        </>}
        {invoice && invoice.id === draft.salesInvoiceId && <>
          {note && <div><span>Sales Invoice</span><strong>{invoice.invoiceNumber}</strong></div>}
          <div><span>Customer</span><strong>{invoice.customerName}</strong></div>
          <div><span>Invoice Date</span><strong>{formatDateDisplay(invoice.invoiceDate)}</strong></div>
          <div><span>Outstanding Amount</span><strong>{money(invoice.outstandingAmount)}</strong></div>
        </>}
        </div>
        </PageSection>
        {invoice && invoice.id === draft.salesInvoiceId && <>
          <PageSection title="Return Items">
          <div className="sv-table-wrap"><table className="sv-table">
            <thead><tr><th>Item</th><th>Invoiced Qty</th><th>Already Returned</th><th>Returnable Qty</th>
              <th>Return Qty</th><th>Condition</th><th>GST / Cess</th><th>Line Credit</th></tr></thead>
            <tbody>{invoice.lines.map((line) => {
              const item = selected.get(line.id);
              const allocation = allocations.find((entry) => entry.id === line.id);
              return <tr key={line.id}>
                <td><strong>{line.productNameSnapshot}</strong><br /><small>{line.skuSnapshot} · {line.unitSnapshot}</small></td>
                <td>{line.invoicedQty}</td><td>{line.alreadyReturnedQty}</td><td>{line.returnableQty}</td>
                <td><Input aria-label={`Return quantity for ${line.productNameSnapshot}`} type="number" min={0} max={line.returnableQty} step="any"
                  disabled={busy || (!line.returnableQty && !item?.returnedQty)} value={item?.returnedQty || ''} style={{ width: 100 }}
                  onChange={(event) => changeLine(line.id, { returnedQty: Number(event.target.value) })} /></td>
                <td><Select aria-label={`Condition for ${line.productNameSnapshot}`} disabled={busy || !line.returnableQty}
                  value={item?.itemCondition ?? 'RESALEABLE'} onChange={(event) =>
                    changeLine(line.id, { itemCondition: event.target.value === 'DAMAGED' ? 'DAMAGED' : 'RESALEABLE' })}>
                  <option value="RESALEABLE">Resaleable</option><option value="DAMAGED">Damaged</option>
                </Select></td>
                <td>{line.taxRate}%{allocation && <><br />{money(allocation.cgstAmount + allocation.sgstAmount + allocation.igstAmount + allocation.cessAmount)}</>}</td>
                <td>{money((allocation?.lineTotal ?? 0) + (allocation?.roundOff ?? 0))}</td>
              </tr>;
            })}</tbody>
          </table></div>
          </PageSection>
          <div className="sv-return-split">
          <PageSection title="Return Details">
          <div className="sv-return-fields">
            <FormField label="Return date" required><Input required type="date" min={invoice.invoiceDate.slice(0, 10)} value={draft.returnDate}
              onChange={(event) => patch({ returnDate: event.target.value })} /></FormField>
            <FormField label="Return reason" required>
              <Input required list="sales-return-reasons" maxLength={500} value={draft.reason} onChange={(event) => patch({ reason: event.target.value })} />
              <datalist id="sales-return-reasons">
                <option value="Damaged on delivery" /><option value="Incorrect item" />
                <option value="Excess quantity" /><option value="Customer return" />
              </datalist>
            </FormField>
            <FormField label="Refund mode" required><Select value={draft.refundMode} onChange={(event) =>
              patch({ refundMode: event.target.value as SalesReturnInput['refundMode'], bankAccountId: null })}>
              {Object.entries(refundLabels).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
            </Select></FormField>
            {draft.refundMode !== 'ADJUST_OUTSTANDING' && <>
              <FormField label="Refund account"><Select value={draft.bankAccountId ?? ''} onChange={(event) => patch({ bankAccountId: event.target.value || null })}>
                <option value="">Use default account</option>
                {invoice.accounts.filter((account) => account.kind === (draft.refundMode === 'CASH' ? 'CASH' : 'BANK'))
                  .map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
              </Select></FormField>
              <FormField label="Refund reference"><Input maxLength={100} value={draft.refundReference ?? ''} onChange={(event) => patch({ refundReference: event.target.value })} /></FormField>
            </>}
            <FormField label="Notes"><Textarea rows={3} placeholder="Enter notes (optional)" maxLength={2000} value={draft.notes} onChange={(event) => patch({ notes: event.target.value })} /></FormField>
          </div>
          </PageSection>
          <ReturnTotals totals={preview} />
          </div>
        </>}
        <div className="sv-return-actions">
          <Button type="submit" disabled={busy || !valid || !can(note ? 'salesReturns.editDraft' : 'salesReturns.create')}>Save Draft</Button>
          <Button variant="primary" disabled={busy || !valid || !can('salesReturns.post') || !can(note ? 'salesReturns.editDraft' : 'salesReturns.create')} onClick={(event) => {
            if (event.currentTarget.form?.reportValidity()) save(true);
          }}>Post Return</Button>
          {note && can('salesReturns.deleteDraft') && <Button variant="danger" disabled={busy} onClick={() => {
            if (!window.confirm('Delete this sales return draft?')) return;
            void run(async () => {
              unwrap(await api().deleteSalesReturnDraft(note.id, note.version));
              reset();
              setRevision((value) => value + 1);
            });
          }}>Delete Draft</Button>}
        </div>
      </fieldset>
    </form>}

    {note && !editing && <>
      <RecordHeader
        title={`Credit Note ${note.returnNumber}`}
        subtitle={`${shop.name}${shop.gstNumber ? ` · GSTIN ${shop.gstNumber}` : ''}`}
        status={note.status}
        actions={
          <>
            <Button disabled={busy || !can('documents.print')} onClick={() => void run(async () => {
              if (printRef.current) unwrap(await api().printWindow({ html: printRef.current.innerHTML }));
            })}>
              <Printer size={15} /> Print Credit Note
            </Button>
            {can('salesReturns.cancel') && note.status === 'POSTED' && cancelReason === null && (
              <Button variant="danger" disabled={busy} onClick={() => setCancelReason('')}>
                <XCircle size={15} /> Cancel Return
              </Button>
            )}
          </>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
        <RecordDetailsCard
          title="Document & Invoice Details"
          items={[
            { label: 'Credit Note No.', value: note.returnNumber || '—' },
            { label: 'Original Invoice', value: note.invoiceNumber },
            { label: 'Return Date', value: formatDateDisplay(note.returnDate) },
            { label: 'Customer', value: note.customerName },
          ]}
        />
        <RecordDetailsCard
          title="Reason & Refund Details"
          items={[
            { label: 'Return Reason', value: note.reason },
            { label: 'Refund Mode', value: refundLabels[note.refundMode] },
            { label: 'Refund Reference', value: note.refundReference || '—' },
            { label: 'Notes', value: note.notes || '—' },
            ...(note.cancellationReason ? [{ label: 'Cancellation Reason', value: note.cancellationReason }] : []),
          ]}
        />
        <RecordDetailsCard
          title="System & Audit Information"
          items={[
            { label: 'Created Date & Time', value: formatDateTimeDisplay(note.createdAt) },
            { label: 'Posted Date & Time', value: formatDateTimeDisplay(note.postedAt) },
            { label: 'Last Updated', value: formatDateTimeDisplay(note.updatedAt) },
            ...(note.cancelledAt ? [{ label: 'Cancelled Date & Time', value: formatDateTimeDisplay(note.cancelledAt) }] : []),
          ]}
        />
      </div>

      <div className="sv-tx-layout">
        <div className="sv-tx-main">
          <PageSection title="Returned Products">
            <div className="sv-table-wrap">
              <table className="sv-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>HSN</th>
                    <th className="sv-num">Qty</th>
                    <th>Condition</th>
                    <th className="sv-num">Taxable</th>
                    <th className="sv-num">GST / Cess</th>
                    <th className="sv-num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {note.lines.map((line) => (
                    <tr key={line.id}>
                      <td style={{ fontWeight: 600 }}>{line.productNameSnapshot}</td>
                      <td>{line.hsnSnapshot || '—'}</td>
                      <td className="sv-num">{line.returnedQty} {line.unitSnapshot}</td>
                      <td>
                        <StatusBadge
                          status={line.itemCondition === 'DAMAGED' ? 'Damaged' : 'Resaleable'}
                          tone={line.itemCondition === 'DAMAGED' ? 'warning' : 'success'}
                        />
                      </td>
                      <td className="sv-num">{money(line.taxableAmount)}</td>
                      <td className="sv-num">{money(line.cgstAmount + line.sgstAmount + line.igstAmount + line.cessAmount)}</td>
                      <td className="sv-num" style={{ fontWeight: 600 }}>{money(line.lineTotal + line.roundOff)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PageSection>
        </div>
        <aside className="sv-tx-summary">
          <ReturnTotals totals={note} />
        </aside>
      </div>

      {cancelReason !== null && (
        <PageSection title="Cancel Sales Return" description="Reverses stock restock, ledger credit, and refund entries.">
          <form onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              setNote(unwrap(await api().cancelSalesReturn(note.id, cancelReason, note.version)));
              setCancelReason(null);
              setRevision((value) => value + 1);
              setSuccess('Sales return cancelled.');
            });
          }}>
            <FormField label="Cancellation reason" required>
              <Input required maxLength={500} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
            </FormField>
            <FormActionFooter>
              <Button disabled={busy} onClick={() => setCancelReason(null)}>Keep Return</Button>
              <Button type="submit" variant="danger" disabled={busy || !cancelReason.trim()}>Confirm Cancellation</Button>
            </FormActionFooter>
          </form>
        </PageSection>
      )}

      <PageSection title="Return Activity Timeline">
        <ActivityTimeline
          items={[
            ...(note.createdAt
              ? [{
                  id: 'created',
                  action: 'Sales Return Draft Created',
                  status: 'DRAFT',
                  timestamp: note.createdAt,
                  reference: note.invoiceNumber,
                  tone: 'info' as const,
                }]
              : []),
            ...(note.postedAt
              ? [{
                  id: 'posted',
                  action: 'Credit Note Posted',
                  status: 'POSTED',
                  timestamp: note.postedAt,
                  reference: note.returnNumber || undefined,
                  description: `${note.reason} · ${refundLabels[note.refundMode]}`,
                  tone: 'success' as const,
                }]
              : []),
            ...(note.cancelledAt
              ? [{
                  id: 'cancelled',
                  action: 'Sales Return Cancelled',
                  status: 'CANCELLED',
                  timestamp: note.cancelledAt,
                  description: note.cancellationReason || undefined,
                  tone: 'danger' as const,
                }]
              : []),
          ]}
        />
      </PageSection>

      {/* Hidden printable credit note markup preserved for printWindow */}
      <div ref={printRef} style={{ display: 'none' }} aria-hidden="true">
        <h2>{shop.name} · Credit Note {note.returnNumber}</h2>
        {shop.gstNumber && <p>GSTIN {shop.gstNumber}</p>}
        {(shop.billingAddress || shop.address) && <p>{shop.billingAddress || shop.address}</p>}
        <p>Invoice {note.invoiceNumber} · {note.customerName} · {note.returnDate} · {note.status}</p>
        <p>{note.reason} · {refundLabels[note.refundMode]}{note.refundReference && ` · ${note.refundReference}`}</p>
        {note.notes && <p>{note.notes}</p>}
        {note.cancellationReason && <p>Cancellation reason · {note.cancellationReason}</p>}
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th>Item</th><th>HSN</th><th>Qty</th><th>Condition</th><th>Taxable</th><th>GST / Cess</th><th>Amount</th></tr></thead>
          <tbody>{note.lines.map((line) => <tr key={line.id}>
            <td>{line.productNameSnapshot}</td><td>{line.hsnSnapshot}</td><td>{line.returnedQty} {line.unitSnapshot}</td>
            <td>{line.itemCondition === 'DAMAGED' ? 'Damaged' : 'Resaleable'}</td><td>{money(line.taxableAmount)}</td>
            <td>{money(line.cgstAmount + line.sgstAmount + line.igstAmount + line.cessAmount)}</td>
            <td>{money(line.lineTotal + line.roundOff)}</td>
          </tr>)}</tbody>
        </table>
        <p>Subtotal: {money(note.subtotal)} | Discount: {money(note.discountTotal)} | Taxable: {money(note.taxableAmount)} | CGST: {money(note.cgstTotal)} | SGST: {money(note.sgstTotal)} | IGST: {money(note.igstTotal)} | Cess: {money(note.cessTotal)} | Round off: {money(note.roundOff)} | Credit note total: {money(note.grandTotal)}</p>
      </div>
    </>}
  </PageLayout>;
}

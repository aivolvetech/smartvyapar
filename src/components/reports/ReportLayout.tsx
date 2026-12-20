import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useEffect, useId, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Play, RotateCcw, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ReportCell, ReportColumn, ReportDocument, ReportId, ReportPage, ReportReference, ReportRequest, ReportRow } from '../../../shared/models/report-workspace';
import { REPORT_VIEWS } from '../../../shared/models/report-workspace';
import { Button, DatePicker, EmptyState, ErrorState, FormField, Input, LoadingState, Modal, Pagination, Select, StatusBadge, SummaryCard, Toast, formatDateDisplay, formatDateTimeDisplay } from '../ui';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const quantity = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 });

export function reportValue(value: ReportCell | undefined, format?: ReportColumn['format']) {
  if (value == null || value === '') return '—';
  if (format === 'money' && typeof value === 'number') return currency.format(value);
  if (format === 'quantity' && typeof value === 'number') return quantity.format(value);
  if (format === 'status') return <StatusBadge status={String(value)} />;
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return formatDateDisplay(value);
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(value.trim())) return formatDateTimeDisplay(value);
  }
  return value;
}

function MovementBadge({label,incoming}:{label:string;incoming:boolean}) {
  const [color,background] = /Cancelled|Reversal/.test(label) ? ['#92400e','#fef3c7']
    : /Transfer/i.test(label) ? ['#1d4ed8','#dbeafe']
    : incoming ? ['#047857','#d1fae5'] : ['#b91c1c','#fee2e2'];
  return <span style={{color,background,borderRadius:16,padding:'4px 9px',fontWeight:600}}>{label}</span>;
}

interface TableProps {
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: ReportPage['totals'];
  compactLedger?: boolean;
  sort?: string;
  direction?: ReportRequest['direction'];
  onSort?: (key: string) => void;
  onDocument?: (reference: ReportReference) => void;
}

export function ReportTable({ columns: allColumns, compactLedger, rows, totals, sort, direction, onSort, onDocument }: TableProps) {
  const ledger = allColumns.some(c=>c.key==='movementValue');
  const columns = compactLedger ? allColumns.filter(c=>!['product','sku','branch','posted'].includes(c.key)) : allColumns;
  const hasTotals = totals && Object.values(totals).some((value) => value != null);
  return <div className="sv-table-wrap sv-report-table" style={ledger?{overflowX:"auto"}:undefined} tabIndex={0} aria-label="Report results">
    <table style={ledger?{minWidth:compactLedger?1100:1570,tableLayout:'auto'}:undefined} className={columns.some(c=>c.key==='otherIn') ? 'sv-table sv-item-movement-table' : 'sv-table'}>
      <thead><tr>{columns.map((column) => {
        const active = column.key === sort;
        const Icon = active ? direction === 'ASC' ? ArrowUp : ArrowDown : ArrowUpDown;
        return <th scope="col" key={column.key}
          className={column.format === 'money' || column.format === 'quantity' ? 'sv-num' : undefined}
          aria-sort={onSort ? active ? direction === 'ASC' ? 'ascending' : 'descending' : 'none' : undefined}>
          {onSort ? <button className="sv-master-sort" type="button" onClick={() => onSort(column.key)}>
            {column.label}<Icon size={13} aria-hidden="true" />
          </button> : column.label}
        </th>;
      })}</tr></thead>
      <tbody>{rows.map((row, index) => {
        const reference = row.reference;
        return <tr key={(reference?.id ?? 'group') + ':' + index}>{columns.map((column) =>
          <td key={column.key} style={ledger?{
            whiteSpace:['product','reason'].includes(column.key)?'normal':'nowrap',
            minWidth:column.key==='product'?175:column.key==='reason'?140:undefined,
            color:['closing','opening'].includes(column.key)&&Number(row.values[column.key])<0?'#b91c1c':undefined,
            fontWeight:['closing','opening'].includes(column.key)&&Number(row.values[column.key])<0?700:undefined
          }:undefined} data-report-key={column.key} className={column.format === 'money' || column.format === 'quantity' ? 'sv-num' : undefined}>
            {compactLedger && column.key==='date'
              ? <>{reportValue(row.values.date)}<div style={{fontSize:12,color:'var(--sv-text-secondary)'}}>Posted {reportValue(row.values.posted)}</div></>
              : compactLedger && column.key==='location'
              ? <>{row.values.location}<div style={{fontSize:12,color:'var(--sv-text-secondary)'}}>{row.values.branch}</div></>
              : ledger && column.key==='type'
              ? <MovementBadge label={String(row.values.type)} incoming={Number(row.values.stockIn)>0}/>
              : column.document && reference && onDocument
              ? <button type="button" className="sv-doc-link" onClick={() => onDocument(reference)}>
                {reportValue(row.values[column.key], column.format)}
              </button> : reportValue(row.values[column.key], column.format)}
          </td>)}</tr>;
      })}</tbody>
      {hasTotals && <tfoot><tr>{columns.map((column, index) => index === 0
        ? <th scope="row" key={column.key}>Filtered total</th>
        : <td className={column.total ? 'sv-num' : undefined} key={column.key}>
          {column.total && reportValue(totals?.[column.key], column.format)}
        </td>)}</tr></tfoot>}
    </table>
  </div>;
}

export function DocumentDialog({ reference, onClose }: { reference: ReportReference; onClose: () => void }) {
  const [detail, setDetail] = useState<ReportDocument>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    window.smartVyapar.getReportDocument(reference).then((response) => {
      if (!current) return;
      if (!response.success || !response.data) throw new Error(response.error || 'Could not load document.');
      setDetail(response.data);
    }).catch((problem: Error) => { if (current) setError(problem.message); });
    return () => { current = false; };
  }, [reference]);
  return <Modal open title={detail?.title || 'Document Details'} maxWidth={960} onClose={onClose}>
    {error && <ErrorState message={error} />}
    {!error && !detail && <LoadingState message="Loading document…" />}
    {detail && <>
      <dl className="sv-report-doc-fields">{detail.fields.map((field) => <div key={field.label}>
        <dt>{field.label}</dt><dd>{reportValue(field.value,field.format)}</dd>
      </div>)}</dl>
      {detail.lines && <ReportTable columns={detail.lines.columns} rows={detail.lines.rows} />}
    </>}
  </Modal>;
}

function AgingChart({ rows }: { rows: ReportRow[] }) {
  const buckets = [
    ['current','Current','#2563EB'], ['days30','1–30 days','#0EA5E9'], ['days60','31–60 days','#0F766E'],
    ['days90','61–90 days','#B45309'], ['days91','91+ days','#BE123C'], ['undated','No due date','#64748B'],
  ];
  const visible = buckets.filter(([key]) => rows.some((row) => Number(row.values[key]) > 0));
  if (!visible.length) return null;
  return <section className="sv-card">
    <h3 className="sv-section-title">Invoice Aging by Party Type</h3>
    <div style={{ height: 240, minWidth: 0 }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={rows.map((row) => row.values)}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="partyType" />
          <YAxis width="auto" tickFormatter={(value) => currency.format(Number(value))} />
          <Tooltip formatter={(value) => currency.format(Number(value))} />
          <Legend />
          {visible.map(([key,label,color]) => <Bar key={key} dataKey={key} name={label} stackId="aging" fill={color} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  </section>;
}

function monthStart() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

interface Props { onLastPosted?: (value:string|undefined)=>void; report: ReportId; initialView?: string; productId?: string; fixedView?: boolean }

export default function ReportLayout({ onLastPosted, report, initialView, productId, fixedView = false }: Props) {
  const can = useWorkspaceAccess();
  const views = REPORT_VIEWS[report];
  const filterId = useId();
  const [applied, setApplied] = useState<ReportRequest>(() => ({
    report, view: initialView ?? views[0].key, productId, page: 1,
    ...(initialView==='movement'?{sort:'date',direction:'ASC' as const}:{}),
    dateFrom: productId ? undefined : monthStart(),
  }));
  const [draft, setDraft] = useState(applied);
  const [result, setResult] = useState<ReportPage>();
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const [openDocument, setOpenDocument] = useState<ReportReference>();
  const view = views.find((item) => item.key === draft.view)!;
  const movementSummary = report === 'stock' && draft.view === 'movement-summary';
  const partyFilter = !['stock','stock-transfer','stock-adjustment'].includes(report);
  const salespersonFilter = report === 'sales' || report === 'collection';
  const filtersChanged = (['dateFrom','dateTo','search','party','salesperson','paymentMode','brand','category','movement'] as const)
    .some((key) => (draft[key] ?? '') !== (applied[key] ?? ''));
  const page = Math.min(applied.page ?? 1, Math.max(1, Math.ceil((result?.totalRows ?? 0) / (result?.pageSize ?? 25))));

  useEffect(() => {
    if (view.pending) return;
    let current = true;
    setError('');
    setExportError('');
    setLoading(true);
    setResult(undefined);
    Promise.resolve().then(() => window.smartVyapar.readReportWorkspace(applied)).then((response) => {
      if (!current) return;
      if (!response.success || !response.data) throw new Error(response.error || 'Could not run report.');
      setResult(response.data);
      onLastPosted?.(response.data.lastPostedAt);
    }).catch((problem: Error) => { if (current) setError(problem.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [applied, refresh, view.pending]);

  async function exportReport(format: 'csv' | 'xlsx') {
    setExporting(true);
    setExportError('');
    try {
      const response = await window.smartVyapar.exportReportWorkspace(applied, format);
      if (!response.success) throw new Error(response.error || 'Could not export report.');
      if (response.data?.saved) setNotice('Report exported.');
    } catch (problem) {
      setExportError(problem instanceof Error ? problem.message : 'Could not export report.');
    } finally {
      setExporting(false);
    }
  }

  function activate(next: ReportRequest) {
    const normalized:ReportRequest = { ...next, page:1, sort:next.view==='movement'?'date':undefined,
      direction:next.view==='movement'?'ASC':undefined };
    setResult(undefined);
    setDraft(normalized);
    setApplied(normalized);
  }

  return <section className="sv-report-workspace">
    {(!view.pending || (!fixedView && views.length > 1)) && <form className="sv-report-filters" onSubmit={(event) => {
      event.preventDefault(); setApplied({ ...draft, sort: applied.sort, direction: applied.direction, page: 1 });
    }}>
      {!fixedView && views.length > 1 && <FormField label="View" htmlFor={filterId + '-view'}>
        <Select id={filterId + '-view'} value={draft.view} onChange={(event) => activate({ ...draft, view: event.target.value })}>
          {views.map((item) => <option key={item.key} value={item.key}>{item.label}{item.pending ? ' · Pending' : ''}</option>)}
        </Select>
      </FormField>}
      {!view.pending && <>
        {view.dates && <>
          <FormField label="From" htmlFor={filterId + '-from'}><DatePicker id={filterId + '-from'} value={draft.dateFrom || ''}
            onChange={(event) => setDraft({ ...draft, dateFrom: event.target.value })} /></FormField>
          <FormField label="Through" htmlFor={filterId + '-through'}><DatePicker id={filterId + '-through'} value={draft.dateTo || ''}
            min={draft.dateFrom || undefined} onChange={(event) => setDraft({ ...draft, dateTo: event.target.value })} /></FormField>
        </>}
        <FormField label="Search" htmlFor={filterId + '-search'}><Input id={filterId + '-search'} type="search" maxLength={250}
          placeholder="Search within this report" value={draft.search || ''}
          onChange={(event) => setDraft({ ...draft, search: event.target.value })} /></FormField>
        {movementSummary && <>
          <FormField label="Brand"><Input value={draft.brand||''} onChange={e=>setDraft({...draft,brand:e.target.value})} placeholder="All brands"/></FormField>
          <FormField label="Category"><Input value={draft.category||''} onChange={e=>setDraft({...draft,category:e.target.value})} placeholder="All categories"/></FormField>
          <FormField label="Movement"><Select value={draft.movement||'ALL'} onChange={e=>setDraft({...draft,movement:e.target.value as ReportRequest['movement']})}><option value="ALL">All items</option><option value="WITH">With movement</option><option value="WITHOUT">Without movement</option></Select></FormField>
        </>}
        {partyFilter && <FormField label={report === 'purchase' ? 'Supplier' : report === 'sales' || report === 'collection' ? 'Customer' : 'Party'} htmlFor={filterId + '-party'}>
          <Input id={filterId + '-party'} maxLength={250} value={draft.party || ''} placeholder="Name"
            onChange={(event) => setDraft({ ...draft, party: event.target.value })} />
        </FormField>}
        {salespersonFilter && <FormField label="Salesperson" htmlFor={filterId + '-salesperson'}>
          <Input id={filterId + '-salesperson'} maxLength={250} value={draft.salesperson || ''}
            onChange={(event) => setDraft({ ...draft, salesperson: event.target.value })} />
        </FormField>}
        {report === 'collection' && <FormField label="Payment mode" htmlFor={filterId + '-payment-mode'}>
          <Select id={filterId + '-payment-mode'} value={draft.paymentMode || ''}
            onChange={(event) => setDraft({ ...draft, paymentMode: event.target.value })}>
            <option value="">All modes</option>
            {['CASH','UPI','CARD','BANK_TRANSFER','CHEQUE','NEFT','RTGS','IMPS'].map((mode) =>
              <option key={mode} value={mode}>{mode.replaceAll('_',' ')}</option>)}
          </Select>
        </FormField>}
        <div className="sv-report-actions">
          <Button type="submit" variant="primary" disabled={loading}><Play size={15} /> Run Report</Button>
          <Button onClick={() => activate({ report, view: draft.view, productId })}><X size={15} /> Clear Filters</Button>
          <Button disabled={loading} onClick={() => setRefresh((value) => value + 1)}><RotateCcw size={15} /> Refresh</Button>
          <Button disabled={!can('reports.export') || loading || exporting || filtersChanged || !result?.totalRows} onClick={() => void exportReport('csv')}>
            <Download size={15} /> CSV
          </Button>
          <Button disabled={!can('reports.export') || loading || exporting || filtersChanged || !result?.totalRows} onClick={() => void exportReport('xlsx')}>
            <Download size={15} /> Excel
          </Button>
        </div>
      </>}
    </form>}
    {!view.pending && filtersChanged && <p className="sv-report-note">Run the report to apply your filter changes.</p>}
    {view.pending ? <EmptyState title={view.label + ' is pending'} description={view.pending} /> : <>
      {error && <ErrorState message={error} onRetry={() => setRefresh((value) => value + 1)} />}
      {exportError && <ErrorState message={exportError} />}
      {loading && <LoadingState message="Running report…" />}
      {result && <>
        {result.metrics.length > 0 && <div className="sv-report-metrics">{result.metrics.map((metric) =>
          <SummaryCard key={metric.label} label={metric.label} value={reportValue(metric.value,metric.format)} />)}</div>}
        {result.note && <p className="sv-report-note">{result.note}</p>}
        {report === 'outstanding' && applied.view === 'aging' && <AgingChart rows={result.rows} />}
        {result.rows.length ? <>
          <ReportTable compactLedger={!!productId && report==='stock' && applied.view==='movement'} columns={result.columns} rows={result.rows} totals={result.totals} sort={applied.sort}
            direction={applied.direction} onDocument={setOpenDocument} onSort={(key) => setApplied((current) => ({
              ...current, sort: key, direction: current.sort === key && current.direction === 'ASC' ? 'DESC' : 'ASC', page: 1,
            }))} />
          {result.totalRows > result.pageSize && <Pagination page={page} totalItems={result.totalRows}
            totalPages={Math.ceil(result.totalRows / result.pageSize)}
            onPageChange={(next) => setApplied((current) => ({ ...current, page: next }))} />}
        </> : <EmptyState title="No matching records" description="Try a different date range or clear the filters." />}
      </>}
    </>}
    <Toast message={notice} onDismiss={() => setNotice('')} />
    {openDocument && <DocumentDialog reference={openDocument} onClose={() => setOpenDocument(undefined)} />}
  </section>;
}


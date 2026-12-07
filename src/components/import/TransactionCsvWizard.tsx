import { useState } from 'react';
import {
  PURCHASE_CSV_COLUMNS, PURCHASE_CSV_REQUIRED, SALES_CSV_COLUMNS, SALES_CSV_REQUIRED,
  TransactionCsvRequest, TransactionCsvResult,
} from '../../../shared/types/transaction-csv';
import { IPCResponse } from '../../../shared/types/ipc';
import { saveCsv } from './saveCsv';

export default function TransactionCsvWizard({ kind, onOpen }: { kind: 'purchase' | 'sales'; onOpen: (id: string) => void }) {
  const purchase = kind === 'purchase';
  const columns: readonly string[] = purchase ? PURCHASE_CSV_COLUMNS : SALES_CSV_COLUMNS;
  const required: readonly string[] = purchase ? PURCHASE_CSV_REQUIRED : SALES_CSV_REQUIRED;
  const invoke: (request: TransactionCsvRequest) => Promise<IPCResponse<TransactionCsvResult>> =
    purchase ? window.smartVyapar.purchaseCsv : window.smartVyapar.salesOrderCsv;
  const document = purchase ? 'invoice' : 'order';
  const title = purchase ? 'Import Purchase CSV' : 'Import Sales CSV';
  const [file, setFile] = useState<{ name: string; csv: string; headers: string[] }>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [result, setResult] = useState<TransactionCsvResult>();
  const [skipBlocked, setSkipBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState('');
  const groups = result?.groups ?? [];
  const blocked = groups.filter(group => group.error);
  const rowCount = groups.reduce((total, group) => total + group.rows.length, 0);
  const invalidRows = blocked.reduce((total, group) => total + group.rows.filter(row => row.error).length, 0);

  async function select(upload: File) {
    setFile(undefined);
    setResult(undefined);
    setFinished(false);
    setSkipBlocked(false);
    setError('');
    setBusy(true);
    try {
      if (!/\.csv$/i.test(upload.name) || upload.size > 2_000_000) throw new Error('Select a CSV file up to 2 MB.');
      const csv = await upload.text();
      const response = await invoke({ csv });
      if (!response.success || !response.data) throw new Error(response.error || 'CSV could not be read.');
      const { headers } = response.data;
      setFile({ name: upload.name, csv, headers });
      setMapping(Object.fromEntries(columns.map(column => [
        column, headers.find(header => header.toLowerCase() === column.toLowerCase()) ?? '',
      ])));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function run(importDrafts: boolean, postPurchases = false) {
    if (!file) return;
    if (postPurchases) {
      const ready = groups.filter(group => !group.error);
      const quantity = ready.flatMap(group => group.rows).reduce((total, row) => total + Number(row.quantity), 0);
      const amount = ready.reduce((total, group) => total + (group.total ?? 0), 0);
      if (!window.confirm(`Post ${ready.length} purchase invoices for INR ${amount.toFixed(2)}? Total quantity across listed units: ${quantity}. This adds stock and updates supplier outstanding.`)) return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await invoke({ csv: file.csv, mapping, importDrafts, skipBlocked, postPurchases });
      if (!response.success || !response.data) throw new Error(response.error || 'CSV processing failed.');
      setResult(response.data);
      setFinished(importDrafts);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  function downloadErrors() {
    saveCsv(`${kind}_import_errors.csv`, [
      ['CSV Record', 'Reference', purchase ? 'Supplier' : 'Retailer', 'Product', 'Quantity', 'Error'],
      ...blocked.flatMap(group => group.rows.map(row => [
        row.rowNumber, row.reference, row.party, row.product, row.quantity, row.error || group.error || '',
      ])),
    ]);
  }

  return <section aria-label={title} className="card-surface">
    <h2>{title}</h2>
    <p>Review grouped {document}s before creating drafts.</p>
    <div className="module-toolbar">
    <button className="app-btn" type="button" onClick={() => saveCsv(`${kind}_import_template.csv`, [[...columns]])}>Download CSV Template</button>
    <label> Upload CSV <input aria-label="Upload CSV" type="file" accept=".csv,text/csv" disabled={busy} onChange={event => {
      const upload = event.target.files?.[0];
      event.target.value = '';
      if (upload) void select(upload);
    }} /></label>
    </div>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Processing CSV…</p>}
    {file && <details open={!result} className="csv-mapping">
      <summary>Map columns for {file.name}</summary>
      <fieldset disabled={busy}>
      <div className="csv-mapping-grid">
        {columns.map(column => <label key={column}>
          {column}{required.includes(column) ? ' *' : ''}
          <select className="form-input" value={mapping[column]} onChange={event => {
            setMapping({ ...mapping, [column]: event.target.value });
            setResult(undefined);
            setFinished(false);
            setSkipBlocked(false);
          }}>
            <option value="">Select column</option>
            {file.headers.map(header => <option key={header}>{header}</option>)}
          </select>
        </label>)}
      </div>
      <button className="app-btn btn-primary" type="button" onClick={() => void run(false)}>Validate and Preview</button>
      </fieldset>
    </details>}
    {result && <>
      <p role="status">{rowCount} rows · {invalidRows} row errors · {groups.length} {document}s · {blocked.length} blocked · {groups.filter(group => group.duplicate).length} duplicates</p>
      {finished && <p role="status">{groups.filter(group => group.draftId).length} drafts created. {purchase && `${groups.filter(group => group.postedId).length} invoices posted.`}</p>}
      <div className="module-toolbar">
      {!!blocked.length && <button className="app-btn" type="button" onClick={downloadErrors}>Download Errors</button>}
      {!!blocked.length && !finished && <label>
        <input type="checkbox" checked={skipBlocked} onChange={event => setSkipBlocked(event.target.checked)} /> Skip blocked {document}s
      </label>}
      {!finished && <button className="app-btn btn-primary" type="button" disabled={busy || groups.length === blocked.length || (!!blocked.length && !skipBlocked)}
        onClick={() => void run(true)}>Import Valid {purchase ? 'Invoices' : 'Orders'} as Drafts</button>}
      {purchase && !finished && <button className="app-btn" type="button" disabled={busy || groups.length === blocked.length || (!!blocked.length && !skipBlocked)}
        onClick={() => void run(true, true)}>Import and Post</button>}
      </div>
      <div style={{ overflow: 'auto', maxHeight: 480 }}>
        <table className="data-table">
          <thead><tr>{['CSV Record', 'Reference', purchase ? 'Supplier' : 'Retailer', 'Product', 'Quantity', 'Amount', 'Status', 'Details'].map(label => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{groups.flatMap(group => group.rows.map(row => <tr key={row.rowNumber}>
            <td>{row.rowNumber}</td><td>{row.reference}</td><td>{row.party}</td><td>{row.product}</td>
            <td>{row.quantity}</td><td>{row.amount?.toFixed(2)}</td>
            <td>{group.duplicate ? 'Duplicate' : group.error ? 'Blocked' : group.postedId ? 'Posted' : group.draftId ? 'Imported' : 'Valid'}</td>
            <td>{row.error || group.error || ((group.postedId || group.draftId) &&
              <button type="button" onClick={() => onOpen((group.postedId || group.draftId)!)}>{group.postedId ? 'Open Purchase' : 'Open Draft'}</button>)}</td>
          </tr>))}</tbody>
        </table>
      </div>
    </>}
  </section>;
}

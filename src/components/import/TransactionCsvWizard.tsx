import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useEffect, DragEvent, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, UploadCloud } from 'lucide-react';
import {
  PURCHASE_CSV_COLUMNS, PURCHASE_CSV_REQUIRED, SALES_CSV_COLUMNS, SALES_CSV_REQUIRED,
  TransactionCsvRequest, TransactionCsvResult, PurchaseTarget, TransactionCsvGroup,
} from '../../../shared/types/transaction-csv';
import type { SupplierListResult } from '../../../shared/models/supplier-purchase';
import { SearchableSelect } from '../ui/Controls';
import { useTransactionLocations } from '../ui/useTransactionLocations';
import { IPCResponse } from '../../../shared/types/ipc';
import { saveCsv } from './saveCsv';
import {
  Button, ConfirmationDialog, DataTable, EmptyState, ErrorState, FormField, LoadingState, Select, StatusBadge,
  SummaryCard,
} from '../ui';

const STEPS = [
  '1. Upload File',
  '2. Map Columns',
  '3. Validate Data',
  '4. Preview Documents',
  '5. Import',
  '6. Result',
];

export default function TransactionCsvWizard({
  kind,
  onOpen,
}: {
  kind: 'purchase' | 'sales';
  onOpen: (id: string) => void;
}) {
  const can = useWorkspaceAccess();
  const purchase = kind === 'purchase';
  const columns: readonly string[] = purchase ? PURCHASE_CSV_COLUMNS : SALES_CSV_COLUMNS;
  const required: readonly string[] = purchase ? PURCHASE_CSV_REQUIRED : SALES_CSV_REQUIRED;
  const invoke: (request: TransactionCsvRequest) => Promise<IPCResponse<TransactionCsvResult>> =
    purchase ? window.smartVyapar.purchaseCsv : window.smartVyapar.salesOrderCsv;
  const documentLabel = purchase ? 'invoice' : 'order';
  const title = purchase ? 'Import Purchase CSV' : 'Import Sales CSV';

  const [step, setStep] = useState<number>(1);
  const [dragOver, setDragOver] = useState(false);
  const [file, setFile] = useState<{ name: string; size: number; csv: string; headers: string[] }>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [result, setResult] = useState<TransactionCsvResult>();
  const [skipBlocked, setSkipBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState('');
  const [targets,setTargets] = useState<PurchaseTarget[]>([]);
  const [checking,setChecking] = useState(false);
  const [confirmPost, setConfirmPost] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const groups = result?.groups ?? [];
  const blocked = groups.filter((g) => g.error);
  const duplicateCount = groups.filter((g) => g.duplicate).length;
  const rowCount = groups.reduce((total, g) => total + g.rows.length, 0);
  const invalidRows = blocked.reduce((total, g) => total + g.rows.filter((r) => r.error).length, 0);
  const validRows = Math.max(0, rowCount - invalidRows);

  const flatRows = useMemo(
    () =>
      groups.flatMap((group) =>
        group.rows.map((row) => ({
          ...row,
          groupDuplicate: group.duplicate,
          groupError: group.error,
          postedId: group.postedId,
          draftId: group.draftId,
        })),
      ),
    [groups],
  );

  async function select(upload: File) {
    if (busy || checking || confirmPost) return;
    setTargets([]);
    setFile(undefined);
    setResult(undefined);
    setFinished(false);
    setSkipBlocked(false);
    setError('');
    setBusy(true);
    try {
      if (!/\.csv$/i.test(upload.name) || upload.size > 2_000_000) {
        throw new Error('Select a CSV file up to 2 MB.');
      }
      const csv = await upload.text();
      const response = await invoke({ csv });
      if (!response.success || !response.data) {
        throw new Error(response.error || 'CSV could not be read.');
      }
      const { headers } = response.data;
      setFile({ name: upload.name, size: upload.size, csv, headers });
      const mapped:Record<string,string> = Object.fromEntries(columns.map(column=>[
        column,headers.find(header=>header.toLowerCase()===column.toLowerCase()) ?? ''
      ]));
      setMapping(mapped);
      setStep(2);
      // Never silently drop non-template columns or submit on upload.
      if (purchase && required.every(key=>mapped[key]) && headers.every(h=>Object.values(mapped).includes(h))) {
        const preview=await invoke({csv,mapping:mapped,importDrafts:false,postPurchases:false});
        if (!preview.success || !preview.data) throw Error(preview.error || 'Could not validate purchase CSV.');
        setResult(preview.data);
        setStep(4);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function run(importDrafts: boolean, postPurchases = false) {
    if (!file || busy || checking) return;
    setBusy(true);
    setError('');
    if (importDrafts) setStep(5);
    try {
      const response = await invoke({
        csv: file.csv,
        purchaseTargets:purchase && importDrafts ? groups.flatMap(g=>g.target && !g.error ? [g.target] : []) : undefined,
        approvedPurchaseRows:purchase && importDrafts ? readyGroups.map(g=>g.rows[0].rowNumber) : undefined,
        mapping,
        importDrafts,
        skipBlocked,
        postPurchases,
      });
      if (!response.success || !response.data) {
        throw new Error(response.error || 'CSV processing failed.');
      }
      setResult(response.data);
      setFinished(importDrafts);
      setStep(importDrafts ? 6 : purchase ? 4 : 3);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function recheck(next:PurchaseTarget[]) {
    if (!file || busy || checking || finished) return;
    setChecking(true);
    setError('');
    setSkipBlocked(false);
    try {
      const response=await invoke({csv:file.csv,mapping,purchaseTargets:next,importDrafts:false,postPurchases:false});
      if (!response.success || !response.data) throw Error(response.error || 'Could not refresh preview.');
      setTargets(next);
      setResult(response.data);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not refresh preview.');
    } finally { setChecking(false); }
  }

  function downloadErrors() {
    saveCsv(`${kind}_import_errors.csv`, [
      ['CSV Record', 'Reference', purchase ? 'Supplier' : 'Retailer', 'Product', 'Quantity', 'Error'],
      ...blocked.flatMap((group) =>
        group.rows.map((row) => [
          row.rowNumber,
          row.reference,
          row.party,
          row.product,
          row.quantity,
          row.error || group.error || '',
        ]),
      ),
    ]);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) void select(dropped);
  }

  const readyGroups = groups.filter((g) => !g.error);
  const readyAmount = readyGroups.reduce((sum, g) => sum + (g.total ?? 0), 0);

  return (
    <section aria-label={title} className="sv-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h2 className="sv-section-title">{title}</h2>
          <p className="sv-section-sub" style={{ marginBottom: 0 }}>
            {purchase ? 'Upload a CSV, review the invoices, then save drafts or submit.' :
              'Follow the 6-step wizard to map, validate, preview grouped orders, and import.'}
          </p>
        </div>
        <Button onClick={() => saveCsv(`${kind}_import_template.csv`, [[...columns]])}>
          <Download size={15} />
          <span>Download CSV Template</span>
        </Button>
      </div>

      {!purchase && <div className="sv-stepper" aria-label="Import steps">
        {STEPS.map((label, idx) => {
          const num = idx + 1;
          const active = step === num;
          const done = step > num || (num === 6 && finished);
          return (
            <div key={label} className={`sv-step${active ? ' is-active' : ''}${done ? ' is-done' : ''}`}>
              {done ? <CheckCircle2 size={14} /> : null}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
            </div>
          );
        })}
      </div>}

      <ErrorState message={error} />

      {purchase && file && result && !busy ? (
        <div className="sv-page-actions" style={{flexWrap:'wrap',gap:10}}>
          <strong>{file.name}</strong>
          {!finished && <Button disabled={checking} onClick={()=>{setTargets([]);setResult(undefined);setSkipBlocked(false);setStep(2);}}>Edit Mapping</Button>}
          <Button disabled={checking} onClick={()=>{setFile(undefined);setFinished(false);setResult(undefined);setStep(1);setError('');}}>
            {finished?'Import Another CSV':'Change File'}
          </Button>
        </div>
      ) : (
      <div
        className={`sv-dropzone${dragOver ? ' is-dragover' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
        }}
      >
        <input
          ref={fileInputRef}
          aria-label="Upload CSV"
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          style={{ display: 'none' }}
          onChange={(event) => {
            const upload = event.target.files?.[0];
            event.target.value = '';
            if (upload) void select(upload);
          }}
        />
        <UploadCloud size={28} color="#2563EB" style={{ marginBottom: 8 }} />
        <div style={{ fontWeight: 700, fontSize: 15, color: '#0F172A' }}>
          {file ? `${file.name} (${(file.size / 1024).toFixed(1)} KB)` : 'Drag & drop CSV file here, or click to browse'}
        </div>
        <div style={{ fontSize: 13, color: '#64748B', marginTop: 4 }}>
          Supports `.csv` files up to 2 MB. Grouped by {purchase ? 'supplier invoice' : 'order reference'}.
        </div>
      </div>)}

      {busy && (
        <div style={{ marginTop: 16 }}>
          <LoadingState message={step === 5 ? 'Importing validated documents…' : 'Processing CSV…'} />
        </div>
      )}

      {/* Step 2: Map Columns */}
      {file && !busy && (!purchase || !result) && (
        <div style={{ marginTop: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 className="sv-section-title" style={{ margin: 0 }}>
              <FileSpreadsheet size={16} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              Map Columns — {file.name}
            </h3>
            <Button variant="primary" disabled={busy} onClick={() => void run(false)}>
              Validate &amp; Preview
            </Button>
          </div>
          <div className="sv-form-grid">
            {columns.map((column) => (
              <FormField key={column} label={column} required={required.includes(column)}>
                <Select
                  value={mapping[column] ?? ''}
                  onChange={(event) => {
                    setMapping({ ...mapping, [column]: event.target.value });
                    setResult(undefined);
                    setFinished(false);
                    setSkipBlocked(false);
                    setStep(2);
                  }}
                >
                  <option value="">Select CSV column</option>
                  {file.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </Select>
              </FormField>
            ))}
          </div>
        </div>
      )}

      {/* Steps 3-6: Validation, Preview, Import & Result */}
      {result && !busy && (
        <div style={{ marginTop: 22 }}>
          <div className="sv-kpi-grid">
            <SummaryCard label="Total Records" value={rowCount} />
            <SummaryCard label="Valid Records" value={validRows} />
            <SummaryCard label="Invalid Records" value={invalidRows} />
            <SummaryCard label="Duplicate Groups" value={duplicateCount} />
            <SummaryCard label="Document Groups" value={groups.length} hint={`${blocked.length} blocked`} />
          </div>

          {finished && (
            <div className="sv-alert sv-alert-success" role="status">
              <CheckCircle2 size={18} />
              <span>
                Import completed: {groups.filter((g) => g.draftId).length} drafts created.
                {purchase ? ` ${groups.filter((g) => g.postedId).length} invoices submitted.` : ''}
              </span>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {!purchase && step === 3 && (
                <Button variant="primary" onClick={() => setStep(4)}>
                  Continue to Document Preview
                </Button>
              )}
              {!!blocked.length && (
                <Button onClick={downloadErrors}>
                  <Download size={14} />
                  <span>Download Error Report</span>
                </Button>
              )}
              {!!blocked.length && !finished && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    disabled={checking}
                    checked={skipBlocked}
                    onChange={(event) => setSkipBlocked(event.target.checked)}
                  />
                  <span>Skip blocked {documentLabel}s ({blocked.length})</span>
                </label>
              )}
            </div>

            {!finished && (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <Button
                  variant="primary"
                  disabled={!can(purchase ? 'purchase.create' : 'salesOrders.create') || busy || checking || groups.length === blocked.length || (!!blocked.length && !skipBlocked)}
                  onClick={() => void run(true)}
                >
                  {purchase ? 'Save as Drafts' : 'Import Valid Orders as Drafts'}
                </Button>
                {purchase && can('purchase.post') && (
                  <Button
                    disabled={!can(purchase ? 'purchase.create' : 'salesOrders.create') || busy || checking || groups.length === blocked.length || (!!blocked.length && !skipBlocked)}
                    onClick={() => setConfirmPost(true)}
                  >
                    Submit Purchases
                  </Button>
                )}
              </div>
            )}
          </div>

          {purchase && !finished && <PurchasePreview groups={groups} targets={targets} checking={checking} onChange={recheck}/>}
          {step >= 4 && (!purchase || finished) && (
            <div style={{ marginBottom: 16 }}>
              <h3 className="sv-section-title" style={{ marginBottom: 8 }}>Grouped Document Preview</h3>
              <DataTable
                columns={[
                  { key: 'reference', header: 'Reference', render: (g) => <strong>{g.rows[0]?.reference || '—'}</strong> },
                  { key: 'party', header: purchase ? 'Supplier' : 'Retailer', render: (g) => g.rows[0]?.party || '—' },
                  { key: 'lines', header: 'Lines', align: 'right', render: (g) => g.rows.length },
                  {
                    key: 'total',
                    header: 'Estimated Total',
                    align: 'right',
                    render: (g) => (g.total != null ? `₹${g.total.toFixed(2)}` : '—'),
                  },
                  {
                    key: 'status',
                    header: 'Group Status',
                    render: (g) => (
                      <StatusBadge
                        status={
                          g.duplicate
                            ? 'DUPLICATE'
                            : g.error
                              ? 'BLOCKED'
                              : g.postedId
                                ? 'POSTED'
                                : g.draftId
                                  ? 'IMPORTED'
                                  : 'VALID'
                        }
                      />
                    ),
                  },
                  {
                    key: 'open',
                    header: 'Action',
                    align: 'right',
                    render: (g) =>
                      g.postedId || g.draftId ? (
                        <Button size="sm" onClick={() => onOpen((g.postedId || g.draftId)!)}>
                          {g.postedId ? 'Open Purchase' : 'Open Draft'}
                        </Button>
                      ) : g.error ? (
                        <span style={{ color: '#DC2626', fontSize: 12.5 }}>{g.error}</span>
                      ) : (
                        <span style={{ color: '#16A34A', fontSize: 12.5 }}>Ready</span>
                      ),
                  },
                ]}
                rows={groups}
                rowKey={(g, i) => `${g.rows[0]?.reference ?? 'grp'}-${i}`}
              />
            </div>
          )}

          <details open={!purchase || !!blocked.length}>
          <summary style={{cursor:'pointer',fontWeight:600,marginBottom:8}}>Row Validation ({rowCount})</summary>
          <DataTable
            columns={[
              { key: 'rowNumber', header: 'CSV Row #', align: 'right', render: (r) => r.rowNumber },
              { key: 'reference', header: 'Reference', render: (r) => r.reference },
              { key: 'party', header: purchase ? 'Supplier' : 'Retailer', render: (r) => r.party },
              { key: 'product', header: 'Product', render: (r) => r.product },
              { key: 'quantity', header: 'Qty', align: 'right', render: (r) => r.quantity },
              {
                key: 'amount',
                header: 'Amount',
                align: 'right',
                render: (r) => (r.amount != null ? `₹${r.amount.toFixed(2)}` : '—'),
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => (
                  <StatusBadge
                    status={
                      r.groupDuplicate
                        ? 'DUPLICATE'
                        : r.groupError || r.error
                          ? 'BLOCKED'
                          : r.postedId
                            ? 'POSTED'
                            : r.draftId
                              ? 'IMPORTED'
                              : 'VALID'
                    }
                  />
                ),
              },
              {
                key: 'details',
                header: 'Error / Details',
                render: (r) =>
                  r.error || r.groupError ? (
                    <span style={{ color: '#DC2626', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <AlertCircle size={13} />
                      <span>{r.error || r.groupError}</span>
                    </span>
                  ) : (
                    <span style={{ color: '#16A34A' }}>Valid</span>
                  ),
              },
            ]}
            rows={flatRows}
            rowKey={(r) => String(r.rowNumber)}
            empty={<EmptyState title="No CSV rows parsed" />}
          />
          </details>
        </div>
      )}

      <ConfirmationDialog
        open={confirmPost}
        title="Import and Submit Purchase Invoices"
        message={`Submit ${readyGroups.length} purchase invoices for ₹${readyAmount.toFixed(2)}? This adds stock and updates supplier outstanding.`}
        confirmLabel="Import & Submit"
        busy={busy}
        onCancel={() => setConfirmPost(false)}
        onConfirm={() => {
          setConfirmPost(false);
          void run(true, true);
        }}
      />
    </section>
  );
}

type PickOption = {value:string;label:string;sublabel:string};

function PurchasePreview({groups,targets,checking,onChange}:{
  groups:TransactionCsvGroup[];targets:PurchaseTarget[];checking:boolean;
  onChange:(next:PurchaseTarget[])=>Promise<void>;
}) {
  const context=useTransactionLocations('allowPurchaseReceipt');
  const [suppliers,setSuppliers]=useState<PickOption[]>([]);
  const [supplierError,setSupplierError]=useState('');
  const [supplier,setSupplier]=useState('');
  const [location,setLocation]=useState('');
  useEffect(()=>{
    let active=true;
    void (async()=>{
      const options:PickOption[]=[];
      for(let page=1;;page++){
        const response:IPCResponse<SupplierListResult>=await (window as any).smartVyapar.getSuppliers({
          page,pageSize:200,sortBy:'name',sortDirection:'ASC',isActive:true
        });
        if(!active) return;
        if(!response.success || !response.data) throw Error(response.error || 'Unable to load suppliers.');
        const {items,pagination}=response.data;
        for(const item of items) if(item.isActive) options.push({value:item.id,label:item.name,sublabel:item.supplierCode});
        if(!items.length || page>=pagination.totalPages) break;
      }
      if(active) setSuppliers(options);
    })().catch(e=>{if(active)setSupplierError(String(e.message || e));});
    return ()=>{active=false;};
  },[]);
  const locations=context.locations.map(l=>({value:l.id,label:l.name,sublabel:l.code}));
  const supplierIds=useMemo(()=>new Set(suppliers.map(o=>o.value)),[suppliers]);
  const change=(field:'supplierId'|'stockLocationId',id:string,firstRow?:number)=>{
    const next=new Map(targets.map(t=>[t.firstRow,t] as const));
    for(const group of groups) {
      const row=group.rows[0].rowNumber;
      if(firstRow!==undefined && row!==firstRow) continue;
      next.set(row,{...next.get(row),firstRow:row,[field]:id});
    }
    void onChange([...next.values()]);
  };
  const money=(n:number)=>n.toLocaleString('en-IN',{style:'currency',currency:'INR'});
  return <div style={{marginBottom:18}}>
    <h3 className="sv-section-title">Purchase Invoice Preview</h3>
    <ErrorState message={supplierError || context.error}/>
    {groups.length>1 && <div style={{display:'flex',alignItems:'end',gap:12,flexWrap:'wrap',margin:'12px 0'}}>
      <FormField label="Supplier">
        <SearchableSelect options={suppliers} value={supplier} onChange={setSupplier} placeholder="Search supplier" disabled={checking}/>
      </FormField>
      <Button disabled={!supplier || checking} onClick={()=>change('supplierId',supplier)}>Apply Supplier to All</Button>
      <FormField label="Receiving Stock Location">
        <SearchableSelect options={locations} value={location} onChange={setLocation} placeholder="Search location" disabled={checking || !context.writable}/>
      </FormField>
      <Button disabled={!location || checking || !context.writable} onClick={()=>change('stockLocationId',location)}>Apply Location to All</Button>
    </div>}
    <p role="status">{checking?'Recalculating tax and totals…':'Check each supplier and receiving location before importing.'}</p>
    <div className="sv-table-wrap" style={{overflow:'auto',maxHeight:'52vh'}}>
      <table className="sv-table" style={{minWidth:920}}>
        <thead><tr><th>Invoice / Date</th><th>Supplier *</th><th>Receiving Stock Location *</th><th>GST / Cess</th><th>Total</th><th>Status</th></tr></thead>
        <tbody>{groups.map(g=>{
          const row=g.rows[0].rowNumber;
          const tax=g.gst;
          return <tr key={row}>
            <td><strong>{g.reference || 'Missing reference'}</strong><br/>{g.invoiceDate} · {g.rows.length} lines</td>
            <td style={{minWidth:190}}>
              <SearchableSelect options={suppliers} value={g.target?.supplierId && supplierIds.has(g.target.supplierId) ? g.target.supplierId : ''}
                placeholder={g.target?.supplierId ? g.party : 'Select supplier'} ariaLabel={'Supplier '+g.reference} disabled={checking}
                onChange={id=>change('supplierId',id,row)}/>
              {!g.target?.supplierId && g.party && <small>CSV · {g.party}</small>}
            </td>
            <td style={{minWidth:205}}>
              <SearchableSelect options={locations} value={locations.some(o=>o.value===g.target?.stockLocationId)?g.target?.stockLocationId || '':''} placeholder="Select location"
                ariaLabel={'Receiving location '+g.reference} disabled={checking || !context.writable}
                onChange={id=>change('stockLocationId',id,row)}/>
              {!g.target?.stockLocationId && g.warehouseCode && <small>CSV · {g.warehouseCode}</small>}
            </td>
            <td>{!tax?'—':<>
              {tax.igst ? <>IGST {money(tax.igst)}</> : <>CGST {money(tax.cgst)}<br/>SGST {money(tax.sgst)}</>}
              {tax.cess>0 && <div>Cess {money(tax.cess)}</div>}
            </>}</td>
            <td>{g.total==null?'—':money(g.total)}</td>
            <td style={{whiteSpace:'normal',maxWidth:225}}>{g.error?<span style={{color:'#b91c1c'}}>{g.error}</span>:<StatusBadge status="Ready" tone="success"/>}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </div>;
}

import { useContext } from 'react';
import { WorkspaceAccess } from '../../navigation/workspaceAccess';
import { allowedMasterImport } from '../../../shared/models/feature-control';
import { DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Barcode, BookOpen, Boxes, Check, CheckCircle2, Download,
  FileSpreadsheet, History, Package, Percent, RefreshCw, RotateCcw, Ruler, Search, Tag,
  Trash2, Truck, UploadCloud, Wallet, Wand2,
} from 'lucide-react';
import {
  ImportColumnDefinition, ImportDuplicatePolicy, ImportJob, ImportJobRow, ImportMapping,
  ImportTransactionMode, ImportType,
} from '../../../shared/types/import';
import {
  DUPLICATE_POLICIES, formatImportTypeLabel, IMPORT_CATALOG, IMPORT_LIMITS, IMPORT_SECTIONS,
  ImportCatalogItem,
} from './importCatalog';
import ImportHistoryView from './ImportHistoryView';
import {
  Button, ConfirmationDialog, EmptyState, ErrorState, FilterBar, FormField, Input, LoadingState,
  Modal, PageHeader, Pagination, SearchableSelect, Select, StatusBadge, StickyActionFooter,
  SummaryCard, Tabs, Toast,
} from '../ui';

type ModuleView = 'LANDING' | 'WIZARD' | 'HISTORY';
type WizardStep = 1 | 2 | 3 | 4 | 5;
type ValidationFilter = 'ALL' | 'VALID' | 'INVALID' | 'DUPLICATE';

const WIZARD_STEPS: { num: WizardStep; label: string }[] = [
  { num: 1, label: '1. Upload File' },
  { num: 2, label: '2. Map Columns' },
  { num: 3, label: '3. Validate' },
  { num: 4, label: '4. Preview' },
  { num: 5, label: '5. Import Result' },
];

const PAGE_SIZE = 20;

function renderCatalogIcon(key: ImportCatalogItem['iconKey']) {
  switch (key) {
    case 'package': return <Package size={20} />;
    case 'barcode': return <Barcode size={20} />;
    case 'tag': return <Tag size={20} />;
    case 'book': return <BookOpen size={20} />;
    case 'truck': return <Truck size={20} />;
    case 'wallet': return <Wallet size={20} />;
    case 'boxes': return <Boxes size={20} />;
    case 'ruler': return <Ruler size={20} />;
    case 'percent': return <Percent size={20} />;
  }
}

function safeParseJson(raw: string | null): Record<string, any> {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, any>;
  } catch {
    return {};
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function BulkImportModule({
  preselectedType,
  onClearPreselect,
}: {
  preselectedType?: ImportType | null;
  onClearPreselect?: () => void;
}) {
  const grants = useContext(WorkspaceAccess);
  const [view, setView] = useState<ModuleView>('LANDING');
  const [step, setStep] = useState<WizardStep>(1);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [selectedType, setSelectedType] = useState<ImportType | null>(null);

  // File & token state
  const [fileToken, setFileToken] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [worksheets, setWorksheets] = useState<string[]>([]);
  const [selectedWorksheet, setSelectedWorksheet] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const dropInputRef = useRef<HTMLInputElement>(null);

  // Job, columns, mapping
  const [currentJob, setCurrentJob] = useState<ImportJob | null>(null);
  const [columns, setColumns] = useState<ImportColumnDefinition[]>([]);
  const [availableHeaders, setAvailableHeaders] = useState<string[]>([]);
  const [sampleRow, setSampleRow] = useState<Record<string, any>>({});
  const [autoMapping, setAutoMapping] = useState<ImportMapping>({});
  const [mapping, setMapping] = useState<ImportMapping>({});

  // Policies
  const [dupPolicy, setDupPolicy] = useState<ImportDuplicatePolicy>('SKIP_DUPLICATES');
  const [txMode, setTxMode] = useState<ImportTransactionMode>('VALID_ROWS_ONLY');

  // Validation & Preview rows
  const [previewRows, setPreviewRows] = useState<ImportJobRow[]>([]);
  const [previewTotal, setPreviewTotal] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [valFilter, setValFilter] = useState<ValidationFilter>('ALL');
  const [valSearch, setValSearch] = useState('');

  // Execution & History
  const [busy, setBusy] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [history, setHistory] = useState<ImportJob[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [confirmStartOpen, setConfirmStartOpen] = useState(false);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);

  // Feedback
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState('');
  const pollRef = useRef<number | null>(null);

  const api = (window as any).smartVyapar;

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await api.getImportHistory({});
      if (res?.success && Array.isArray(res.data)) {
        setHistory(res.data);
      }
    } catch {
      /* Non-blocking */
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  useEffect(() => {
    if (preselectedType) {
      startWizardForType(preselectedType);
      onClearPreselect?.();
    }
  }, [preselectedType]);

  useEffect(() => {
    if (!selectedType) {
      setColumns([]);
      return;
    }
    void api.getImportColumns(selectedType).then((res: any) => {
      if (res?.success && Array.isArray(res.data)) {
        setColumns(res.data);
      }
    });
  }, [selectedType]);

  function resetWizardFiles() {
    setFileToken(null);
    setFileName('');
    setFileSize(0);
    setWorksheets([]);
    setSelectedWorksheet('');
    setCurrentJob(null);
    setAvailableHeaders([]);
    setSampleRow({});
    setAutoMapping({});
    setMapping({});
    setPreviewRows([]);
    setPreviewTotal(0);
    setPageIndex(0);
    setErrorMsg('');
  }

  function startWizardForType(type: ImportType) {
    setSelectedType(type);
    setView('WIZARD');
    setStep(1);
    resetWizardFiles();
    if (type === 'OPENING_STOCK' || type === 'SUPPLIER_OPENING_BALANCE' || type === 'PRODUCT_PRICE') {
      setTxMode('ATOMIC_ALL_OR_NOTHING');
    } else {
      setTxMode('VALID_ROWS_ONLY');
    }
  }

  const downloadTemplate = async () => {
    if (!selectedType) return;
    setErrorMsg('');
    try {
      const res = await api.getImportTemplates(selectedType);
      if (!res?.success) throw new Error(res?.error || 'Could not generate template.');
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `template_${selectedType.toLowerCase()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setToast('CSV template downloaded.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to download template.');
    }
  };

  async function processSelectedToken(data: { token: string; fileName: string; fileSize: number }, sheetOverride?: string) {
    if (!selectedType) return;
    setBusy(true);
    setErrorMsg('');
    try {
      setFileToken(data.token);
      setFileName(data.fileName);
      setFileSize(data.fileSize);

      const sheetsRes = typeof api.getWorksheets === 'function' ? await api.getWorksheets(data.token) : null;
      const sheets: string[] = sheetsRes?.success && Array.isArray(sheetsRes.data) ? sheetsRes.data : [];
      setWorksheets(sheets);
      const activeSheet = sheetOverride || sheets[0] || '';
      setSelectedWorksheet(activeSheet);

      // Create job & parse immediately so parsed row count & headers are ready
      const jobRes = await api.createImportJob({
        importType: selectedType,
        fileName: data.fileName,
        fileHash: `hash-${Date.now()}`,
        fileSize: data.fileSize,
        worksheetName: activeSheet || null,
        token: data.token,
      });
      if (!jobRes?.success) throw new Error(jobRes?.error || 'Could not initialize import job.');
      const job: ImportJob = jobRes.data;

      const parseRes = await api.parseImportJob({
        jobId: job.id,
        token: data.token,
        worksheetName: activeSheet || undefined,
      });
      if (!parseRes?.success) throw new Error(parseRes?.error || 'Failed to parse file.');

      const updatedJobRes = await api.getImportResult(job.id);
      if (updatedJobRes?.success && updatedJobRes.data) {
        setCurrentJob(updatedJobRes.data);
      } else {
        setCurrentJob({ ...job, totalRows: parseRes.data?.totalRows ?? job.totalRows });
      }

      const mappingRes = await api.getColumnMappingProfile({ jobId: job.id, token: data.token });
      if (mappingRes?.success && mappingRes.data) {
        setAutoMapping(mappingRes.data);
        setMapping(mappingRes.data);
      }

      const preview = await api.getImportPreview({ jobId: job.id, pageIndex: 0, pageSize: 1 });
      if (preview?.success && preview.data?.items?.length > 0) {
        const rawObj = safeParseJson(preview.data.items[0].sourceDataJson);
        setAvailableHeaders(Object.keys(rawObj));
        setSampleRow(rawObj);
      } else {
        setAvailableHeaders([]);
        setSampleRow({});
      }
      setToast(`${data.fileName} uploaded and parsed.`);
    } catch (err: any) {
      resetWizardFiles();
      setErrorMsg(err?.message || 'The uploaded file could not be processed.');
    } finally {
      setBusy(false);
    }
  }

  const handleBrowseFile = async () => {
    setErrorMsg('');
    try {
      const res = await api.selectImportFile();
      if (res?.success && res.data) {
        await processSelectedToken(res.data);
      } else if (res?.error && res.error !== 'File selection cancelled.') {
        setErrorMsg(res.error);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not open file picker.');
    }
  };

  const handleDroppedFile = async (file: File) => {
    setErrorMsg('');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (ext !== 'csv' && ext !== 'xlsx') {
        throw new Error('Unsupported file format. Please upload a .csv or .xlsx file.');
      }
      if (file.size > 25 * 1024 * 1024) {
        throw new Error('File exceeds the maximum size limit of 25 MB.');
      }
      const buffer = Array.from(new Uint8Array(await file.arrayBuffer()));
      const res = await api.registerDroppedImportFile({ fileName: file.name, bytes: buffer });
      if (!res?.success || !res.data) {
        throw new Error(res?.error || 'Could not read dropped file.');
      }
      await processSelectedToken(res.data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid file.');
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) void handleDroppedFile(dropped);
  };

  const loadPreviewRows = async (jobId: string, idx: number) => {
    const res = await api.getImportPreview({ jobId, pageIndex: idx, pageSize: PAGE_SIZE });
    if (res?.success && res.data) {
      setPreviewRows(res.data.items);
      setPreviewTotal(res.data.totalItems);
    }
  };

  const runValidation = async () => {
    if (!currentJob) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await api.setImportDuplicatePolicy({ jobId: currentJob.id, policy: dupPolicy });
      const res = await api.validateImport({ jobId: currentJob.id, mapping });
      if (!res?.success) throw new Error(res?.error || 'Validation failed.');
      if (!res.data?.isValid) {
        throw new Error((res.data?.errors || ['Column mapping validation failed.']).join('; '));
      }
      const latest = await api.getImportResult(currentJob.id);
      if (latest?.success && latest.data) setCurrentJob(latest.data);
      setPageIndex(0);
      setValFilter('ALL');
      setValSearch('');
      await loadPreviewRows(currentJob.id, 0);
      setStep(3);
      setToast('Validation completed.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Validation failed.');
    } finally {
      setBusy(false);
    }
  };

  const executeImport = async () => {
    if (!currentJob || isExecuting) return;
    setConfirmStartOpen(false);
    setIsExecuting(true);
    setErrorMsg('');
    setStatusText('Starting import transaction…');
    setStep(5);

    try {
      const startRes = await api.executeImport({ jobId: currentJob.id, transactionMode: txMode });
      if (startRes && startRes.success === false) {
        throw new Error(startRes.error || 'Could not start import.');
      }
      if (pollRef.current) window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(async () => {
        try {
          const statusRes = await api.getImportResult(currentJob.id);
          if (!statusRes?.success || !statusRes.data) return;
          const job: ImportJob = statusRes.data;
          setCurrentJob(job);
          if (job.status === 'PROCESSING') {
            setStatusText('Importing validated records…');
          } else {
            if (pollRef.current) {
              window.clearInterval(pollRef.current);
              pollRef.current = null;
            }
            setIsExecuting(false);
            if (job.status === 'COMPLETED') {
              setStatusText('Import Completed');
            } else if (job.status === 'COMPLETED_WITH_ERRORS') {
              setStatusText('Import Partially Completed');
            } else if (job.status === 'FAILED') {
              setStatusText('Import Failed');
              setErrorMsg(job.errorSummary || 'Import failed and transaction changes were rolled back.');
            } else {
              setStatusText('Import Cancelled');
            }
            void loadHistory();
          }
        } catch {
          /* retry next tick */
        }
      }, 650);
    } catch (err: any) {
      setIsExecuting(false);
      setErrorMsg(err?.message || 'Import execution failed.');
    }
  };

  const downloadErrorReport = async (jobId: string) => {
    try {
      const res = await api.exportImportErrorReport(jobId);
      if (!res?.success) throw new Error(res?.error || 'Could not export error report.');
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `import_errors_${jobId.slice(0, 8)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setToast('Error report downloaded.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to download error report.');
    }
  };

  // Duplicate target header check & mandatory fields check
  const partialProductUpdate = (selectedType === 'PRODUCT'||selectedType==='CUSTOMER') && dupPolicy === 'UPDATE_EXISTING';
  const missingRequiredFields = useMemo(
    () => columns.filter((c) => c.required && (!partialProductUpdate || c.field === (selectedType==='CUSTOMER'?'customerCode':'productCode')) && !mapping[c.field]),
    [columns, mapping, partialProductUpdate,selectedType],
  );

  const duplicateHeaderAssignments = useMemo(() => {
    const counts = new Map<string, number>();
    Object.values(mapping).forEach((hdr) => {
      if (hdr) counts.set(hdr, (counts.get(hdr) ?? 0) + 1);
    });
    return Array.from(counts.entries())
      .filter(([, count]) => count > 1)
      .map(([hdr]) => hdr);
  }, [mapping]);

  const canProceedFromMapping =
    columns.length > 0 &&
    missingRequiredFields.length === 0 &&
    duplicateHeaderAssignments.length === 0;

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const catalog = !grants ? IMPORT_CATALOG : IMPORT_CATALOG.filter(item =>
      allowedMasterImport(item.type, right => grants.includes(right)));
    if (!q) return catalog;
    return catalog.filter((item) =>
      `${item.title} ${item.description} ${item.section}`.toLowerCase().includes(q),
    );
  }, [catalogSearch, grants]);

  const filteredValidationRows = useMemo(() => {
    const q = valSearch.trim().toLowerCase();
    return previewRows.filter((row) => {
      if (valFilter === 'VALID' && row.status !== 'VALID') return false;
      if (valFilter === 'INVALID' && row.status !== 'INVALID' && row.status !== 'FAILED') return false;
      if (valFilter === 'DUPLICATE' && row.status !== 'DUPLICATE_IN_FILE' && row.status !== 'DUPLICATE_IN_DATABASE') {
        return false;
      }
      if (q) {
        const text = `${row.rowNumber} ${row.sourceKey ?? ''} ${row.errorMessage ?? ''} ${row.sourceDataJson}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [previewRows, valFilter, valSearch]);

  const previewCounts = useMemo(() => {
    const toInsert = previewRows.filter((r) => r.action === 'INSERT').length;
    const toUpdate = previewRows.filter((r) => r.action === 'UPDATE').length;
    const toSkip = previewRows.filter((r) => r.action === 'SKIP').length;
    const invalid = currentJob?.invalidRows ?? previewRows.filter((r) => r.action === 'REJECT').length;
    return { toInsert, toUpdate, toSkip, invalid };
  }, [previewRows, currentJob]);

  const selectedCatalogItem = IMPORT_CATALOG.find((c) => c.type === selectedType) ?? null;

  if (view === 'HISTORY') {
    return (
      <>
        <Toast message={toast} onDismiss={() => setToast('')} />
        <ImportHistoryView
          history={history}
          loading={historyLoading}
          onRefresh={() => void loadHistory()}
          onDownloadErrorReport={(jobId) => void downloadErrorReport(jobId)}
          onBack={() => setView('LANDING')}
        />
      </>
    );
  }

  if (view === 'LANDING') {
    return (
      <section aria-label="Import Master Data">
        <Toast message={toast} onDismiss={() => setToast('')} />
        <PageHeader
          group="Settings"
          title="Import Master Data"
          description="Import your business data from CSV or Excel files."
          actions={
            <Button onClick={() => { void loadHistory(); setView('HISTORY'); }}>
              <History size={15} />
              <span>Import History ({history.length})</span>
            </Button>
          }
        />

        <div className="sv-kpi-grid">
          <SummaryCard label="Supported Files" value={IMPORT_LIMITS.supportedFiles} hint="UTF-8 CSV and Excel workbooks" />
          <SummaryCard label="Maximum File Size" value={IMPORT_LIMITS.maxFileSize} hint="Per uploaded spreadsheet" />
          <SummaryCard label="Maximum Records" value={IMPORT_LIMITS.maxRecords} hint="Validated in safe batches" />
        </div>

        <div className="sv-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
            <div>
              <h2 className="sv-section-title">Select Import Type</h2>
              <p className="sv-section-sub" style={{ marginBottom: 0 }}>
                Choose the type of business data you want to import.
              </p>
            </div>
            <div style={{ width: 'min(320px, 100%)', position: 'relative' }}>
              <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
              <Input
                aria-label="Search import types"
                placeholder="Search import types…"
                style={{ paddingLeft: 34 }}
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
              />
            </div>
          </div>

          {!filteredCatalog.length ? (
            <EmptyState title="No matching import types" description="Try another keyword such as Products, Suppliers, or Stock." />
          ) : (
            <div style={{ display: 'grid', gap: 22 }}>
              {IMPORT_SECTIONS.map((section) => {
                const items = filteredCatalog.filter((item) => item.section === section);
                if (!items.length) return null;
                return (
                  <div key={section}>
                    <h3 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {section}
                    </h3>
                    <div className="sv-import-grid">
                      {items.map((item) => {
                        const selected = selectedType === item.type;
                        return (
                          <button
                            key={item.type}
                            type="button"
                            className={`sv-import-card${selected ? ' is-selected' : ''}`}
                            aria-pressed={selected}
                            onClick={() => setSelectedType(item.type)}
                          >
                            <div className="sv-import-card-icon">{renderCatalogIcon(item.iconKey)}</div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 700, fontSize: 15, color: '#0F172A', marginBottom: 4 }}>
                                {item.title}
                              </div>
                              <div style={{ fontSize: 13, color: '#64748B', lineHeight: 1.45 }}>
                                {item.description}
                              </div>
                            </div>
                            {selected && (
                              <span
                                style={{
                                  width: 22,
                                  height: 22,
                                  borderRadius: 999,
                                  background: '#2563EB',
                                  color: '#FFFFFF',
                                  display: 'grid',
                                  placeItems: 'center',
                                  flexShrink: 0,
                                }}
                                aria-hidden="true"
                              >
                                <Check size={13} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <StickyActionFooter
          left={
            selectedCatalogItem ? (
              <span style={{ fontSize: 14, color: '#334155' }}>
                Selected Import Type: <strong>{selectedCatalogItem.title}</strong>
              </span>
            ) : (
              <span style={{ fontSize: 13.5, color: '#64748B' }}>Select an import type card above to continue.</span>
            )
          }
          right={
            <>
              {selectedType && <Button onClick={() => setSelectedType(null)}>Cancel</Button>}
              <Button
                variant="primary"
                disabled={!selectedType}
                onClick={() => selectedType && startWizardForType(selectedType)}
              >
                <span>Continue</span>
                <ArrowRight size={15} />
              </Button>
            </>
          }
        />
      </section>
    );
  }

  // WIZARD VIEW
  return (
    <section aria-label="Import Master Data Wizard">
      <Toast message={toast} onDismiss={() => setToast('')} />
      <PageHeader
        group="Settings / Import Master Data"
        title={`Import ${selectedType ? formatImportTypeLabel(selectedType) : 'Data'}`}
        description="Follow each step to upload, map columns, validate records, preview, and run the import."
        actions={
          <>
            <Button onClick={() => setView('LANDING')} disabled={isExecuting}>
              <ArrowLeft size={14} />
              <span>Change Import Type</span>
            </Button>
            <Button onClick={() => { void loadHistory(); setView('HISTORY'); }} disabled={isExecuting}>
              <History size={14} />
              <span>Import History</span>
            </Button>
          </>
        }
      />

      <div className="sv-wizard-steps-5" aria-label="Import wizard steps">
        {WIZARD_STEPS.map((s) => {
          const active = step === s.num;
          const done = step > s.num || (s.num === 5 && currentJob?.status === 'COMPLETED');
          return (
            <div key={s.num} className={`sv-step${active ? ' is-active' : ''}${done ? ' is-done' : ''}`}>
              {done && <CheckCircle2 size={14} />}
              <span>{s.label}</span>
            </div>
          );
        })}
      </div>

      <ErrorState message={errorMsg} />

      {/* STEP 1: UPLOAD FILE */}
      {step === 1 && (
        <div className="sv-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
            <div>
              <h2 className="sv-section-title">Upload Spreadsheet</h2>
              <p className="sv-section-sub" style={{ marginBottom: 0 }}>
                Recommended columns: {columns.filter((c) => c.required).map((c) => c.label).join(', ') || 'See template'}.
              </p>
            </div>
            <Button onClick={() => void downloadTemplate()}>
              <Download size={15} />
              <span>Download CSV Template</span>
            </Button>
          </div>

          {!fileToken ? (
            <div
              className={`sv-dropzone${dragOver ? ' is-dragover' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
            >
              <input
                ref={dropInputRef}
                type="file"
                accept=".csv,.xlsx"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleDroppedFile(f);
                }}
              />
              <UploadCloud size={34} color="#2563EB" style={{ marginBottom: 10 }} />
              <div style={{ fontSize: 16, fontWeight: 700, color: '#0F172A' }}>
                Drag and drop your CSV or Excel file here
              </div>
              <div style={{ fontSize: 13.5, color: '#64748B', margin: '6px 0 14px' }}>
                Supported formats: {IMPORT_LIMITS.supportedFiles} · Max size: {IMPORT_LIMITS.maxFileSize} · Max records: {IMPORT_LIMITS.maxRecords}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
                <Button variant="primary" disabled={busy} onClick={() => void handleBrowseFile()}>
                  Browse Files
                </Button>
                <Button disabled={busy} onClick={() => dropInputRef.current?.click()}>
                  Choose Local File
                </Button>
              </div>
            </div>
          ) : (
            <div className="sv-card" style={{ background: '#F8FAFC', marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <FileSpreadsheet size={24} color="#2563EB" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{fileName}</div>
                    <div style={{ fontSize: 13, color: '#64748B' }}>
                      {formatBytes(fileSize)} · {fileName.toLowerCase().endsWith('.xlsx') ? 'Excel (.xlsx)' : 'CSV (.csv)'} ·{' '}
                      <strong>{currentJob?.totalRows ?? 0}</strong> parsed rows
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button size="sm" disabled={busy} onClick={() => void handleBrowseFile()}>Replace File</Button>
                  <Button size="sm" variant="danger" disabled={busy} onClick={resetWizardFiles}>
                    <Trash2 size={14} />
                    <span>Remove File</span>
                  </Button>
                </div>
              </div>

              {worksheets.length > 1 && (
                <div style={{ marginTop: 14, maxWidth: 320 }}>
                  <FormField label="Excel Worksheet">
                    <Select
                      value={selectedWorksheet}
                      onChange={(e) => {
                        const nextSheet = e.target.value;
                        setSelectedWorksheet(nextSheet);
                        if (fileToken) {
                          void processSelectedToken({ token: fileToken, fileName, fileSize }, nextSheet);
                        }
                      }}
                    >
                      {worksheets.map((ws) => (
                        <option key={ws} value={ws}>{ws}</option>
                      ))}
                    </Select>
                  </FormField>
                </div>
              )}
            </div>
          )}

          {busy && <div style={{ marginTop: 14 }}><LoadingState message="Reading and parsing file…" /></div>}

          <div style={{ marginTop: 20 }}>
            <h3 className="sv-section-title" style={{ marginBottom: 8 }}>Duplicate Handling</h3>
            <div className="sv-form-grid">
              {DUPLICATE_POLICIES.map((pol) => {
                const active = dupPolicy === pol.value;
                return (
                  <button
                    key={pol.value}
                    type="button"
                    className={`sv-import-card${active ? ' is-selected' : ''}`}
                    style={{ padding: 14 }}
                    onClick={() => setDupPolicy(pol.value)}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: '#0F172A', marginBottom: 3 }}>{pol.label}</div>
                      <div style={{ fontSize: 12.5, color: '#64748B' }}>{pol.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <StickyActionFooter
            left={<Button onClick={() => setView('LANDING')}>Back to Import Types</Button>}
            right={
              <Button variant="primary" disabled={!fileToken || !currentJob || busy} onClick={() => setStep(2)}>
                <span>Next: Map Columns</span>
                <ArrowRight size={15} />
              </Button>
            }
          />
        </div>
      )}

      {/* STEP 2: MAP COLUMNS */}
      {step === 2 && (
        <div className="sv-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
            <div>
              <h2 className="sv-section-title">Map Columns</h2>
              <p className="sv-section-sub" style={{ marginBottom: 0 }}>
                Match your spreadsheet columns to SmartVyapar fields. Required fields must be mapped before continuing.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setMapping(autoMapping)}>
                <Wand2 size={14} />
                <span>Auto Map</span>
              </Button>
              <Button onClick={() => setMapping({})}>
                <RotateCcw size={14} />
                <span>Reset Mapping</span>
              </Button>
            </div>
          </div>

          {duplicateHeaderAssignments.length > 0 && (
            <div className="sv-alert sv-alert-error">
              Duplicate column mapping detected for: <strong>{duplicateHeaderAssignments.join(', ')}</strong>. Each file column can only map to one field.
            </div>
          )}

          <div className="sv-table-wrap">
            <table className="sv-table">
              <thead>
                <tr>
                  <th>SmartVyapar Field</th>
                  <th>Required</th>
                  <th>File Column</th>
                  <th>Sample Value</th>
                  <th>Mapping Status</th>
                </tr>
              </thead>
              <tbody>
                {columns.map((col) => {
                  const required = col.required && (!partialProductUpdate || col.field === (selectedType==='CUSTOMER'?'customerCode':'productCode'));
                  const mappedHeader = mapping[col.field] ?? '';
                  const isDup = Boolean(mappedHeader && duplicateHeaderAssignments.includes(mappedHeader));
                  const sampleVal = mappedHeader ? String(sampleRow[mappedHeader] ?? '—') : '—';
                  return (
                    <tr key={col.field}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{required ? col.label : col.label.replace(/\*$/, '')}</div>
                        <div style={{ fontSize: 12, color: '#64748B' }}>{col.description}</div>
                      </td>
                      <td>
                        {required ? <StatusBadge status="REQUIRED" tone="danger" /> : <StatusBadge status="OPTIONAL" tone="neutral" />}
                      </td>
                      <td style={{ minWidth: 250 }}>
                        <SearchableSelect
                          ariaLabel={`Map column for ${col.label}`}
                          value={mappedHeader}
                          placeholder="Select file column…"
                          options={[
                            { value: '', label: '— Do not import —' },
                            ...availableHeaders.map((h) => ({
                              value: h,
                              label: h,
                              sublabel: sampleRow[h] !== undefined ? `Sample: ${String(sampleRow[h]).slice(0, 32)}` : undefined,
                            })),
                          ]}
                          onChange={(next) => setMapping((prev) => ({ ...prev, [col.field]: next }))}
                        />
                      </td>
                      <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#475569' }}>
                        {sampleVal}
                      </td>
                      <td>
                        {isDup ? (
                          <StatusBadge status="DUPLICATE MAPPING" tone="danger" />
                        ) : mappedHeader ? (
                          <StatusBadge status="MAPPED" tone="success" />
                        ) : required ? (
                          <StatusBadge status="UNMAPPED" tone="warning" />
                        ) : (
                          <StatusBadge status="SKIPPED" tone="neutral" />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <StickyActionFooter
            left={<Button onClick={() => setStep(1)}><ArrowLeft size={14} /><span>Back: Upload File</span></Button>}
            right={
              <Button variant="primary" disabled={!canProceedFromMapping || busy} onClick={() => void runValidation()}>
                <span>{busy ? 'Validating…' : 'Next: Validate'}</span>
                <ArrowRight size={15} />
              </Button>
            }
          />
        </div>
      )}

      {/* STEP 3: VALIDATION */}
      {step === 3 && currentJob && (
        <div className="sv-card">
          <div className="sv-kpi-grid">
            <SummaryCard label="Total Rows" value={currentJob.totalRows} />
            <SummaryCard label="Valid Rows" value={currentJob.validRows} />
            <SummaryCard label="Invalid Rows" value={currentJob.invalidRows} />
            <SummaryCard label="Duplicate Rows" value={currentJob.duplicateRows} />
            <SummaryCard label="Warning Rows" value={0} />
          </div>

          <Tabs<ValidationFilter>
            active={valFilter}
            onChange={setValFilter}
            items={[
              { key: 'ALL', label: 'All Records' },
              { key: 'VALID', label: 'Valid' },
              { key: 'INVALID', label: 'Invalid' },
              { key: 'DUPLICATE', label: 'Duplicate' },
            ]}
          />

          <FilterBar>
            <FormField label="Search validation rows">
              <Input
                placeholder="Search by row #, key, or error…"
                value={valSearch}
                onChange={(e) => setValSearch(e.target.value)}
              />
            </FormField>
            <Button onClick={() => void downloadErrorReport(currentJob.id)}>
              <Download size={14} />
              <span>Download Error Report</span>
            </Button>
            <Button onClick={() => setStep(1)}>
              <UploadCloud size={14} />
              <span>Re-upload Corrected File</span>
            </Button>
            <Button disabled={busy} onClick={() => void runValidation()}>
              <RefreshCw size={14} />
              <span>Revalidate</span>
            </Button>
          </FilterBar>

          {!filteredValidationRows.length ? (
            <EmptyState title="No rows match this filter" />
          ) : (
            <div className="sv-table-wrap">
              <table className="sv-table">
                <thead>
                  <tr>
                    <th className="sv-num">Row #</th>
                    <th>Record Identifier</th>
                    <th>Record Name</th>
                    <th>Validation Status</th>
                    <th>Error Message</th>
                    <th>Available Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredValidationRows.map((row) => {
                    const raw = safeParseJson(row.sourceDataJson);
                    const norm = safeParseJson(row.normalizedDataJson);
                    const recName = norm.name || raw.name || raw.productName || raw.supplierName || '—';
                    return (
                      <tr key={row.id}>
                        <td className="sv-num">{row.rowNumber}</td>
                        <td><strong>{row.sourceKey || '—'}</strong></td>
                        <td>{recName}</td>
                        <td><StatusBadge status={row.status} /></td>
                        <td style={{ color: row.errorMessage ? '#DC2626' : '#64748B' }}>
                          {row.errorMessage || '—'}
                        </td>
                        <td><StatusBadge status={row.action} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <Pagination
            page={pageIndex + 1}
            totalPages={Math.max(1, Math.ceil(previewTotal / PAGE_SIZE))}
            totalItems={previewTotal}
            onPageChange={(nextPage) => {
              const nextIdx = nextPage - 1;
              setPageIndex(nextIdx);
              void loadPreviewRows(currentJob.id, nextIdx);
            }}
          />

          <StickyActionFooter
            left={<Button onClick={() => setStep(2)}><ArrowLeft size={14} /><span>Back: Map Columns</span></Button>}
            right={
              <Button variant="primary" disabled={currentJob.validRows === 0 && dupPolicy !== 'UPDATE_EXISTING'} onClick={() => setStep(4)}>
                <span>Next: Preview</span>
                <ArrowRight size={15} />
              </Button>
            }
          />
        </div>
      )}

      {/* STEP 4: PREVIEW */}
      {step === 4 && currentJob && (
        <div className="sv-card">
          <h2 className="sv-section-title">Preview Records to Import</h2>
          <p className="sv-section-sub">
            Review the exact records and proposed actions before starting the import.
            {selectedType === 'OPENING_STOCK' && ' Opening stock updates use inventory transactions without overwriting stock balances directly.'}
          </p>

          <div className="sv-kpi-grid">
            <SummaryCard label="New Records" value={previewCounts.toInsert} />
            <SummaryCard label="Records to Update" value={previewCounts.toUpdate} />
            <SummaryCard label="Records to Skip" value={previewCounts.toSkip} />
            <SummaryCard label="Invalid Records" value={previewCounts.invalid} />
          </div>

          <div style={{ marginBottom: 16, maxWidth: 360 }}>
            <FormField label="Import Execution Mode">
              <Select
                value={txMode}
                onChange={(e) => setTxMode(e.target.value as ImportTransactionMode)}
              >
                <option value="VALID_ROWS_ONLY">Import valid rows and skip invalid rows</option>
                <option value="ATOMIC_ALL_OR_NOTHING">All-or-nothing (rollback all if any row fails)</option>
              </Select>
            </FormField>
          </div>

          <div className="sv-table-wrap">
            {selectedType === 'OPENING_STOCK' ? (
              <table className="sv-table">
                <thead>
                  <tr>
                    <th>Product Code</th>
                    <th>Product Name</th>
                    <th>Unit</th>
                    <th className="sv-num">Quantity</th>
                    <th className="sv-num">Unit Cost</th>
                    <th className="sv-num">Total Stock Value</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row) => {
                    const norm = safeParseJson(row.normalizedDataJson);
                    const raw = safeParseJson(row.sourceDataJson);
                    const qty = Number(norm.quantity ?? raw.quantity ?? 0);
                    const cost = Number(norm.unitCost ?? raw.unitCost ?? 0);
                    return (
                      <tr key={row.id}>
                        <td><strong>{row.sourceKey || norm.productCode || raw.productCode || '—'}</strong></td>
                        <td>{norm.productName || raw.productName || '—'}</td>
                        <td>{norm.unit || raw.unit || 'Base'}</td>
                        <td className="sv-num">{qty}</td>
                        <td className="sv-num">₹{cost.toFixed(2)}</td>
                        <td className="sv-num"><strong>₹{(qty * cost).toFixed(2)}</strong></td>
                        <td><StatusBadge status={row.action} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="sv-table">
                <thead>
                  <tr>
                    <th className="sv-num">Row #</th>
                    <th>Record Identifier</th>
                    <th>Record Type</th>
                    {(selectedType === 'PRODUCT'
                          ? columns.filter((column, index) => index < 4 || ['weight', 'weightUnit'].includes(column.field))
                          : columns.slice(0, 4)).map((c) => <th key={c.field}>{c.label}</th>)}
                    <th>Proposed Action</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row) => {
                    const norm = safeParseJson(row.normalizedDataJson);
                    const raw = safeParseJson(row.sourceDataJson);
                    return (
                      <tr key={row.id}>
                        <td className="sv-num">{row.rowNumber}</td>
                        <td><strong>{row.sourceKey || '—'}</strong></td>
                        <td>
                          <StatusBadge
                            status={row.action === 'UPDATE' ? 'EXISTING' : row.action === 'INSERT' ? 'NEW' : row.status}
                            tone={row.action === 'UPDATE' ? 'info' : row.action === 'INSERT' ? 'success' : 'neutral'}
                          />
                        </td>
                        {(selectedType === 'PRODUCT'
                          ? columns.filter((column, index) => index < 4 || ['weight', 'weightUnit'].includes(column.field))
                          : columns.slice(0, 4)).map((c) => (
                          <td key={c.field}>{String(norm[c.field] ?? raw[mapping[c.field] ?? ''] ?? '—')}</td>
                        ))}
                        <td><StatusBadge status={row.action} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <StickyActionFooter
            left={<Button onClick={() => setStep(3)}><ArrowLeft size={14} /><span>Back: Validate</span></Button>}
            right={
              <Button variant="primary" disabled={isExecuting} onClick={() => setConfirmStartOpen(true)}>
                <CheckCircle2 size={15} />
                <span>Start Import</span>
              </Button>
            }
          />
        </div>
      )}

      {/* STEP 5: IMPORT PROGRESS & RESULT */}
      {step === 5 && currentJob && (
        <div className="sv-card">
          {isExecuting ? (
            <div style={{ padding: '24px 8px', display: 'grid', gap: 14 }}>
              <h2 className="sv-section-title" style={{ margin: 0 }}>{statusText || 'Importing…'}</h2>
              <div className="sv-progress-track" aria-label="Import progress">
                <div className="sv-progress-indeterminate" />
              </div>
              <div style={{ display: 'flex', gap: 18, fontSize: 13.5, color: '#475569' }}>
                <span>Total Rows: <strong>{currentJob.totalRows}</strong></span>
                <span>Inserted: <strong>{currentJob.insertedRows}</strong></span>
                <span>Updated: <strong>{currentJob.updatedRows}</strong></span>
                <span>Failed: <strong>{currentJob.failedRows}</strong></span>
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
                <div>
                  <StatusBadge status={currentJob.status} />
                  <h2 className="sv-section-title" style={{ marginTop: 8 }}>{statusText || 'Import Result'}</h2>
                  <p className="sv-section-sub" style={{ marginBottom: 0 }}>
                    Import Reference: <strong>{currentJob.id}</strong>
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {(currentJob.invalidRows > 0 || currentJob.failedRows > 0 || currentJob.duplicateRows > 0) && (
                    <Button onClick={() => void downloadErrorReport(currentJob.id)}>
                      <Download size={14} />
                      <span>Download Error Report</span>
                    </Button>
                  )}
                  <Button onClick={() => setDetailsModalOpen(true)}>View Import Details</Button>
                  <Button onClick={() => selectedType && startWizardForType(selectedType)}>Import Another File</Button>
                  <Button variant="primary" onClick={() => setView('LANDING')}>Back to Import Master Data</Button>
                </div>
              </div>

              <div className="sv-kpi-grid">
                <SummaryCard label="Total Records" value={currentJob.totalRows} />
                <SummaryCard label="Inserted Records" value={currentJob.insertedRows} />
                <SummaryCard label="Updated Records" value={currentJob.updatedRows} />
                <SummaryCard label="Skipped Records" value={currentJob.skippedRows} />
                <SummaryCard label="Failed Records" value={currentJob.failedRows} />
              </div>
            </>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={confirmStartOpen}
        title="Confirm Master Data Import"
        message={`Start importing ${currentJob?.totalRows ?? 0} rows from ${fileName}? Valid records will be committed to the encrypted database.`}
        confirmLabel="Start Import"
        busy={isExecuting}
        onCancel={() => setConfirmStartOpen(false)}
        onConfirm={() => void executeImport()}
      />

      <Modal open={detailsModalOpen} title="Import Summary Details" onClose={() => setDetailsModalOpen(false)}>
        {currentJob && (
          <div className="sv-form-grid">
            <div><div className="sv-field-label">Reference</div><div style={{ fontSize: 13 }}>{currentJob.id}</div></div>
            <div><div className="sv-field-label">Import Type</div><div>{formatImportTypeLabel(currentJob.importType)}</div></div>
            <div><div className="sv-field-label">File Name</div><div>{currentJob.fileName}</div></div>
            <div><div className="sv-field-label">Status</div><div><StatusBadge status={currentJob.status} /></div></div>
            <div><div className="sv-field-label">Started</div><div>{currentJob.startedAt ? new Date(currentJob.startedAt).toLocaleString() : '—'}</div></div>
            <div><div className="sv-field-label">Completed</div><div>{currentJob.completedAt ? new Date(currentJob.completedAt).toLocaleString() : '—'}</div></div>
          </div>
        )}
      </Modal>
    </section>
  );
}

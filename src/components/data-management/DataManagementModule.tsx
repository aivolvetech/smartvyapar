import TransactionResetSection from './TransactionResetSection';
import { useState } from 'react';

interface ImportPreviewRow {
  sheet: string;
  rowNumber: number;
  businessKey: string;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'SKIP' | 'READ_ONLY' | 'REJECT';
  status: 'VALID' | 'INVALID' | 'SKIPPED' | 'READ_ONLY';
  message: string | null;
}

interface ImportJobSummary {
  jobId: string;
  fileName: string;
  timestamp: string;
  mode: string;
  totalRows: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  readOnly: number;
  failed: number;
  rows: ImportPreviewRow[];
}

type ExportScope = 'PURCHASES' | 'FULL' | 'PRODUCTS' | 'CUSTOMERS' | 'SUPPLIERS' | 'INVENTORY';
type ImportMode = 'CREATE_AND_UPDATE' | 'CREATE_ONLY' | 'UPDATE_ONLY';

export default function DataManagementModule({purchaseOnly = false}: {purchaseOnly?: boolean} = {}) {
  const [activeSection, setActiveSection] = useState<'export' | 'import'>('export');

  // Export state
  const [exportScope, setExportScope] = useState<ExportScope>(purchaseOnly ? 'PURCHASES' : 'FULL');
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Import state
  const [importMode, setImportMode] = useState<ImportMode>('CREATE_AND_UPDATE');
  const [skipUnchanged, setSkipUnchanged] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [preview, setPreview] = useState<ImportJobSummary | null>(null);
  const [importMessage, setImportMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [filterSheet, setFilterSheet] = useState<string>('ALL');
  const [filterAction, setFilterAction] = useState<string>('ALL');
  const [downloadingErrors, setDownloadingErrors] = useState(false);

  const scopeOptions: { value: ExportScope; label: string; description: string }[] = [
    { value: 'PURCHASES', label: 'Purchases & Supplier Ledger', description: 'Purchase documents, lines and supplier ledger for the selected branch scope.' },
    { value: 'FULL', label: '📦 Full Business Data', description: 'All master data, stock, transactions, and ledgers.' },
    { value: 'PRODUCTS', label: '🗂️ Products Only', description: 'Products, UOMs, prices, barcodes.' },
    { value: 'CUSTOMERS', label: '👥 Customers Only', description: 'Customer master and ledger entries.' },
    { value: 'SUPPLIERS', label: '🏢 Suppliers Only', description: 'Supplier master and ledger entries.' },
    { value: 'INVENTORY', label: '📉 Inventory Only', description: 'Opening stock, adjustments, and transaction log.' },
  ];

  const handleExport = async () => {
    setExporting(true);
    setExportMessage(null);
    try {
      const res = await (window as any).smartVyapar.exportBusinessData(exportScope);
      if (res.success) {
        setExportMessage({ type: 'success', text: 'Export completed successfully. File saved.' });
      } else if (res.error === 'Export cancelled') {
        setExportMessage(null);
      } else {
        setExportMessage({ type: 'error', text: res.error || 'Export failed.' });
      }
    } catch (err: any) {
      setExportMessage({ type: 'error', text: err.message || 'Export failed.' });
    } finally {
      setExporting(false);
    }
  };

  const handlePreview = async () => {
    setPreviewing(true);
    setPreview(null);
    setImportMessage(null);
    try {
      const res = await (window as any).smartVyapar.validateImportFile(importMode, skipUnchanged);
      if (res.success && res.data) {
        setPreview(res.data);
      } else if (res.error === 'Import cancelled') {
        // no-op
      } else {
        setImportMessage({ type: 'error', text: res.error || 'Validation failed.' });
      }
    } catch (err: any) {
      setImportMessage({ type: 'error', text: err.message || 'Validation failed.' });
    } finally {
      setPreviewing(false);
    }
  };

  const handleExecute = async () => {
    if (!preview) return;
    if (preview.failed > 0) {
      setImportMessage({ type: 'error', text: `Cannot execute: ${preview.failed} row(s) have validation errors. Please fix them and re-validate.` });
      return;
    }
    setExecuting(true);
    setImportMessage(null);
    try {
      const res = await (window as any).smartVyapar.executeImportPlan(preview.jobId);
      if (res.success && res.data) {
        const r = res.data;
        setImportMessage({
          type: 'success',
          text: `Import complete — Created: ${r.created}, Updated: ${r.updated}, Failed: ${r.failed}.`
        });
        setPreview(null);
      } else {
        setImportMessage({ type: 'error', text: res.error || 'Import execution failed.' });
      }
    } catch (err: any) {
      setImportMessage({ type: 'error', text: err.message || 'Import execution failed.' });
    } finally {
      setExecuting(false);
    }
  };

  const handleDownloadErrors = async () => {
    if (!preview) return;
    setDownloadingErrors(true);
    try {
      const res = await (window as any).smartVyapar.downloadImportErrors(preview.jobId);
      if (!res.success && res.error !== 'Download cancelled') {
        setImportMessage({ type: 'error', text: res.error || 'Download failed.' });
      }
    } catch (err: any) {
      setImportMessage({ type: 'error', text: err.message || 'Download failed.' });
    } finally {
      setDownloadingErrors(false);
    }
  };

  // Build filtered rows for preview table
  const allSheets = preview ? [...new Set(preview.rows.map(r => r.sheet))] : [];
  const filteredRows = preview?.rows.filter(r => {
    if (filterSheet !== 'ALL' && r.sheet !== filterSheet) return false;
    if (filterAction !== 'ALL' && r.action !== filterAction) return false;
    return true;
  }).slice(0, 500) ?? [];

  const actionColor = (action: string) => {
    switch (action) {
      case 'CREATE': return '#4ade80';
      case 'UPDATE': return '#60a5fa';
      case 'UNCHANGED': return 'var(--text-muted)';
      case 'READ_ONLY': return '#94a3b8';
      case 'REJECT': return '#f87171';
      case 'SKIP': return '#fbbf24';
      default: return 'var(--text-secondary)';
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <TransactionResetSection />
      {/* Section Toggle */}
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button
          type="button"
          className={`app-btn ${activeSection === 'export' ? 'btn-primary' : ''}`}
          onClick={() => setActiveSection('export')}
          id="dm-export-tab"
        >
          📤 Export Data
        </button>
        <button
          type="button"
          className={`app-btn ${activeSection === 'import' ? 'btn-primary' : ''}`}
          disabled={purchaseOnly}
          onClick={() => setActiveSection('import')}
          id="dm-import-tab"
        >
          📥 Import / Update Data
        </button>
      </div>

      {/* ── EXPORT SECTION ── */}
      {activeSection === 'export' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="card-surface">
            <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.1rem' }}>Export Business Data</h3>
            <p style={{ margin: '0 0 1.25rem 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Download a complete Excel workbook (.xlsx) containing your business data.
              Read-only sheets (Purchases, Sales, Ledger, Inventory Transactions) are included for reference only.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.25rem' }}>
              {scopeOptions.filter(opt => !purchaseOnly || opt.value === 'PURCHASES').map(opt => (
                <label
                  key={opt.value}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.75rem',
                    padding: '0.75rem 1rem',
                    border: `2px solid ${exportScope === opt.value ? 'var(--color-primary)' : 'var(--border-color)'}`,
                    borderRadius: '8px',
                    cursor: 'pointer',
                    background: exportScope === opt.value ? 'var(--color-primary-bg, rgba(99,102,241,0.08))' : 'transparent',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <input
                    type="radio"
                    name="export-scope"
                    value={opt.value}
                    checked={exportScope === opt.value}
                    onChange={() => setExportScope(opt.value)}
                    style={{ marginTop: '2px', accentColor: 'var(--color-primary)' }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{opt.label}</div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '2px' }}>{opt.description}</div>
                  </div>
                </label>
              ))}
            </div>

            <button
              id="dm-export-btn"
              type="button"
              className="app-btn btn-primary"
              onClick={handleExport}
              disabled={exporting}
              style={{ minWidth: '180px' }}
            >
              {exporting ? '⏳ Exporting...' : '📥 Download Export'}
            </button>

            {exportMessage && (
              <div style={{
                marginTop: '1rem',
                padding: '0.75rem 1rem',
                borderRadius: '6px',
                background: exportMessage.type === 'success' ? 'rgba(74,222,128,0.08)' : 'rgba(248,113,113,0.08)',
                border: `1px solid ${exportMessage.type === 'success' ? '#4ade80' : '#f87171'}`,
                color: exportMessage.type === 'success' ? '#4ade80' : '#f87171',
                fontSize: '0.9rem',
              }}>
                {exportMessage.type === 'success' ? '✅ ' : '❌ '}{exportMessage.text}
              </div>
            )}
          </div>

          <div className="card-surface" style={{ background: 'rgba(251,191,36,0.05)', border: '1px solid rgba(251,191,36,0.2)' }}>
            <h4 style={{ margin: '0 0 0.6rem 0', color: '#fbbf24', fontSize: '0.95rem' }}>⚠️ Important Notes</h4>
            <ul style={{ margin: 0, paddingLeft: '1.25rem', color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <li>This is a <strong>business data export</strong> — it is NOT a database backup. Do not use it as a disaster recovery tool.</li>
              <li>Read-only sheets (Purchases, Sales, Payments, Ledger) are included for reference only and cannot be re-imported.</li>
              <li>Financial transaction history cannot be modified through import. Re-importing read-only sheets has no effect.</li>
            </ul>
          </div>
        </div>
      )}

      {/* ── IMPORT SECTION ── */}
      {activeSection === 'import' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Import Config Card */}
          {!preview && (
            <div className="card-surface">
              <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.1rem' }}>Import / Update Business Data</h3>
              <p style={{ margin: '0 0 1.25rem 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                Select a Smart Vyapar export file (.xlsx) to validate and import. A dry-run preview is always shown first —
                no data is written until you explicitly confirm execution.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.25rem' }}>
                <div className="form-group">
                  <label htmlFor="dm-import-mode" style={{ fontWeight: 600 }}>Import Mode</label>
                  <select
                    id="dm-import-mode"
                    className="form-input"
                    value={importMode}
                    onChange={e => setImportMode(e.target.value as ImportMode)}
                  >
                    <option value="CREATE_AND_UPDATE">Create New + Update Existing</option>
                    <option value="CREATE_ONLY">Create New Only (skip existing)</option>
                    <option value="UPDATE_ONLY">Update Existing Only (skip new)</option>
                  </select>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    Controls whether new records are created, existing ones updated, or both.
                  </span>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={skipUnchanged}
                    onChange={e => setSkipUnchanged(e.target.checked)}
                    style={{ accentColor: 'var(--color-primary)' }}
                    id="dm-skip-unchanged"
                  />
                  <span style={{ fontWeight: 500 }}>Skip Unchanged Rows</span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    (Rows with identical values are not re-written)
                  </span>
                </label>
              </div>

              <button
                id="dm-validate-btn"
                type="button"
                className="app-btn btn-primary"
                onClick={handlePreview}
                disabled={previewing}
                style={{ minWidth: '200px' }}
              >
                {previewing ? '⏳ Validating...' : '🔍 Select File & Validate'}
              </button>

              {importMessage && (
                <div style={{
                  marginTop: '1rem',
                  padding: '0.75rem 1rem',
                  borderRadius: '6px',
                  background: importMessage.type === 'success' ? 'rgba(74,222,128,0.08)' : 'rgba(248,113,113,0.08)',
                  border: `1px solid ${importMessage.type === 'success' ? '#4ade80' : '#f87171'}`,
                  color: importMessage.type === 'success' ? '#4ade80' : '#f87171',
                  fontSize: '0.9rem',
                }}>
                  {importMessage.type === 'success' ? '✅ ' : '❌ '}{importMessage.text}
                </div>
              )}
            </div>
          )}

          {/* Preview Results */}
          {preview && (
            <>
              {/* Summary Counts */}
              <div className="card-surface">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
                  <div>
                    <h3 style={{ margin: '0 0 0.25rem 0', fontSize: '1.1rem' }}>Dry-Run Preview</h3>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      File: <strong>{preview.fileName}</strong> · Mode: <strong>{preview.mode}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="app-btn"
                    onClick={() => { setPreview(null); setImportMessage(null); }}
                    style={{ fontSize: '0.85rem', padding: '0.3rem 0.75rem', minHeight: 'auto' }}
                  >
                    ← Re-Select File
                  </button>
                </div>

                {/* Count badges */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
                  {[
                    { label: 'Total', value: preview.totalRows, color: 'var(--text-secondary)' },
                    { label: 'Create', value: preview.created, color: '#4ade80' },
                    { label: 'Update', value: preview.updated, color: '#60a5fa' },
                    { label: 'Unchanged', value: preview.unchanged, color: 'var(--text-muted)' },
                    { label: 'Skipped', value: preview.skipped, color: '#fbbf24' },
                    { label: 'Read-Only', value: preview.readOnly, color: '#94a3b8' },
                    { label: 'Errors', value: preview.failed, color: '#f87171' },
                  ].map(b => (
                    <div key={b.label} style={{
                      padding: '0.5rem 1rem',
                      borderRadius: '6px',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      minWidth: '72px',
                    }}>
                      <div style={{ fontSize: '1.3rem', fontWeight: 700, color: b.color }}>{b.value}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{b.label}</div>
                    </div>
                  ))}
                </div>

                {/* Error warning */}
                {preview.failed > 0 && (
                  <div style={{
                    padding: '0.75rem 1rem',
                    borderRadius: '6px',
                    background: 'rgba(248,113,113,0.08)',
                    border: '1px solid #f87171',
                    color: '#f87171',
                    fontSize: '0.87rem',
                    marginBottom: '1rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '1rem',
                    flexWrap: 'wrap',
                  }}>
                    <span>❌ {preview.failed} row(s) have validation errors. Fix them and re-validate before executing.</span>
                    <button
                      id="dm-download-errors-btn"
                      type="button"
                      className="app-btn"
                      onClick={handleDownloadErrors}
                      disabled={downloadingErrors}
                      style={{ fontSize: '0.82rem', padding: '0.3rem 0.75rem', minHeight: 'auto', borderColor: '#f87171', color: '#f87171' }}
                    >
                      {downloadingErrors ? '⏳' : '📥'} Download Error Report
                    </button>
                  </div>
                )}

                {/* Execute button */}
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <button
                    id="dm-execute-btn"
                    type="button"
                    className="app-btn btn-primary"
                    onClick={handleExecute}
                    disabled={executing || preview.failed > 0}
                    style={{ minWidth: '180px', opacity: preview.failed > 0 ? 0.5 : 1 }}
                  >
                    {executing ? '⏳ Importing...' : '✅ Execute Import'}
                  </button>
                  <button
                    type="button"
                    className="app-btn"
                    onClick={() => { setPreview(null); setImportMessage(null); }}
                    disabled={executing}
                    style={{ minWidth: '140px' }}
                  >
                    Cancel
                  </button>
                </div>

                {importMessage && (
                  <div style={{
                    marginTop: '1rem',
                    padding: '0.75rem 1rem',
                    borderRadius: '6px',
                    background: importMessage.type === 'success' ? 'rgba(74,222,128,0.08)' : 'rgba(248,113,113,0.08)',
                    border: `1px solid ${importMessage.type === 'success' ? '#4ade80' : '#f87171'}`,
                    color: importMessage.type === 'success' ? '#4ade80' : '#f87171',
                    fontSize: '0.9rem',
                  }}>
                    {importMessage.type === 'success' ? '✅ ' : '❌ '}{importMessage.text}
                  </div>
                )}
              </div>

              {/* Preview Table */}
              <div className="card-surface">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                  <h4 style={{ margin: 0, fontSize: '0.95rem' }}>Row Detail Preview</h4>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <select
                      className="form-input"
                      style={{ padding: '0.2rem 0.5rem', fontSize: '0.8rem', minHeight: 'auto' }}
                      value={filterSheet}
                      onChange={e => setFilterSheet(e.target.value)}
                      id="dm-filter-sheet"
                    >
                      <option value="ALL">All Sheets</option>
                      {allSheets.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <select
                      className="form-input"
                      style={{ padding: '0.2rem 0.5rem', fontSize: '0.8rem', minHeight: 'auto' }}
                      value={filterAction}
                      onChange={e => setFilterAction(e.target.value)}
                      id="dm-filter-action"
                    >
                      <option value="ALL">All Actions</option>
                      {['CREATE', 'UPDATE', 'UNCHANGED', 'SKIP', 'READ_ONLY', 'REJECT'].map(a => (
                        <option key={a} value={a}>{a}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                        {['Sheet', 'Row', 'Business Key', 'Action', 'Message'].map(h => (
                          <th key={h} style={{ textAlign: 'left', padding: '0.5rem 0.75rem', color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                            No rows match the selected filters.
                          </td>
                        </tr>
                      ) : filteredRows.map((row, i) => (
                        <tr key={i} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                          <td style={{ padding: '0.4rem 0.75rem', color: 'var(--text-secondary)' }}>{row.sheet}</td>
                          <td style={{ padding: '0.4rem 0.75rem', color: 'var(--text-muted)' }}>{row.rowNumber}</td>
                          <td style={{ padding: '0.4rem 0.75rem', fontFamily: 'monospace', fontSize: '0.8rem' }}>{row.businessKey || '—'}</td>
                          <td style={{ padding: '0.4rem 0.75rem' }}>
                            <span style={{
                              color: actionColor(row.action),
                              fontWeight: 600,
                              fontSize: '0.78rem',
                              background: `${actionColor(row.action)}18`,
                              padding: '0.15rem 0.5rem',
                              borderRadius: '4px',
                            }}>
                              {row.action}
                            </span>
                          </td>
                          <td style={{ padding: '0.4rem 0.75rem', color: row.status === 'INVALID' ? '#f87171' : 'var(--text-muted)', fontSize: '0.8rem' }}>
                            {row.message || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filteredRows.length === 500 && (
                    <div style={{ textAlign: 'center', padding: '0.75rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      Showing first 500 rows. Use filters to narrow results.
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Safety note */}
          <div className="card-surface" style={{ background: 'rgba(96,165,250,0.05)', border: '1px solid rgba(96,165,250,0.2)' }}>
            <h4 style={{ margin: '0 0 0.6rem 0', color: '#60a5fa', fontSize: '0.9rem' }}>ℹ️ Import Guarantees</h4>
            <ul style={{ margin: 0, paddingLeft: '1.25rem', color: 'var(--text-secondary)', fontSize: '0.83rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              <li>A dry-run is always performed first — data is <strong>never written</strong> until you confirm execution.</li>
              <li>Base UOM changes are blocked if a product already has inventory or transaction history.</li>
              <li>Read-only sheets (Purchases, Sales, Payments, Ledgers, Transactions) are never imported.</li>
              <li>All domain business rules (stock policy, price validation, duplicate codes) are enforced during import.</li>
              <li>Historical financial records cannot be modified through import under any circumstances.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

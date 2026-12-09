import { useMemo, useState } from 'react';
import { ArrowLeft, Download, Eye, RefreshCw, Search } from 'lucide-react';
import { ImportJob, ImportType } from '../../../shared/types/import';
import { formatImportTypeLabel, IMPORT_CATALOG } from './importCatalog';
import {
  Button, DatePicker, DropdownMenu, EmptyState, FilterBar, FormField, Input, Modal, PageHeader,
  Pagination, Select, StatusBadge, SummaryCard, formatDateTimeDisplay,
} from '../ui';

const PAGE_SIZE = 15;

export default function ImportHistoryView({
  history,
  loading = false,
  onRefresh,
  onDownloadErrorReport,
  onBack,
}: {
  history: ImportJob[];
  loading?: boolean;
  onRefresh: () => void;
  onDownloadErrorReport: (jobId: string) => void;
  onBack: () => void;
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [selectedJob, setSelectedJob] = useState<ImportJob | null>(null);

  const summary = useMemo(() => {
    const total = history.length;
    const completed = history.filter((j) => j.status === 'COMPLETED').length;
    const partial = history.filter((j) => j.status === 'COMPLETED_WITH_ERRORS').length;
    const failed = history.filter((j) => j.status === 'FAILED' || j.status === 'CANCELLED').length;
    return { total, completed, partial, failed };
  }, [history]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((job) => {
      if (q && !job.fileName.toLowerCase().includes(q) && !job.id.toLowerCase().includes(q)) return false;
      if (typeFilter && job.importType !== typeFilter) return false;
      if (statusFilter && job.status !== statusFilter) return false;
      const day = job.createdAt.slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      return true;
    });
  }, [history, search, typeFilter, statusFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <section aria-label="Import History">
      <PageHeader
        group="Settings / Import Master Data"
        title="Import History"
        description="Review past master data imports, row counts, and downloadable error reports."
        actions={
          <>
            <Button onClick={onRefresh} disabled={loading}>
              <RefreshCw size={15} />
              <span>Refresh</span>
            </Button>
            <Button variant="primary" onClick={onBack}>
              <ArrowLeft size={15} />
              <span>Back to Import Master Data</span>
            </Button>
          </>
        }
      />

      <div className="sv-kpi-grid">
        <SummaryCard label="Total Imports" value={summary.total} />
        <SummaryCard label="Successful Imports" value={summary.completed} />
        <SummaryCard label="Partial Imports" value={summary.partial} />
        <SummaryCard label="Failed Imports" value={summary.failed} />
      </div>

      <div className="sv-card">
        <FilterBar>
          <FormField label="Search file name">
            <Input
              placeholder="Search by file name…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </FormField>
          <FormField label="Import Type">
            <Select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Import Types</option>
              {IMPORT_CATALOG.map((item) => (
                <option key={item.type} value={item.type}>
                  {item.title}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Status">
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="COMPLETED_WITH_ERRORS">Completed With Errors</option>
              <option value="FAILED">Failed</option>
              <option value="PROCESSING">Processing</option>
            </Select>
          </FormField>
          <FormField label="From Date">
            <DatePicker
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
            />
          </FormField>
          <FormField label="To Date">
            <DatePicker
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
            />
          </FormField>
          <Button
            onClick={() => {
              setSearch('');
              setTypeFilter('');
              setStatusFilter('');
              setDateFrom('');
              setDateTo('');
              setPage(1);
            }}
          >
            <Search size={14} />
            <span>Clear Filters</span>
          </Button>
        </FilterBar>

        {!paged.length ? (
          <EmptyState
            title="No import history found"
            description={
              history.length
                ? 'No import runs match the active filters.'
                : 'Completed and failed master data imports will appear here.'
            }
            action={
              !history.length ? (
                <Button variant="primary" onClick={onBack}>
                  Start Your First Import
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="sv-table-wrap">
            <table className="sv-table">
              <thead>
                <tr>
                  <th>Import Date &amp; Time</th>
                  <th>Import Type</th>
                  <th>File Name</th>
                  <th className="sv-num">Inserted</th>
                  <th className="sv-num">Updated</th>
                  <th className="sv-num">Skipped</th>
                  <th className="sv-num">Failed</th>
                  <th>Status</th>
                  <th className="sv-num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((job) => (
                  <tr key={job.id}>
                    <td>{formatDateTimeDisplay(job.createdAt)}</td>
                    <td><strong>{formatImportTypeLabel(job.importType as ImportType)}</strong></td>
                    <td>{job.fileName}</td>
                    <td className="sv-num">{job.insertedRows}</td>
                    <td className="sv-num">{job.updatedRows}</td>
                    <td className="sv-num">{job.skippedRows}</td>
                    <td className="sv-num" style={{ color: job.failedRows > 0 ? '#DC2626' : undefined, fontWeight: job.failedRows > 0 ? 600 : 400 }}>
                      {job.failedRows}
                    </td>
                    <td><StatusBadge status={job.status} /></td>
                    <td className="sv-num">
                      <DropdownMenu
                        label={`Actions for ${job.fileName}`}
                        items={[
                          {
                            key: 'details',
                            label: 'View Details',
                            icon: <Eye size={14} />,
                            onClick: () => setSelectedJob(job),
                          },
                          {
                            key: 'errors',
                            label: 'Download Error Report',
                            icon: <Download size={14} />,
                            disabled: job.invalidRows === 0 && job.failedRows === 0 && job.duplicateRows === 0,
                            reason: 'No error or duplicate rows recorded for this import.',
                            onClick: () => onDownloadErrorReport(job.id),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={page}
          totalPages={totalPages}
          totalItems={filtered.length}
          onPageChange={setPage}
        />
      </div>

      <Modal
        open={Boolean(selectedJob)}
        title={selectedJob ? `Import Details · ${selectedJob.fileName}` : 'Import Details'}
        onClose={() => setSelectedJob(null)}
        maxWidth={580}
      >
        {selectedJob && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div className="sv-form-grid">
              <div><div className="sv-field-label">Import Reference</div><div style={{ fontSize: 13 }}>{selectedJob.id}</div></div>
              <div><div className="sv-field-label">Import Type</div><div>{formatImportTypeLabel(selectedJob.importType)}</div></div>
              <div><div className="sv-field-label">Status</div><div><StatusBadge status={selectedJob.status} /></div></div>
              <div><div className="sv-field-label">File Size</div><div>{(selectedJob.fileSize / 1024).toFixed(1)} KB</div></div>
              <div><div className="sv-field-label">Total Rows</div><div>{selectedJob.totalRows}</div></div>
              <div><div className="sv-field-label">Inserted / Updated</div><div>{selectedJob.insertedRows} / {selectedJob.updatedRows}</div></div>
              <div><div className="sv-field-label">Skipped / Failed</div><div>{selectedJob.skippedRows} / {selectedJob.failedRows}</div></div>
              <div><div className="sv-field-label">Created At</div><div>{new Date(selectedJob.createdAt).toLocaleString()}</div></div>
            </div>
            {selectedJob.errorSummary && (
              <div className="sv-alert sv-alert-error" style={{ marginBottom: 0 }}>
                {selectedJob.errorSummary}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              {(selectedJob.invalidRows > 0 || selectedJob.failedRows > 0 || selectedJob.duplicateRows > 0) && (
                <Button onClick={() => onDownloadErrorReport(selectedJob.id)}>
                  <Download size={14} />
                  <span>Download Error Report</span>
                </Button>
              )}
              <Button variant="primary" onClick={() => setSelectedJob(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

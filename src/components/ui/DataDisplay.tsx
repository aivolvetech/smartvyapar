import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Controls';

export function SummaryCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
}) {
  return (
    <section className="sv-kpi-card">
      <div className="sv-kpi-head">
        <span>{label}</span>
        {icon && <span style={{ color: '#2563EB', display: 'inline-flex' }}>{icon}</span>}
      </div>
      <strong className="sv-kpi-value">{value}</strong>
      {hint && <span className="sv-kpi-hint">{hint}</span>}
    </section>
  );
}

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function StatusBadge({
  status,
  tone,
}: {
  status: string;
  tone?: BadgeTone;
}) {
  const normalized = status.toUpperCase();
  const resolvedTone: BadgeTone =
    tone ?? (normalized === 'INACTIVE' ? 'neutral' : undefined) ??
    (/PAID|POSTED|INVOICED|DISPATCHED|CLOSED|ACTIVE|COMPLETED|RECONCILED|OK/.test(normalized)
      ? 'success'
      : /DRAFT|PARTIAL|PENDING|LOW|HOLD|WARNING/.test(normalized)
        ? 'warning'
        : /CANCEL|VOID|FAIL|ERROR|OUT_OF_STOCK|NEGATIVE|OVERDUE/.test(normalized)
          ? 'danger'
          : /CONFIRMED|INFO|SOON/.test(normalized)
            ? 'info'
            : 'neutral');
  const label = (normalized === 'POSTED' ? 'Submitted' : status).toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
  return <span className={`sv-badge sv-badge-${resolvedTone}`}>{label}</span>;
}

export function Tabs<T extends string>({
  items,
  active,
  onChange,
}: {
  items: { key: T; label: string; count?: number }[];
  active: T;
  onChange: (key: T) => void;
}) {
  return (
    <div className="sv-tabs" role="tablist">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={active === item.key}
          className={`sv-tab${active === item.key ? ' is-active' : ''}`}
          onClick={() => onChange(item.key)}
        >
          <span>{item.label}</span>
          {item.count !== undefined && (
            <span style={{ fontSize: 11.5, opacity: 0.85 }}>({item.count})</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="sv-filter-bar">{children}</div>;
}

export interface DataColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T, index: number) => ReactNode;
  sortValue?: (row: T) => string | number;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  sortKey,
  sortDir,
  onSort,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  empty?: ReactNode;
  sortKey?: string;
  sortDir?: 'asc' | 'desc';
  onSort?: (key: string) => void;
}) {
  if (!rows.length && empty) return <>{empty}</>;
  return (
    <div className="sv-table-wrap">
      <table className="sv-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} className={col.align === 'right' ? 'sv-num' : undefined}>
                {onSort && col.sortValue ? (
                  <button
                    type="button"
                    onClick={() => onSort(col.key)}
                    style={{
                      background: 'none',
                      border: 0,
                      padding: 0,
                      font: 'inherit',
                      color: 'inherit',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>{col.header}</span>
                    {sortKey === col.key && <span>{sortDir === 'asc' ? '▲' : '▼'}</span>}
                  </button>
                ) : (
                  col.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)}>
              {columns.map((col) => (
                <td key={col.key} className={col.align === 'right' ? 'sv-num' : undefined}>
                  {col.render(row, index)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  totalItems,
  hasNext,
  onPageChange,
}: {
  page: number;
  totalPages?: number;
  totalItems?: number;
  hasNext?: boolean;
  onPageChange: (next: number) => void;
}) {
  const canNext = totalPages !== undefined ? page < totalPages : Boolean(hasNext);
  return (
    <div className="sv-pagination">
      <span>
        Page <strong>{page}</strong>
        {totalPages !== undefined && totalPages > 0 ? ` of ${totalPages}` : ''}
        {totalItems !== undefined ? ` · ${totalItems} records` : ''}
      </span>
      <div className="sv-pagination-actions">
        <Button size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft size={14} />
          <span>Previous</span>
        </Button>
        <Button size="sm" disabled={!canNext} onClick={() => onPageChange(page + 1)}>
          <span>Next</span>
          <ChevronRight size={14} />
        </Button>
      </div>
    </div>
  );
}

export function StickyActionFooter({
  left,
  right,
}: {
  left?: ReactNode;
  right: ReactNode;
}) {
  return (
    <div className="sv-sticky-footer">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>{left}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{right}</div>
    </div>
  );
}

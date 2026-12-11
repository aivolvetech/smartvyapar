import type { ReactNode } from 'react';
import { ArrowLeft, CheckCircle2, Clock, FileText, User, XCircle } from 'lucide-react';
import { StatusBadge, type BadgeTone } from './DataDisplay';
import { Button } from './Controls';
import { formatDateDisplay, formatDateTimeDisplay, formatINR } from '../../utils/formatters';

export { formatDateDisplay, formatDateTimeDisplay, formatINR };

export function PageLayout({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`sv-page-layout ${className}`.trim()}>{children}</div>;
}

export function PageSection({
  title,
  description,
  actions,
  children,
  className = '',
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`sv-card ${className}`.trim()}>
      {(title || description || actions) && (
        <div className="sv-section-head">
          <div>
            {title && <h2 className="sv-section-title">{title}</h2>}
            {description && <p className="sv-section-sub" style={{ marginBottom: 0 }}>{description}</p>}
          </div>
          {actions && <div className="sv-page-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function SummaryGrid({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`sv-kpi-grid ${className}`.trim()}>{children}</div>;
}

export function FilterToolbar({
  children,
  actions,
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="sv-filter-toolbar">
      <div className="sv-filter-toolbar-left">{children}</div>
      {actions && <div className="sv-filter-toolbar-right">{actions}</div>}
    </div>
  );
}

export function FormGrid({
  columns = 'auto',
  children,
}: {
  columns?: 'auto' | 2 | 3;
  children: ReactNode;
}) {
  const cls =
    columns === 2
      ? 'sv-form-grid sv-form-grid-2'
      : columns === 3
        ? 'sv-form-grid sv-form-grid-3'
        : 'sv-form-grid';
  return <div className={cls}>{children}</div>;
}

export function FormActionFooter({
  left,
  children,
}: {
  left?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sv-form-footer">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{left}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>{children}</div>
    </div>
  );
}

export function RecordHeader({
  title,
  subtitle,
  status,
  statusTone,
  actions,
  avatar,
}: {
  title: string;
  subtitle?: string;
  status?: string;
  statusTone?: BadgeTone;
  actions?: ReactNode;
  avatar?: ReactNode;
}) {
  return (
    <div className="sv-card sv-record-header">
      <div className={avatar ? "sv-record-identity" : undefined} style={{ display: 'flex', gap: avatar ? 12 : 4, flexDirection: avatar ? 'row' : 'column', minWidth: 0 }}>
        {avatar&&<div className="sv-record-avatar" aria-hidden="true">{avatar}</div>}
        <div style={{minWidth:0}}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 className="sv-section-title" style={{ margin: 0 }}>{title}</h2>
          {status && <StatusBadge status={status} tone={statusTone} />}
        </div>
        {subtitle && <div className="sv-page-desc" style={{ margin: 0 }}>{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="sv-page-actions">{actions}</div>}
    </div>
  );
}

export function RecordDetailsCard({
  title,
  items,
  icon,
  columns,
}: {
  title: string;
  items: { label: string; value: ReactNode }[];
  icon?: ReactNode;
  columns?: 1|2|3|4;
}) {
  return (
    <section className="sv-card">
      <h3 className={icon?"sv-card-title sv-record-card-heading":"sv-card-title"} style={{ marginBottom: 12 }}>{icon&&<span className="sv-record-card-icon" aria-hidden="true">{icon}</span>}{title}</h3>
      <dl className={`sv-details-grid${columns?` sv-details-cols-${columns}`:""}`}>
        {items.map((item) => (
          <div key={item.label} className="sv-details-item">
            <dt>{item.label}</dt>
            <dd>{item.value ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function TransactionLayout({
  main,
  summary,
}: {
  main: ReactNode;
  summary: ReactNode;
}) {
  return (
    <div className="sv-tx-layout">
      <div className="sv-tx-main">{main}</div>
      <aside className="sv-tx-summary">{summary}</aside>
    </div>
  );
}

export interface FinancialSummaryRow {
  label: string;
  value: number;
  highlight?: boolean;
  muted?: boolean;
}

export function FinancialSummary({
  title = 'Financial Summary',
  rows,
  footer,
}: {
  title?: string;
  rows: FinancialSummaryRow[];
  footer?: ReactNode;
}) {
  return (
    <section className="sv-card sv-financial-summary">
      <h3 className="sv-card-title" style={{ marginBottom: 12 }}>{title}</h3>
      <div className="sv-summary-rows">
        {rows.map((row) => (
          <div
            key={row.label}
            className={`sv-summary-line${row.highlight ? ' is-total' : ''}${row.muted ? ' is-muted' : ''}`}
          >
            <span>{row.label}</span>
            <span className="sv-num">{formatINR(row.value)}</span>
          </div>
        ))}
      </div>
      {footer && <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>{footer}</div>}
    </section>
  );
}

export function BackToListButton({
  label = 'Back to List',
  onClick,
  disabled,
  showEscHint = true,
}: {
  label?: string;
  onClick: () => void;
  disabled?: boolean;
  showEscHint?: boolean;
}) {
  return (
    <Button onClick={onClick} disabled={disabled}>
      <ArrowLeft size={14} aria-hidden="true" />
      <span>{label}</span>
      {showEscHint && <kbd className="sv-esc-hint">ESC</kbd>}
    </Button>
  );
}

export interface ActivityTimelineItem {
  id: string;
  action: string;
  status?: string;
  timestamp?: string | null;
  actor?: string | null;
  reference?: string | null;
  description?: string | null;
  tone?: 'info' | 'success' | 'warning' | 'danger';
}

export function ActivityTimeline({
  items,
  emptyMessage = 'No recorded activity yet.',
}: {
  items: ActivityTimelineItem[];
  emptyMessage?: string;
}) {
  if (!items.length) {
    return <p className="sv-field-hint" style={{ margin: 0 }}>{emptyMessage}</p>;
  }

  return (
    <ul className="sv-timeline">
      {items.map((item) => {
        const tone =
          item.tone ??
          (/CANCEL|REJECT|VOID|REVERSE/i.test(`${item.action} ${item.status || ''}`)
            ? 'danger'
            : /POST|INVOICE|COMPLETE|DISPATCH|APPROVE|PAID/i.test(`${item.action} ${item.status || ''}`)
              ? 'success'
              : /DRAFT|PENDING|HOLD/i.test(`${item.action} ${item.status || ''}`)
                ? 'warning'
                : 'info');

        const Icon =
          tone === 'danger' ? XCircle : tone === 'success' ? CheckCircle2 : tone === 'warning' ? Clock : FileText;

        return (
          <li key={item.id} className="sv-timeline-item">
            <div className="sv-timeline-rail" aria-hidden="true">
              <div className={`sv-timeline-dot is-${tone}`}>
                <Icon size={13} />
              </div>
              <div className="sv-timeline-line" />
            </div>
            <div className="sv-timeline-body">
              <div className="sv-timeline-top">
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13.5, color: 'var(--sv-text)' }}>{item.action}</strong>
                  {item.status && <StatusBadge status={item.status} />}
                  {item.reference && (
                    <code style={{ fontSize: 12, color: 'var(--sv-text-body)' }}>{item.reference}</code>
                  )}
                </div>
                {item.timestamp && (
                  <span style={{ fontSize: 12, color: 'var(--sv-text-secondary)' }}>
                    {formatDateTimeDisplay(item.timestamp)}
                  </span>
                )}
              </div>
              {item.description && (
                <div style={{ fontSize: 13, color: 'var(--sv-text-body)', marginBottom: item.actor ? 4 : 0 }}>
                  {item.description}
                </div>
              )}
              {item.actor && (
                <div className="sv-timeline-meta">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <User size={12} aria-hidden="true" /> {item.actor}
                  </span>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

import type { ReactNode } from 'react';

export function WorkspaceHeader({ distributor, username, collapsed, onToggle, onLogout }: {
  distributor?: string; username: string; collapsed?: boolean; onToggle?: () => void; onLogout: () => void;
}) {
  const now = new Date();
  const start = now.getFullYear() - (now.getMonth() < 3 ? 1 : 0);
  return <header className="workspace-header">
    <div className="workspace-identity">
      {onToggle && <button className="app-btn workspace-toggle" type="button" onClick={onToggle}
        aria-expanded={!collapsed} aria-controls="workspace-navigation" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />
        </svg>
      </button>}
      <strong>{distributor || 'Smart Vyapar'}</strong>
    </div>
    <div className="workspace-tools">
      <span className="workspace-year">FY {start}–{String(start + 1).slice(-2)}</span>
      <span className="workspace-offline">Offline</span>
      <span className="workspace-user">{username}</span>
      <button className="app-btn" type="button" onClick={onLogout}>Sign out</button>
    </div>
  </header>;
}

export function WorkspacePage({ group, title, description, actions }: {
  group?: string; title: string; description?: string; actions?: ReactNode;
}) {
  return <div className="workspace-page-heading">
    <div>
      {group && <nav aria-label="Breadcrumb" className="workspace-breadcrumb">{group} <span aria-hidden="true">/</span> {title}</nav>}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className="workspace-page-actions">{actions}</div>}
  </div>;
}

export function SummaryCards({ metrics }: { metrics: { label: string; value: ReactNode }[] }) {
  return <div className="workspace-metrics" aria-label="Summary">
    {metrics.map(({ label, value }) => <section className="workspace-metric" key={label}>
      <h2>{label}</h2><strong>{value}</strong>
    </section>)}
  </div>;
}

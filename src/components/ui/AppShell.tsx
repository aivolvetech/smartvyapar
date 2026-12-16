import SmartVyaparLogo from './SmartVyaparLogo';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Building2, ChevronDown, ChevronRight, LogOut, MapPin, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { BranchContextState } from '../../../shared/models/branch';

export function AppShell({
  collapsed = false,
  sidebar,
  header,
  children,
  scrollKey,
}: {
  scrollKey?: string;
  collapsed?: boolean;
  sidebar: ReactNode;
  header: ReactNode;
  children: ReactNode;
}) {
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => { main.current?.scrollTo({ top: 0, left: 0 }); }, [scrollKey]);

  return (
    <div className={`sv-shell dms-workspace${collapsed ? ' is-collapsed' : ''}`}>
      {sidebar}
      <div className="sv-main">
        {header}
        <main className="sv-main-scroll" ref={main}>{children}</main>
      </div>
    </div>
  );
}

export function Sidebar({
  brandTitle = 'Smart Vyapar',
  brandSubtitle = 'Distributor DMS',
  collapsed = false,
  username,
  roleLabel,
  onLogout,
  children,
}: {
  brandTitle?: string;
  brandSubtitle?: string;
  collapsed?: boolean;
  username?: string;
  roleLabel?: string;
  onLogout?: () => void;
  children: ReactNode;
}) {
  const initial = (username || 'U').slice(0, 1).toUpperCase();
  return (
    <aside className="sv-sidebar" aria-label="Primary Sidebar">
      <div className="sv-sidebar-brand">
        <div className="sv-brand-logo" aria-hidden="true"><SmartVyaparLogo size={34}/></div>
        {!collapsed && (
          <div style={{ minWidth: 0 }}>
            <div className="sv-brand-title">{brandTitle}</div>
            <div className="sv-brand-subtitle">{brandSubtitle}</div>
          </div>
        )}
      </div>
      <nav className="sv-sidebar-scroll" id="workspace-navigation" aria-label="Main navigation">
        {children}
      </nav>
      {onLogout && (
        <div className="sv-sidebar-footer">
          <div className="sv-user-chip" title={username || 'User'}>
            <div className="sv-user-avatar" aria-hidden="true">{initial}</div>
            {!collapsed && (
              <div className="sv-user-meta">
                <div className="sv-user-name">{username || 'User'}</div>
                {roleLabel && <div className="sv-user-role">{roleLabel}</div>}
              </div>
            )}
          </div>
          {!collapsed && (
            <button type="button" className="sv-sidebar-logout" onClick={onLogout} title="Sign out">
              <LogOut size={14} aria-hidden="true" />
              <span>Sign out</span>
            </button>
          )}
        </div>
      )}
    </aside>
  );
}

export function SidebarItem({
  icon,
  label,
  active,
  collapsed,
  badge,
  onClick,
  id,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  collapsed?: boolean;
  badge?: string;
  onClick: () => void;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      className={`sv-nav-item${active ? ' is-active' : ''}`}
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
    >
      <span style={{ display: 'inline-flex', flexShrink: 0 }} aria-hidden="true">{icon}</span>
      {!collapsed && <span className="sv-nav-label">{label}</span>}
      {!collapsed && badge && <span className="sv-nav-tag">{badge}</span>}
    </button>
  );
}

export function SidebarGroup({
  icon,
  label,
  expanded,
  activeGroup,
  collapsed,
  onToggle,
  children,
}: {
  icon: ReactNode;
  label: string;
  expanded: boolean;
  activeGroup?: boolean;
  collapsed?: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        className={`sv-nav-group-btn${activeGroup ? ' is-group-active' : ''}`}
        onClick={onToggle}
        aria-expanded={expanded}
        title={collapsed ? label : undefined}
      >
        <span style={{ display: 'inline-flex', flexShrink: 0 }} aria-hidden="true">{icon}</span>
        {!collapsed && (
          <>
            <span className="sv-nav-label">{label}</span>
            {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
          </>
        )}
      </button>
      {!collapsed && expanded && <div className="sv-nav-children">{children}</div>}
    </div>
  );
}

export function TopHeader({
  distributor,
  username,
  collapsed,
  onToggle,
  onLogout,
  dbConnected = true,
  branchContext,
  onSelectBranch,
  onSelectLocation,
  branchBusy = false,
  financialYearStartMonth = 4,
}: {
  distributor?: string;
  username?: string;
  collapsed?: boolean;
  onToggle?: () => void;
  onLogout?: () => void;
  dbConnected?: boolean;
  branchContext?: BranchContextState | null;
  onSelectBranch?: (branchId: string) => void;
  onSelectLocation?: (locationId: string) => void;
  branchBusy?: boolean;
  financialYearStartMonth?: number;
}) {
  const now = new Date();
  const start = now.getFullYear() - (now.getMonth() + 1 < financialYearStartMonth ? 1 : 0);
  return (
    <header className="sv-top-header">
      <div className="sv-header-left">
        {onToggle && (
          <button
            type="button"
            className="sv-btn sv-btn-icon"
            onClick={onToggle}
            aria-expanded={!collapsed}
            aria-controls="workspace-navigation"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        )}
        <span className="sv-header-shop" title={distributor || 'Smart Vyapar'}>{distributor || 'Smart Vyapar'}</span>
        {branchContext && branchContext.branches.length > 0 && (
          <div className="sv-header-branch" title="Active Branch Context">
            <Building2 size={14} aria-hidden="true" />
            <select
              aria-label="Active Branch"
              className="sv-header-branch-select"
              value={branchContext.activeBranchId}
              disabled={branchBusy || !onSelectBranch}
              onChange={(e) => onSelectBranch?.(e.target.value)}
            >
              {branchContext.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name} ({branch.code}){branch.isDefault ? ' • Default' : ''}
                </option>
              ))}
              {branchContext.canSelectAllBranches && branchContext.branches.length > 1 && (
                <option value="ALL">All Branches (Consolidated Preview)</option>
              )}
            </select>
          </div>
        )}
        {branchContext && (branchContext.locations.length > 0 || branchContext.isAllLocations) && (
          <div className="sv-header-branch" title="Active Stock Location Context">
            <MapPin size={14} aria-hidden="true" />
            <select
              aria-label="Active Stock Location"
              className="sv-header-branch-select"
              value={branchContext.activeLocationId || (branchContext.isAllLocations ? 'ALL_LOCATIONS' : '')}
              disabled={branchBusy || !onSelectLocation || branchContext.isAllBranches}
              onChange={(e) => onSelectLocation?.(e.target.value)}
            >
              {branchContext.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} ({loc.code}){loc.isDefault ? ' • Default' : ''}
                </option>
              ))}
              {branchContext.canSelectAllLocations && (branchContext.locations.length > 1 || branchContext.isAllBranches) && (
                <option value="ALL_LOCATIONS">All Locations (Read-Only)</option>
              )}
            </select>
          </div>
        )}
      </div>
      <div className="sv-header-right">
        <span className="sv-badge sv-badge-neutral">FY {start}–{String(start + 1).slice(-2)}</span>
        <span className="sv-badge sv-badge-success">Offline Ready</span>
        <span className={`sv-badge ${dbConnected ? 'sv-badge-info' : 'sv-badge-warning'}`}>
          {dbConnected ? 'Encrypted DB' : 'DB Offline'}
        </span>
        {username && <span style={{ fontSize: 13.5, fontWeight: 600, color: '#334155' }}>{username}</span>}
        {onLogout && (
          <button type="button" className="sv-btn sv-btn-sm" onClick={onLogout}>
            <LogOut size={14} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        )}
      </div>
    </header>
  );
}

export function Breadcrumb({ items }: { items: string[] }) {
  return (
    <nav aria-label="Breadcrumb" className="sv-breadcrumb">
      {items.map((item, idx) => (
        <span key={`${item}-${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {idx > 0 && <ChevronRight size={13} aria-hidden="true" />}
          <span style={idx === items.length - 1 ? { color: '#0F172A', fontWeight: 600 } : undefined}>{item}</span>
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({
  group,
  title,
  description,
  actions,
}: {
  group?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="sv-page-header">
      <div>
        {group && <Breadcrumb items={[group, title]} />}
        <h1 className="sv-page-title">{title}</h1>
        {description && <p className="sv-page-desc">{description}</p>}
      </div>
      {actions && <div className="sv-page-actions">{actions}</div>}
    </div>
  );
}

import { ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Inbox, Loader2, MoreVertical, X } from 'lucide-react';
import { Button } from './Controls';
import { useEscapeLayer } from '../../utils/escapeNavigation';

export interface DropdownMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  reason?: string;
  onClick: () => void;
}

export function DropdownMenu({
  items,
  label = 'Actions',
}: {
  items: DropdownMenuItem[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEscapeLayer('dropdown', open, () => {
    setOpen(false);
    triggerRef.current?.focus();
  });

  useEffect(() => {
    if (!open) return;
    const position = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuWidth = 220;
      const estimatedHeight = Math.min(340, items.length * 38 + 16);
      const left = Math.min(window.innerWidth - menuWidth - 10, Math.max(8, rect.right - menuWidth));
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow < estimatedHeight && rect.top > estimatedHeight
          ? Math.max(8, rect.top - estimatedHeight - 4)
          : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 4);
      setCoords({ top, left });
    };
    position();
    const onOutside = (e: MouseEvent) => {
      if (!triggerRef.current?.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const buttons = Array.from(menuRef.current?.querySelectorAll('button:not(:disabled)') ?? []) as HTMLButtonElement[];
        if (!buttons.length) return;
        e.preventDefault();
        const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (currentIdx + 1) % buttons.length
            : (currentIdx - 1 + buttons.length) % buttons.length;
        buttons[nextIdx]?.focus();
      }
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, items.length]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="sv-btn sv-btn-sm sv-btn-icon"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <MoreVertical size={15} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="sv-dropdown-menu"
            style={{ top: coords.top, left: coords.left }}
          >
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                title={item.disabled && item.reason ? item.reason : undefined}
                className={`sv-dropdown-item${item.danger ? ' is-danger' : ''}`}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
              >
                {item.icon && <span style={{ display: 'inline-flex', flexShrink: 0 }}>{item.icon}</span>}
                <span style={{ flex: 1 }}>{item.label}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 560,
  className = '',
  dismissible = true,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: number;
  className?: string;
  dismissible?: boolean;
}) {
  useEscapeLayer('modal', open && dismissible, onClose);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel || panel.contains(document.activeElement)) return;
      const field = panel.querySelector<HTMLElement>('input:not([type=hidden]):not([type=file]):not(:disabled):not([readonly]), textarea:not(:disabled):not([readonly]), select:not(:disabled)');
      (field ?? panel).focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (previous instanceof HTMLElement && previous.isConnected && (document.activeElement === document.body || panelRef.current?.contains(document.activeElement))) previous.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="sv-backdrop" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => dismissible && e.target === e.currentTarget && onClose()}>
      <div ref={panelRef} tabIndex={-1} className={`sv-modal ${className}`} style={{ maxWidth }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 className="sv-section-title" style={{ margin: 0 }}>{title}</h2>
          {dismissible && <Button size="sm" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </Button>}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEscapeLayer('modal', open, onClose);

  if (!open) return null;
  return createPortal(
    <div className="sv-backdrop" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sv-drawer">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 className="sv-section-title" style={{ margin: 0 }}>{title}</h2>
          <Button size="sm" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </Button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmationDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth={440}>
      <p style={{ margin: '0 0 18px', color: '#475569' }}>{message}</p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
          {busy ? 'Please wait…' : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Toast({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  if (!message) return null;
  return (
    <div className="sv-toast-stack" role="status">
      <div className="sv-toast">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <CheckCircle2 size={16} color="#4ADE80" />
          <span>{message}</span>
        </span>
        {onDismiss && (
          <button type="button" onClick={onDismiss} style={{ background: 'none', border: 0, color: '#94A3B8', cursor: 'pointer' }}>
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

export function LoadingState({ message = 'Loading…' }: { message?: string }) {
  return (
    <div className="sv-state-box" role="status">
      <Loader2 size={22} className="sv-spin" />
      <span style={{ fontWeight: 600 }}>{message}</span>
    </div>
  );
}

export function EmptyState({
  title = 'No records found',
  description,
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="sv-state-box">
      <Inbox size={26} color="#64748B" />
      <strong style={{ color: '#0F172A' }}>{title}</strong>
      {description && <span style={{ fontSize: 13.5 }}>{description}</span>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <div className="sv-alert sv-alert-error" role="alert">
      <AlertCircle size={18} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1 }}>{message}</span>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

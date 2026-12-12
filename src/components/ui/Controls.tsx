import {
  ButtonHTMLAttributes,
  forwardRef,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search } from 'lucide-react';

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost' | 'icon';
  size?: 'sm' | 'md';
}) {
  const variantClass =
    variant === 'primary'
      ? 'sv-btn-primary'
      : variant === 'danger'
        ? 'sv-btn-danger'
        : variant === 'ghost'
          ? 'sv-btn-ghost'
          : variant === 'outline'
            ? 'sv-btn-outline'
            : variant === 'icon'
              ? 'sv-btn-icon'
              : '';
  const sizeClass = size === 'sm' ? 'sv-btn-sm' : '';
  return (
    <button type={type} className={`sv-btn ${variantClass} ${sizeClass} ${className}`.trim()} {...props}>
      {children}
    </button>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = '', ...props }, ref) {
    return <input ref={ref} className={`sv-input ${className}`.trim()} {...props} />;
  },
);

export function DatePicker({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="date" className={`sv-input ${className}`.trim()} {...props} />;
}

export function Select({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`sv-select ${className}`.trim()} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`sv-textarea ${className}`.trim()} {...props} />;
}

export function FormField({
  label,
  required,
  error,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="sv-field">
      <label className="sv-field-label" htmlFor={htmlFor}>
        {label}
        {required && <span className="sv-field-required" aria-hidden="true">*</span>}
      </label>
      {children}
      {error && <span className="sv-field-error" role="alert">{error}</span>}
      {!error && hint && <span className="sv-field-hint">{hint}</span>}
    </div>
  );
}

export function FormSection({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sv-form-section">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
        <div>
          <h2 className="sv-section-title">{title}</h2>
          {description && <p className="sv-section-sub" style={{ marginBottom: 0 }}>{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export interface SearchableOption<T = unknown> {
  value: string;
  label: string;
  sublabel?: string;
  meta?: string;
  stockLabel?: string;
  stockTone?: 'positive' | 'zero' | 'unknown';
  data?: T;
}

export function SearchableSelect<T = unknown>({
  options,
  value,
  onChange,
  placeholder = 'Search and select…',
  disabled = false,
  emptyText = 'No matching options',
  ariaLabel,
  fallbackLabel,
  searchOptions,
}: {
  options: SearchableOption<T>[];
  value: string;
  onChange: (value: string, option?: SearchableOption<T>) => void;
  placeholder?: string;
  disabled?: boolean;
  emptyText?: string;
  ariaLabel?: string;
  fallbackLabel?: string;
  searchOptions?: (query:string)=>Promise<SearchableOption<T>[]>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [remote,setRemote]=useState<{query:string;loader:typeof searchOptions;options:SearchableOption<T>[];error:string}>();
  useEffect(()=>{if(!open||!searchOptions)return;let active=true;setRemote(undefined);const timer=setTimeout(()=>{searchOptions(query.trim()).then(options=>{if(active)setRemote({query,loader:searchOptions,options,error:''});}).catch(e=>{if(active)setRemote({query,loader:searchOptions,options:[],error:e instanceof Error?e.message:'Search failed.'});});},200);return()=>{active=false;clearTimeout(timer);};},[open,query,searchOptions]);
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 280, maxHeight: 264 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selected = options.find((opt) => opt.value === value);
  const displayLabel = selected
    ? `${selected.label}${selected.sublabel ? ` (${selected.sublabel})` : ''}`
    : value
      ? (fallbackLabel ? `${fallbackLabel} (${value})` : value)
      : '';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if(searchOptions)return remote?.query===query&&remote?.loader===searchOptions?remote.options.slice(0,60):[];
    if (!q) return options.slice(0, 60);
    return options
      .filter((opt) => `${opt.label} ${opt.sublabel ?? ''} ${opt.meta ?? ''}`.toLowerCase().includes(q))
      .slice(0, 60);
  }, [options, query, searchOptions, remote]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(window.innerWidth - 16, Math.max(rect.width, 260));
      const below = window.innerHeight - rect.bottom;
      const above = rect.top;
      const maxHeight = Math.min(264, Math.max(80, (below < 264 && above > below ? above : below) - 12));
      const height = Math.min(maxHeight, 54 + Math.max(1, filtered.length) * 40);
      const top = below < height + 8 && above > below ? Math.max(8, rect.top - height - 4) : rect.bottom + 4;
      setCoords({ top, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), width, maxHeight });
    };
    updatePosition();
    const onOutside = (e: MouseEvent) => {
      if (
        !triggerRef.current?.contains(e.target as Node) &&
        !menuRef.current?.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, filtered.length]);

  return (
    <div className="sv-lookup">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || placeholder}
        aria-expanded={open}
        className="sv-btn"
        style={{
          width: '100%',
          justifyContent: 'space-between',
          fontWeight: displayLabel ? 500 : 400,
          color: displayLabel ? '#0F172A' : '#64748B',
          padding: '0 12px',
        }}
        onClick={() => {
          setQuery('');
          setOpen((prev) => !prev);
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {displayLabel || placeholder}
        </span>
        <ChevronDown size={15} style={{ flexShrink: 0, color: '#64748B' }} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="sv-lookup-menu"
            style={coords}
          >
            <div style={{ position: 'relative', marginBottom: 6 }}>
              <Search
                size={14}
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#64748B' }}
              />
              <Input
                aria-label="Filter options"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type to search…"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  minHeight: 38,
                  padding: '6px 10px 6px 30px',
                  border: '1px solid #CBD5E1',
                  borderRadius: 7,
                  fontSize: 13.5,
                }}
              />
            </div>
            {filtered.length ? (
              filtered.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`sv-lookup-option${opt.value === value ? ' is-highlighted' : ''}`}
                  onClick={() => {
                    onChange(opt.value, opt);
                    setOpen(false);
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {opt.label}
                    </div>
                    {opt.sublabel && <div style={{ fontSize: 12, color: '#64748B' }}>{opt.sublabel}</div>}
                  </div>
                  {(opt.meta || opt.stockLabel) && (
                    <div style={{ textAlign: 'right', flexShrink: 0, fontSize: 12 }}>
                      {opt.meta && <div style={{ fontWeight: 600, color: '#334155' }}>{opt.meta}</div>}
                      {opt.stockLabel && <div style={{ fontWeight: 600, color: opt.stockTone === 'positive' ? '#15803d' : opt.stockTone === 'zero' ? '#b91c1c' : '#64748b' }}>{opt.stockLabel}</div>}
                    </div>
                  )}
                </button>
              ))
            ) : (
              <div style={{ padding: '12px 10px', fontSize: 13, color: '#64748B', textAlign: 'center' }}>{searchOptions?(remote?.query===query&&remote?.loader===searchOptions?(remote.error||emptyText):'Searching…'):emptyText}</div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

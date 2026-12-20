import { useEffect, useId, useState } from 'react';
import { History } from 'lucide-react';
import { Modal, SidebarItem } from '../ui';
import ReportLayout from '../reports/ReportLayout';

type Item = { id: string; name: string; productCode: string };
type Access = { sales: boolean; purchase: boolean };

export default function HistoryShortcut({ collapsed, sales, purchase }: Access & { collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  const allowed = sales || purchase;
  useEffect(() => {
    if (!allowed) return;
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || !event.altKey ||
          event.ctrlKey || event.shiftKey || event.metaKey || event.code !== 'KeyH' ||
          document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [allowed]);
  if (!allowed) return null;
  return <>
    <SidebarItem icon={<History size={17} />} label="Product History" collapsed={collapsed}
      active={open} onClick={() => setOpen(true)} />
    {open && <Modal open title="Product History · Alt + H" maxWidth={1260} onClose={() => setOpen(false)}>
      <Lookup sales={sales} purchase={purchase} />
    </Modal>}
  </>;
}

function Lookup({ sales, purchase }: Access) {
  const list = useId();
  const [query, setQuery] = useState('');
  const [selected, select] = useState<Item | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [message, setMessage] = useState('');
  const [index, setIndex] = useState(0);
  const term = query.trim();
  useEffect(() => {
    if (!term || selected) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const result = await window.smartVyapar.listProducts({
          search: term, page: 1, pageSize: 50, sortBy: 'name', sortDirection: 'ASC'
        });
        if (!current) return;
        if (!result.success || !result.data) throw new Error();
        const rows = [...result.data.items];
        const exact = (p: Item) => Number(p.productCode.toLowerCase() === term.toLowerCase());
        rows.sort((a,b) => exact(b) - exact(a));
        setItems(rows);
        setMessage(rows.length ? '' : 'No matching products. Try another code or name.');
      } catch {
        if (current) setMessage('Product search failed. Please try again.');
      }
    }, 180);
    return () => { current = false; window.clearTimeout(timer); };
  }, [term, selected]);
  useEffect(() => {
    if (items.length) document.getElementById(list + index)?.scrollIntoView({ block: 'nearest' });
  }, [items, index, list]);
  function choose(item: Item) {
    select(item);
    setQuery(item.productCode + ' · ' + item.name);
    setItems([]);
    setMessage('');
  }
  return <div>
    <input type="search" autoFocus role="combobox" aria-label="Product code or name"
      placeholder="Type product code or name" value={query} aria-autocomplete="list"
      aria-expanded={!!items.length} aria-controls={items.length ? list : undefined}
      aria-activedescendant={items.length ? list + index : undefined}
      style={{ width:'100%', padding:12, border:'1px solid #94a3b8', borderRadius:6 }}
      onFocus={e => e.currentTarget.select()}
      onClick={e => { if (selected) e.currentTarget.select(); }}
      onChange={e => {
        const value = e.currentTarget.value;
        setQuery(value);
        if (!selected && value.trim() === term) return;
        select(null); setItems([]); setIndex(0);
        setMessage(value.trim() ? 'Searching…' : '');
      }}
      onKeyDown={e => {
        if (!items.length || e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); choose(items[index]); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        }
      }} />
    {message && <p role="status">{message}</p>}
    {!!items.length && <div role="listbox" id={list} aria-label="Matching products"
      style={{ maxHeight:240, overflowY:'auto', border:'1px solid #cbd5e1', borderRadius:6 }}>
      {items.map((item,i) => <div role="option" aria-selected={index === i} id={list + i} key={item.id}
        style={{ padding:10, background:index === i ? '#dbeafe' : '#fff', color:'#142841', cursor:'pointer' }}
        onMouseDown={e => e.preventDefault()} onClick={() => choose(item)}>
        <strong>{item.productCode}</strong> · {item.name}
      </div>)}
    </div>}
    {!selected && !term && <p>Choose a product to view all available dates. Use ↑ ↓ and Enter to select.</p>}
    {selected && (['sales','purchase'] as const).map(report =>
      (report === 'sales' ? sales : purchase) && <section key={selected.id + report}>
        <h3>{report === 'sales' ? 'Sales History' : 'Purchase History'}</h3>
        <ReportLayout report={report} productId={selected.id} initialView="item-lines" fixedView />
      </section>)}
  </div>;
}

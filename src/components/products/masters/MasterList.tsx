import { useWorkspaceAccess } from '../../../navigation/workspaceAccess';
import { useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Plus } from 'lucide-react';
import { Button, DropdownMenu, EmptyState, ErrorState, Input, LoadingState, Select, StatusBadge } from '../../ui';
import type { DropdownMenuItem } from '../../ui';

interface RecordRow { id: string; isActive: boolean }
interface Column<T> {
  label: string;
  value: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
}
const PAGE_SIZE = 25;

export default function MasterList<T extends RecordRow>({
  rows, columns, label, loading, error, onRetry, onNew, actions,
}: {
  rows: T[];
  columns: Column<T>[];
  label: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNew?: () => void;
  actions?: (row: T) => DropdownMenuItem[];
}) {
  const can = useWorkspaceAccess();
  if (!can('products.create')) onNew = undefined;
  if (!can('products.editDraft')) actions = undefined;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState<{ index: number; descending: boolean }>();
  const [page, setPage] = useState(1);
  const query = search.trim().toLocaleLowerCase();
  const filtered = rows.filter((row) =>
    (status === 'all' || row.isActive === (status === 'active')) &&
    columns.some((column) => String(column.value(row) ?? '').toLocaleLowerCase().includes(query)),
  );
  if (sort) {
    const value = columns[sort.index].value;
    filtered.sort((a, b) => {
      const left = value(a);
      const right = value(b);
      const comparison = typeof left === 'number' && typeof right === 'number'
        ? left - right : String(left ?? '').localeCompare(String(right ?? ''), undefined, { numeric: true });
      return sort.descending ? -comparison : comparison;
    });
  }
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return <section className="sv-master-workspace">
    <div className="sv-master-toolbar">
      <Input type="search" aria-label={`Search ${label.toLowerCase()} records`} placeholder="Search records"
        value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      <Select aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
        <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
      </Select>
      {onNew && <Button variant="primary" onClick={onNew}><Plus size={16} /> New {label}</Button>}
    </div>
    {error && <ErrorState message={error} onRetry={onRetry} />}
    {loading ? <LoadingState message="Loading records…" /> : visible.length === 0
      ? <EmptyState title={query || status !== 'all' ? 'No matching records' : 'No records yet'} />
      : <div className="sv-table-wrap sv-master-table"><table className="sv-table">
        <thead><tr>
          {columns.map((column, index) => {
            const direction = sort?.index === index ? (sort.descending ? 'descending' : 'ascending') : 'none';
            const Icon = direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowUpDown;
            return <th key={column.label} scope="col" aria-sort={direction}>
              <button type="button" className="sv-master-sort" onClick={() => {
                setSort({ index, descending: sort?.index === index && !sort.descending }); setPage(1);
              }}>{column.label} <Icon size={13} aria-hidden="true" /></button>
            </th>;
          })}
          <th scope="col">Status</th>{actions && <th scope="col">Actions</th>}
        </tr></thead>
        <tbody>{visible.map((row) => <tr key={row.id}>
          {columns.map((column) => <td key={column.label}>{column.render ? column.render(row) : column.value(row) ?? '—'}</td>)}
          <td><StatusBadge status={row.isActive ? 'ACTIVE' : 'INACTIVE'} /></td>
          {actions && <td><DropdownMenu items={actions(row)} label="Record actions" /></td>}
        </tr>)}</tbody>
      </table></div>}
    {pageCount > 1 && <div className="sv-master-pager">
      <span>Page {currentPage} of {pageCount}</span>
      <Button size="sm" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</Button>
      <Button size="sm" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</Button>
    </div>}
  </section>;
}

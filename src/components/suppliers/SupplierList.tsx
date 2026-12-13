import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
﻿import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Plus, Upload } from 'lucide-react';
import type { SupplierFilter, SupplierListResult } from '../../../shared/models/supplier-purchase';
import { Button, DropdownMenu, EmptyState, ErrorState, Input, LoadingState, Select, StatusBadge } from '../ui';

interface Props {
  onCreate: () => void;
  onEdit: (id: string) => void;
  onView: (id: string) => void;
  onImport?: () => void;
  revision: number;
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export default function SupplierList({ onCreate, onEdit, onView, onImport, revision }: Props) {
  const can = useWorkspaceAccess();
  const [result, setResult] = useState<SupplierListResult>();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<SupplierFilter['sortBy']>('name');
  const [sortDirection, setSortDirection] = useState<SupplierFilter['sortDirection']>('ASC');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(async () => {
      try {
        const response = await window.smartVyapar.getSuppliers({
          search: search.trim() || undefined, isActive: status === 'all' ? undefined : status === 'active',
          page, pageSize: 25, sortBy, sortDirection,
        });
        if (!current) return;
        if (!response.success || !response.data) throw new Error(response.error || 'Could not load suppliers.');
        const lastPage = Math.max(1, response.data.pagination.totalPages);
        if (page > lastPage) setPage(lastPage);
        else setResult(response.data);
      } catch (problem) {
        if (current) setError(problem instanceof Error ? problem.message : 'Could not load suppliers.');
      } finally {
        if (current) setLoading(false);
      }
    }, 150);
    return () => { current = false; window.clearTimeout(timer); };
  }, [search, status, page, sortBy, sortDirection, refresh, revision]);

  async function toggleActive(id: string, active: boolean) {
    setError('');
    try {
      const response = await window.smartVyapar.setSupplierActive(id, !active);
      if (!response.success) throw new Error(response.error || 'Could not change supplier status.');
      setRefresh((value) => value + 1);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not change supplier status.');
    }
  }

  function header(label: string, field: SupplierFilter['sortBy']) {
    const direction = sortBy !== field ? 'none' : sortDirection === 'ASC' ? 'ascending' : 'descending';
    const Icon = direction === 'none' ? ArrowUpDown : direction === 'ascending' ? ArrowUp : ArrowDown;
    return <th scope="col" aria-sort={direction}><button type="button" className="sv-master-sort" onClick={() => {
      setSortDirection(sortBy === field && sortDirection === 'ASC' ? 'DESC' : 'ASC');
      setSortBy(field); setPage(1);
    }}>{label} <Icon size={13} aria-hidden="true" /></button></th>;
  }

  return <section className="sv-master-workspace">
    <div className="sv-master-toolbar">
      <Input type="search" aria-label="Search suppliers" placeholder="Search code, name, phone or GST"
        value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      <Select aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
        <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
      </Select>
      {onImport && <Button onClick={onImport}><Upload size={16} /> Import</Button>}
      <Button disabled={!can('suppliers.create')} variant="primary" onClick={onCreate}><Plus size={16} /> New Supplier</Button>
    </div>
    {error && <ErrorState message={error} onRetry={() => setRefresh((value) => value + 1)} />}
    {loading ? <LoadingState message="Loading suppliers…" /> : !result?.items.length
      ? <EmptyState title="No suppliers found" />
      : <div className="sv-table-wrap sv-master-table"><table className="sv-table">
        <thead><tr>{header('Code', 'supplierCode')}{header('Supplier', 'name')}<th>Contact</th><th>GSTIN</th>
          {header('City', 'city')}<th>Terms</th>{header('Outstanding', 'outstanding')}<th>Status</th><th>Actions</th></tr></thead>
        <tbody>{result.items.map((row) => <tr key={row.id}>
          <td>{row.supplierCode}</td>
          <td><button className="sv-doc-link" type="button" onClick={() => onView(row.id)}>{row.name}</button></td>
          <td>{row.contactPerson || '—'}{row.phone && <div>{row.phone}</div>}</td><td>{row.gstNumber || '—'}</td>
          <td>{row.city || '—'}</td><td>{row.paymentTermsDays} days</td><td className="sv-num">{rupees.format(row.outstanding)}</td>
          <td><StatusBadge status={row.isActive ? 'ACTIVE' : 'INACTIVE'} /></td>
          <td><DropdownMenu label={`Actions for ${row.name}`} items={[
            { key: 'view', label: 'View', onClick: () => onView(row.id) },
            { key: 'edit', disabled: !can('suppliers.editDraft'), label: 'Edit', onClick: () => onEdit(row.id) },
            { key: 'status', disabled: !can('suppliers.activate'), label: row.isActive ? 'Deactivate' : 'Activate', danger: row.isActive,
              onClick: () => void toggleActive(row.id, row.isActive) },
          ]} /></td>
        </tr>)}</tbody>
      </table></div>}
    {!loading && result && result.pagination.totalPages > 1 && <div className="sv-master-pager">
      <span>Page {page} of {result.pagination.totalPages}</span>
      <Button size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
      <Button size="sm" disabled={page >= result.pagination.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>}
  </section>;
}

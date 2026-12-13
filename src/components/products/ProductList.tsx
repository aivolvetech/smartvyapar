import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import type { ProductDeleteResult } from '../../../shared/models/product-delete';
import { formatWeight } from '../../../shared/models/weight';
import { saveCsv } from '../import/saveCsv';
import { useState, useEffect } from 'react';
import { ProductListItem, ProductListFilter, ProductListResult, ProductSortField } from '../../../shared/types/ipc';

import { ArrowDown, ArrowUp, ArrowUpDown, Download, Plus, Search, Upload } from 'lucide-react';
import { Button, ConfirmationDialog, DropdownMenu, EmptyState, ErrorState, Input, LoadingState, Pagination, StatusBadge } from '../ui';

interface Props {
  revision?: number;
  onView: (id: string) => void;
  onEdit: (id: string) => void;
  onCreate: () => void;
  onImport?: () => void;
  readOnly?: boolean;
}

const DEFAULT_FILTER: ProductListFilter = {
  page: 1, pageSize: 50,
  sortBy: 'name', sortDirection: 'ASC',
  isActive: true,
};

export default function ProductList({ onView, onEdit, onCreate, onImport, revision = 0, readOnly = false }: Props) {
  const can = useWorkspaceAccess();
  const [result, setResult] = useState<ProductListResult | null>(null);
  const [filter, setFilter] = useState<ProductListFilter>(DEFAULT_FILTER);
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [pendingDelete, setPendingDelete] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteResult, setDeleteResult] = useState<ProductDeleteResult | null>(null);
  const [pendingInactive, setPendingInactive] = useState<string|null>(null);
  async function removeSelected() {
    if(deleting||readOnly||!pendingDelete.length)return;
    setDeleting(true);setError(null);setDeleteResult(null);
    try {
      const res=await window.smartVyapar.deleteProducts(pendingDelete);
      if(!res.success||!res.data)throw new Error(res.error||'Deletion failed.');
      setDeleteResult(res.data);setSelected([]);setPendingDelete([]);
      const next={...filter,page:1};setFilter(next);await load(next);
    }catch(e){setError(e instanceof Error?e.message:'Deletion failed.');setPendingDelete([]);}finally{setDeleting(false);}
  }
  async function deactivateBlocked(){
    if(!pendingInactive||deleting||readOnly)return;
    setDeleting(true);
    try{const res=await window.smartVyapar.setProductActive(pendingInactive,false);if(!res.success)throw new Error(res.error||'Deactivation failed.');setDeleteResult(prev=>prev?{...prev,blocked:prev.blocked.map(b=>b.id===pendingInactive?{...b,canDeactivate:false,reason:b.reason+' Product is inactive.'}:b)}:prev);await load(filter);}
    catch(e){setError(e instanceof Error?e.message:'Deactivation failed.');}finally{setDeleting(false);setPendingInactive(null);}
  }

  const load = async (f: ProductListFilter) => {
    setLoading(true);
    setSelected([]);
    setError(null);
    try {
      const res = await (window as any).smartVyapar.listProducts(f);
      if (res.success) setResult(res.data);
      else setError(res.error || 'Failed to load products.');
    } catch { setError('IPC communication error.'); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(filter); }, [revision]);

  const applySearch = () => {
    const f: ProductListFilter = { ...filter, search: searchInput.trim() || undefined, page: 1 };
    setFilter(f);
    load(f);
  };

  const handleSort = (col: ProductSortField) => {
    const dir = filter.sortBy === col && filter.sortDirection === 'ASC' ? 'DESC' : 'ASC';
    const f: ProductListFilter = { ...filter, sortBy: col, sortDirection: dir, page: 1 };
    setFilter(f);
    load(f);
  };

  const handlePage = (page: number) => {
    const f: ProductListFilter = { ...filter, page };
    setFilter(f);
    load(f);
  };

  const toggleShowAll = () => {
    const newShowAll = !showAll;
    setShowAll(newShowAll);
    const f: ProductListFilter = { ...filter, isActive: newShowAll ? undefined : true, page: 1 };
    setFilter(f);
    load(f);
  };

  const toggleActive = async (item: ProductListItem) => {
    try {
      const result = await window.smartVyapar.setProductActive(item.id, !item.isActive);
      if (!result.success) throw new Error(result.error || 'Could not change product status.');
      load(filter);
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Failed to update product status.'); }
  };

  async function exportProducts() {
    setExporting(true);
    try {
      const rows: (string | number)[][] = [[
        'Product Code', 'Product Name', 'Product Type', 'SKU', 'Description', 'Unit Code', 'HSN/SAC Code',
        'Tax Code', 'Brand', 'Category', 'Track Inventory', 'Allow Negative Stock', 'Minimum Stock', 'Maximum Stock',
        'Reorder Level', 'Purchase Price', 'Selling Price', 'MRP', 'Active', 'Weight', 'Weight Unit',
      ]];
      let totalPages = 1;
      for (let page = 1; page <= totalPages; page += 1) {
        const result = await window.smartVyapar.listProducts({ ...filter, page, pageSize: 200 });
        if (!result.success || !result.data) throw new Error(result.error || 'Could not export products.');
        totalPages = result.data.pagination.totalPages;
        for (const product of result.data.items) {
          rows.push([
            product.productCode, product.name, product.productType, product.sku ?? '', product.description ?? '',
            product.unitShortName ?? '', product.hsnSacCode ?? '', product.taxCode ?? '', product.brandName ?? '',
            product.categoryName ?? '', product.trackInventory ? 'TRUE' : 'FALSE', product.allowNegativeStock ? 'TRUE' : 'FALSE',
            product.minimumStockLevel ?? '', product.maximumStockLevel ?? '', product.reorderLevel ?? '',
            product.purchasePrice ?? '', product.sellingPrice ?? '', product.mrp ?? '',
            product.isActive ? 'TRUE' : 'FALSE', product.weight ?? '', product.weightUnit ?? '',
          ]);
        }
      }
      saveCsv('products.csv', rows);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not export products.');
    } finally {
      setExporting(false);
    }
  }

  function sortHeader(label: string, column: ProductSortField) {
    const direction = filter.sortBy !== column ? 'none' : filter.sortDirection === 'ASC' ? 'ascending' : 'descending';
    const Icon = direction === 'none' ? ArrowUpDown : direction === 'ascending' ? ArrowUp : ArrowDown;
    return <th scope="col" aria-sort={direction}>
      <button className="sv-master-sort" type="button" onClick={() => handleSort(column)}>
        {label} <Icon size={13} aria-hidden="true" />
      </button>
    </th>;
  }

  const fmt = (v: number | null) => v !== null && v !== undefined ? `₹${v.toFixed(2)}` : null;

  const pagination = result?.pagination;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
      {/* Toolbar */}
      <div className="sv-master-toolbar">
        <div className="sv-master-search">
          <Input
            id="product-search"
            type="text"
            aria-label="Search products"
            placeholder="Search by name, code, SKU, or barcode..."
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && applySearch()}
            style={{ width: '100%' }}
          />
        </div>
        <div className="sv-master-toolbar-actions">
          <Button onClick={applySearch}><Search size={16} /> Search</Button>
          <label className="form-checkbox-row" style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            <input type="checkbox" checked={showAll} onChange={toggleShowAll} />
            Show inactive
          </label>
          {can('data.export') && <Button disabled={exporting || loading} onClick={() => void exportProducts()}><Download size={16} /> Export CSV</Button>}
          {can('import.import') && onImport && <Button onClick={onImport}><Upload size={16} /> Import</Button>}
          {!readOnly && <Button variant="danger" disabled={!selected.length||loading||deleting} onClick={()=>setPendingDelete([...selected])}>Delete Selected ({selected.length})</Button>}
          {can('products.create') && <Button id="product-create-btn" variant="primary" onClick={onCreate}><Plus size={16} /> New Product</Button>}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => void load(filter)} />}

      <ConfirmationDialog open={pendingDelete.length>0} title="Delete products?" message={`Permanently delete ${pendingDelete.length} selected product(s) without protected references. Products with history will be preserved.`} danger busy={deleting} confirmLabel="Delete" onConfirm={()=>void removeSelected()} onCancel={()=>{if(!deleting)setPendingDelete([]);}} />
      <ConfirmationDialog open={pendingInactive!==null} title="Deactivate product?" message="The product and its history will be preserved, but it will be marked inactive." busy={deleting} confirmLabel="Deactivate" onConfirm={()=>void deactivateBlocked()} onCancel={()=>{if(!deleting)setPendingInactive(null);}} />
      {deleteResult&&<div className="sv-master-table" role="status"><p>Deleted: {deleteResult.deletedCount} · Blocked: {deleteResult.blockedCount}</p>{deleteResult.blocked.map(b=><div key={b.id}><strong>{b.productCode}</strong> — {b.reason} {b.canDeactivate&&!readOnly&&<Button size="sm" disabled={deleting} onClick={()=>setPendingInactive(b.id)}>Mark inactive</Button>}</div>)}</div>}
      {/* Table */}
      <div className="sv-table-wrap sv-master-table">
        {loading ? (
          <LoadingState message="Loading products…" />
        ) : result && result.items.length === 0 ? (
          <EmptyState title="No products found" description="Try changing your search or status filter." />
        ) : (
          <table className="sv-table">
            <thead>
              <tr>
                {!readOnly&&<th><input type="checkbox" aria-label="Select products on this page" disabled={deleting} checked={!!result?.items.length&&result.items.every(i=>selected.includes(i.id))} onChange={e=>setSelected(e.target.checked?(result?.items.map(i=>i.id)??[]):[])}/></th>}
                {sortHeader('Code', 'productCode')}
                {sortHeader('Product', 'name')}
                <th>Category</th>
                <th>Brand</th>
                <th>Unit</th>
                <th>HSN/SAC</th>
                <th className="sv-num">Wt</th>
                {sortHeader('Selling Price', 'sellingPrice')}
                {sortHeader('MRP', 'mrp')}
                <th>Type</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {result?.items.map(item => (
                <tr key={item.id}>
                  {!readOnly&&<td><input type="checkbox" aria-label={'Select '+item.productCode} disabled={deleting} checked={selected.includes(item.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,item.id]:old.filter(id=>id!==item.id))}/></td>}
                  <td className="text-mono">{item.productCode}</td>
                  <td>
                    <button className="sv-doc-link" type="button" onClick={() => onView(item.id)}>{item.name}</button>
                    {item.primaryBarcode && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>{item.primaryBarcode}
                      </div>
                    )}
                  </td>
                  <td className="text-muted">{item.categoryName || '—'}</td>
                  <td className="text-muted">{item.brandName || '—'}</td>
                  <td className="text-muted">{item.unitShortName || '—'}</td>
                  <td className="text-muted">{item.hsnSacCode || '—'}</td>
                  <td className="sv-num">{formatWeight(item)}</td>
                  <td>
                    {fmt(item.sellingPrice)
                      ? <span className="price-cell">{fmt(item.sellingPrice)}</span>
                      : <span className="price-na">—</span>}
                  </td>
                  <td>
                    {fmt(item.mrp)
                      ? <span className="price-cell">{fmt(item.mrp)}</span>
                      : <span className="price-na">—</span>}
                  </td>
                  <td>
                    <span className={`status-badge ${item.productType === 'SERVICE' ? 'status-service' : 'status-goods'}`}>
                      {item.productType}
                    </span>
                  </td>
                  <td>
                    <StatusBadge status={item.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td>
                    <DropdownMenu label={`Actions for ${item.name}`} items={[
                        { key: 'view', label: 'View', onClick: () => onView(item.id) },
                        ...(can('products.editDraft') ? [{ key: 'edit', label: 'Edit', onClick: () => onEdit(item.id) }] : []),
                        ...(can('products.activate') ? [{ key: 'status', label: item.isActive ? 'Deactivate' : 'Activate', danger: item.isActive,
                          onClick: () => void toggleActive(item) }] : []),
                        ...(!readOnly ? [
                        {key:'delete',label:'Delete',danger:true,onClick:()=>{if(!deleting)setPendingDelete([item.id]);}}] : []),
                      ]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {pagination && pagination.totalPages > 1 && <Pagination page={pagination.page}
        totalPages={pagination.totalPages} totalItems={pagination.totalItems} onPageChange={handlePage} />}
    </div>
  );
}

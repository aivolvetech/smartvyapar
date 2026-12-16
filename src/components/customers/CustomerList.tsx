import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useState, useEffect } from 'react';
import { CustomerListItem, CustomerFilter, CustomerType } from '../../../shared/models/customer';
import { Button, DropdownMenu, EmptyState, Input, Pagination, Select, StatusBadge, Toast } from '../ui';
import { ArrowDown, ArrowUp, ArrowUpDown, Plus } from 'lucide-react';
import CustomerPaymentModal, { PaymentTabMode } from './CustomerPaymentModal';

interface ListProps {
  onView: (id: string) => void;
  onEdit: (item: any) => void;
  onCreate: () => void;
  refreshTrigger: number;
  onImport?:()=>void;
  canBulkStatus?:boolean;
}

export default function CustomerList({ onView, onEdit, onCreate, refreshTrigger,onImport,canBulkStatus=false }: ListProps) {
  const can = useWorkspaceAccess();
  const canFinance = can('outstanding.customerBalance');
  const canPay = canFinance && can('customers.post');
  const [selected,setSelected]=useState<string[]>([]);
  const [bulkBusy,setBulkBusy]=useState(false);
  const [items, setItems] = useState<CustomerListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Filter parameters
  const [search, setSearch] = useState('');
  const [customerType, setCustomerType] = useState<CustomerType | 'ALL'>('ALL');
  const [isActive, setIsActive] = useState<boolean | 'ALL'>('ALL');
  const [outstandingState, setOutstandingState] = useState<'ALL' | 'DUE' | 'ADVANCE' | 'ZERO'>('ALL');

  // Paging & Sorting
  const [page, setPage] = useState(1);
  const [pageSize] = useState(15);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [sortBy, setSortBy] = useState<'customerCode' | 'name' | 'customerType' | 'outstanding' | 'updatedAt'>('name');
  const [sortDirection, setSortDirection] = useState<'ASC' | 'DESC'>('ASC');

  // Payment Modal state
  const [paymentCustomer, setPaymentCustomer] = useState<CustomerListItem | null>(null);
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentTabMode>('DUE');

  const handleOpenPayment = (item: CustomerListItem, mode: PaymentTabMode) => {
    setPaymentMessage('');
    setPaymentCustomer(item);
    setPaymentMode(mode);
  };

  const loadCustomers = async () => {
    setLoading(true);
    setSelected([]);
    setError('');
    try {
      const filter: CustomerFilter = {
        search: search.trim() || undefined,
        customerType: customerType !== 'ALL' ? customerType : undefined,
        isActive: isActive !== 'ALL' ? isActive : undefined,
        outstandingState: canFinance ? outstandingState : 'ALL',
        page,
        pageSize,
        sortBy: !canFinance && sortBy === 'outstanding' ? 'name' : sortBy,
        sortDirection,
      };

      const res = await (window as any).smartVyapar.getCustomers(filter);
      if (res.success) {
        setItems(res.data.items || []);
        setTotalPages(res.data.pagination.totalPages || 1);
        setTotalItems(res.data.pagination.totalItems || 0);
      } else {
        setError(res.error || 'Failed to query customer list.');
      }
    } catch (err: any) {
      setError(err.message || 'Error communicating with main process.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, [search, customerType, isActive, outstandingState, page, sortBy, sortDirection, refreshTrigger]);

  const handleToggleActive = async (id: string, currentActive: boolean) => {
    if(!window.confirm((currentActive?'Deactivate':'Activate')+' this customer? Existing transactions will be preserved.'))return;
    try {
      const res = await (window as any).smartVyapar.setCustomerActive(id, !currentActive);
      if (res.success) {
        loadCustomers();
      } else {
        alert(res.error || 'Failed to update active state.');
      }
    } catch (err: any) {
      alert(err.message || 'Error occurred.');
    }
  };

  const bulkStatus=async(active:boolean)=>{if(bulkBusy||!selected.length||!window.confirm((active?'Activate ':'Deactivate ')+selected.length+' selected customers? Existing transactions will be preserved.'))return;setBulkBusy(true);try{const r=await window.smartVyapar.bulkCustomerStatus(selected,active);if(!r.success||!r.data)throw new Error(r.error||'Bulk update failed.');setPaymentMessage(r.data.changed+' changed; '+r.data.unchanged+' unchanged; '+r.data.blocked.length+' blocked.');await loadCustomers();if(r.data.blocked.length)setError(r.data.blocked.map(b=> (items.find(i=>i.id===b.id)?.customerCode??'Customer')+': '+b.reason).join('; '));}catch(e){setError(e instanceof Error?e.message:'Bulk update failed.');}finally{setBulkBusy(false);}};
  const handleSort = (column: typeof sortBy) => {
    if (sortBy === column) {
      setSortDirection(prev => (prev === 'ASC' ? 'DESC' : 'ASC'));
    } else {
      setSortBy(column);
      setSortDirection('ASC');
    }
    setPage(1);
  };

  function sortHeader(label: string, column: typeof sortBy) {
    const direction = sortBy !== column ? 'none' : sortDirection === 'ASC' ? 'ascending' : 'descending';
    const Icon = direction === 'none' ? ArrowUpDown : direction === 'ascending' ? ArrowUp : ArrowDown;
    return <th scope="col" aria-sort={direction}>
      <button className="sv-master-sort" type="button" onClick={() => handleSort(column)}>
        {label} <Icon size={13} aria-hidden="true" />
      </button>
    </th>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Filters card */}
      <div className="card-surface" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div className="sv-master-list-actions">{onImport&&<Button onClick={onImport}>Import Customers</Button>}<Button disabled={!can('customers.create')} variant="primary" onClick={onCreate}><Plus size={16} /> New Customer</Button></div>

        {canBulkStatus&&selected.length>0&&<div className="sv-master-list-actions"><span>{selected.length} selected on this page</span><Button disabled={bulkBusy} onClick={()=>void bulkStatus(true)}>Activate selected</Button><Button disabled={bulkBusy} onClick={()=>void bulkStatus(false)}>Deactivate selected</Button></div>}
        <div className="sv-master-filters">
          <div>
            <label className="form-label" htmlFor="filter-search">Search</label>
            <Input
              id="filter-search"
              type="text"
              className="form-input"
              placeholder="Search by code, name, phone, GST..."
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div>
            <label className="form-label" htmlFor="filter-type">Customer Type</label>
            <Select
              id="filter-type"
              className="form-input"
              value={customerType}
              onChange={e => {
                setCustomerType(e.target.value as any);
                setPage(1);
              }}
            >
              <option value="ALL">All Types</option>
              <option value="RETAIL">Retail</option>
              <option value="WHOLESALE">Wholesale</option>
              <option value="DISTRIBUTOR">Distributor</option>
              <option value="CORPORATE">Corporate</option>
              <option value="WALK_IN">Walk-In</option>
            </Select>
          </div>

          <div>
            <label className="form-label" htmlFor="filter-status">Status</label>
            <Select
              id="filter-status"
              className="form-input"
              value={isActive === 'ALL' ? 'ALL' : isActive ? 'true' : 'false'}
              onChange={e => {
                const val = e.target.value;
                setIsActive(val === 'ALL' ? 'ALL' : val === 'true');
                setPage(1);
              }}
            >
              <option value="ALL">All Statuses</option>
              <option value="true">Active Only</option>
              <option value="false">Inactive Only</option>
            </Select>
          </div>

          {canFinance && <div>
            <label className="form-label" htmlFor="filter-outstanding">Outstanding</label>
            <Select
              id="filter-outstanding"
              className="form-input"
              value={outstandingState}
              onChange={e => {
                setOutstandingState(e.target.value as any);
                setPage(1);
              }}
            >
              <option value="ALL">All Balances</option>
              <option value="DUE">Receivables (DUE)</option>
              <option value="ADVANCE">Advances (ADV)</option>
              <option value="ZERO">Zero Balances (ZERO)</option>
            </Select>
          </div>}
        </div>
      </div>

      {error && <div className="inline-error">{error}</div>}

      {/* Results grid */}
      <div className="card-surface" style={{ padding: '0 0 1rem 0' }}>
        <div className="sv-table-wrap sv-master-table">
          <table className="sv-table">
            <thead>
              <tr>
                {canBulkStatus&&<th><input type="checkbox" aria-label="Select eligible customers on page" disabled={loading||bulkBusy} checked={items.some(i=>!i.isWalkIn)&&items.filter(i=>!i.isWalkIn).every(i=>selected.includes(i.id))} onChange={e=>setSelected(e.target.checked?items.filter(i=>!i.isWalkIn).map(i=>i.id):[])}/></th>}
                {sortHeader('Code', 'customerCode')}
                {sortHeader('Name', 'name')}
                {sortHeader('Type', 'customerType')}
                <th>Phone</th>
                <th>GSTIN</th>
                <th>City / State</th>
                {canFinance && sortHeader('Outstanding (INR)', 'outstanding')}
                {canPay && <th style={{ textAlign: 'center' }}>Payment</th>}
                <th>Status</th>
                <th style={{ textAlign: 'right', paddingRight: '1rem' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => {
                const balance = typeof item.outstanding === 'number' && Number.isFinite(item.outstanding) ? item.outstanding : undefined;
                const isDue = balance !== undefined && balance > 0.001;
                const isAdvance = balance !== undefined && balance < -0.001;
                const formattedOut = balance === undefined ? 'Restricted' : isAdvance
                  ? `Rs ${Math.abs(balance).toFixed(2)} (Adv)`
                  : `Rs ${balance.toFixed(2)}`;

                return (
                  <tr key={item.id}>
                    {canBulkStatus&&<td><input type="checkbox" aria-label={'Select '+item.name} disabled={item.isWalkIn||loading||bulkBusy} checked={selected.includes(item.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,item.id]:old.filter(id=>id!==item.id))}/></td>}
                    <td>
                      <span className="info-key" style={{ fontSize: '0.8rem' }}>{item.customerCode}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => onView(item.id)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          color: 'var(--accent-color)',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          fontWeight: 600,
                          textAlign: 'left',
                        }}
                      >
                        {item.name}
                      </button>
                    </td>
                    <td>
                      <span className="pill-badge" style={{ background: 'var(--bg-app)', fontSize: '0.85rem' }}>
                        {item.customerType}
                      </span>
                    </td>
                    <td>{item.phone || '-'}</td>
                    <td>{item.gstNumber || '-'}</td>
                    <td>{item.city ? `${item.city}, ${item.state || ''}` : '-'}</td>
                    {canFinance && <td style={{
                      textAlign: 'right',
                      fontWeight: 600,
                      color: isDue ? '#f87171' : isAdvance ? '#60a5fa' : 'var(--text-secondary)'
                    }}>
                      {formattedOut}
                    </td>}
                    {canPay && <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                      {balance !== undefined && item.isActive && !item.isWalkIn ? (
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          {isDue && <Button size="sm" onClick={() => handleOpenPayment(item, 'DUE')}>Pay Due</Button>}
                          <Button size="sm" variant="ghost" onClick={() => handleOpenPayment(item, 'ADVANCE')}>Advance</Button>
                        </div>
                      ) : '—'}
                    </td>}
                    <td>
                      {typeof item.isActive === 'boolean' ? <StatusBadge status={item.isActive ? 'ACTIVE' : 'INACTIVE'} /> : '—'}
                    </td>
                    <td style={{ textAlign: 'right', paddingRight: '1rem' }}>
                      <DropdownMenu label={`Actions for ${item.name}`} items={[
                        { key: 'view', label: 'View', onClick: () => onView(item.id) },
                        { key: 'edit', disabled: !can('customers.editDraft'), label: 'Edit', onClick: () => onEdit(item) },
                        { key: 'status', label: item.isActive ? 'Deactivate' : 'Activate', disabled: !can('customers.activate') || item.isWalkIn,
                          danger: item.isActive, onClick: () => void handleToggleActive(item.id, item.isActive) },
                      ]} />
                    </td>
                  </tr>
                );
              })}
              {items.length === 0 && !loading && (
                <tr>
                  <td colSpan={8+Number(canFinance)+Number(canPay)+Number(canBulkStatus)} style={{ textAlign: 'center', padding: '3rem var(--space-md)', color: 'var(--text-muted)' }}>
                    <EmptyState title="No customers found" />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && <Pagination page={page} totalPages={totalPages} totalItems={totalItems} onPageChange={setPage} />}
      </div>

      <Toast message={paymentMessage} onDismiss={() => setPaymentMessage('')} />
      {paymentCustomer && (
        <CustomerPaymentModal
          customer={paymentCustomer}
          initialMode={paymentMode}
          onClose={() => setPaymentCustomer(null)}
          onSuccess={(message) => {
            setPaymentMessage(message);
            setPaymentCustomer(null);
            loadCustomers();
          }}
        />
      )}
    </div>
  );
}

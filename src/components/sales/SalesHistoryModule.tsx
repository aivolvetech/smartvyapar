import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { formatWeight } from '../../../shared/models/weight';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CreditCard, Download, Eye, FileDown, FileMinus, FilePlus, Plus, Printer, RotateCcw, Search, XCircle,
} from 'lucide-react';
import { SalesHistoryItem, SalesHistoryResult, SalesInvoiceStatus } from '../../../shared/models/sales';
import ReceivePaymentModal from './ReceivePaymentModal';
import { saveCsv } from '../import/saveCsv';
import {
  ActivityTimeline, Button, DatePicker, DropdownMenu, EmptyState, ErrorState, FilterBar, FormField, HsnGstSummaryCard, Input, LoadingState,
  Modal, PageHeader, Pagination, Select, StatusBadge, SummaryCard, Tabs, formatDateDisplay, formatDateTimeDisplay,
} from '../ui';
import { buildHsnGstSummary } from '../../../shared/models/freight';

interface Props {
  linkedInvoiceId?: string;
  consumeLinkedInvoice?: () => void;
  shopId: string;
  onResume?: (invoiceId: string) => void;
  onCreateReturn?: (invoiceId: string) => void;
  onPrint?: (printData: any) => void;
  invoiceWorkspace?: boolean;
  canExport?: boolean;
  onNewInvoice?: () => void;
  initialStatus?: '' | SalesInvoiceStatus;
  onNavigateNote?: (kind: 'CREDIT' | 'DEBIT') => void;
}

const emptyResult: SalesHistoryResult = { items: [], totalItems: 0, page: 1, pageSize: 25, totalPages: 0 };

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export default function SalesHistoryModule({
  linkedInvoiceId, consumeLinkedInvoice,
  shopId,
  onResume,
  onPrint,
  invoiceWorkspace,
  canExport = true,
  onNewInvoice,
  initialStatus,
  onNavigateNote,
  onCreateReturn,
}: Props) {
  const can = useWorkspaceAccess();
  const [result, setResult] = useState<SalesHistoryResult>(emptyResult);
  const [customers, setCustomers] = useState<any[]>([]);
  const [shop, setShop] = useState<any>(null);

  // Filter states
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dateRangeType, setDateRangeType] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [status, setStatus] = useState<string>(initialStatus ?? (invoiceWorkspace ? 'POSTED' : ''));

  useEffect(() => {
    if (initialStatus !== undefined) {
      setStatus(initialStatus);
      setPaymentStatus('');
    }
  }, [initialStatus]);

  // UI state managers
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  // Outstanding recovery and cancellation state triggers
  const [selectedInvoice, setSelectedInvoice] = useState<any>(null);
  const [invoiceTab,setInvoiceTab]=useState('Overview');
  const [documentBusy,setDocumentBusy]=useState(false);
  useEffect(()=>{setInvoiceTab('Overview');},[selectedInvoice?.id]);
  const invoiceMoney=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?rupees.format(value):'—';
  const [, setLoadingInvoice] = useState(false);
  const [receivePaymentInvoiceId, setReceivePaymentInvoiceId] = useState<string | null>(null);
  const [cancelInvoiceId, setCancelInvoiceId] = useState<string | null>(null);
  const [cancellationReason, setCancellationReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Printing state trigger
  const [printData, setPrintData] = useState<any>(null);

  // Load sales list
  const load = useCallback(async (page = 1) => {
    setLoading(true);
    setError('');
    try {
      const response = await (window as any).smartVyapar.getSalesHistory({
        shopId, dateFrom, dateTo, invoiceNumber, customerId, paymentStatus, status, page, pageSize: 25,
      });
      if (!response.success) throw new Error(response.error || 'Failed to load sales history.');
      setResult(response.data);
    } catch (err: any) {
      setError(err.message || 'Failed to load sales history.');
    } finally {
      setLoading(false);
    }
  }, [shopId, dateFrom, dateTo, invoiceNumber, customerId, paymentStatus, status]);

  // Date Range calculation helper (local timezone safe)
  const calculateDateRange = (type: string) => {
    const now = new Date();
    const format = (d: Date) => {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    };

    switch (type) {
      case 'today':
        return { from: format(now), to: format(now) };
      case 'yesterday': {
        const yesterday = new Date();
        yesterday.setDate(now.getDate() - 1);
        return { from: format(yesterday), to: format(yesterday) };
      }
      case 'thisWeek': {
        const sunday = new Date();
        sunday.setDate(now.getDate() - now.getDay());
        return { from: format(sunday), to: format(now) };
      }
      case 'lastWeek': {
        const lastSunday = new Date();
        lastSunday.setDate(now.getDate() - now.getDay() - 7);
        const lastSaturday = new Date();
        lastSaturday.setDate(now.getDate() - now.getDay() - 1);
        return { from: format(lastSunday), to: format(lastSaturday) };
      }
      case 'thisMonth': {
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        return { from: format(startOfMonth), to: format(now) };
      }
      case 'lastMonth': {
        const firstOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const lastOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
        return { from: format(firstOfLastMonth), to: format(lastOfLastMonth) };
      }
      default:
        return { from: '', to: '' };
    }
  };

  const handleDateRangeChange = (type: string) => {
    setDateRangeType(type);
    const range = calculateDateRange(type);
    setDateFrom(range.from);
    setDateTo(range.to);
  };

  // Auto-reload when quick range or filters change
  useEffect(() => {
    if (dateRangeType !== 'custom') {
      void load(1);
    }
  }, [dateFrom, dateTo, dateRangeType, status, paymentStatus, customerId]);

  // Load detailed invoice for modal or print
  const handleViewInvoice = async (invoiceId: string) => {
    setLoadingInvoice(true);
    try {
      const response = await (window as any).smartVyapar.getPOSDraft(invoiceId, shopId);
      if (response.success && response.data) {
        setSelectedInvoice(response.data);
      } else {
        throw new Error(response.error || 'Failed to fetch invoice details.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to fetch invoice details.');
    } finally {
      setLoadingInvoice(false);
    }
  };
  const openedLink = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!linkedInvoiceId) { openedLink.current = undefined; return; }
    if (openedLink.current === linkedInvoiceId) return;
    openedLink.current = linkedInvoiceId;
    consumeLinkedInvoice?.();
    void handleViewInvoice(linkedInvoiceId);
  }, [linkedInvoiceId]);


  const handlePrint = (invoiceData: any) => {
    const customerObj = customers.find(c => c.id === invoiceData.customerId);
    const pData = {
      detail: invoiceData,
      shop,
      customer: customerObj
    };
    if (onPrint) {
      onPrint(pData);
    } else {
      setPrintData(pData);
    }
  };

  // Run window print trigger
  useEffect(() => {
    if (printData) {
      const timer = setTimeout(() => {
        window.print();
        setPrintData(null);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [printData]);

  // Load initial static datasets
  useEffect(() => {
    (window as any).smartVyapar.getCustomers({ page: 1, pageSize: 200, isActive: true })
      .then((response: any) => response.success && setCustomers(response.data.items || []));
    (window as any).smartVyapar.getShop()
      .then((response: any) => response.success && setShop(response.data));
  }, [shopId]);

  // Handle Cancellation Execution
  const handleCancelInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellationReason.trim()) {
      alert('Cancellation reason is required.');
      return;
    }
    if (!cancelInvoiceId) return;

    // Find the invoice version
    const targetItem = result.items.find(item => item.id === cancelInvoiceId);
    const version = selectedInvoice?.id === cancelInvoiceId ? selectedInvoice.version : targetItem?.version;
    if (version == null) { alert('Reopen the invoice before cancelling.'); return; }

    setCancelling(true);
    try {
      const res = await (window as any).smartVyapar.cancelSale({
        invoiceId: cancelInvoiceId,
        reason: cancellationReason.trim(),
        version
      });
      if (res.success) {
        setCancelInvoiceId(null);
        setCancellationReason('');
        setSelectedInvoice(null); // Close detail modal if open
        load(result.page);
      } else {
        alert(res.error || 'Failed to cancel sale.');
      }
    } catch (err: any) {
      alert(err.message || 'Error executing cancellation.');
    } finally {
      setCancelling(false);
    }
  };

  const displayedItems = useMemo(() => {
    if (!paymentStatus) return result.items;
    return result.items.filter((item) => item.paymentStatus === paymentStatus);
  }, [result.items, paymentStatus]);

  const hasFilters = Boolean(dateFrom || dateTo || invoiceNumber || customerId || paymentStatus || (status && status !== 'POSTED'));
  const scopeLabel = hasFilters ? 'Filtered Scope' : status === 'CANCELLED' ? 'Cancelled Invoices' : 'Posted Invoices';

  const exportInvoices = () => {
    saveCsv('sales_invoices.csv', [
      ['Invoice No', 'Date', 'Customer', 'Total', 'Paid', 'Outstanding', 'Payment Status', 'Document Status'],
      ...displayedItems.map((item) => [
        item.invoiceNumber || item.draftReference || '',
        item.invoiceDate,
        item.customerName,
        item.grandTotal,
        item.paidAmount,
        item.outstandingAmount,
        item.paymentStatus,
        item.status,
      ]),
    ]);
  };

  return (
    <section aria-label="Sales Invoices">
      {invoiceWorkspace && (
        <PageHeader
          group="Sales"
          title={status === 'CANCELLED' ? 'Cancelled Invoices' : 'Sales Invoices'}
          description="Track posted credit and cash invoices, collect outstanding payments, and print receipts."
          actions={
            <>
              {canExport && <Button onClick={exportInvoices} disabled={!displayedItems.length}>
                <Download size={15} />
                <span>Export</span>
              </Button>}
              {onNewInvoice && (
                <Button variant="primary" onClick={onNewInvoice}>
                  <Plus size={15} />
                  <span>New Invoice</span>
                </Button>
              )}
            </>
          }
        />
      )}

      {invoiceWorkspace && result.summary && (
        <div className="sv-kpi-grid">
          <SummaryCard label="Total Invoice Value" value={rupees.format(result.summary.sales)} hint={scopeLabel} />
          <SummaryCard label="Amount Received" value={rupees.format(result.summary.paid)} hint={scopeLabel} />
          <SummaryCard label="Outstanding Receivable" value={rupees.format(result.summary.outstanding)} hint={scopeLabel} />
          <SummaryCard label="Matching Invoices" value={result.totalItems} hint={scopeLabel} />
        </div>
      )}

      <div className="sv-card">
        <Tabs<string>
          active={status}
          onChange={(val) => {
            setStatus(val);
            if (val === 'CANCELLED') setPaymentStatus('');
          }}
          items={
            invoiceWorkspace
              ? [
                  { key: '', label: 'All Documents' },
                  { key: 'POSTED', label: 'Posted' },
                  { key: 'CANCELLED', label: 'Cancelled' },
                ]
              : [
                  { key: '', label: 'All' },
                  { key: 'POSTED', label: 'Posted' },
                  { key: 'DRAFT', label: 'Draft' },
                  { key: 'HELD', label: 'Held' },
                  { key: 'CANCELLED', label: 'Cancelled' },
                ]
          }
        />

        <FilterBar>
          <FormField label="Date Range">
            <Select aria-label="Date Range Preset" value={dateRangeType} onChange={(e) => handleDateRangeChange(e.target.value)}>
              <option value="">All Time</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="thisWeek">This Week</option>
              <option value="lastWeek">Last Week</option>
              <option value="thisMonth">This Month</option>
              <option value="lastMonth">Last Month</option>
              <option value="custom">Custom Range</option>
            </Select>
          </FormField>
          {dateRangeType === 'custom' && (
            <>
              <FormField label="From">
                <DatePicker aria-label="Sales from date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
              </FormField>
              <FormField label="To">
                <DatePicker aria-label="Sales to date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
              </FormField>
            </>
          )}
          <FormField label="Invoice Number">
            <Input
              placeholder="Invoice or draft #"
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
            />
          </FormField>
          <FormField label="Customer">
            <Select aria-label="Sales customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">All customers</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                  {customer.isWalkIn ? ' (Walk-In)' : ''}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Payment Status">
            <Select
              aria-label="Payment status"
              value={paymentStatus}
              disabled={status === 'CANCELLED'}
              onChange={(e) => setPaymentStatus(e.target.value)}
            >
              <option value="">All payment statuses</option>
              <option value="PAID">Paid (Strictly)</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="UNPAID">Unpaid</option>
            </Select>
          </FormField>
          <Button variant="primary" onClick={() => void load(1)} disabled={loading}>
            <Search size={14} />
            <span>{loading ? 'Loading…' : 'Search'}</span>
          </Button>
          <Button
            onClick={() => {
              setDateRangeType('');
              setDateFrom('');
              setDateTo('');
              setInvoiceNumber('');
              setCustomerId('');
              setPaymentStatus('');
              setStatus(invoiceWorkspace ? 'POSTED' : '');
            }}
          >
            Clear
          </Button>
        </FilterBar>

        <ErrorState message={error} onRetry={() => void load(result.page)} />

        {loading && !displayedItems.length ? (
          <LoadingState message="Loading sales invoices…" />
        ) : !displayedItems.length ? (
          <EmptyState
            title="No sales invoices found"
            description="Adjust your document or payment status filters to view matching invoices."
          />
        ) : (
          <div className="sv-table-wrap">
            <table className="sv-table">
              <thead>
                <tr>
                  <th>Invoice No</th>
                  <th>Date / Time</th>
                  <th>Customer</th>
                  <th className="sv-num">Total</th>
                  <th className="sv-num">Paid</th>
                  <th className="sv-num">Outstanding</th>
                  <th>Payment</th>
                  <th>Document Status</th>
                  <th className="sv-num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedItems.map((item: SalesHistoryItem) => (
                  <tr key={item.id}>
                    <td>
                      {invoiceWorkspace ? (
                        <button type="button" className="sv-doc-link" onClick={() => void handleViewInvoice(item.id)}>
                          {item.invoiceNumber || item.draftReference}
                        </button>
                      ) : (
                        <strong>{item.invoiceNumber || item.draftReference}</strong>
                      )}
                    </td>
                    <td>{item.postedAt || item.heldAt ? formatDateTimeDisplay(item.postedAt || item.heldAt) : formatDateDisplay(item.invoiceDate)}</td>
                    <td>
                      {item.customerName}
                      {item.isWalkIn ? ' / Walk-In' : ''}
                    </td>
                    <td className="sv-num"><strong>{rupees.format(item.grandTotal)}</strong></td>
                    <td className="sv-num">{rupees.format(item.paidAmount)}</td>
                    <td
                      className="sv-num"
                      style={{
                        color: item.outstandingAmount > 0.001 ? '#DC2626' : '#0F172A',
                        fontWeight: item.outstandingAmount > 0.001 ? 600 : 400,
                      }}
                    >
                      {rupees.format(item.outstandingAmount)}
                    </td>
                    <td><StatusBadge status={item.paymentStatus} /></td>
                    <td><StatusBadge status={item.status} /></td>
                    <td className="sv-num">
                      <DropdownMenu
                        label={`Actions for ${item.invoiceNumber || item.draftReference}`}
                        items={
                          item.status === 'DRAFT' || item.status === 'HELD'
                            ? (onResume ? [{ key: 'resume', label: 'Resume Draft', icon: <Eye size={14} />, onClick: () => onResume(item.id) }] : [])
                            : [
                                {
                                  key: 'view',
                                  label: 'View Invoice',
                                  icon: <Eye size={14} />,
                                  onClick: () => void handleViewInvoice(item.id),
                                },
                                {
                                  key: 'print',
                                  label: 'Print Invoice',
                                  icon: <Printer size={14} />,
                                  onClick: () =>
                                    void (async () => {
                                      const res = await (window as any).smartVyapar.getPOSDraft(item.id, shopId);
                                      if (res?.success && res.data) handlePrint(res.data);
                                    })(),
                                },
                                {
                                  key: 'pdf',
                                  label: 'Download PDF',
                                  icon: <FileDown size={14} />,
                                  onClick: () => void (async()=>{try{const r=await window.smartVyapar.outputSalesInvoice(item.id,'download');if(!r.success)throw new Error(r.error||'PDF export failed.');}catch(e){alert(e instanceof Error?e.message:'PDF export failed.');}})(),
                                },
                                {
                                  key: 'payment',
                                  label: 'Receive Payment',
                                  icon: <CreditCard size={14} />,
                                  disabled: !(item.status === 'POSTED' && item.outstandingAmount > 0.001 && !item.isWalkIn),
                                  reason:
                                    item.status !== 'POSTED'
                                      ? 'Only posted invoices can receive payment.'
                                      : item.isWalkIn
                                        ? 'Walk-in invoices are settled at checkout.'
                                        : 'Invoice is already fully paid.',
                                  onClick: () => setReceivePaymentInvoiceId(item.id),
                                },
                                {
                                  key: 'return',
                                  label: 'Sales Return',
                                  icon: <RotateCcw size={14} />,
                                  disabled: true,
                                  reason: 'Sales Return workflow is scheduled for a future milestone.',
                                  onClick: () => {},
                                },
                                {
                                  key: 'credit-note',
                                  label: 'Credit Note',
                                  icon: <FileMinus size={14} />,
                                  disabled: !onNavigateNote,
                                  reason: 'Open Accounts -> Credit Notes to issue a commercial credit note.',
                                  onClick: () => onNavigateNote?.('CREDIT'),
                                },
                                {
                                  key: 'debit-note',
                                  label: 'Debit Note',
                                  icon: <FilePlus size={14} />,
                                  disabled: !onNavigateNote,
                                  reason: 'Open Accounts -> Debit Notes to issue a commercial debit note.',
                                  onClick: () => onNavigateNote?.('DEBIT'),
                                },
                                {
                                  key: 'cancel',
                                  label: 'Cancel Invoice',
                                  icon: <XCircle size={14} />,
                                  danger: true,
                                  disabled: item.status !== 'POSTED',
                                  reason: 'Only posted invoices can be cancelled.',
                                  onClick: () => setCancelInvoiceId(item.id),
                                },
                              ].filter(action => {
                                if (['print','pdf'].includes(action.key)) return can('documents.print');
                                if (action.key === 'payment') return can('pos.post');
                                if (action.key === 'cancel') return can('pos.cancel');
                                if (action.key === 'credit-note') return can('creditNotes.view') && can('outstanding.customerBalance');
                                if (action.key === 'debit-note') return can('debitNotes.view') && can('outstanding.customerBalance');
                                if (action.key === 'return') return Boolean(onCreateReturn);
                                return true;
                              })
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={result.page}
          totalPages={result.totalPages}
          totalItems={result.totalItems}
          onPageChange={(p) => void load(p)}
        />
      </div>

      {/* Invoice Detail Modal */}
      <Modal
        open={Boolean(selectedInvoice) && !receivePaymentInvoiceId}
        title={selectedInvoice ? `Invoice Details · ${selectedInvoice.invoiceNumber || selectedInvoice.draftReference}` : 'Invoice Details'}
        onClose={() => setSelectedInvoice(null)}
        maxWidth={1200}
        className="sv-invoice-360"
      >
        {selectedInvoice && (
          <>
            <div className="sv-invoice-toolbar">
              <div className="sv-invoice-identity"><strong>{selectedInvoice.cart?.customerName || customers.find(c=>c.id===selectedInvoice.customerId)?.name || (selectedInvoice.isWalkIn?'Walk-In Customer':'—')}</strong><span>{formatDateDisplay(selectedInvoice.invoiceDate)}</span><StatusBadge status={selectedInvoice.status}/><StatusBadge status={selectedInvoice.paymentStatus||'UNPAID'}/></div>
              <div className="sv-invoice-actions">
              <Button disabled={documentBusy || !can('documents.print')} onClick={()=>void (async()=>{setDocumentBusy(true);try{const r=await window.smartVyapar.outputSalesInvoice(selectedInvoice.id??selectedInvoice.invoice?.id,'preview');if(!r.success)throw new Error(r.error||'Preview failed.');}catch(e){alert(e instanceof Error?e.message:'Preview failed.');}finally{setDocumentBusy(false);}})()}>PDF Preview</Button>
              <Button disabled={documentBusy || !can('documents.print')} onClick={()=>void (async()=>{setDocumentBusy(true);try{const r=await window.smartVyapar.outputSalesInvoice(selectedInvoice.id??selectedInvoice.invoice?.id,'download');if(!r.success)throw new Error(r.error||'Download failed.');}catch(e){alert(e instanceof Error?e.message:'Download failed.');}finally{setDocumentBusy(false);}})()}><Download size={15}/> Download PDF</Button>
              <Button variant="primary" disabled={!can('documents.print')} onClick={() => handlePrint(selectedInvoice)}>
                <Printer size={15} />
                <span>Print / Reprint</span>
              </Button>
              </div>
            </div>
            <div className="sv-invoice-kpis">
              <SummaryCard label="Invoice Total" value={invoiceMoney(selectedInvoice.cart?.grandTotal)}/>
              <SummaryCard label="Received Amount" value={invoiceMoney(selectedInvoice.paidAmount)}/>
              <SummaryCard label="Outstanding" value={invoiceMoney(selectedInvoice.outstandingAmount)}/>
            </div>
            <Tabs<string> active={invoiceTab} onChange={setInvoiceTab} items={['Overview','Products','GST Summary','Payments','Activity'].map(key=>({key,label:key}))}/>
            <div className="sv-invoice-body" key={invoiceTab}>
            {selectedInvoice.status === 'CANCELLED' && (
              <div style={{ padding: '1rem', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '6px', color: '#f87171', marginBottom: '1rem' }}>
                <div style={{ fontWeight: 'bold', marginBottom: '0.25rem' }}>⚠️ Invoice Cancelled</div>
                <div style={{ fontSize: '0.85rem' }}>
                  <strong>Cancelled At:</strong> {new Date(selectedInvoice.cancelledAt).toLocaleString()}<br />
                  <strong>Reason:</strong> {selectedInvoice.cancellationReason || 'No reason provided'}
                </div>
              </div>
            )}
            
            {invoiceTab==='Overview'&&<div className="sv-invoice-info">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div><strong style={{ color: 'var(--text-secondary)' }}>Invoice No:</strong> <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '1.1rem', color: 'var(--text-primary)' }}>{selectedInvoice.invoiceNumber || selectedInvoice.draftReference}</span></div>
                <div>
                  <strong style={{ color: 'var(--text-secondary)' }}>Status:</strong> 
                  <span className={`pill-badge ${selectedInvoice.status === 'POSTED' ? 'badge-connected' : selectedInvoice.status === 'CANCELLED' ? 'badge-offline' : 'pill-badge'}`} style={{ marginLeft: '6px' }}>
                    {selectedInvoice.status}
                  </span>
                </div>
                <div><strong style={{ color: 'var(--text-secondary)' }}>Date:</strong> <span style={{ color: 'var(--text-primary)' }}>{formatDateDisplay(selectedInvoice.invoiceDate)}</span></div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div><strong style={{ color: 'var(--text-secondary)' }}>Customer:</strong> <span style={{ color: 'var(--text-primary)' }}>{customers.find(c => c.id === selectedInvoice.customerId)?.name || 'Walk-In Customer'}</span></div>
                <div>
                  <strong style={{ color: 'var(--text-secondary)' }}>Payment Status:</strong> 
                  <span className={`pill-badge ${selectedInvoice.paymentStatus === 'PAID' ? 'badge-connected' : selectedInvoice.paymentStatus === 'PARTIALLY_PAID' ? 'badge-offline' : 'pill-badge'}`} style={{ marginLeft: '6px' }}>
                    {selectedInvoice.paymentStatus || 'UNPAID'}
                  </span>
                </div>
              </div>
            </div>}

            {invoiceTab==='Products'&&<div className="sv-table-wrap sv-invoice-products">
              <table className="sv-table" style={{ minWidth: 1050 }}>
                <thead>
                  <tr>
                    <th>Item Name / Code</th><th>HSN / SAC</th><th>UOM</th>
                    <th className="sv-num">Qty</th>
                    <th className="sv-num">Wt</th>
                    <th>Rate</th>
                    <th>Discount</th>
                    <th>Taxable</th>
                    <th>CGST</th>
                    <th>SGST</th><th>IGST</th><th>Cess</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedInvoice.cart?.lines?.map((line: any, idx: number) => (
                    <tr key={line.id || idx}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{line.productNameSnapshot || line.productName || 'Unknown Product'}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Code: {line.productCodeSnapshot || 'N/A'}</div>
                      </td>
                      <td>{line.hsnSacCodeSnapshot||'—'}</td><td>{line.transactionUomSnapshot||line.uomSnapshot||'—'}</td>
                      <td className="sv-num">{line.transactionQuantity ?? line.quantity}</td>
                      <td className="sv-num">{formatWeight(line)}</td>
                      <td>{invoiceMoney(line.unitPrice)}</td>
                      <td>
                        {line.discountAmount > 0 ? (
                          <>
                            <div>Rs {((line.discountAmount || 0) * (line.transactionQuantity ?? line.quantity)).toFixed(2)}</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>({line.extraDiscountAmount ? `Includes ₹${line.extraDiscountAmount.toFixed(2)} extra` : line.discountType === 'PERCENT' ? `${line.discountValue}%` : 'Amt'})</div>
                          </>
                        ) : '—'}
                      </td>
                      <td>{invoiceMoney(line.taxableAmount)}</td>
                      <td>Rs {line.cgstAmount?.toFixed(2)} <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({line.cgstRate || (line.taxableAmount > 0 ? Math.round((line.cgstAmount / line.taxableAmount) * 1000) / 10 : 0)}%)</span></td>
                      <td>Rs {line.sgstAmount?.toFixed(2)} <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({line.sgstRate || (line.taxableAmount > 0 ? Math.round((line.sgstAmount / line.taxableAmount) * 1000) / 10 : 0)}%)</span></td>
                      <td className="sv-num">{invoiceMoney(line.igstAmount)}</td><td className="sv-num">{invoiceMoney(line.cessAmount)}</td><td className="sv-num"><strong>{invoiceMoney(line.lineTotal)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>}

              {/* Payment History inside detail modal */}
              {invoiceTab==='Payments'&&<div className="sv-invoice-section">
                {selectedInvoice.payments && selectedInvoice.payments.length > 0 ? (
                  <div>
                    <h4>Payment &amp; Credit History</h4><p className="sv-page-desc">Credit entries represent amounts billed on credit, not cash received.</p>
                    <div className="sv-table-wrap">
                      <table className="sv-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Amt</th>
                            <th>Mode</th>
                            <th>Source</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedInvoice.payments.map((p: any) => (
                            <tr key={p.id}>
                              <td>{p.createdAt ? formatDateTimeDisplay(p.createdAt) : formatDateDisplay(p.paymentDate)}</td>
                              <td style={{ fontWeight: 600 }}>{invoiceMoney(p.amount)}</td>
                              <td>{p.paymentMode==='CREDIT'?'Credit Sale':p.paymentMode}</td>
                              <td style={{ fontSize: '0.75rem' }}>{p.paymentSource || 'SALE_CHECKOUT'}</td>
                              <td>
                                <span className={`pill-badge ${p.status === 'REVERSED' ? 'badge-offline' : 'badge-connected'}`}>
                                  {p.paymentMode==='CREDIT'&&p.status!=='REVERSED'?'Credit Recorded':p.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>No payments registered.</div>
                )}
              </div>}

              {/* Financial Totals */}
              {invoiceTab==='Overview'&&<div className="sv-invoice-section sv-invoice-financial"><h4>Financial Summary</h4>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Subtotal:</span>
                  <span style={{ color: 'var(--text-primary)' }}>{invoiceMoney(selectedInvoice.cart?.subtotal)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>GST Total:</span>
                  <span style={{ color: 'var(--text-primary)' }}>Rs {((selectedInvoice.cart?.cgstTotal || 0) + (selectedInvoice.cart?.sgstTotal || 0) + (selectedInvoice.cart?.igstTotal || 0))?.toFixed(2) || '0.00'}</span>
                </div>
                {(selectedInvoice.cart?.freightAmount ?? 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Freight{selectedInvoice.cart?.freightTaxTreatment === 'SEPARATE_SERVICE' && selectedInvoice.cart?.freightSacCode
                        ? ` (${selectedInvoice.cart.freightSacCode} · ${selectedInvoice.cart.freightUom || 'SER'})`
                        : ''}:
                    </span>
                    <span style={{ color: 'var(--text-primary)' }}>Rs {(selectedInvoice.cart?.freightAmount || 0).toFixed(2)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Discount Total:</span>
                  <span style={{ color: 'var(--text-primary)' }}>Rs {selectedInvoice.cart?.lineDiscountTotal?.toFixed(2) || '0.00'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Round Off:</span>
                  <span style={{ color: 'var(--text-primary)' }}>Rs {selectedInvoice.cart?.roundOff?.toFixed(2) || '0.00'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.25rem', fontWeight: 700, borderTop: '2px solid var(--border-color)', paddingTop: '0.5rem', marginTop: '0.25rem' }}>
                  <span style={{ color: 'var(--text-primary)' }}>Grand Total:</span>
                  <span style={{ color: 'var(--text-primary)' }}>{invoiceMoney(selectedInvoice.cart?.grandTotal)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: '#4ade80' }}>
                  <span>Paid Amount:</span>
                  <span>{invoiceMoney(selectedInvoice.paidAmount)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: selectedInvoice.outstandingAmount > 0.001 ? '#f87171' : 'var(--text-secondary)' }}>
                  <span>Outstanding:</span>
                  <span>{invoiceMoney(selectedInvoice.outstandingAmount)}</span>
                </div>
              </div>}

            {invoiceTab==='GST Summary'&&<div>
              <HsnGstSummaryCard
                rows={buildHsnGstSummary({
                  lines: (selectedInvoice.cart?.lines || []).map((l: any) => ({
                    hsnSac: l.hsnSacCodeSnapshot || '—',
                    gstRate: l.taxRateSnapshot || 0,
                    taxableAmount: l.taxableAmount || 0,
                    cgstAmount: l.cgstAmount || 0,
                    sgstAmount: l.sgstAmount || 0,
                    igstAmount: l.igstAmount || 0,
                    cessAmount: l.cessAmount || 0,
                  })),
                  freight: (selectedInvoice.cart?.freightAmount ?? 0) > 0
                    ? {
                        freightAmount: selectedInvoice.cart.freightAmount,
                        freightTaxTreatment: selectedInvoice.cart.freightTaxTreatment,
                        freightSacCode: selectedInvoice.cart.freightSacCode,
                        freightGstRate: selectedInvoice.cart.freightGstRate,
                        freightCgstAmount: selectedInvoice.cart.freightCgstAmount,
                        freightSgstAmount: selectedInvoice.cart.freightSgstAmount,
                        freightIgstAmount: selectedInvoice.cart.freightIgstAmount,
                        isInterstate: Boolean((selectedInvoice.cart?.igstTotal || 0) > 0),
                      }
                    : undefined,
                })}
              />
            </div>}

            {invoiceTab==='Activity'&&<div>
              <h4 style={{ margin: '0 0 8px 0' }}>Invoice Activity Timeline</h4>
              <ActivityTimeline
                items={[
                  ...(selectedInvoice.createdAt
                    ? [{
                        id: 'created',
                        action: 'Invoice Created',
                        status: 'DRAFT',
                        timestamp: selectedInvoice.createdAt,
                        reference: selectedInvoice.draftReference || selectedInvoice.invoiceNumber,
                        tone: 'info' as const,
                      }]
                    : []),
                  ...(selectedInvoice.postedAt
                    ? [{
                        id: 'posted',
                        action: 'Invoice Posted',
                        status: 'POSTED',
                        timestamp: selectedInvoice.postedAt,
                        reference: selectedInvoice.invoiceNumber,
                        tone: 'success' as const,
                      }]
                    : []),
                  ...((selectedInvoice.payments || []).map((p: any) => ({
                    id: `pay-${p.id}`,
                    action: p.status === 'REVERSED' ? (p.paymentMode==='CREDIT'?'Credit Entry Reversed':'Payment Reversed') : p.paymentMode==='CREDIT'?'Credit Sale Recorded':`Payment Captured (${p.paymentMode})`,
                    status: p.status,
                    timestamp: p.createdAt || p.paymentDate,
                    reference: p.referenceNumber || undefined,
                    description: `${rupees.format(p.amount)} · ${p.paymentSource || 'SALE_CHECKOUT'}`,
                    tone: (p.status === 'REVERSED' ? 'danger' : 'success') as 'danger' | 'success',
                  }))),
                  ...(selectedInvoice.cancelledAt
                    ? [{
                        id: 'cancelled',
                        action: 'Invoice Cancelled',
                        status: 'CANCELLED',
                        timestamp: selectedInvoice.cancelledAt,
                        description: selectedInvoice.cancellationReason || undefined,
                        tone: 'danger' as const,
                      }]
                    : []),
                ]}
              />
            </div>}
            </div>

            {/* Quick Actions inside detail modal */}
            <div className="sv-invoice-footer">
              {selectedInvoice.status === 'POSTED' && onCreateReturn && (
                <Button onClick={() => onCreateReturn(selectedInvoice.id)}>Create Sales Return</Button>
              )}
              {selectedInvoice.status === 'POSTED' && selectedInvoice.outstandingAmount > 0.001 && !selectedInvoice.isWalkIn && (
                <Button variant="primary" disabled={!can('pos.post')} onClick={() => setReceivePaymentInvoiceId(selectedInvoice.id)}>
                  Receive Payment
                </Button>
              )}
              {selectedInvoice.status === 'POSTED' && (
                <Button variant="danger" disabled={!can('pos.cancel')} onClick={() => setCancelInvoiceId(selectedInvoice.id)}>
                  Cancel Sale
                </Button>
              )}
              <Button onClick={() => setSelectedInvoice(null)}>Close</Button>
            </div>
          </>
        )}
      </Modal>

      {/* Receive Outstanding Payment Modal */}
      {receivePaymentInvoiceId && (
        <ReceivePaymentModal
          invoiceId={receivePaymentInvoiceId}
          shopId={shopId}
          onClose={() => setReceivePaymentInvoiceId(null)}
          onSaved={() => {
            setReceivePaymentInvoiceId(null);
            if (selectedInvoice && selectedInvoice.id === receivePaymentInvoiceId) {
              handleViewInvoice(receivePaymentInvoiceId); // Reload detail modal
            }
            load(result.page);
          }}
        />
      )}

      {/* Cancellation Reason Modal */}
      <Modal
        open={Boolean(cancelInvoiceId)}
        title="Cancel Sales Invoice"
        onClose={() => { setCancelInvoiceId(null); setCancellationReason(''); }}
        maxWidth={440}
      >
        <p style={{ fontSize: 13.5, color: '#475569', margin: '0 0 14px' }}>
          Cancellation will reverse stock and financial effects. The invoice stays in history as CANCELLED.
          For a linked order, only this invoice’s quantities become pending again. Reverse any receipts first.
        </p>

        <form onSubmit={handleCancelInvoice} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <FormField label="Cancellation Reason" required htmlFor="cancel-reason">
            <Input
              id="cancel-reason"
              type="text"
              value={cancellationReason}
              onChange={(e) => setCancellationReason(e.target.value)}
              placeholder="e.g. Incorrect billing quantity"
              required
              disabled={cancelling}
              autoFocus
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <Button onClick={() => { setCancelInvoiceId(null); setCancellationReason(''); }} disabled={cancelling}>
              Dismiss
            </Button>
            <Button type="submit" variant="danger" disabled={cancelling || !cancellationReason.trim()}>
              {cancelling ? 'Cancelling…' : 'Cancel Invoice'}
            </Button>
          </div>
        </form>
      </Modal>

    </section>
  );
}

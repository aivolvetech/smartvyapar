import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useEffect, useRef, useState } from 'react';
import { Download, Eye, FileSpreadsheet, Pencil, Plus, RefreshCw, Search, Upload } from 'lucide-react';
import {MonthlyTransactionOverview} from '../ui/MonthlyTransactionOverview';
import {monthBounds,type MonthlyTransactionRow} from '../../../shared/models/monthly-transactions';
import { PurchaseListResult } from '../../../shared/models/supplier-purchase';
import { PURCHASE_CSV_COLUMNS } from '../../../shared/types/transaction-csv';
import { saveCsv } from '../import/saveCsv';
import {
  Button, DatePicker, DropdownMenu, EmptyState, ErrorState, FilterBar, FormField, Input, LoadingState,
  PageHeader, Pagination, StatusBadge, SummaryCard, Tabs,
} from '../ui';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export default function PurchaseList({
  initialStatus = '',
  onCreate,
  onImport,
  onView,
  onEdit,
  period,onPeriod,
}: {
  initialStatus?: '' | 'DRAFT' | 'POSTED' | 'CANCELLED';
  onCreate?: () => void;
  onImport?: () => void;
  onView: (id: string) => void;
  onEdit?: (id: string) => void;
  period:{year:number;month:number|null};onPeriod:(p:{year:number;month:number|null})=>void;
}) {
  const can = useWorkspaceAccess();
  const [result, setResult] = useState<PurchaseListResult | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(initialStatus);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const {year,month}=period;
  const [monthly,setMonthly]=useState<MonthlyTransactionRow[]>();
  const seq=useRef(0);
  const bounds=monthBounds(year,month??undefined);
  function chooseMonth(n:number|null){setDateFrom('');setDateTo('');onPeriod({year,month:n});}

  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  const filter = {
    search: search || undefined,
    status: status || undefined,
    dateFrom: dateFrom&&dateFrom>bounds.start?dateFrom:bounds.start,
    dateTo: dateTo&&dateTo<bounds.last?dateTo:bounds.last,
    sortBy: 'invoiceDate',
    sortDirection: 'DESC',
  };

  const load = async (page = 1, overrideStatus?: string) => {
    const request=++seq.current;
    setLoading(true);
    setError('');
    try {
      const activeStatus = overrideStatus !== undefined ? overrideStatus : status;
      const res = await (window as any).smartVyapar.getPurchases({
        ...filter,
        status: activeStatus || undefined,
        page,
        pageSize: 25,monthlyYear:year,
      });
      if(request!==seq.current)return;
      if (res.success){setResult(res.data);setMonthly(res.data.monthly);}
      else {setResult(null);setMonthly(undefined);setError(res.error || 'Failed to load purchases.');}
    } catch (e: any) {
      if(request===seq.current){setResult(null);setMonthly(undefined);setError(e?.message || 'Failed to load purchases.');}
    } finally {
      if(request===seq.current)setLoading(false);
    }
  };

  const exportPurchases = async () => {
    setBusy(true);
    setError('');
    try {
      const rows: (string | number)[][] = [['Purchase', 'Branch', 'Supplier', 'Supplier Invoice', 'Date', 'Status', 'Taxable', 'Tax', 'Total']];
      let page = 1;
      let pages = 1;
      do {
        const res = await (window as any).smartVyapar.getPurchases({ ...filter, page, pageSize: 200 });
        if (!res.success) throw new Error(res.error || 'Purchase export failed.');
        const data: PurchaseListResult = res.data;
        rows.push(
          ...data.items.map((item) => [
            item.purchaseNumber,
            item.branchName || '',
            item.supplierName,
            item.supplierInvoiceNumber ?? '',
            item.invoiceDate,
            item.status === 'POSTED' ? 'Submitted' : item.status,
            item.taxableAmount,
            item.taxTotal,
            item.grandTotal,
          ]),
        );
        pages = data.pagination.totalPages;
      } while (++page <= pages);
      saveCsv('purchases.csv', rows);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load(1);
    return()=>{seq.current++;};
  }, [status,year,month]);

  const items = result?.items ?? [];
  const periodRows=monthly?.filter(r=>month===null||r.month===month);
  const sum=(k:'amountPaise'|'outstandingPaise'|'draft'|'invoiced')=>periodRows?.reduce((n,r)=>n+r[k],0);
  const kpis={totalVal:sum('amountPaise'),outstanding:sum('outstandingPaise'),drafts:sum('draft'),posted:sum('invoiced')};

  const title =
    status === 'DRAFT'
      ? 'Draft Purchases'
      : status === 'POSTED'
        ? 'Submitted Purchases'
        : status === 'CANCELLED'
          ? 'Cancelled Purchases'
          : 'All Purchases';

  return (
    <>
      <PageHeader
        group="Purchase"
        title={title}
        description="Manage supplier purchase bills, drafts, stock receipts, and payables."
        actions={
          <>
            {onImport && <Button onClick={() => saveCsv('purchase_import_template.csv', [[...PURCHASE_CSV_COLUMNS]])}>
              <Download size={15} />
              <span>Download Template</span>
            </Button>}
            {onImport && <Button onClick={onImport}>
              <Upload size={15} />
              <span>Import CSV</span>
            </Button>}
            {can('data.export') && <Button disabled={busy} onClick={() => void exportPurchases()}>
              <FileSpreadsheet size={15} />
              <span>Export</span>
            </Button>}
            {onCreate && <Button variant="primary" onClick={onCreate}>
              <Plus size={15} />
              <span>New Purchase</span>
            </Button>}
          </>
        }
      />

      <div className="sv-kpi-grid">
        <SummaryCard label="Submitted Purchase Value" value={kpis.totalVal===undefined?"—":rupees.format(kpis.totalVal/100)} />
        <SummaryCard label="Draft Bills" value={kpis.drafts??"—"} />
        <SummaryCard label="Submitted Bills" value={kpis.posted??"—"} />
        <SummaryCard label="Period Bills Outstanding" value={kpis.outstanding===undefined?"—":rupees.format(kpis.outstanding/100)} />
      </div>

      <div className="sv-card">
        <Tabs<string>
          active={status}
          onChange={(next) => setStatus(next as '' | 'DRAFT' | 'POSTED' | 'CANCELLED')}
          items={[
            { key: '', label: 'All' },
            { key: 'DRAFT', label: 'Draft' },
            { key: 'POSTED', label: 'Submitted' },
            { key: 'CANCELLED', label: 'Cancelled' },
          ]}
        />

        <MonthlyTransactionOverview year={year} month={month} onYear={y=>{setDateFrom('');setDateTo('');onPeriod({year:y,month:null});}} onMonth={chooseMonth} rows={monthly} status={status} purchase refresh={()=>void load(1)} loading={loading}/>
        {month===null?<ErrorState message={error}/>:<>
        <FilterBar>
          <FormField label="Search purchase or supplier">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Purchase #, supplier, invoice…"
            />
          </FormField>
          <FormField label="From Date">
            <DatePicker value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} />
          </FormField>
          <FormField label="To Date">
            <DatePicker value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} />
          </FormField>
          <Button variant="primary" onClick={() => void load(1)} disabled={loading}>
            <Search size={14} />
            <span>Search</span>
          </Button>
          <Button
            onClick={() => {
              setSearch('');
              setDateFrom('');
              setDateTo('');
              setStatus('');
              setResult(null);
            }}
          >
            Clear
          </Button>
          <Button onClick={() => void load(result?.pagination.page ?? 1)} disabled={loading}>
            <RefreshCw size={14} />
            <span>Refresh</span>
          </Button>
        </FilterBar>

        <ErrorState message={error} onRetry={() => void load(1)} />

        {loading && !items.length ? (
          <LoadingState message="Loading purchases…" />
        ) : !items.length ? (
          <EmptyState
            title="No purchases found"
            description="Create a new purchase bill or import purchases from CSV."
            action={
              onCreate && <Button variant="primary" onClick={onCreate}>
                <Plus size={15} />
                <span>New Purchase</span>
              </Button>
            }
          />
        ) : (
          <div className="sv-table-wrap">
            <table className="sv-table">
              <thead>
                <tr>
                  <th>Purchase No.</th>
                  <th>Branch</th>
                  <th>Supplier</th>
                  <th>Supplier Inv.</th>
                  <th>Date</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th className="sv-num">Taxable</th>
                  <th className="sv-num">Tax</th>
                  <th className="sv-num">Total</th>
                  <th className="sv-num">Outstanding</th>
                  <th className="sv-num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <button type="button" className="sv-doc-link" onClick={() => onView(p.id)}>
                        {p.purchaseNumber}
                      </button>
                    </td>
                    <td>{p.branchName || '—'}</td>
                    <td><strong>{p.supplierName}</strong></td>
                    <td>{p.supplierInvoiceNumber || '—'}</td>
                    <td>{p.invoiceDate}</td>
                    <td>{p.dueDate || '—'}</td>
                    <td><StatusBadge status={p.status} /></td>
                    <td className="sv-num">{rupees.format(p.taxableAmount)}</td>
                    <td className="sv-num">{rupees.format(p.taxTotal)}</td>
                    <td className="sv-num"><strong>{rupees.format(p.grandTotal)}</strong></td>
                    <td className="sv-num">{rupees.format(p.outstandingAmount)}</td>
                    <td className="sv-num">
                      <DropdownMenu
                        label={`Actions for ${p.purchaseNumber}`}
                        items={[
                          { key: 'view', label: 'View Purchase', icon: <Eye size={14} />, onClick: () => onView(p.id) },
                          ...(onEdit ? [{
                            key: 'edit',
                            label: 'Edit Draft',
                            icon: <Pencil size={14} />,
                            disabled: p.status !== 'DRAFT',
                            reason: 'Only draft purchases can be edited.',
                            onClick: () => onEdit(p.id),
                          }] : []),
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {result && (
          <Pagination
            page={result.pagination.page}
            totalPages={result.pagination.totalPages}
            totalItems={result.pagination.totalItems}
            onPageChange={(p) => void load(p)}
          />
        )}
        </>}
      </div>
    </>
  );
}

import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, AlertTriangle, BarChart3, Box, Building2, ChevronRight,
  CreditCard, FileText, Landmark, Layers, Package, Plus, RefreshCw, RotateCcw, ShoppingBag,
  ShoppingCart, Truck, Upload, Users, Wallet,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { DmsReport, DmsReportFilter } from '../../../shared/models/dms-report';
import type { DmsRouteId } from '../../navigation/dmsNavigation';
import {
  Button, DatePicker, ErrorState, FormField, LoadingState, Modal, Select, StatusBadge, SummaryCard,
} from '../ui';

const currency = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);

const currencyPrecise = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);

const AGING_COLORS = ['#2563EB', '#60A5FA', '#F59E0B', '#FB923C', '#EF4444'];
const MODE_COLORS = ['#2563EB', '#10B981', '#8B5CF6', '#F59E0B', '#64748B'];

function Chart({ title, values }: { title: string; values: { label: string; value: number }[] }) {
  const max = Math.max(1, ...values.map((item) => item.value));
  return (
    <section className="sv-dash-panel">
      <h3 className="sv-dash-panel-title" style={{ marginBottom: 12 }}>{title}</h3>
      {values.length ? (
        values.map((item) => (
          <div key={item.label} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
              <span>{item.label}</span>
              <strong>{currencyPrecise(item.value)}</strong>
            </div>
            <progress aria-label={item.label} value={item.value} max={max} style={{ width: '100%' }} />
          </div>
        ))
      ) : (
        <p style={{ color: '#64748B', fontSize: 13.5, margin: 0 }}>No records in this report.</p>
      )}
    </section>
  );
}

export default function DmsDashboard({
  canOpen = () => true,
  reports = false,
  onNavigate,
}: {
  canOpen?: (route: DmsRouteId) => boolean;
  reports?: boolean;
  onNavigate?: (route: DmsRouteId) => void;
}) {
  const can = useWorkspaceAccess();
  const [dateRange, setDateRange] = useState<'today' | 'week' | 'month' | 'custom'>('month');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [salesperson, setSalesperson] = useState('');
  const [location, setLocation] = useState('ALL');
  const [data, setData] = useState<DmsReport>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [showAllSalespersons, setShowAllSalespersons] = useState(false);

  const requestSequence=useRef(0);
  const loadReport = useCallback(async () => {
    const seq=++requestSequence.current;
    setLoading(true);
    setError('');
    try {
      const filter: DmsReportFilter = {
        dateRange,
        dateFrom: dateRange === 'custom' ? dateFrom : undefined,
        dateTo: dateRange === 'custom' ? dateTo : undefined,
        salesperson: salesperson || undefined,
        location,
      };
      const result = await window.smartVyapar.distributorReport(filter);
      if(seq!==requestSequence.current)return;
      if (result.success && result.data) {
        setData(result.data);
      } else {
        setError(result.error || 'Dashboard data is unavailable.');
      }
    } catch (failure) {
      if(seq!==requestSequence.current)return;
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if(seq===requestSequence.current)setLoading(false);
    }
  }, [dateRange, dateFrom, dateTo, salesperson, location]);

  useEffect(() => {
    if (dateRange === 'custom' && (!dateFrom || !dateTo)) return;
    void loadReport();
  }, [loadReport, dateRange, dateFrom, dateTo]);

  const supplierOptions = useMemo(() => {
    if (!data?.supplierProductSales) return [];
    const seen = new Map<string, string>();
    data.supplierProductSales.forEach((row) => {
      if (!seen.has(row.supplierId)) seen.set(row.supplierId, row.supplierName);
    });
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [data]);

  const filteredSupplierProducts = useMemo(() => {
    const rows = data?.supplierProductSales ?? [];
    if (!selectedSupplierId) return rows;
    return rows.filter((r) => r.supplierId === selectedSupplierId);
  }, [data, selectedSupplierId]);

  const filteredTotalSales = useMemo(
    () => filteredSupplierProducts.reduce((sum, r) => sum + r.salesAmount, 0),
    [filteredSupplierProducts],
  );

  if (error) return <ErrorState message={error} onRetry={() => void loadReport()} />;
  if (!data && loading) return <LoadingState message="Loading business overview…" />;
  if (!data) return null;

  if (reports) {
    return (
      <section className="sv-dash">
        <div className="sv-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 14, marginBottom: 16 }}>
            <div>
              <h2 className="sv-section-title">Supplier-wise Product Sales</h2>
              <p className="sv-section-sub" style={{ marginBottom: 0 }}>
                Filter posted product sales by the Supplier tagged on each Product master.
              </p>
            </div>
            <div style={{ minWidth: 260 }}>
              <FormField label="Filter by Supplier">
                <Select value={selectedSupplierId} onChange={(e) => setSelectedSupplierId(e.target.value)}>
                  <option value="">All Suppliers</option>
                  {supplierOptions.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </Select>
              </FormField>
            </div>
          </div>

          <div className="sv-kpi-grid" style={{ marginBottom: 14 }}>
            <SummaryCard label="Products Sold" value={filteredSupplierProducts.length} />
            <SummaryCard label="Total Sales Value" value={currencyPrecise(filteredTotalSales)} />
          </div>

          <div className="sv-table-wrap">
            <table className="sv-table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>Product Code</th>
                  <th>Product Name</th>
                  <th className="sv-num">Qty Sold</th>
                  <th className="sv-num">Sales Amount</th>
                </tr>
              </thead>
              <tbody>
                {filteredSupplierProducts.length ? (
                  filteredSupplierProducts.map((row) => (
                    <tr key={`${row.supplierId}-${row.productId}`}>
                      <td><strong>{row.supplierName}</strong></td>
                      <td>{row.productCode}</td>
                      <td>{row.productName}</td>
                      <td className="sv-num">{row.quantity}</td>
                      <td className="sv-num"><strong>{currencyPrecise(row.salesAmount)}</strong></td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: '#64748B' }}>
                      No posted product sales found for this supplier.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="dashboard-grid">
          <Chart title="Supplier-wise Sales" values={data.supplierSales ?? []} />
          <Chart title="Daily Sales · Selected Period" values={data.dailySales} />
          <Chart title="Monthly Purchases" values={data.monthlyPurchases} />
          <Chart title="Monthly Sales" values={data.monthlySales} />
          <Chart title="Top Selling Products" values={data.topProducts} />
          <Chart title="Top Retailers" values={data.topRetailers} />
          <Chart title="Salesperson Sales" values={data.salespersonSales} />
          <Chart title="Invoice Outstanding Aging" values={data.aging} />
          <Chart title="Payment Mode Distribution" values={data.paymentModes} />
        </div>
      </section>
    );
  }

  const periodLabel =
    dateRange === 'today'
      ? 'Today'
      : dateRange === 'week'
        ? 'This Week'
        : dateRange === 'month'
          ? 'This Month'
          : `${data.periodFrom} – ${data.periodTo}`;

  const topSalespersons = data.salespersonPerformance.slice(0, 5);
  const topProductsTop5 = data.topProducts.slice(0, 5);
  const attentionCount =
    (data.pendingDispatch > 0 ? 1 : 0) +
    (data.overdueAmount > 0 ? 1 : 0) +
    (data.lowStock > 0 ? 1 : 0) +
    (data.draftOrders > 0 ? 1 : 0);

  const agingTotal = data.aging.reduce((s, a) => s + a.value, 0);
  const paymentTotal = data.paymentModes.reduce((s, m) => s + m.value, 0);

  return (
    <section className="sv-dash" aria-label="Business Overview Dashboard">
      {/* 1. Header & Filters */}
      <div className="sv-dash-head">
        <div>
          <h1 className="sv-page-title">Business Overview</h1>
          <p className="sv-page-desc">
            Real-time distributor sales, purchases, inventory and receivables ({data.periodFrom} to {data.periodTo}).
          </p>
        </div>
        <div className="sv-dash-filters">
          <FormField label="Date Range">
            <Select
              aria-label="Dashboard Date Range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as 'today' | 'week' | 'month' | 'custom')}
            >
              <option value="today">Today</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
              <option value="custom">Custom</option>
            </Select>
          </FormField>
          {dateRange === 'custom' && (
            <>
              <FormField label="From">
                <DatePicker value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
              </FormField>
              <FormField label="To">
                <DatePicker value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
              </FormField>
            </>
          )}
          <FormField label="Location">
            <Select aria-label="Stock Location" value={location} onChange={(e) => setLocation(e.target.value)}>
              <option value="ALL">All Locations in active workspace</option>
              {data.authorizedLocations?.map(l=><option key={l.id} value={l.id}>{l.branchName} / {l.name}</option>)}
            </Select>
          </FormField>
          <FormField label="Salesperson">
            <Select aria-label="Salesperson Filter" value={salesperson} onChange={(e) => setSalesperson(e.target.value)}>
              <option value="">All Salespersons</option>
              {data.salespersons.map((sp) => (
                <option key={sp} value={sp}>{sp}</option>
              ))}
            </Select>
          </FormField>
          <Button onClick={() => void loadReport()} disabled={loading} aria-label="Refresh dashboard" title="Refresh">
            <RefreshCw size={15} />
          </Button>
        </div>
      </div>

      {/* 2. Quick Actions */}
      <div className="sv-quick-actions">
        <span className="sv-quick-actions-label">Quick Actions</span>
        {can('salesOrders.create') && canOpen('sales-orders-all') && <Button variant="primary" size="sm" onClick={() => onNavigate?.('sales-orders-all')}>
          <Plus size={14} />
          <span>New Sales Order</span>
        </Button>}
        {can('purchase.create') && canOpen('purchases-all') && <Button size="sm" onClick={() => onNavigate?.('purchases-all')}>
          <ShoppingBag size={14} />
          <span>New Purchase</span>
        </Button>}

        {can('banking.post') && canOpen('banking-receive') && <Button size="sm" onClick={() => onNavigate?.('banking-receive')}>
          <Wallet size={14} />
          <span>Receive Payment</span>
        </Button>}
        {can('stockAdjustments.post') && canOpen('inventory-adjustment') && <Button size="sm" onClick={() => onNavigate?.('inventory-adjustment')}>
          <Layers size={14} />
          <span>Stock Adjustment</span>
        </Button>}
        {can('import.import') && canOpen('settings-import') && <Button size="sm" onClick={() => onNavigate?.('settings-import')}>
          <Upload size={14} />
          <span>Import CSV</span>
        </Button>}
      </div>

      {/* 3. Sales & Purchase Overview (6 KPI Cards) */}
      <div className="sv-dash-kpi-6">
        <div className="sv-kpi-tinted sv-kpi-blue">
          <div className="sv-kpi-icon-box" style={{ background: '#DBEAFE', color: '#2563EB' }}>
            <BarChart3 size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="sv-kpi-tinted-label">Gross Sales</div>
            <div className="sv-kpi-tinted-val">{currency(data.sales)}</div>
            <div className="sv-kpi-tinted-sub">{data.salesCount} posted invoices · {periodLabel}</div>
          </div>
        </div>

        <div className="sv-kpi-tinted sv-kpi-indigo">
          <div className="sv-kpi-icon-box" style={{ background: '#EDE9FE', color: '#7C3AED' }}>
            <ShoppingBag size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="sv-kpi-tinted-label">Total Purchases</div>
            <div className="sv-kpi-tinted-val">{currency(data.purchases)}</div>
            <div className="sv-kpi-tinted-sub">{data.purchaseCount} purchase invoices</div>
          </div>
        </div>

        <div className="sv-kpi-tinted sv-kpi-green">
          <div className="sv-kpi-icon-box" style={{ background: '#DCFCE7', color: '#16A34A' }}>
            <Wallet size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="sv-kpi-tinted-label">Collections</div>
            <div className="sv-kpi-tinted-val">{currency(data.collection)}</div>
            <div className="sv-kpi-tinted-sub">Branch receipts (all warehouses) · {periodLabel}</div>
          </div>
        </div>

        <div className="sv-kpi-tinted sv-kpi-sky">
          <div className="sv-kpi-icon-box" style={{ background: '#E0F2FE', color: '#0284C7' }}>
            <ShoppingCart size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="sv-kpi-tinted-label">Total Orders</div>
            <div className="sv-kpi-tinted-val">{data.orders}</div>
            <div className="sv-kpi-tinted-sub">{data.draftOrders} draft orders</div>
          </div>
        </div>

        <div className="sv-kpi-tinted sv-kpi-amber">
          <div className="sv-kpi-icon-box" style={{ background: '#FEF3C7', color: '#D97706' }}>
            <Truck size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="sv-kpi-tinted-label">Pending Dispatch</div>
            <div className="sv-kpi-tinted-val">{data.pendingDispatch}</div>
            <div className="sv-kpi-tinted-sub">Invoiced orders</div>
          </div>
        </div>

        <button type="button" className="sv-kpi-tinted sv-kpi-slate"
          style={{ textAlign: 'left', cursor: onNavigate ? 'pointer' : 'default' }}
          disabled={!onNavigate} onClick={() => onNavigate?.('sales-returns')}>
          <div className="sv-kpi-icon-box" style={{ background: '#E2E8F0', color: '#475569' }}>
            <RotateCcw size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="sv-kpi-tinted-label">Sales Returns</div>
            <div className="sv-kpi-tinted-val">{currencyPrecise(data.salesReturns)}</div>
            <div className="sv-kpi-tinted-sub">{data.salesReturnCount} {data.salesReturnCount === 1 ? 'return invoice' : 'return invoices'}</div>
          </div>
        </button>
      </div>

      <div className="sv-dash-panel"><h2 className="sv-dash-panel-title">Stock Transfer & Location Overview</h2><div className="sv-dash-kpi-4"><SummaryCard label="Sellable stock value" value={currencyPrecise(data.sellableStockValue??0)}/><SummaryCard label="Non-sellable stock value" value={currencyPrecise(data.nonSellableStockValue??0)}/><SummaryCard label="In-transit value (both endpoints in scope)" value={currencyPrecise(data.transitStockValue??0)}/><SummaryCard label="Pending transfer receipts" value={data.pendingTransferReceipts??0}/></div><Button size="sm" onClick={()=>onNavigate?.('reports-stock-transfer')}>Stock Transfer Report</Button><div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Branch</th><th>Warehouse</th><th>Sellable</th><th className="sv-num">Stock Value</th></tr></thead><tbody>{data.locationStockBreakdown?.map(l=><tr key={l.locationId}><td>{l.branchName}</td><td>{l.locationName}</td><td>{l.isSellable?'Yes':'No'}</td><td className="sv-num">{currencyPrecise(l.stockValue)}</td></tr>)}</tbody></table></div></div>
      {/* 4 & 5. Financial Overview + Inventory Overview */}
      <div className="sv-dash-split-2">
        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Financial Overview</h2>
            <span style={{ fontSize: 12, color: '#64748B' }}>Current branch balances · independent of date and warehouse filters</span>
          </div>
          <div className="sv-dash-kpi-4">
            <div className="sv-kpi-tinted sv-kpi-amber">
              <div className="sv-kpi-icon-box" style={{ background: '#FFEDD5', color: '#EA580C' }}>
                <Users size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="sv-kpi-tinted-label">Customer Outstanding</div>
                <div className="sv-kpi-tinted-val" style={{ fontSize: 18 }}>{currency(data.receivables)}</div>
              </div>
            </div>
            <div className="sv-kpi-tinted sv-kpi-rose">
              <div className="sv-kpi-icon-box" style={{ background: '#FFE4E6', color: '#E11D48' }}>
                <Building2 size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="sv-kpi-tinted-label">Supplier Outstanding</div>
                <div className="sv-kpi-tinted-val" style={{ fontSize: 18 }}>{currency(data.payables)}</div>
              </div>
            </div>
            <div className="sv-kpi-tinted sv-kpi-green">
              <div className="sv-kpi-icon-box" style={{ background: '#DCFCE7', color: '#16A34A' }}>
                <CreditCard size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="sv-kpi-tinted-label">Cash Balance</div>
                <div className="sv-kpi-tinted-val" style={{ fontSize: 18 }}>{currency(data.cashBalance)}</div>
              </div>
            </div>
            <div className="sv-kpi-tinted sv-kpi-blue">
              <div className="sv-kpi-icon-box" style={{ background: '#DBEAFE', color: '#2563EB' }}>
                <Landmark size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="sv-kpi-tinted-label">Bank Balance</div>
                <div className="sv-kpi-tinted-val" style={{ fontSize: 18 }}>{currency(data.bankBalance)}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Inventory Overview</h2>
            <span style={{ fontSize: 12, color: '#64748B' }}>On-hand stock · excludes transit</span>
          </div>
          <div className="sv-dash-kpi-3">
            <div className="sv-kpi-tinted sv-kpi-sky">
              <div className="sv-kpi-icon-box" style={{ background: '#E0F2FE', color: '#0284C7' }}>
                <Box size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="sv-kpi-tinted-label">Stock Value</div>
                <div className="sv-kpi-tinted-val" style={{ fontSize: 18 }}>{currencyPrecise(data.inventoryValue)}</div>
              </div>
            </div>
            <div className="sv-kpi-tinted sv-kpi-blue">
              <div className="sv-kpi-icon-box" style={{ background: '#DBEAFE', color: '#2563EB' }}>
                <Package size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="sv-kpi-tinted-label">Active Products</div>
                <div className="sv-kpi-tinted-val" style={{ fontSize: 18 }}>{data.activeProducts}</div>
              </div>
            </div>
            <div className="sv-kpi-tinted sv-kpi-amber">
              <div className="sv-kpi-icon-box" style={{ background: '#FEF3C7', color: '#D97706' }}>
                <AlertTriangle size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="sv-kpi-tinted-label">Low Stock</div>
                <div className="sv-kpi-tinted-val" style={{ fontSize: 18 }}>{data.lowStock} Items</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 6. Charts & Analytics */}
      <div className="sv-dash-charts-3">
        {/* Sales vs Purchases Bar Chart */}
        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Sales vs Purchases · Last 14 active days in period</h2>
            <div style={{ display: 'flex', gap: 12, fontSize: 12, color: '#475569' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: '#2563EB' }} /> Sales
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: '#93C5FD' }} /> Purchases
              </span>
            </div>
          </div>
          <div style={{ width: '100%', height: 220 }}>
            {data.salesVsPurchases.length ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={data.salesVsPurchases} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="label" minTickGap={14} tick={{ fontSize: 11.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis width="auto" tick={{ fontSize: 11.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(val: any) => currencyPrecise(Number(val))} />
                  <Bar dataKey="sales" name="Sales" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={18} />
                  <Bar dataKey="purchases" name="Purchases" fill="#93C5FD" radius={[4, 4, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#64748B', fontSize: 13 }}>
                No sales or purchase activity in this period.
              </div>
            )}
          </div>
        </div>

        {/* Customer Outstanding Aging Doughnut */}
        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Invoice Aging (Customers · selected warehouse)</h2>
          </div>
          <div className="sv-dash-donut-layout">
            <div className="sv-dash-donut">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Pie
                    data={data.aging.length ? data.aging : [{ label: 'None', value: 1 }]}
                    dataKey="value"
                    nameKey="label"
                    innerRadius="66%"
                    outerRadius="95%"
                    paddingAngle={2}
                  >
                    {(data.aging.length ? data.aging : [{ label: 'None', value: 1 }]).map((entry, idx) => (
                      <Cell key={entry.label} fill={data.aging.length ? AGING_COLORS[idx % AGING_COLORS.length] : '#E2E8F0'} />
                    ))}
                  </Pie>
                  {data.aging.length > 0 && <Tooltip formatter={(val: any) => currencyPrecise(Number(val))} />}
                </PieChart>
              </ResponsiveContainer>
              <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', textAlign: 'center' }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>{currency(agingTotal)}</div>
                  <div style={{ fontSize: 11, color: '#64748B' }}>Total</div>
                </div>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 7, fontSize: 12.5 }}>
              {data.aging.length ? (
                data.aging.map((bucket, idx) => {
                  const pct = agingTotal > 0 ? ((bucket.value / agingTotal) * 100).toFixed(1) : '0.0';
                  return (
                    <div key={bucket.label} className="sv-dash-legend-row">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#334155' }}>
                        <span style={{ width: 9, height: 9, borderRadius: 2, background: AGING_COLORS[idx % AGING_COLORS.length] }} />
                        <span>{bucket.label}</span>
                      </span>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                        <strong>{currency(bucket.value)}</strong>{' '}
                        <span style={{ color: '#64748B' }}>{pct}%</span>
                      </span>
                    </div>
                  );
                })
              ) : (
                <span style={{ color: '#64748B' }}>No outstanding receivables.</span>
              )}
            </div>
          </div>
        </div>

        {/* Payment Mode Collections Doughnut */}
        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Payment Mode · Branch Collections</h2>
          </div>
          <div className="sv-dash-donut-layout">
            <div className="sv-dash-donut">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Pie
                    data={data.paymentModes.length ? data.paymentModes : [{ label: 'None', value: 1 }]}
                    dataKey="value"
                    nameKey="label"
                    innerRadius="66%"
                    outerRadius="95%"
                    paddingAngle={2}
                  >
                    {(data.paymentModes.length ? data.paymentModes : [{ label: 'None', value: 1 }]).map((entry, idx) => (
                      <Cell key={entry.label} fill={data.paymentModes.length ? MODE_COLORS[idx % MODE_COLORS.length] : '#E2E8F0'} />
                    ))}
                  </Pie>
                  {data.paymentModes.length > 0 && <Tooltip formatter={(val: any) => currencyPrecise(Number(val))} />}
                </PieChart>
              </ResponsiveContainer>
              <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', textAlign: 'center' }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>{currency(paymentTotal)}</div>
                  <div style={{ fontSize: 11, color: '#64748B' }}>Collected</div>
                </div>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
              {data.paymentModes.length ? (
                data.paymentModes.map((mode, idx) => {
                  const pct = paymentTotal > 0 ? Math.round((mode.value / paymentTotal) * 100) : 0;
                  return (
                    <div key={mode.label} className="sv-dash-legend-row">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#334155', fontWeight: 500 }}>
                        <span style={{ width: 9, height: 9, borderRadius: 2, background: MODE_COLORS[idx % MODE_COLORS.length] }} />
                        <span>{mode.label}</span>
                      </span>
                      <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
                    </div>
                  );
                })
              ) : (
                <span style={{ color: '#64748B' }}>No collections in this period.</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 7, 8, 9. Bottom 4-Panel Section */}
      <div className="sv-dash-bottom-4">
        {/* Salesperson-wise Sales Performance */}
        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Salesperson Wise Sales · {periodLabel}</h2>
            <button type="button" className="sv-doc-link" style={{ fontSize: 12.5 }} onClick={() => setShowAllSalespersons(true)}>
              View All
            </button>
          </div>
          <div className="sv-table-wrap" style={{ border: 0 }}>
            <table className="sv-table" style={{ fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Salesperson</th>
                  <th className="sv-num">Net Sales</th>
                  <th className="sv-num">Inv.</th>
                  <th className="sv-num">Target</th>
                </tr>
              </thead>
              <tbody>
                {topSalespersons.length ? (
                  topSalespersons.map((sp) => (
                    <tr key={sp.salesperson}>
                      <td>{sp.rank}</td>
                      <td>
                        <button
                          type="button"
                          className="sv-doc-link"
                          onClick={() => setSalesperson(sp.salesperson === salesperson ? '' : sp.salesperson)}
                          title="Filter dashboard by this salesperson"
                        >
                          {sp.salesperson}
                        </button>
                      </td>
                      <td className="sv-num"><strong>{currency(sp.salesAmount)}</strong></td>
                      <td className="sv-num">{sp.orders}</td>
                      <td className="sv-num" style={{ color: '#64748B' }}>Not set</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: '#64748B' }}>No posted sales in period.</td>
                  </tr>
                )}
              </tbody>
              {topSalespersons.length > 0 && (
                <tfoot>
                  <tr style={{ background: '#F8FAFC', fontWeight: 700 }}>
                    <td colSpan={2}>Total</td>
                    <td className="sv-num">{currencyPrecise(data.salespersonPerformance.reduce((total, row) => total + row.salesAmount, 0))}</td>
                    <td className="sv-num">{data.salesCount}</td>
                    <td className="sv-num">—</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* Top Selling Products (Horizontal Bar Chart) */}
        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Top Selling Products · {periodLabel}</h2>
            <button type="button" className="sv-doc-link" style={{ fontSize: 12.5 }} onClick={() => onNavigate?.('reports-sales')}>
              View All
            </button>
          </div>
          <div style={{ width: '100%', height: 220 }}>
            {topProductsTop5.length ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={topProductsTop5} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={110}
                    tick={{ fontSize: 11.5, fill: '#334155' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip formatter={(val: any) => currencyPrecise(Number(val))} />
                  <Bar dataKey="value" fill="#3B82F6" radius={[0, 4, 4, 0]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#64748B', fontSize: 13 }}>
                No product sales in this period.
              </div>
            )}
          </div>
        </div>

        {/* Needs Your Attention */}
        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Needs Your Attention</h2>
            <span className="sv-badge sv-badge-danger">{attentionCount} Items</span>
          </div>
          <div className="sv-attention-list">
            <button type="button" className="sv-attention-item" onClick={() => onNavigate?.('sales-orders-invoiced')}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Truck size={17} color="#D97706" />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>Pending Dispatch</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>{data.pendingDispatch} orders to dispatch</div>
                </div>
              </span>
              <ChevronRight size={15} color="#94A3B8" />
            </button>

            <button type="button" className="sv-attention-item" onClick={() => onNavigate?.('sales-invoices')}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertCircle size={17} color="#DC2626" />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>Overdue Payments</div>
                  <div style={{ fontSize: 12, color: '#DC2626', fontWeight: 600 }}>
                    {currency(data.overdueAmount)} · {data.overdueCustomerCount} customers
                  </div>
                </div>
              </span>
              <ChevronRight size={15} color="#94A3B8" />
            </button>

            <button type="button" className="sv-attention-item" onClick={() => onNavigate?.('inventory-summary')}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertTriangle size={17} color="#D97706" />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>Low Stock Alert</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>{data.lowStock} products below reorder level</div>
                </div>
              </span>
              <ChevronRight size={15} color="#94A3B8" />
            </button>

            <button type="button" className="sv-attention-item" onClick={() => onNavigate?.('sales-orders-draft')}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <FileText size={17} color="#2563EB" />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>Draft Orders</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>{data.draftOrders} draft orders awaiting action</div>
                </div>
              </span>
              <ChevronRight size={15} color="#94A3B8" />
            </button>
          </div>
        </div>

        {/* Recent Orders */}
        <div className="sv-dash-panel">
          <div className="sv-dash-panel-head">
            <h2 className="sv-dash-panel-title">Recent Orders</h2>
            <button type="button" className="sv-doc-link" style={{ fontSize: 12.5 }} onClick={() => onNavigate?.('sales-orders-all')}>
              View All
            </button>
          </div>
          <div className="sv-table-wrap" style={{ border: 0 }}>
            <table className="sv-table" style={{ fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>Order No.</th>
                  <th>Customer</th>
                  <th className="sv-num">Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recentOrders.length ? (
                  data.recentOrders.slice(0, 5).map((ord) => (
                    <tr key={ord.id}>
                      <td>
                        <button type="button" className="sv-doc-link" onClick={() => onNavigate?.('sales-orders-all')}>
                          {ord.reference}
                        </button>
                      </td>
                      <td className="sv-dash-customer-name">
                        {ord.customerName}
                      </td>
                      <td className="sv-num"><strong>{currency(ord.totalPaise / 100)}</strong></td>
                      <td><StatusBadge status={ord.status} /></td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', color: '#64748B' }}>No recent orders.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* View All Salespersons Modal */}
      <Modal
        open={showAllSalespersons}
        title={`All Salespersons Performance · ${periodLabel}`}
        onClose={() => setShowAllSalespersons(false)}
        maxWidth={680}
      >
        <div className="sv-table-wrap">
          <table className="sv-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Salesperson</th>
                <th className="sv-num">Invoiced Orders</th>
                <th className="sv-num">Net Sales</th>
                <th className="sv-num">Sales Target</th>
                <th className="sv-num">Achievement</th>
              </tr>
            </thead>
            <tbody>
              {data.salespersonPerformance.map((sp) => (
                <tr key={sp.salesperson}>
                  <td>#{sp.rank}</td>
                  <td>
                    <button
                      type="button"
                      className="sv-doc-link"
                      onClick={() => {
                        setSalesperson(sp.salesperson);
                        setShowAllSalespersons(false);
                      }}
                    >
                      {sp.salesperson}
                    </button>
                  </td>
                  <td className="sv-num">{sp.orders}</td>
                  <td className="sv-num"><strong>{currencyPrecise(sp.salesAmount)}</strong></td>
                  <td className="sv-num" style={{ color: '#64748B' }}>Not configured</td>
                  <td className="sv-num" style={{ color: '#64748B' }}>—</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>
    </section>
  );
}

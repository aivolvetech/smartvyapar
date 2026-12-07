import { useEffect, useMemo, useState } from 'react';
import type { DmsReport } from '../../../shared/models/dms-report';
import { SummaryCards } from '../workspace/Workspace';
import { FormField, Select, SummaryCard } from '../ui';

const currency = (value: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(value);

function Chart({ title, values }: { title: string; values: { label: string; value: number }[] }) {
  const max = Math.max(1, ...values.map(item => item.value));
  return <section className="card-surface">
    <h3>{title}</h3>
    {values.length ? values.map(item => <div key={item.label} style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <span>{item.label}</span><span>{currency(item.value)}</span>
      </div>
      <progress aria-label={item.label} value={item.value} max={max} style={{ width: '100%' }} />
    </div>) : <p>No records in this report.</p>}
  </section>;
}

export default function DmsDashboard({ reports = false }: { reports?: boolean }) {
  const [data, setData] = useState<DmsReport>();
  const [error, setError] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');

  useEffect(() => {
    let active = true;
    void window.smartVyapar.distributorReport().then(result => {
      if (!active) return;
      if (result.success && result.data) setData(result.data);
      else setError(result.error || 'Dashboard data is unavailable.');
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, []);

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

  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Loading distributor metrics…</p>;
  const metrics: [string, string | number][] = [
    ['Sales Today', currency(data.sales)], ['Orders Today', data.orders], ['Purchases Today', currency(data.purchases)],
    ['Inventory Value at Current Cost', currency(data.inventoryValue)], ['Retailer Outstanding', currency(data.receivables)],
    ['Supplier Outstanding', currency(data.payables)], ['Collections Today', currency(data.collection)],
    ['Pending Dispatch', data.pendingDispatch], ['Low Stock', data.lowStock], ['Active Retailers', data.activeRetailers],
    ['Pending Orders', data.pendingOrders], ['Cash Book Balance', currency(data.cashBalance)], ['Bank Book Balance', currency(data.bankBalance)],
  ];
  return <section className="module-body">
    {reports ? (
      <>
        <div className="sv-card" style={{ marginBottom: 18 }}>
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
            <SummaryCard label="Total Sales Value" value={currency(filteredTotalSales)} />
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
                {filteredSupplierProducts.length ? filteredSupplierProducts.map((row) => (
                  <tr key={`${row.supplierId}-${row.productId}`}>
                    <td><strong>{row.supplierName}</strong></td>
                    <td>{row.productCode}</td>
                    <td>{row.productName}</td>
                    <td className="sv-num">{row.quantity}</td>
                    <td className="sv-num"><strong>{currency(row.salesAmount)}</strong></td>
                  </tr>
                )) : (
                  <tr><td colSpan={5} style={{ textAlign: 'center', color: '#64748B' }}>No posted product sales found for this supplier.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="dashboard-grid">
          <Chart title="Supplier-wise Sales" values={data.supplierSales ?? []} />
          <Chart title="Daily Sales · Last 30 Days" values={data.dailySales} />
          <Chart title="Monthly Purchases" values={data.monthlyPurchases} />
          <Chart title="Monthly Sales" values={data.monthlySales} />
          <Chart title="Top Selling Products" values={data.topProducts} />
          <Chart title="Top Retailers" values={data.topRetailers} />
          <Chart title="Salesperson Sales" values={data.salespersonSales} />
          <Chart title="Invoice Outstanding Aging" values={data.aging} />
          <Chart title="Payment Mode Distribution" values={data.paymentModes} />
        </div>
      </>
    ) : <>
      <h2>Distributor Overview</h2>
      <SummaryCards metrics={metrics.map(([label, value]) => ({ label, value }))} />
      <div className="dashboard-grid">
        <Chart title="Daily Sales · Last 30 Days" values={data.dailySales} />
        <Chart title="Invoice Outstanding Aging" values={data.aging} />
      </div>
    </>}
  </section>;
}

import { useEffect, useState } from 'react';
import type { DmsReport } from '../../../shared/models/dms-report';
import { SummaryCards } from '../workspace/Workspace';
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
  useEffect(() => {
    let active = true;
    void window.smartVyapar.distributorReport().then(result => {
      if (!active) return;
      if (result.success && result.data) setData(result.data);
      else setError(result.error || 'Dashboard data is unavailable.');
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, []);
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
    {reports ? <div className="dashboard-grid">
      <Chart title="Daily Sales · Last 30 Days" values={data.dailySales} />
      <Chart title="Monthly Purchases" values={data.monthlyPurchases} />
      <Chart title="Monthly Sales" values={data.monthlySales} />
      <Chart title="Top Selling Products" values={data.topProducts} />
      <Chart title="Top Retailers" values={data.topRetailers} />
      <Chart title="Salesperson Sales" values={data.salespersonSales} />
      <Chart title="Invoice Outstanding Aging" values={data.aging} />
      <Chart title="Payment Mode Distribution" values={data.paymentModes} />
    </div> : <>
      <h2>Distributor Overview</h2>
      <SummaryCards metrics={metrics.map(([label, value]) => ({ label, value }))} />
      <div className="dashboard-grid">
        <Chart title="Daily Sales · Last 30 Days" values={data.dailySales} />
        <Chart title="Invoice Outstanding Aging" values={data.aging} />
      </div>
    </>}
  </section>;
}

import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { formatWeight } from '../../../shared/models/weight';
import { useEffect, useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import type { InventoryStockSummary, ProductData } from '../../../shared/types/ipc';
import type { ProductBookRate, ReportCell, ReportColumn } from '../../../shared/models/report-workspace';
import { BackToListButton, Button, EmptyState, ErrorState, LoadingState, StatusBadge, SummaryCard, Tabs, formatDateTimeDisplay } from '../ui';
import { useEscapeLayer } from '../../utils/escapeNavigation';
import ReportLayout, { ReportTable, reportValue } from '../reports/ReportLayout';

interface Props {
  productId: string;
  onEdit: (id: string) => void;
  readOnly?: boolean;
  onBack: () => void;
}

const productTabs = [
  { id: 'overview', label: 'Overview' }, { id: 'pricing', label: 'Pricing' }, { id: 'stock', label: 'Stock' },
  { id: 'purchases', label: 'Purchases' }, { id: 'sales', label: 'Sales' },
  { id: 'schemes', label: 'Schemes' }, { id: 'history', label: 'History' },
] as const;
type ProductTab = typeof productTabs[number]['id'];
const price = (value?: number | null) => reportValue(value, 'money');

function Facts({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return <section className="sv-card sv-product-facts">
    <h3 className="sv-section-title">{title}</h3>
    <dl>{rows.map(([label, value], index) => <div key={label + ':' + index}>
      <dt>{label}</dt><dd>{value ?? '—'}</dd>
    </div>)}</dl>
  </section>;
}

const bookColumns: ReportColumn[] = [
  { key: 'book', label: 'Price Book' }, { key: 'unit', label: 'Unit' },
  { key: 'sellingPrice', label: 'Selling Price', format: 'money' },
  { key: 'purchasePrice', label: 'Purchase Price', format: 'money' },
  { key: 'wholesalePrice', label: 'Wholesale Price', format: 'money' },
  { key: 'mrp', label: 'MRP', format: 'money' }, { key: 'effectiveFrom', label: 'From' },
  { key: 'effectiveTo', label: 'Through' }, { key: 'status', label: 'Status', format: 'status' },
];

function ProductRates({ product }: { product: ProductData }) {
  const [rates, setRates] = useState<ProductBookRate[]>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    Promise.resolve().then(() => window.smartVyapar.listReportProductRates(product.id)).then((response) => {
      if (!current) return;
      if (!response.success || !response.data) throw new Error(response.error || 'Could not load price book rates.');
      setRates(response.data);
    }).catch((problem: Error) => { if (current) setError(problem.message); });
    return () => { current = false; };
  }, [product.id, retry]);

  return <>
    <Facts title="Standard Pricing" rows={[
      ['Weight (Wt)', formatWeight(product)], ['Weight Unit', product.weightUnit ?? '—'],
      ['Selling price', price(product.sellingPrice)], ['Purchase price', price(product.purchasePrice)],
      ['MRP', price(product.mrp)], ['Wholesale price', price(product.wholesalePrice)],
    ]} />
    <h3 className="sv-section-title">Price Book Rates</h3>
    {error ? <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />
      : !rates ? <LoadingState message="Loading price book rates…" />
      : !rates.length ? <EmptyState title="No price book rates for this product" />
      : <ReportTable columns={bookColumns}
        rows={rates.map((rate) => ({ values: Object.fromEntries(bookColumns.map(({ key }) => {
          const value = rate[key as keyof ProductBookRate] as ReportCell;
          return [key, key.startsWith('effective') && typeof value === 'string' ? value.slice(0,10) : value];
        })) }))} />}
  </>;
}

export default function ProductView({ productId, onEdit, onBack, readOnly = false }: Props) {
  const can = useWorkspaceAccess();
  const [product, setProduct] = useState<ProductData>();
  const [stock, setStock] = useState<InventoryStockSummary>();
  const [lastPosted, setLastPosted] = useState<string>();
  const [stockValue, setStockValue] = useState<number | null>(null);
  const [tab, setTab] = useState<ProductTab>('overview');
  const [error, setError] = useState('');
  const [stockError, setStockError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setProduct(undefined);
    setStock(undefined);
    setLastPosted(undefined);
    setStockValue(null);
    setError('');
    setStockError('');
    async function load() {
      try {
        const result = await window.smartVyapar.getProductById(productId);
        if (!active) return;
        if (!result.success || !result.data) throw new Error(result.error || 'Product not found.');
        const item = result.data;
        setProduct(item);
        if (readOnly || item.productType !== 'GOODS' || !item.trackInventory) return;
        try {
          const [balance, valuation] = await Promise.all([
            window.smartVyapar.getProductStock(productId),
            window.smartVyapar.readReportWorkspace({ report: 'stock', view: 'summary', productId }),
          ]);
          if (!active) return;
          if (balance.success && balance.data) setStock(balance.data);
          if (valuation.success && valuation.data) {
            const value = valuation.data.rows[0]?.values.value;
            setStockValue(typeof value === 'number' ? value : null);
          }
          if (!balance.success || !valuation.success) setStockError('Some stock figures could not be loaded.');
        } catch {
          if (active) setStockError('Some stock figures could not be loaded.');
        }
      } catch (problem) {
        if (active) setError(problem instanceof Error ? problem.message : 'Could not load product.');
      }
    }
    void load();
    return () => { active = false; };
  }, [productId, retry, readOnly]);

  useEscapeLayer('detail', true, onBack);
  const back = <BackToListButton label="Back to Products" onClick={onBack} />;
  if (!product) return <>{back}{error
    ? <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />
    : <LoadingState message="Loading product…" />}</>;

  const unit = (id?: string | null) => product.allowedUoms?.find((item) => item.id === id)?.uomCode ?? product.unitShortName;
  const alternates = product.allowedUoms?.filter((item) => !item.isBaseUOM && item.isActive) ?? [];
  return <section className="sv-report-workspace sv-product-record">
    <div>{back}</div>
    <header className="sv-card sv-product-record-head">
      <div>
        <h2>{product.name}</h2>
        <p>{product.productCode}{product.sku ? ` · SKU ${product.sku}` : ''} · {product.productType === 'GOODS' ? 'Goods' : 'Service'}</p>
      </div>
      <div className="sv-report-actions">
        <StatusBadge status={product.isActive ? 'ACTIVE' : 'INACTIVE'} />
        {(!readOnly || can('products.editDraft')) && <Button variant="primary" onClick={() => onEdit(product.id)}><Pencil size={15} /> Edit Product</Button>}
      </div>
    </header>
    <div className="sv-report-metrics">
      <SummaryCard label="Available Stock" value={stock ? `${reportValue(stock.quantityOnHand,'quantity')} ${stock.primaryUnit}` : '—'} />
      <SummaryCard label="Selling Price" value={price(product.sellingPrice)} />
      <SummaryCard label="Purchase Price" value={price(product.purchasePrice)} />
      <SummaryCard label="Stock Value" value={price(stockValue)} />
    </div>
    {stockError && <ErrorState message={stockError} onRetry={() => setRetry((value) => value + 1)} />}
    <Tabs<ProductTab> items={productTabs.map(({id,label}) => ({ key: id, label }))} active={tab} onChange={setTab} />

    {tab === 'overview' && <div className="sv-product-facts-grid">
      <Facts title="Product Information" rows={[
        ['Print name', product.printName], ['Description', product.description], ['Category', product.categoryName],
        ['Brand', product.brandName], ['Tagged supplier', product.defaultSupplierName],
        ['HSN/SAC', product.hsnSacCode], ['GST', product.taxRate != null ? `${product.taxRate}%` : null],
      ]} />
      <Facts title="Units and Barcodes" rows={[
        ['Base unit', product.unitName], ['Sales unit', unit(product.defaultSalesUomId)], ['Purchase unit', unit(product.defaultPurchaseUomId)],
        ...alternates.map((item): [string, ReactNode] => [item.uomCode, `${item.conversionFactor} ${product.unitShortName}`]),
        ...product.barcodes.map((item): [string, ReactNode] => [
          item.barcodeType + (item.isPrimary ? ' (primary)' : ''), item.barcode,
        ]),
      ]} />
      {product.productType === 'GOODS' && <Facts title="Stock Settings" rows={[
        ['Inventory tracking', product.trackInventory ? 'On' : 'Off'],
        ['Stock status', stock?.stockStatus.replace(/_/g,' ')],
        ['Negative stock policy', product.negativeStockPolicy || (product.allowNegativeStock ? 'Allow' : 'Inherit')],
        ['Minimum', product.minimumStockLevel], ['Reorder level', product.reorderLevel], ['Maximum', product.maximumStockLevel],
      ]} />}
    </div>}
    {tab === 'pricing' && <ProductRates product={product} />}
    {tab === 'stock' && <>
      <p className="sv-report-note">Stock is recorded at shop level. Location-wise balances are pending.</p>
      <ReportLayout key={product.id + ':stock'} report="stock" productId={product.id} initialView="product" />
    </>}
    {tab === 'purchases' && <ReportLayout key={product.id + ':purchase'} report="purchase" productId={product.id} fixedView />}
    {tab === 'sales' && <ReportLayout key={product.id + ':sales'} report="sales" productId={product.id} fixedView />}
    {tab === 'schemes' && <EmptyState title="Schemes are pending" description="Product-level scheme rules are not available yet." />}
    {tab === 'history' && <>
      <section aria-label="Sales history">
        <h3>Sales History</h3>
        <ReportLayout key={product.id + ':history-sales'} report="sales" productId={product.id} initialView="item-lines" fixedView />
      </section>
      <section aria-label="Purchase history">
        <h3>Purchase History</h3>
        <ReportLayout key={product.id + ':history-purchases'} report="purchase" productId={product.id} initialView="item-lines" fixedView />
      </section>
      <Facts title="Record Activity" rows={[
        ['Created', formatDateTimeDisplay(product.createdAt)], ['Last updated', formatDateTimeDisplay(product.updatedAt)],
        ['Version', product.version], ['Last stock movement', lastPosted ? formatDateTimeDisplay(lastPosted) : stock?.lastMovementAt ? formatDateTimeDisplay(stock.lastMovementAt) : '—'],
      ]} />
      <p className="sv-report-note">Inventory movements provide the stock audit trail. Field-by-field product edits are not recorded.</p>
      <ReportLayout key={product.id + ':history'} report="stock" productId={product.id} initialView="movement" onLastPosted={setLastPosted} fixedView />
    </>}
  </section>;
}


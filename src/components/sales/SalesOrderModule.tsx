import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2, Download, Eye, FileSpreadsheet, FileText, Lock, Pencil, Plus, RefreshCw, ShoppingBag, Trash2, Upload, XCircle,
} from 'lucide-react';
import {
  SalesOrderDetail, SalesOrderInput, SalesOrderLine, SalesOrderLineInput, SalesOrderRequest, SalesOrderStatus, SalesOrderSummary,
} from '../../../shared/models/sales-order';
import { SALES_CSV_COLUMNS } from '../../../shared/types/transaction-csv';
import TransactionCsvWizard from '../import/TransactionCsvWizard';
import { saveCsv } from '../import/saveCsv';
import {
  Button, ConfirmationDialog, CustomerLookup, CustomerLookupRecord, DataColumn, DataTable, DatePicker,
  DocumentLineEditor, DocumentTotals, DropdownMenu, EmptyState, ErrorState, FilterBar, FormField, FormSection,
  GSTSummary, Input, LoadingState, PageHeader, Pagination, ProductLookup, ProductLookupRecord, Select,
  StatusBadge, StickyActionFooter, SummaryCard, Tabs, Textarea, Toast,
} from '../ui';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const emptyLine = (): SalesOrderLineInput => ({ productCode: '', uom: '', quantity: 1 });
const emptyOrder = (): SalesOrderInput => ({
  retailerCode: '',
  reference: `SO-${Date.now().toString().slice(-6)}`,
  orderDate: new Date().toLocaleDateString('en-CA'),
  lines: [emptyLine()],
});

const actions: Partial<Record<SalesOrderStatus, [SalesOrderStatus, string][]>> = {
  DRAFT: [['INVOICED', 'Convert to Invoice'], ['CANCELLED', 'Cancel Order']],
  CONFIRMED: [['INVOICED', 'Convert to Invoice'], ['CANCELLED', 'Cancel Order']],
};

type OrderTab = '' | 'DRAFT' | 'CONFIRMED' | 'INVOICED' | 'DISPATCHED' | 'CANCELLED';

async function call<T>(request: SalesOrderRequest): Promise<T> {
  const response = await window.smartVyapar.salesOrders(request);
  if (!response.success) throw new Error(response.error || 'Sales order action failed.');
  return response.data as T;
}

export default function SalesOrderModule({
  onPos,
  onInvoices,
  onCreateReturn,
  orderEntryOnly = false,
  initialStatus = '',
}: {
  onPos?: () => void;
  onCreateReturn?: (invoiceId: string) => void;
  onInvoices?: () => void;
  orderEntryOnly?: boolean;
  initialStatus?: OrderTab;
}) {
  const [route, setRoute] = useState<'LIST' | 'FORM' | 'DETAIL' | 'IMPORT'>('LIST');
  const [details, setDetails] = useState<SalesOrderDetail>();
  const [form, setForm] = useState<SalesOrderInput>(emptyOrder);
  const [stockLocation, setStockLocation] = useState('Main Warehouse');
  const [quote, setQuote] = useState<{ totalPaise: number; lines: SalesOrderLine[] }>();
  const [rows, setRows] = useState<SalesOrderSummary[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<OrderTab>(initialStatus);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [salespersonFilter, setSalespersonFilter] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [sortKey, setSortKey] = useState<string>('orderDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');
  const [confirmInvoiceOrder, setConfirmInvoiceOrder] = useState<SalesOrderDetail | null>(null);

  // Master data for lookups
  const [customers, setCustomers] = useState<CustomerLookupRecord[]>([]);
  const [products, setProducts] = useState<ProductLookupRecord[]>([]);
  const [selectedCustomerOutstanding, setSelectedCustomerOutstanding] = useState<number | null>(null);
  const [shopState, setShopState] = useState<string>('');

  useEffect(() => {
    setStatus(initialStatus);
    setPage(1);
    setRoute('LIST');
  }, [initialStatus]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      window.smartVyapar.getCustomers?.({ pageSize: 250, isActive: true }),
      window.smartVyapar.listProducts?.({ page: 1, pageSize: 250, sortBy: 'name', sortDirection: 'ASC', isActive: true }),
      window.smartVyapar.getShop?.(),
    ])
      .then(([custRes, prodRes, shopRes]) => {
        if (!active) return;
        if (custRes?.success && custRes.data?.items) setCustomers(custRes.data.items);
        if (prodRes?.success && prodRes.data?.items) setProducts(prodRes.data.items as unknown as ProductLookupRecord[]);
        if (shopRes?.success && shopRes.data?.address) setShopState(shopRes.data.address);
      })
      .catch(() => {
        /* Master lookup preload failure will surface on user action if needed */
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (route !== 'LIST') return;
    let current = true;
    setLoading(true);
    call<SalesOrderSummary[]>({ action: 'list', page, search, status })
      .then((data) => {
        if (current) setRows(data);
      })
      .catch((failure) => {
        if (current) setError(failure.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [route, page, search, status, refresh]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.customerCode === form.retailerCode),
    [customers, form.retailerCode],
  );

  useEffect(() => {
    if (!selectedCustomer?.id || !window.smartVyapar.getCustomerOutstanding) {
      setSelectedCustomerOutstanding(selectedCustomer?.outstanding ?? null);
      return;
    }
    let active = true;
    void window.smartVyapar
      .getCustomerOutstanding(selectedCustomer.id)
      .then((res) => {
        if (active && res?.success && typeof res.data?.outstanding === 'number') {
          setSelectedCustomerOutstanding(res.data.outstanding);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedCustomer]);

  const perform = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }, []);

  function navigate(next: typeof route) {
    setCancelling(false);
    setError('');
    setRoute(next);
  }

  function open(id: string) {
    void perform(async () => {
      setDetails(await call<SalesOrderDetail>({ action: 'get', id }));
      navigate('DETAIL');
    });
  }

  function edit(order?: SalesOrderDetail) {
    setDetails(order);
    const nextForm = order
      ? {
          retailerCode: order.retailerCode,
          reference: order.reference,
          orderDate: order.orderDate,
          deliveryDate: order.deliveryDate,
          salesperson: order.salesperson,
          paymentTerms: order.paymentTerms,
          notes: order.notes,
          retailerDiscountPercent: order.retailerDiscountPercent ?? 0,
          lines: order.lines.length ? order.lines : [emptyLine()],
        }
      : emptyOrder();
    setForm(nextForm);
    setQuote(undefined);
    navigate('FORM');
  }

  function update(patch: Partial<SalesOrderInput>) {
    setForm((previous) => ({ ...previous, ...patch }));
    setQuote(undefined);
  }

  function updateLine(index: number, change: Partial<SalesOrderLineInput>) {
    update({
      lines: form.lines.map((line, position) => (position === index ? { ...line, ...change } : line)),
    });
  }

  function addLine() {
    update({
      lines: [
        ...form.lines,
        { ...emptyLine(), discountPercent: form.retailerDiscountPercent ?? 0, extraDiscountPercent: 0 },
      ],
    });
  }

  function removeLine(index: number) {
    update({ lines: form.lines.filter((_, position) => index !== position) });
  }

  function selectProductForLine(index: number, productCode: string, product?: ProductLookupRecord) {
    const defaultUom =
      product?.baseUnit?.shortName ||
      product?.units?.find((u) => u.isBaseUnit)?.shortName ||
      product?.units?.[0]?.shortName ||
      'PCS';
    const existingDisc = form.lines[index]?.discountPercent;
    updateLine(index, {
      productCode,
      uom: defaultUom,
      discountPercent: existingDisc ?? form.retailerDiscountPercent ?? 0,
    });
  }

  // Auto-refresh price & stock preview when form lines are valid
  useEffect(() => {
    if (route !== 'FORM') return;
    const ready =
      Boolean(form.retailerCode.trim()) &&
      form.lines.length > 0 &&
      form.lines.every((l) => l.productCode.trim() && l.uom.trim() && l.quantity > 0);
    if (!ready) return;

    const timer = window.setTimeout(() => {
      void call<{ totalPaise: number; lines: SalesOrderLine[] }>({
        action: 'preview',
        input: form,
        id: details?.id,
      })
        .then((res) => setQuote(res))
        .catch(() => {
          /* Manual Check Price and Stock shows detailed error if invalid */
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [route, form, details?.id]);

  function save(event: FormEvent, postInvoiceAfterSave = false) {
    event.preventDefault();
    void perform(async () => {
      const saved = await call<SalesOrderDetail>({ action: 'save', id: details?.id, input: form });
      if (postInvoiceAfterSave && saved.status === 'DRAFT') {
        const invoiced = await call<SalesOrderDetail>({ action: 'advance', id: saved.id, status: 'INVOICED' });
        setDetails(invoiced);
        setToast(`Invoice ${invoiced.invoiceNumber ?? ''} posted & order locked.`);
      } else {
        setDetails(saved);
        setToast(`Draft order ${saved.reference} saved.`);
      }
      navigate('DETAIL');
    });
  }

  function exportOrders() {
    void perform(async () => {
      const records: (string | number)[][] = [['Reference', 'Retailer', 'Order Date', 'Status', 'Quoted Total', 'Invoice']];
      let p = 1;
      let batch: SalesOrderSummary[];
      do {
        batch = await call<SalesOrderSummary[]>({ action: 'list', page: p, search, status });
        records.push(
          ...batch.map((order) => [
            order.reference,
            order.retailerName,
            order.orderDate,
            order.status,
            order.totalPaise / 100,
            order.invoiceNumber ?? '',
          ]),
        );
        p++;
      } while (batch.length === 25);
      saveCsv('sales_orders.csv', records);
      setToast('Sales orders exported to CSV.');
    });
  }

  const filteredRows = useMemo(() => {
    return rows
      .filter((r) => {
        if (dateFrom && r.orderDate < dateFrom) return false;
        if (dateTo && r.orderDate > dateTo) return false;
        if (customerFilter && r.retailerCode !== customerFilter && !r.retailerName.toLowerCase().includes(customerFilter.toLowerCase())) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const mult = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'totalPaise') return (a.totalPaise - b.totalPaise) * mult;
        if (sortKey === 'reference') return a.reference.localeCompare(b.reference) * mult;
        if (sortKey === 'retailerName') return a.retailerName.localeCompare(b.retailerName) * mult;
        if (sortKey === 'status') return a.status.localeCompare(b.status) * mult;
        return a.orderDate.localeCompare(b.orderDate) * mult;
      });
  }, [rows, dateFrom, dateTo, customerFilter, sortKey, sortDir]);

  const kpis = useMemo(() => {
    const count = (s: SalesOrderStatus) => rows.filter((r) => r.status === s).length;
    return {
      total: rows.length,
      draft: count('DRAFT'),
      invoiced: count('INVOICED'),
      cancelled: count('CANCELLED'),
    };
  }, [rows]);

  const formTotals = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    let gstTotal = 0;
    form.lines.forEach((line, idx) => {
      const prod = products.find((p) => p.productCode === line.productCode);
      const qLine = quote?.lines[idx];
      const rate = qLine ? qLine.pricePaise / 100 : (prod?.prices?.find((pr) => pr.priceType === 'SELLING')?.price ?? 0);
      const gross = rate * (line.quantity || 0);
      const discPct = Math.min(100, (line.discountPercent ?? form.retailerDiscountPercent ?? 0) + (line.extraDiscountPercent ?? 0));
      const disc = (gross * discPct) / 100;
      const taxable = Math.max(0, gross - disc);
      const taxPct = typeof prod?.taxRate === 'number' ? prod.taxRate : prod?.taxRate?.rate ?? 0;
      subtotal += gross;
      discountTotal += disc;
      gstTotal += (taxable * taxPct) / 100;
    });
    const taxableTotal = Math.max(0, subtotal - discountTotal);
    const grandTotal = quote ? quote.totalPaise / 100 : taxableTotal + gstTotal;
    const isInterstate = Boolean(
      shopState && selectedCustomer?.state && shopState.toLowerCase() !== selectedCustomer.state.toLowerCase(),
    );
    return { subtotal, discountTotal, taxableTotal, gstTotal, grandTotal, isInterstate };
  }, [form.lines, form.retailerDiscountPercent, quote, products, shopState, selectedCustomer]);

  const columns: DataColumn<SalesOrderSummary>[] = [
    {
      key: 'reference',
      header: 'Order Number',
      sortValue: (r) => r.reference,
      render: (r) => (
        <button type="button" className="sv-doc-link" onClick={() => open(r.id)}>
          {r.reference}
        </button>
      ),
    },
    { key: 'orderDate', header: 'Order Date', sortValue: (r) => r.orderDate, render: (r) => r.orderDate },
    {
      key: 'retailerName',
      header: 'Customer',
      sortValue: (r) => r.retailerName,
      render: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.retailerName}</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>{r.retailerCode}</div>
        </div>
      ),
    },
    { key: 'salesperson', header: 'Salesperson', render: () => 'Assigned Rep' },
    { key: 'location', header: 'Location', render: () => 'Main Warehouse' },
    {
      key: 'totalPaise',
      header: 'Total Amount',
      align: 'right',
      sortValue: (r) => r.totalPaise,
      render: (r) => <strong>{currency.format(r.totalPaise / 100)}</strong>,
    },
    {
      key: 'status',
      header: 'Order Status',
      sortValue: (r) => r.status,
      render: (r) => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <StatusBadge status={r.status} />
          {(r.status === 'INVOICED' || r.status === 'CANCELLED') && (
            <Lock size={13} color="#64748B" aria-label="Locked" />
          )}
        </span>
      ),
    },
    {
      key: 'invoiceNumber',
      header: 'Invoice Status',
      render: (r) =>
        r.invoiceNumber ? (
          <StatusBadge status="INVOICED" />
        ) : (
          <StatusBadge status="PENDING" tone="neutral" />
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <DropdownMenu
          label={`Actions for ${r.reference}`}
          items={[
            { key: 'view', label: 'View Order', icon: <Eye size={14} />, onClick: () => open(r.id) },
            {
              key: 'edit',
              label: 'Edit Draft',
              icon: <Pencil size={14} />,
              disabled: r.status !== 'DRAFT',
              reason: 'Only draft orders can be edited.',
              onClick: () =>
                void perform(async () => {
                  const full = await call<SalesOrderDetail>({ action: 'get', id: r.id });
                  edit(full);
                }),
            },
            ...(actions[r.status] ?? [])
              .filter(([next]) => !orderEntryOnly || next === 'CONFIRMED')
              .map(([next, label]) => ({
                key: next,
                label,
                danger: next === 'CANCELLED',
                icon: next === 'CANCELLED' ? <XCircle size={14} /> : <CheckCircle2 size={14} />,
                onClick: () => {
                  if (next === 'CANCELLED') {
                    open(r.id);
                    return;
                  }
                  void perform(async () => {
                    await call<SalesOrderDetail>({ action: 'advance', id: r.id, status: next });
                    setRefresh((v) => v + 1);
                    setToast(`${r.reference} updated to ${next}.`);
                  });
                },
              })),
          ]}
        />
      ),
    },
  ];

  return (
    <section aria-label="Sales Orders">
      <Toast message={toast} onDismiss={() => setToast('')} />

      {route === 'LIST' && (
        <>
          <PageHeader
            group="Sales"
            title="Sales Orders"
            description="Create, confirm, invoice, and track distributor sales orders."
            actions={
              <>
                <Button onClick={() => saveCsv('sales_import_template.csv', [[...SALES_CSV_COLUMNS]])}>
                  <Download size={15} />
                  <span>Download Template</span>
                </Button>
                <Button onClick={() => navigate('IMPORT')}>
                  <Upload size={15} />
                  <span>Import CSV</span>
                </Button>
                {onPos && (
                  <Button onClick={onPos}>
                    <ShoppingBag size={15} />
                    <span>POS Billing</span>
                  </Button>
                )}
                {!orderEntryOnly && (
                  <Button disabled={busy} onClick={exportOrders}>
                    <FileSpreadsheet size={15} />
                    <span>Export</span>
                  </Button>
                )}
                <Button variant="primary" disabled={busy} onClick={() => edit()}>
                  <Plus size={15} />
                  <span>New Order</span>
                </Button>
              </>
            }
          />

          <div className="sv-kpi-grid">
            <SummaryCard label="Total Orders" value={kpis.total} hint="Current page view" />
            <SummaryCard label="Draft Orders" value={kpis.draft} hint="Editable before posting" />
            <SummaryCard label="Invoiced Orders" value={kpis.invoiced} hint="Invoice posted · Locked" />
            <SummaryCard label="Cancelled Orders" value={kpis.cancelled} hint="Cancelled · Locked" />
          </div>

          <div className="sv-card">
            <Tabs<OrderTab>
              active={status}
              onChange={(next) => {
                setPage(1);
                setStatus(next);
              }}
              items={[
                { key: '', label: 'All' },
                { key: 'DRAFT', label: 'Draft' },
                { key: 'INVOICED', label: 'Invoiced' },
                { key: 'CANCELLED', label: 'Cancelled' },
              ]}
            />

            <FilterBar>
              <FormField label="Search order or customer">
                <Input
                  placeholder="Order ref or customer…"
                  value={search}
                  onChange={(e) => {
                    setPage(1);
                    setSearch(e.target.value);
                  }}
                />
              </FormField>
              <FormField label="From Date">
                <DatePicker value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
              </FormField>
              <FormField label="To Date">
                <DatePicker value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
              </FormField>
              <Button onClick={() => setShowAdvancedFilters((v) => !v)}>
                {showAdvancedFilters ? 'Hide Filters' : 'Advanced Filters'}
              </Button>
              <Button
                onClick={() => {
                  setSearch('');
                  setDateFrom('');
                  setDateTo('');
                  setCustomerFilter('');
                  setSalespersonFilter('');
                  setStatus('');
                  setPage(1);
                }}
              >
                Clear Filters
              </Button>
              <Button onClick={() => setRefresh((v) => v + 1)}>
                <RefreshCw size={14} />
                <span>Refresh</span>
              </Button>
            </FilterBar>

            {showAdvancedFilters && (
              <div className="sv-form-grid" style={{ marginBottom: 16, padding: 14, background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <FormField label="Customer">
                  <Select value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)}>
                    <option value="">All Customers</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.customerCode}>
                        {c.name} ({c.customerCode})
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Salesperson">
                  <Input
                    placeholder="Filter by salesperson"
                    value={salespersonFilter}
                    onChange={(e) => setSalespersonFilter(e.target.value)}
                  />
                </FormField>
                <FormField label="Stock Location">
                  <Select disabled value="Main Warehouse">
                    <option value="Main Warehouse">Main Warehouse</option>
                  </Select>
                </FormField>
              </div>
            )}

            <ErrorState message={error} onRetry={() => setRefresh((v) => v + 1)} />

            {loading ? (
              <LoadingState message="Loading sales orders…" />
            ) : (
              <DataTable
                columns={columns}
                rows={filteredRows}
                rowKey={(r) => r.id}
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={(key) => {
                  if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                  else {
                    setSortKey(key);
                    setSortDir('asc');
                  }
                }}
                empty={
                  <EmptyState
                    title="No sales orders match these filters"
                    description="Create a new sales order or import orders from a CSV file."
                    action={
                      <Button variant="primary" onClick={() => edit()}>
                        <Plus size={15} />
                        <span>New Order</span>
                      </Button>
                    }
                  />
                }
              />
            )}

            <Pagination
              page={page}
              hasNext={rows.length >= 25}
              totalItems={filteredRows.length}
              onPageChange={setPage}
            />
          </div>
        </>
      )}

      {route === 'IMPORT' && (
        <>
          <PageHeader
            group="Sales"
            title="Import Sales CSV"
            description="Upload, map, validate, and preview grouped sales orders before creating drafts."
            actions={<Button onClick={() => navigate('LIST')}>Back to Sales Orders</Button>}
          />
          <TransactionCsvWizard kind="sales" onOpen={open} />
        </>
      )}

      {route === 'FORM' && (
        <form onSubmit={(e) => save(e, false)}>
          <PageHeader
            group="Sales"
            title={details ? `Edit Draft Order · ${details.reference}` : 'New Sales Order'}
            description="Select customer and products using searchable lookups. Totals and stock are verified automatically."
            actions={<Button onClick={() => navigate('LIST')}>Back to Orders</Button>}
          />

          <ErrorState message={error} />

          <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0 }}>
            <FormSection title="Customer Details" description="Search by customer name, code, or phone number.">
              <div className="sv-form-grid">
                <FormField label="Customer" required>
                  <CustomerLookup
                    customers={customers}
                    value={form.retailerCode}
                    onSelect={(code, cust) => {
                      const retDisc = cust?.defaultDiscountPercent ?? 0;
                      update({
                        retailerCode: code,
                        retailerDiscountPercent: retDisc,
                        lines: form.lines.map((l) => ({ ...l, discountPercent: retDisc })),
                      });
                    }}
                  />
                </FormField>
                <FormField label="Retailer Discount (%)">
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={form.retailerDiscountPercent ?? 0}
                    onChange={(e) => {
                      const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                      update({
                        retailerDiscountPercent: val,
                        lines: form.lines.map((l) => ({ ...l, discountPercent: val })),
                      });
                    }}
                  />
                </FormField>
                <FormField label="Customer Code">
                  <Input readOnly value={selectedCustomer?.customerCode ?? form.retailerCode} placeholder="Auto-populated" />
                </FormField>
                <FormField label="Mobile Number">
                  <Input readOnly value={selectedCustomer?.phone ?? '—'} />
                </FormField>
                <FormField label="GSTIN">
                  <Input readOnly value={selectedCustomer?.gstNumber ?? 'Unregistered'} />
                </FormField>
                <FormField label="Billing Address">
                  <Input
                    readOnly
                    value={
                      [selectedCustomer?.address, selectedCustomer?.city, selectedCustomer?.pincode]
                        .filter(Boolean)
                        .join(', ') || '—'
                    }
                  />
                </FormField>
                <FormField label="Shipping Address">
                  <Input
                    readOnly
                    value={
                      [selectedCustomer?.address, selectedCustomer?.city, selectedCustomer?.pincode]
                        .filter(Boolean)
                        .join(', ') || 'Same as billing'
                    }
                  />
                </FormField>
                <FormField label="State & Place of Supply">
                  <Input readOnly value={selectedCustomer?.state || shopState || 'Local'} />
                </FormField>
                <FormField label="Credit Limit">
                  <Input
                    readOnly
                    value={
                      selectedCustomer?.creditLimit != null
                        ? currency.format(selectedCustomer.creditLimit)
                        : 'No limit'
                    }
                  />
                </FormField>
                <FormField label="Current Outstanding">
                  <Input
                    readOnly
                    value={
                      selectedCustomerOutstanding !== null ? currency.format(selectedCustomerOutstanding) : '—'
                    }
                  />
                </FormField>
              </div>
            </FormSection>

            <FormSection title="Order Details">
              <div className="sv-form-grid">
                <FormField label="Order Reference" required>
                  <Input
                    required
                    maxLength={100}
                    value={form.reference}
                    onChange={(e) => update({ reference: e.target.value })}
                  />
                </FormField>
                <FormField label="Order Date" required>
                  <DatePicker
                    required
                    value={form.orderDate}
                    onChange={(e) => update({ orderDate: e.target.value })}
                  />
                </FormField>
                <FormField label="Delivery Date">
                  <DatePicker
                    min={form.orderDate}
                    value={form.deliveryDate ?? ''}
                    onChange={(e) => update({ deliveryDate: e.target.value })}
                  />
                </FormField>
                <FormField label="Salesperson">
                  <Input
                    placeholder="Salesperson name"
                    value={form.salesperson ?? ''}
                    onChange={(e) => update({ salesperson: e.target.value })}
                  />
                </FormField>
                <FormField label="Stock Location">
                  <Select value={stockLocation} onChange={(e) => setStockLocation(e.target.value)}>
                    <option value="Main Warehouse">Main Warehouse</option>
                  </Select>
                </FormField>
                <FormField label="Payment Terms">
                  <Input
                    placeholder="e.g. Net 15 Days"
                    value={form.paymentTerms ?? ''}
                    onChange={(e) => update({ paymentTerms: e.target.value })}
                  />
                </FormField>
              </div>
              <div style={{ marginTop: 14 }}>
                <FormField label="Remarks">
                  <Textarea
                    placeholder="Delivery instructions or internal order notes…"
                    value={form.notes ?? ''}
                    onChange={(e) => update({ notes: e.target.value })}
                  />
                </FormField>
              </div>
            </FormSection>

            <FormSection
              title="Product Lines"
              description="Search products by name, code, SKU, or barcode. UOMs and prices populate automatically."
              actions={
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    onClick={() =>
                      void perform(async () => {
                        setQuote(await call({ action: 'preview', input: form, id: details?.id }));
                        setToast('Price and stock refreshed.');
                      })
                    }
                  >
                    <RefreshCw size={14} />
                    <span>Refresh Price &amp; Stock</span>
                  </Button>
                  <Button variant="primary" onClick={addLine}>
                    <Plus size={14} />
                    <span>Add Product</span>
                  </Button>
                </div>
              }
            >
              <DocumentLineEditor
                headers={[
                  { label: 'Product' },
                  { label: 'Available Stock', align: 'right' },
                  { label: 'UOM' },
                  { label: 'Quantity', align: 'right' },
                  { label: 'Rate', align: 'right' },
                  { label: 'Retailer Disc %', align: 'right' },
                  { label: 'Extra Disc %', align: 'right' },
                  { label: 'Taxable', align: 'right' },
                  { label: 'GST %', align: 'right' },
                  { label: 'Line Total', align: 'right' },
                  { label: 'Remove', align: 'right' },
                ]}
                footer={
                  <Button size="sm" onClick={addLine}>
                    <Plus size={14} />
                    <span>Add Another Line</span>
                  </Button>
                }
              >
                {form.lines.map((line, index) => {
                  const prod = products.find((p) => p.productCode === line.productCode);
                  const qLine = quote?.lines[index];
                  const uomOptions = prod
                    ? Array.from(
                        new Map(
                          [
                            ...(prod.baseUnit ? [{ code: prod.baseUnit.shortName, label: `${prod.baseUnit.name} (${prod.baseUnit.shortName})` }] : []),
                            ...(prod.units ?? []).map((u) => ({ code: u.shortName, label: `${u.unitName} (${u.shortName})` })),
                          ].map((u) => [u.code, u]),
                        ).values(),
                      )
                    : line.uom
                      ? [{ code: line.uom, label: line.uom }]
                      : [];
                  const rate = qLine
                    ? qLine.pricePaise / 100
                    : (prod?.prices?.find((pr) => pr.priceType === 'SELLING')?.price ?? 0);
                  const gross = rate * (line.quantity || 0);
                  const lineDiscPct = line.discountPercent ?? form.retailerDiscountPercent ?? 0;
                  const extraDiscPct = line.extraDiscountPercent ?? 0;
                  const effectiveDiscPct = Math.min(100, lineDiscPct + extraDiscPct);
                  const taxable = Math.max(0, gross - (gross * effectiveDiscPct) / 100);
                  const taxRate = typeof prod?.taxRate === 'number' ? prod.taxRate : prod?.taxRate?.rate ?? 0;
                  const lineTotal = qLine ? qLine.amount : taxable * (1 + taxRate / 100);

                  return (
                    <tr key={index}>
                      <td style={{ minWidth: 260 }}>
                        <ProductLookup
                          products={products}
                          value={line.productCode}
                          onSelect={(code, p) => selectProductForLine(index, code, p)}
                        />
                        {prod?.hsnCode && (
                          <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 3 }}>HSN: {prod.hsnCode}</div>
                        )}
                      </td>
                      <td className="sv-num">
                        {qLine ? qLine.available : prod?.stockOnHand ?? '—'}
                      </td>
                      <td style={{ minWidth: 120 }}>
                        <Select
                          aria-label={`UOM ${index + 1}`}
                          required
                          value={line.uom}
                          onChange={(e) => updateLine(index, { uom: e.target.value })}
                        >
                          <option value="">Select UOM</option>
                          {uomOptions.map((u) => (
                            <option key={u.code} value={u.code}>
                              {u.label}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="sv-num" style={{ width: 96 }}>
                        <Input
                          aria-label={`Quantity ${index + 1}`}
                          required
                          type="number"
                          min="0.000001"
                          step="any"
                          style={{ width: 90, textAlign: 'right' }}
                          value={line.quantity || ''}
                          onChange={(e) => updateLine(index, { quantity: e.target.valueAsNumber })}
                        />
                      </td>
                      <td className="sv-num">{currency.format(rate)}</td>
                      <td className="sv-num" style={{ width: 92 }}>
                        <Input
                          aria-label={`Retailer Discount % ${index + 1}`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          style={{ width: 82, textAlign: 'right' }}
                          value={lineDiscPct}
                          onChange={(e) => {
                            const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                            updateLine(index, { discountPercent: val });
                          }}
                        />
                      </td>
                      <td className="sv-num" style={{ width: 92 }}>
                        <Input
                          aria-label={`Extra Discount % ${index + 1}`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          style={{ width: 82, textAlign: 'right' }}
                          value={extraDiscPct}
                          onChange={(e) => {
                            const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                            updateLine(index, { extraDiscountPercent: val });
                          }}
                        />
                      </td>
                      <td className="sv-num">{currency.format(taxable)}</td>
                      <td className="sv-num">{taxRate}%</td>
                      <td className="sv-num"><strong>{currency.format(lineTotal)}</strong></td>
                      <td className="sv-num">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={form.lines.length === 1}
                          aria-label={`Remove line ${index + 1}`}
                          onClick={() => removeLine(index)}
                        >
                          <Trash2 size={14} color="#DC2626" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </DocumentLineEditor>
            </FormSection>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16, marginBottom: 24 }}>
              <GSTSummary
                taxableAmount={currency.format(formTotals.taxableTotal)}
                cgst={!formTotals.isInterstate ? currency.format(formTotals.gstTotal / 2) : undefined}
                sgst={!formTotals.isInterstate ? currency.format(formTotals.gstTotal / 2) : undefined}
                igst={formTotals.isInterstate ? currency.format(formTotals.gstTotal) : undefined}
                note="Tax breakdown is estimated from product tax slabs; authoritative totals are validated on save."
              />
              <DocumentTotals
                rows={[
                  { label: 'Subtotal', value: currency.format(formTotals.subtotal) },
                  { label: 'Discount', value: currency.format(formTotals.discountTotal) },
                  { label: 'Taxable Amount', value: currency.format(formTotals.taxableTotal) },
                  { label: 'Total GST', value: currency.format(formTotals.gstTotal) },
                ]}
                grandTotalValue={currency.format(formTotals.grandTotal)}
              />
            </div>

            <StickyActionFooter
              left={
                <span style={{ fontSize: 13.5, color: '#475569' }}>
                  Grand Total: <strong style={{ color: '#0F172A', fontSize: 16 }}>{currency.format(formTotals.grandTotal)}</strong>
                </span>
              }
              right={
                <>
                  <Button onClick={() => navigate('LIST')}>Cancel</Button>
                  <Button type="submit" disabled={busy}>Save Draft</Button>
                  {!orderEntryOnly && (
                    <Button variant="primary" disabled={busy} onClick={(e) => save(e as unknown as FormEvent, true)}>
                      <CheckCircle2 size={15} />
                      <span>Convert to Invoice</span>
                    </Button>
                  )}
                </>
              }
            />
          </fieldset>
        </form>
      )}

      {route === 'DETAIL' && details && (
        <>
          <PageHeader
            group="Sales"
            title={`Order ${details.reference}`}
            description={`${details.retailerName} · ${details.orderDate}`}
            actions={
              <>
                <Button onClick={() => navigate('LIST')}>Back to List</Button>
                {details.invoiceId && onCreateReturn && ['INVOICED', 'DISPATCHED', 'CLOSED'].includes(details.status) && (
                  <Button onClick={() => onCreateReturn(details.invoiceId!)}>Create Sales Return</Button>
                )}
                {(details.status === 'INVOICED' || details.status === 'CANCELLED') && (
                  <span className="sv-badge sv-badge-neutral" title="Invoiced and cancelled orders are locked">
                    <Lock size={13} />
                    <span>Order Locked</span>
                  </span>
                )}
                {details.status === 'DRAFT' && (
                  <Button disabled={busy} onClick={() => edit(details)}>
                    <Pencil size={14} />
                    <span>Edit Draft</span>
                  </Button>
                )}
                {actions[details.status]
                  ?.filter(([next]) => !orderEntryOnly || next === 'CONFIRMED')
                  .map(([next, label]) => (
                    <Button
                      key={next}
                      variant={next === 'CANCELLED' ? 'danger' : 'primary'}
                      disabled={busy}
                      onClick={() => {
                        if (next === 'CANCELLED') {
                          setCancellationReason('');
                          setCancelling(true);
                          return;
                        }
                        if (next === 'INVOICED') {
                          setConfirmInvoiceOrder(details);
                          return;
                        }
                        void perform(async () => {
                          setDetails(await call<SalesOrderDetail>({ action: 'advance', id: details.id, status: next }));
                          setToast(`Order updated to ${next}.`);
                        });
                      }}
                    >
                      {label}
                    </Button>
                  ))}
              </>
            }
          />

          <ErrorState message={error} />

          <div className="sv-kpi-grid">
            <SummaryCard label="Order Status" value={<StatusBadge status={details.status} />} />
            <SummaryCard label="Customer" value={details.retailerName} hint={details.retailerCode} />
            <SummaryCard label="Quoted Total" value={currency.format(details.totalPaise / 100)} />
            <SummaryCard
              label="Linked Invoice"
              value={
                details.invoiceNumber ? (
                  onInvoices ? (
                    <button type="button" className="sv-doc-link" onClick={onInvoices}>
                      <FileText size={14} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                      {details.invoiceNumber}
                    </button>
                  ) : (
                    details.invoiceNumber
                  )
                ) : (
                  'Pending'
                )
              }
            />
          </div>

          <div className="sv-card">
            <h2 className="sv-section-title" style={{ marginBottom: 12 }}>Line Items</h2>
            <DataTable
              columns={[
                { key: 'productCode', header: 'Product Code', render: (l) => <strong>{l.productCode}</strong> },
                { key: 'uom', header: 'UOM', render: (l) => l.uom },
                { key: 'quantity', header: 'Quantity', align: 'right', render: (l) => l.quantity },
              ]}
              rows={details.lines}
              rowKey={(l, i) => `${l.productCode}-${i}`}
            />
          </div>

          {cancelling && ['DRAFT', 'CONFIRMED'].includes(details.status) && (
            <div className="sv-card">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void perform(async () => {
                    setDetails(
                      await call<SalesOrderDetail>({
                        action: 'advance',
                        id: details.id,
                        status: 'CANCELLED',
                        reason: cancellationReason,
                      }),
                    );
                    setCancelling(false);
                    setToast('Sales order cancelled.');
                  });
                }}
              >
                <h3 className="sv-section-title">Cancel Sales Order</h3>
                <FormField label="Cancellation Reason" required>
                  <Input
                    required
                    maxLength={500}
                    placeholder="Provide reason for cancellation…"
                    value={cancellationReason}
                    onChange={(event) => setCancellationReason(event.target.value)}
                  />
                </FormField>
                <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                  <Button type="submit" variant="danger" disabled={busy || !cancellationReason.trim()}>
                    Confirm Cancellation
                  </Button>
                  <Button onClick={() => setCancelling(false)}>Keep Order</Button>
                </div>
              </form>
            </div>
          )}

          <div className="sv-card">
            <h3 className="sv-section-title" style={{ marginBottom: 10 }}>Order History</h3>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, color: '#334155' }}>
              {details.history.map((event, index) => (
                <li key={index}>
                  <StatusBadge status={event.status} /> · {event.occurredAt} UTC
                  {event.actor && ` · ${event.actor}`}
                  {event.reason && ` · ${event.reason}`}
                </li>
              ))}
            </ul>
          </div>

          <ConfirmationDialog
            open={Boolean(confirmInvoiceOrder)}
            title="Convert to Invoice"
            message={`Convert order ${confirmInvoiceOrder?.reference} to a credit sales invoice? This will deduct inventory and update customer ledger.`}
            confirmLabel="Convert to Invoice"
            busy={busy}
            onCancel={() => setConfirmInvoiceOrder(null)}
            onConfirm={() => {
              if (!confirmInvoiceOrder) return;
              void perform(async () => {
                const updated = await call<SalesOrderDetail>({
                  action: 'advance',
                  id: confirmInvoiceOrder.id,
                  status: 'INVOICED',
                });
                setDetails(updated);
                setConfirmInvoiceOrder(null);
                setToast(`Credit invoice ${updated.invoiceNumber ?? ''} posted.`);
              });
            }}
          />
        </>
      )}
    </section>
  );
}

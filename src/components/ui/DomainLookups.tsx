import { ReactNode, useMemo } from 'react';
import { SearchableOption, SearchableSelect } from './Controls';

export interface CustomerLookupRecord {
  id: string;
  customerCode: string;
  name: string;
  phone?: string | null;
  gstNumber?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  creditLimit?: number | null;
  defaultDiscountPercent?: number;
  outstanding?: number;
}

export function CustomerLookup({
  customers,
  value,
  onSelect,
  disabled,
  placeholder = 'Search customer by name, code or phone…',
}: {
  customers: CustomerLookupRecord[];
  value: string;
  onSelect: (code: string, customer?: CustomerLookupRecord) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const options: SearchableOption<CustomerLookupRecord>[] = useMemo(
    () =>
      customers.map((c) => ({
        value: c.customerCode,
        label: c.name,
        sublabel: `${c.customerCode}${c.phone ? ` · ${c.phone}` : ''}`,
        meta: c.gstNumber ? `GST ${c.gstNumber}` : undefined,
        data: c,
      })),
    [customers],
  );
  return (
    <SearchableSelect
      options={options}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      ariaLabel="Searchable Customer Lookup"
      onChange={(next, opt) => onSelect(next, opt?.data)}
    />
  );
}

export interface SupplierLookupRecord {
  id: string;
  supplierCode?: string;
  name: string;
  phone?: string | null;
  gstNumber?: string | null;
  outstanding?: number;
}

export function SupplierLookup({
  suppliers,
  value,
  onSelect,
  disabled,
  placeholder = 'Search supplier by name or code…',
}: {
  suppliers: SupplierLookupRecord[];
  value: string;
  onSelect: (id: string, supplier?: SupplierLookupRecord) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const options: SearchableOption<SupplierLookupRecord>[] = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        label: s.name,
        sublabel: `${s.supplierCode ?? ''}${s.phone ? ` · ${s.phone}` : ''}`.replace(/^ · /, ''),
        meta: s.gstNumber ? `GST ${s.gstNumber}` : undefined,
        data: s,
      })),
    [suppliers],
  );
  return (
    <SearchableSelect
      options={options}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      ariaLabel="Searchable Supplier Lookup"
      onChange={(next, opt) => onSelect(next, opt?.data)}
    />
  );
}

export interface ProductLookupRecord {
  id: string;
  productCode: string;
  name: string;
  sku?: string | null;
  hsnCode?: string | null;
  barcodes?: { barcode: string }[];
  baseUnit?: { id: string; name: string; shortName: string };
  units?: { unitId: string; unitName: string; shortName: string; isBaseUnit?: boolean }[];
  prices?: { priceType: string; price: number }[];
  taxRate?: { name: string; rate: number } | number | null;
  stockOnHand?: number;
}

export function ProductLookup({
  products,
  value,
  onSelect,
  disabled,
  placeholder = 'Search product by name, code, SKU or barcode…',
}: {
  products: ProductLookupRecord[];
  value: string;
  onSelect: (productCode: string, product?: ProductLookupRecord) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const options: SearchableOption<ProductLookupRecord>[] = useMemo(
    () =>
      products.map((p) => {
        const barcodes = (p.barcodes ?? []).map((b) => b.barcode).join(' ');
        const selling = p.prices?.find((pr) => pr.priceType === 'SELLING')?.price;
        return {
          value: p.productCode,
          label: p.name,
          sublabel: `${p.productCode}${p.sku ? ` · SKU ${p.sku}` : ''}${barcodes ? ` · ${barcodes}` : ''}`,
          meta: selling !== undefined ? `₹${selling.toFixed(2)}` : p.baseUnit?.shortName,
          data: p,
        };
      }),
    [products],
  );
  return (
    <SearchableSelect
      options={options}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      ariaLabel="Searchable Product Lookup"
      onChange={(next, opt) => onSelect(next, opt?.data)}
    />
  );
}

export function DocumentLineEditor({
  headers,
  children,
  footer,
}: {
  headers: { label: string; align?: 'left' | 'right' }[];
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="sv-table-wrap">
      <table className="sv-table">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h.label} className={h.align === 'right' ? 'sv-num' : undefined}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {footer && <div style={{ padding: '12px 14px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC' }}>{footer}</div>}
    </div>
  );
}

export function DocumentTotals({
  rows,
  grandTotalLabel = 'Grand Total',
  grandTotalValue,
}: {
  rows: { label: string; value: string }[];
  grandTotalLabel?: string;
  grandTotalValue: string;
}) {
  return (
    <div className="sv-card" style={{ padding: 18 }}>
      <h3 className="sv-section-title" style={{ marginBottom: 12 }}>Order Summary</h3>
      <div style={{ display: 'grid', gap: 8 }}>
        {rows.map((row) => (
          <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, color: '#475569' }}>
            <span>{row.label}</span>
            <strong style={{ color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>{row.value}</strong>
          </div>
        ))}
        <div
          style={{
            marginTop: 6,
            paddingTop: 10,
            borderTop: '1px solid #E2E8F0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 17,
            fontWeight: 700,
          }}
        >
          <span>{grandTotalLabel}</span>
          <span style={{ color: '#2563EB', fontVariantNumeric: 'tabular-nums' }}>{grandTotalValue}</span>
        </div>
      </div>
    </div>
  );
}

export function GSTSummary({
  taxableAmount,
  cgst,
  sgst,
  igst,
  utgst,
  note,
}: {
  taxableAmount: string;
  cgst?: string;
  sgst?: string;
  igst?: string;
  utgst?: string;
  note?: string;
}) {
  return (
    <div className="sv-card" style={{ padding: 18 }}>
      <h3 className="sv-section-title" style={{ marginBottom: 10 }}>GST Summary</h3>
      <div style={{ display: 'grid', gap: 7, fontSize: 13.5 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#64748B' }}>Taxable Amount</span>
          <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{taxableAmount}</strong>
        </div>
        {cgst && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748B' }}>CGST</span>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{cgst}</strong>
          </div>
        )}
        {sgst && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748B' }}>SGST</span>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{sgst}</strong>
          </div>
        )}
        {utgst && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748B' }}>UTGST</span>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{utgst}</strong>
          </div>
        )}
        {igst && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748B' }}>IGST</span>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{igst}</strong>
          </div>
        )}
      </div>
      {note && <p style={{ margin: '10px 0 0', fontSize: 12, color: '#64748B' }}>{note}</p>}
    </div>
  );
}

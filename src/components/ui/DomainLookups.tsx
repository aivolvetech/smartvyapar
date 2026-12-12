import type { LineWeight } from '../../../shared/models/weight';
import { ReactNode, useMemo } from 'react';
import { SearchableOption, SearchableSelect } from './Controls';
import { INDIAN_STATES } from '../../../shared/models/indian-states';
import type { HsnSummaryRow } from '../../../shared/models/freight';
import { formatINR } from '../../utils/formatters';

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

export interface ProductLookupRecord extends LineWeight {
  sellingPrice?: number | null;
  unitShortName?: string | null;
  hsnSacCode?: string | null;
  id: string;
  productCode: string;
  name: string;
  sku?: string | null;
  hsnCode?: string | null;
  barcodes?: { barcode: string }[];
  baseUnit?: { id: string; name: string; shortName: string };
  units?: { unitId: string; unitName: string; shortName: string; isBaseUnit?: boolean; conversionFactor?: number; decimalAllowed?: boolean; decimalPlaces?: number }[];
  prices?: { priceType: string; price: number }[];
  taxRate?: { name: string; rate: number } | number | null;
  stockOnHand?: number;
  locationStock?: number | null;
  primaryBarcode?: string | null;
  purchasePrice?: number | null;
}

export function ProductLookup({
  products,
  value,
  onSelect,
  disabled,
  placeholder = 'Search product by name, code, SKU or barcode…',
  fallbackLabel,
  valueBy = 'code',
  purpose,
  searchProducts,
}: {
  products: ProductLookupRecord[];
  value: string;
  onSelect: (productCode: string, product?: ProductLookupRecord) => void;
  disabled?: boolean;
  placeholder?: string;
  fallbackLabel?: string;
  valueBy?: 'code' | 'id';
  purpose?: 'purchase' | 'sale';
  searchProducts?: (query:string)=>Promise<ProductLookupRecord[]>;
}) {
  const mapOptions = useMemo(()=> (records:ProductLookupRecord[]):SearchableOption<ProductLookupRecord>[] => records.map((p) => {
        const barcodes = [...new Set([p.primaryBarcode, ...(p.barcodes ?? []).map(b => b.barcode)].filter(Boolean))].join(' ');
        const selling = purpose === 'purchase' ? p.purchasePrice ?? undefined : p.sellingPrice ?? p.prices?.find((pr) => pr.priceType === 'SELLING')?.price;
        const qty = p.locationStock;
        return {
          value: valueBy === 'id' ? p.id : p.productCode,
          label: p.name,
          sublabel: `${p.productCode}${p.sku ? ` · SKU ${p.sku}` : ''}${barcodes ? ` · ${barcodes}` : ''}`,
          meta: selling !== undefined ? `₹${selling.toFixed(2)}` : p.baseUnit?.shortName ?? p.unitShortName ?? undefined,
          stockLabel: purpose ? (qty == null ? 'Stock: —' : `Stock: ${qty.toLocaleString('en-IN')} ${p.baseUnit?.shortName ?? p.unitShortName ?? ''}`) : undefined,
          stockTone: qty == null ? 'unknown' : qty > 0 ? 'positive' : 'zero',
          data: p,
        };
      }),[valueBy,purpose]);
  const options=useMemo(()=>mapOptions(products),[mapOptions,products]);
  const searchOptions=useMemo(()=>searchProducts?async(query:string)=>mapOptions(await searchProducts(query)):undefined,[searchProducts,mapOptions]);
  return (
    <SearchableSelect
      options={options}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      fallbackLabel={fallbackLabel}
      searchOptions={searchOptions}
      ariaLabel="Searchable Product Lookup"
      onChange={(next, opt) => onSelect(next, opt?.data)}
    />
  );
}

export function PlaceOfSupplyLookup({
  value,
  onChange,
  disabled,
  placeholder = 'Search state or GST code (e.g. 27, Maharashtra)…',
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const options: SearchableOption[] = useMemo(
    () =>
      INDIAN_STATES.map((s) => ({
        value: s.label,
        label: s.name,
        sublabel: `GST State Code: ${s.code}`,
        meta: s.code,
      })),
    [],
  );
  return (
    <SearchableSelect
      options={options}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      ariaLabel="Place of Supply Lookup"
      onChange={(next) => onChange(next)}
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

export function HsnGstSummaryCard({
  rows,
  title = 'HSN / SAC-wise GST Summary',
  note,
}: {
  rows: HsnSummaryRow[];
  title?: string;
  note?: string;
}) {
  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        taxable: acc.taxable + r.taxableValue,
        cgst: acc.cgst + r.cgst,
        sgst: acc.sgst + r.sgst,
        igst: acc.igst + r.igst,
        cess: acc.cess + r.cess,
        totalTax: acc.totalTax + r.totalTax,
      }),
      { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, totalTax: 0 },
    );
  }, [rows]);

  return (
    <div className="sv-card" style={{ padding: 18 }}>
      <h3 className="sv-section-title" style={{ marginBottom: 10 }}>{title}</h3>
      {rows.length === 0 ? (
        <p className="sv-field-hint" style={{ margin: 0 }}>Add items to view HSN / SAC tax breakdown.</p>
      ) : (
        <div className="sv-table-wrap">
          <table className="sv-table" style={{ fontSize: 12.5 }}>
            <thead>
              <tr>
                <th>HSN / SAC</th>
                <th className="sv-num">GST %</th>
                <th className="sv-num">Taxable</th>
                <th className="sv-num">CGST</th>
                <th className="sv-num">SGST / UTGST</th>
                <th className="sv-num">IGST</th>
                <th className="sv-num">Cess</th>
                <th className="sv-num">Total Tax</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.hsnSac}-${r.gstRate}-${r.treatmentLabel}`}>
                  <td>
                    <strong>{r.hsnSac}</strong>
                    {r.treatmentLabel !== 'Goods / Services' && (
                      <div style={{ fontSize: 11, color: '#64748B' }}>{r.treatmentLabel}</div>
                    )}
                  </td>
                  <td className="sv-num">{r.gstRate}%</td>
                  <td className="sv-num">{formatINR(r.taxableValue)}</td>
                  <td className="sv-num">{formatINR(r.cgst)}</td>
                  <td className="sv-num">{formatINR(r.sgst)}</td>
                  <td className="sv-num">{formatINR(r.igst)}</td>
                  <td className="sv-num">{formatINR(r.cess)}</td>
                  <td className="sv-num"><strong>{formatINR(r.totalTax)}</strong></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: '#F8FAFC', fontWeight: 700 }}>
                <td colSpan={2}>Total</td>
                <td className="sv-num">{formatINR(totals.taxable)}</td>
                <td className="sv-num">{formatINR(totals.cgst)}</td>
                <td className="sv-num">{formatINR(totals.sgst)}</td>
                <td className="sv-num">{formatINR(totals.igst)}</td>
                <td className="sv-num">{formatINR(totals.cess)}</td>
                <td className="sv-num">{formatINR(totals.totalTax)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {note && <p className="sv-field-hint" style={{ margin: '10px 0 0' }}>{note}</p>}
    </div>
  );
}

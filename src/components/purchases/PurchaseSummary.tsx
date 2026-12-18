import { formatTotalWeight, type LineWeight } from '../../../shared/models/weight';
import { FinancialSummary } from '../ui';

export default function PurchaseSummary({ totals, weights=[] }: { totals: any; weights?:LineWeight[] }) {
  return (
    <FinancialSummary
      title="Purchase Summary"
      footer={<div style={{background:'#edf5ff',borderRadius:8,padding:12,color:'#144c91'}}>
        <div className="sv-summary-line"><strong>Total Weight</strong><strong>{formatTotalWeight(weights)||'—'}</strong></div>
        {weights.some(l=>!l.weight) && <small>Missing weights excluded</small>}
      </div>}
      rows={[
        { label: 'Subtotal', value: totals?.subtotal || 0 },
        { label: 'Line Discount', value: totals?.lineDiscountTotal || 0, muted: true },
        { label: 'Invoice Discount', value: totals?.invoiceDiscountTotal || 0, muted: true },
        { label: 'Taxable Amount', value: totals?.taxableAmount || 0 },
        { label: 'CGST', value: totals?.cgstTotal || 0 },
        { label: 'SGST', value: totals?.sgstTotal || 0 },
        { label: 'IGST', value: totals?.igstTotal || 0 },
        { label: 'Cess', value: totals?.cessTotal || 0 },
        { label: 'Round Off', value: totals?.roundOff || 0, muted: true },
        { label: 'Grand Total', value: totals?.grandTotal || 0, highlight: true },
      ]}
    />
  );
}

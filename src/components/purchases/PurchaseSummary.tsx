import { FinancialSummary } from '../ui';

export default function PurchaseSummary({ totals }: { totals: any }) {
  return (
    <FinancialSummary
      title="Purchase Summary"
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

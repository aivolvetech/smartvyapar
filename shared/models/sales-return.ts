export const REFUND_MODES = ['ADJUST_OUTSTANDING', 'CASH', 'UPI', 'BANK_TRANSFER'] as const;
export type SalesReturnRefundMode = typeof REFUND_MODES[number];
export type SalesReturnStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';
export type ReturnCondition = 'RESALEABLE' | 'DAMAGED';

export interface SalesReturnFilter {
  search?: string;
  status?: SalesReturnStatus | 'ALL';
  dateFrom?: string;
  dateTo?: string;
}

export interface SalesReturnInput {
  salesInvoiceId: string;
  stockLocationId?: string | null;
  returnDate: string;
  reason: string;
  notes: string;
  refundMode: SalesReturnRefundMode;
  refundReference?: string | null;
  bankAccountId?: string | null;
  version?: number;
  lines: { salesInvoiceLineId: string; returnedQty: number; itemCondition: ReturnCondition }[];
}

export interface ReturnInvoiceOption {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
}

export interface ReturnAmounts {
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  lineTotal: number;
  roundOff: number;
}

export interface ReturnableLine {
  id: string;
  productId: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  hsnSnapshot: string | null;
  unitSnapshot: string | null;
  invoicedQty: number;
  alreadyReturnedQty: number;
  returnableQty: number;
  unitPrice: number;
  taxRate: number;
  original: ReturnAmounts;
  credited: ReturnAmounts;
}

export interface ReturnableInvoice extends ReturnInvoiceOption {
  outstandingAmount: number;
  accounts: { id: string; name: string; kind: 'CASH' | 'BANK' }[];
  lines: ReturnableLine[];
}

export interface SalesReturnSummary {
  id: string;
  stockLocationId?: string | null;
  stockLocationName?: string | null;
  returnNumber: string | null;
  salesInvoiceId: string;
  invoiceNumber: string;
  customerName: string;
  returnDate: string;
  status: SalesReturnStatus;
  grandTotal: number;
}

export type SalesReturnLine = ReturnAmounts & SalesReturnInput['lines'][number] &
  Pick<ReturnableLine, 'productId' | 'productNameSnapshot' | 'skuSnapshot' | 'hsnSnapshot' |
    'unitSnapshot' | 'invoicedQty' | 'unitPrice' | 'taxRate'> & { id: string };

export interface SalesReturn extends SalesReturnSummary {
  version: number;
  reason: string;
  notes: string;
  refundMode: SalesReturnRefundMode;
  refundReference: string | null;
  bankAccountId: string | null;
  cancellationReason: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  postedAt?: string | null;
  cancelledAt?: string | null;
  subtotal: number;
  discountTotal: number;
  taxableAmount: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  cessTotal: number;
  roundOff: number;
  lines: SalesReturnLine[];
}

export const toPaise = (value: number) => Math.round(value * 100);

export function calculateReturnLine(line: ReturnableLine, quantity: number): ReturnAmounts {
  const ratio = Math.min(1, (line.alreadyReturnedQty + quantity) / line.invoicedQty);
  const allocate = (field: keyof ReturnAmounts) => {
    const original = toPaise(line.original[field]);
    const credited = toPaise(line.credited[field]);
    const share = Math.sign(original) * Math.round(Math.abs(original) * ratio) - credited;
    return original < 0 ? Math.min(0, share) : Math.max(0, share);
  };
  const taxable = allocate('taxableAmount');
  const discount = allocate('discountAmount');
  const cgst = allocate('cgstAmount');
  const sgst = allocate('sgstAmount');
  const igst = allocate('igstAmount');
  const cess = allocate('cessAmount');
  const lineTotal = taxable + cgst + sgst + igst + cess;
  const originalGrand = toPaise(line.original.lineTotal) + toPaise(line.original.roundOff);
  const creditedGrand = toPaise(line.credited.lineTotal) + toPaise(line.credited.roundOff);
  const grand = Math.max(0, Math.round(originalGrand * ratio) - creditedGrand);
  return {
    subtotal: (taxable + discount) / 100,
    discountAmount: discount / 100,
    taxableAmount: taxable / 100,
    cgstAmount: cgst / 100,
    sgstAmount: sgst / 100,
    igstAmount: igst / 100,
    cessAmount: cess / 100,
    lineTotal: lineTotal / 100,
    roundOff: (grand - lineTotal) / 100,
  };
}

export function sumReturnLines(lines: ReturnAmounts[]) {
  const sum = (field: keyof ReturnAmounts) => lines.reduce((total, line) => total + toPaise(line[field]), 0);
  return {
    subtotal: sum('subtotal') / 100,
    discountTotal: sum('discountAmount') / 100,
    taxableAmount: sum('taxableAmount') / 100,
    cgstTotal: sum('cgstAmount') / 100,
    sgstTotal: sum('sgstAmount') / 100,
    igstTotal: sum('igstAmount') / 100,
    cessTotal: sum('cessAmount') / 100,
    roundOff: sum('roundOff') / 100,
    grandTotal: (sum('lineTotal') + sum('roundOff')) / 100,
  };
}

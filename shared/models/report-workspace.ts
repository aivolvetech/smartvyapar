export const REPORT_IDS = [
  'sales', 'purchase', 'stock', 'stock-transfer', 'stock-adjustment', 'gst', 'return',
  'outstanding', 'collection', 'notes',
] as const;
export type ReportId = typeof REPORT_IDS[number];
export type ReportCell = string | number | null;
export type ReportReferenceKind = 'sale' | 'purchase' | 'return' | 'adjustment' | 'movement' | 'receipt' | 'note';
export interface ReportReference { kind: ReportReferenceKind; id: string }
export interface ReportColumn {
  key: string;
  label: string;
  format?: 'money' | 'quantity' | 'status';
  total?: boolean;
  document?: boolean;
}
export interface ReportView { key: string; label: string; pending?: string; dates?: boolean }
export interface ReportRequest {
  report: ReportId;
  view: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  party?: string;
  salesperson?: string;
  paymentMode?: string;
  productId?: string;
  combinedProductHistory?: boolean;
  brand?: string;
  category?: string;
  movement?: 'ALL' | 'WITH' | 'WITHOUT';
  sort?: string;
  direction?: 'ASC' | 'DESC';
  page?: number;
}
export interface ReportRow {
  values: Record<string, ReportCell>;
  reference?: ReportReference;
}
export interface ReportMetric {
  label: string;
  value: number | null;
  format: 'money' | 'quantity';
}
export interface ReportPage {
  lastPostedAt?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals: Record<string, number | null>;
  metrics: ReportMetric[];
  totalRows: number;
  pageSize: number;
  note?: string;
  pending?: string;
}
export interface ReportDocument {
  title: string;
  fields: { label: string; value: ReportCell; format?: ReportColumn['format'] }[];
  lines?: { columns: ReportColumn[]; rows: ReportRow[] };
}
export interface ProductBookRate {
  id: string;
  book: string;
  unit: string;
  sellingPrice: number;
  purchasePrice: number;
  wholesalePrice: number | null;
  mrp: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: string;
}

const view = (key: string, label: string, dates = true): ReportView => ({ key, label, dates });
const pending = (key: string, label: string, reason: string): ReportView => ({ key, label, pending: reason });
export const REPORT_VIEWS: Record<ReportId, ReportView[]> = {
  sales: [
    view('invoice', 'Invoice Wise'), view('product', 'Item-wise Summary'), view('item-lines', 'Item-wise Transactions'), view('customer', 'Customer Wise'),
    view('salesperson', 'Salesperson Wise'), view('supplier', 'Supplier Wise'), view('brand', 'Brand Wise'),
  ],
  purchase: [view('invoice', 'Invoice Wise'), view('supplier', 'Supplier Wise'), view('product', 'Item-wise Summary'), view('item-lines', 'Item-wise Transactions')],
  stock: [
    view('summary', 'Stock Summary'), view('product', 'Product Wise'),
    view('location', 'Location Wise'),
    view('movement-summary', 'Item-wise Stock Movement'), view('movement', 'Movement Details'),
  ],
  'stock-transfer': [
    view('register', 'Transfer Register'), view('transit', 'In Transit / Pending Receipt'), view('discrepancy', 'Discrepancies'), view('reversal', 'Reversals'),
  ],
  'stock-adjustment': [view('register', 'Adjustment Register')],
  gst: [
    view('sales', 'Sales GST'), view('purchase', 'Purchase GST'), view('hsn', 'HSN Summary'), view('notes', 'Credit / Debit Notes'),
  ],
  return: [
    view('sales', 'Sales Returns'),
    pending('purchase', 'Purchase Returns', 'Purchase return documents are pending.'),
    view('product', 'Product Wise'), view('reason', 'Reason Wise'),
  ],
  outstanding: [
    view('customer', 'Customer Outstanding', false), view('supplier', 'Supplier Outstanding', false),
    view('invoice', 'Invoice Wise'), view('aging', 'Aging Summary', false),
  ],
  collection: [
    view('payment', 'Payment Wise'), view('customer', 'Customer Wise'), view('salesperson', 'Salesperson Wise'),
    view('mode', 'Payment Mode Wise'), view('bank', 'Bank Account Wise'),
  ],
  notes: [
    view('credit', 'Credit Notes'), view('debit', 'Debit Notes'), view('customer', 'Customer Wise'),
    pending('supplier', 'Supplier Wise', 'Supplier credit and debit notes are not recorded by the current notes module.'),
  ],
};

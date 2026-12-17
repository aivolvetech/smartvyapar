import type { LineWeight } from './weight';
export type SalesOrderStatus = 'DRAFT' | 'CONFIRMED' | 'INVOICED' | 'DISPATCHED' | 'CLOSED' | 'CANCELLED';

/** Backend-resolved scope. This type is never accepted in an IPC request. */
export interface SalesOrderScope {
  /** Trusted branch and location selection; omitted for historical internal callers. */
  branchScope?: {
    readonly branchIds: readonly string[];
    readonly writeBranchId: string | null;
    readonly locationIds?: readonly string[];
    readonly writeLocationId?: string | null;
  };
  canViewReturns?: boolean;
  ownerUserIds?: string[];
  customerIds?: string[];
}

export interface SalesOrderLineInput {
  productCode: string;
  uom: string;
  quantity: number;
  uploadedRate?: number;
  discountPercent?: number;
  extraDiscountPercent?: number;
  extraDiscountAmount?: number;
}

export interface SalesOrderInput {
  retailerCode: string;
  stockLocationId?: string | null;
  reference: string;
  orderDate: string;
  deliveryDate?: string;
  salesperson?: string;
  paymentTerms?: string;
  placeOfSupply?: string | null;
  freightAmount?: number;
  notes?: string;
  retailerDiscountPercent?: number;
  lines: SalesOrderLineInput[];
}

export interface SalesOrderLine extends SalesOrderLineInput, LineWeight {
  productId: string;
  unitId: string;
  productName: string;
  pricePaise: number;
  amount: number;
  available: number;
}

export interface SalesOrderSummary {
  pendingLines?: number;
  id: string;
  branchId?: string;
  branchName?: string | null;
  stockLocationId?: string | null;
  stockLocationName?: string | null;
  reference: string;
  retailerCode: string;
  retailerName: string;
  orderDate: string;
  status: SalesOrderStatus;
  invoiceId: string | null;
  invoiceNumber: string | null;
  totalPaise: number;
}

export interface SalesOrderDetailLine extends SalesOrderLineInput, LineWeight {
  productName?: string;
  hsnSacCode?: string | null;
  pricePaise?: number;
  gstRate?: number;
}

export interface SalesOrderDetail extends SalesOrderSummary {
  creditNotes?: {number:string;invoiceNumber:string;date:string;status:string}[];
  billedDiscountPaise?: number[];
  linkedInvoices?: {
    id:string; invoiceNumber:string; status:string; invoiceDate:string; grandTotal:number; freightAmount?:number|null;
    quantities:string|null;
  }[];
  fulfillment?: import('./order-fulfillment').FulfillmentSummary;
  deliveryDate?: string;
  salesperson?: string;
  paymentTerms?: string;
  placeOfSupply?: string | null;
  freightAmount?: number;
  freightTaxTreatment?: import('./freight').FreightTaxTreatment | null;
  freightTaxAmount?: number;
  roundOff?: number;
  notes?: string;
  retailerDiscountPercent?: number;
  customerPhone?: string | null;
  customerGstNumber?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  priceBookName?: string | null;
  branchName?: string | null;
  createdAt?: string | null;
  invoiceSubtotal?: number | null;
  invoiceDiscountTotal?: number | null;
  invoiceTaxableAmount?: number | null;
  invoiceCgstTotal?: number | null;
  invoiceSgstTotal?: number | null;
  invoiceIgstTotal?: number | null;
  invoiceCessTotal?: number | null;
  invoiceRoundOff?: number | null;
  invoiceGrandTotal?: number | null;
  lines: SalesOrderDetailLine[];
  history: { status: SalesOrderStatus; occurredAt: string; actor: string | null; reason: string | null }[];
}

export type SalesOrderRequest =
  | { action: 'list'; search: string; status: string; page: number; filters?:import('./monthly-transactions').SalesListFilters }
  | { action: 'monthly'; year:number }
  | { action: 'get'; id: string }
  | { action: 'preview'; fillAvailable?:boolean; input: SalesOrderInput; id?: string }
  | { action: 'quickCsv'; csv:string; input:SalesOrderInput; id?:string }
  | { action: 'save'; input: SalesOrderInput; id?: string }
  | { action: 'advance'; id: string; status: SalesOrderStatus; reason?: string; closeBalance?:{active:number;history:number}; selection?: InvoiceSelection };

export interface InvoiceSelection { expectedCount:number; expectedHistoryCount?:number; quantities:number[] }

/** Read-only quick entry resolution. No order is persisted by this request. */
export interface QuickSalesCsvRow {
 rowNumber:number;productCode:string;quantity:string;error?:string;
 line?:SalesOrderLineInput;
 product?:{id:string;productCode:string;name:string;unitShortName:string;hsnSacCode:string|null;sellingPrice:number|null;weight:number|null;weightUnit:import('./weight').WeightUnit|null};
}
export interface QuickSalesCsvResult {rows:QuickSalesCsvRow[]}

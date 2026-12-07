export type SalesOrderStatus = 'DRAFT' | 'CONFIRMED' | 'INVOICED' | 'DISPATCHED' | 'CLOSED' | 'CANCELLED';

export interface SalesOrderLineInput {
  productCode: string;
  uom: string;
  quantity: number;
  uploadedRate?: number;
  discountPercent?: number;
  extraDiscountPercent?: number;
}

export interface SalesOrderInput {
  retailerCode: string;
  reference: string;
  orderDate: string;
  deliveryDate?: string;
  salesperson?: string;
  paymentTerms?: string;
  notes?: string;
  retailerDiscountPercent?: number;
  lines: SalesOrderLineInput[];
}

export interface SalesOrderLine extends SalesOrderLineInput {
  productId: string;
  unitId: string;
  productName: string;
  pricePaise: number;
  amount: number;
  available: number;
}

export interface SalesOrderSummary {
  id: string;
  reference: string;
  retailerCode: string;
  retailerName: string;
  orderDate: string;
  status: SalesOrderStatus;
  invoiceId: string | null;
  invoiceNumber: string | null;
  totalPaise: number;
}

export interface SalesOrderDetail extends SalesOrderSummary {
  deliveryDate?: string;
  salesperson?: string;
  paymentTerms?: string;
  notes?: string;
  retailerDiscountPercent?: number;
  lines: SalesOrderLineInput[];
  history: { status: SalesOrderStatus; occurredAt: string; actor: string | null; reason: string | null }[];
}

export type SalesOrderRequest =
  | { action: 'list'; search: string; status: string; page: number }
  | { action: 'get'; id: string }
  | { action: 'preview'; input: SalesOrderInput; id?: string }
  | { action: 'save'; input: SalesOrderInput; id?: string }
  | { action: 'advance'; id: string; status: SalesOrderStatus; reason?: string };

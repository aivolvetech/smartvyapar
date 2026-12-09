export const PURCHASE_CSV_REQUIRED = [
  'SupplierCode', 'SupplierInvoiceNumber', 'InvoiceDate', 'ProductCode', 'UOM', 'Quantity', 'PurchaseRate',
] as const;

export const PURCHASE_CSV_COLUMNS = [
  ...PURCHASE_CSV_REQUIRED, 'WarehouseCode', 'BatchNumber', 'FreeQuantity', 'DiscountPercent', 'GSTPercent', 'Remarks',
] as const;

export const SALES_CSV_REQUIRED = [
  'ExternalOrderReference', 'RetailerCode', 'OrderDate', 'ProductCode', 'UOM', 'Quantity',
] as const;

export const SALES_CSV_COLUMNS = [
  ...SALES_CSV_REQUIRED, 'WarehouseCode', 'SalespersonCode', 'SellingRate',
  'DiscountPercent', 'ExtraDiscountPercent', 'ExtraDiscountAmount', 'PlaceOfSupply',
  'PreferredDeliveryDate', 'PaymentTerms', 'Remarks',
] as const;

export interface TransactionCsvRequest {
  csv: string;
  mapping?: Record<string, string>;
  importDrafts?: boolean;
  postPurchases?: boolean;
  skipBlocked?: boolean;
}

export interface TransactionCsvRow {
  rowNumber: number;
  reference: string;
  party: string;
  product: string;
  quantity: string;
  amount?: number;
  error?: string;
}

export interface TransactionCsvGroup {
  reference: string;
  party: string;
  rows: TransactionCsvRow[];
  duplicate: boolean;
  error?: string;
  draftId?: string;
  postedId?: string;
  total?: number;
}

export interface TransactionCsvResult {
  headers: string[];
  groups: TransactionCsvGroup[];
}

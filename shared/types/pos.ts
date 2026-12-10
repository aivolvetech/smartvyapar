// =============================================================================
// Smart Vyapar - Phase 6.4 Shared POS/Billing Types
// =============================================================================

export type POSPriceSource =
  | 'CUSTOMER_PRICE_BOOK'
  | 'SHOP_PRICE_BOOK'
  | 'STANDARD_PRICE_BOOK'
  | 'PRODUCT_FALLBACK';

export type POSWarning =
  | 'CUSTOMER_PRICE_BOOK_INACTIVE'
  | 'CUSTOMER_PRICE_NOT_FOUND'
  | 'FALLBACK_PRICE_USED'
  | 'ZERO_SELLING_PRICE';

export interface POSResolvedPrice {
  productId: string;
  priceBookId: string | null;
  priceBookCode: string | null;
  priceSource: POSPriceSource;
  sellingPrice: number;
  mrp: number;
  minimumSellingPrice: number | null;
  minimumSellingPriceConfigured: boolean;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  resolvedAt: string;
  warnings: POSWarning[];
  priceType?: 'EXPLICIT' | 'DERIVED';
}

export interface POSProductUOMResult {
  productUomId: string;
  uomId: string;
  code: string;
  name: string;
  conversionFactor: number;
  decimalAllowed: boolean;
  decimalPlaces: number;
  resolvedSellingPrice: number;
  mrp: number;
  priceSource: string;
  isDefault: boolean;
}

export interface POSProductResult {
  productId: string;
  productCode: string;
  productName: string;
  productType: 'GOODS' | 'SERVICE';
  barcode: string | null;
  unitId: string | null;
  unitName: string | null;
  allowsDecimalQuantity: boolean;
  decimalPlaces: number;
  taxRateId: string | null;
  taxCategory: 'EXEMPT' | 'GST' | 'ZERO_RATED' | 'NON_GST';
  taxRate: number;
  hsnSacCode: string | null;
  sellingPrice: number;
  mrp: number;
  minimumSellingPrice: number | null;
  minimumSellingPriceConfigured: boolean;
  priceSource: POSPriceSource;
  currentStock: number;
  stockAsOf: string | null;
  trackInventory: boolean;
  allowNegativeStock: boolean;
  warnings: POSWarning[];
  allowedUoms: POSProductUOMResult[];
  defaultSalesUomId: string | null;
  defaultPurchaseUomId: string | null;
}

export interface POSProductSearchInput {
  shopId: string;
  query: string;
  customerId?: string;
  draftDate?: string;
  page?: number;
  pageSize?: number;
}

export interface POSProductSearchResult {
  items: POSProductResult[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface POSCartLineInput {
  productId: string;
  quantity: number;
  provisionalUnitPrice: number;
  provisionalDiscountType: 'NONE' | 'PERCENT' | 'AMOUNT';
  provisionalDiscountValue: number;
  productUomId?: string;
  unitId?: string;
}

export interface POSCartLine {
  id: string;
  productId: string;
  productCodeSnapshot: string;
  productNameSnapshot: string;
  barcodeSnapshot: string | null;
  unitId: string | null;
  unitNameSnapshot: string | null;
  taxRateId: string | null;
  taxCategorySnapshot: 'EXEMPT' | 'GST' | 'ZERO_RATED' | 'NON_GST';
  taxRateSnapshot: number;
  hsnSacCodeSnapshot: string | null;
  productTypeSnapshot: 'GOODS' | 'SERVICE';
  quantity: number;
  unitPrice: number; // resolved or provisional
  mrp: number;
  minimumSellingPrice: number | null;
  minimumSellingPriceConfigured: boolean;
  discountType: 'NONE' | 'PERCENT' | 'AMOUNT';
  discountValue: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount?: number;
  cessAmount?: number;
  lineTotal: number;
  priceSource: POSPriceSource;
  advisoryStock: number;
  warnings: POSWarning[];
  productUomId: string | null;
  conversionFactor: number;
  baseQuantity: number;
}

export interface POSCart {
  lines: POSCartLine[];
  subtotal: number;
  lineDiscountTotal: number;
  invoiceDiscountType: 'NONE' | 'PERCENT' | 'AMOUNT';
  invoiceDiscountValue: number;
  invoiceDiscountTotal: number;
  taxableAmount: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  cessTotal: number;
  freightAmount?: number;
  freightTaxTreatment?: import('../models/freight').FreightTaxTreatment | null;
  freightSacCode?: string | null;
  freightUom?: string | null;
  freightGstRate?: number;
  freightCgstAmount?: number;
  freightSgstAmount?: number;
  freightIgstAmount?: number;
  freightTaxAmount?: number;
  roundOff: number;
  grandTotal: number;
}

export interface POSCustomerSelection {
  id: string;
  name: string;
  customerCode: string;
  customerType: string;
  priceBookId: string | null;
  priceBookName: string | null;
  phone: string | null;
  outstanding: number;
  isWalkIn: boolean;
}

export interface POSDraftViewModel {
  stockLocationId?: string | null;
  id: string;
  shopId: string;
  customerId: string;
  draftReference: string;
  invoiceDate: string;
  dueDate: string | null;
  status: 'DRAFT' | 'HELD';
  notes: string | null;
  cart: POSCart;
  heldAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  invoiceNumber?: string | null;
  paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
  paidAmount?: number;
  outstandingAmount?: number;
  payments?: any[];
}

export interface POSDraftSaveInput {
  placeOfSupply?: string | null;
  customerId: string;
  invoiceDate: string;
  dueDate: string | null;
  invoiceDiscountType: 'NONE' | 'PERCENT' | 'AMOUNT';
  invoiceDiscountValue: number;
  freightAmount?: number;
  notes: string | null;
  lines: POSCartLineInput[];
}

export interface POSHeldBillListItem {
  id: string;
  draftReference: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  heldAt: string;
  createdAt?: string;
  status?: 'DRAFT' | 'HELD';
  lineCount: number;
  totalQty?: number;
  provisionalTotal: number;
  notes: string | null;
}

export interface BarcodeResolutionInput {
  shopId: string;
  barcode: string;
  customerId?: string;
  draftDate?: string;
}

export interface POSPriceChange {
  productId: string;
  productName: string;
  oldPrice: number;
  newPrice: number;
  oldPriceSource: POSPriceSource;
  newPriceSource: POSPriceSource;
  warnings: POSWarning[];
}

export interface POSCustomerRepriceResult {
  success: boolean;
  repricedLines: POSCartLine[];
  priceChanges: POSPriceChange[];
  totals: {
    subtotal: number;
    grandTotal: number;
  };
}

export interface POSCalculateCartRequest {
  shopId: string;
  customerId: string;
  lines: POSCartLineInput[];
  invoiceDiscountType: 'NONE' | 'PERCENT' | 'AMOUNT';
  invoiceDiscountValue: number;
  freightAmount?: number;
}

export interface POSCalculateCartResponse {
  success: boolean;
  cart?: POSCart;
  error?: string;
}

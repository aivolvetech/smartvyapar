export interface DmsReportValue {
  label: string;
  value: number;
}

export interface DmsReportFilter {
  dateRange?: 'today' | 'week' | 'month' | 'custom';
  dateFrom?: string;
  dateTo?: string;
  salesperson?: string;
  location?: string;
}

export interface SalesVsPurchasePoint {
  date: string;
  label: string;
  sales: number;
  purchases: number;
}

export interface SalespersonPerformanceRow {
  rank: number;
  salesperson: string;
  orders: number;
  salesAmount: number;
  targetAmount: number | null;
  achievementPct: number | null;
}

export interface RecentOrderRow {
  id: string;
  reference: string;
  customerName: string;
  salesperson: string;
  totalPaise: number;
  status: string;
  orderDate: string;
}

export interface SupplierProductSaleRow {
  supplierId: string;
  supplierName: string;
  productId: string;
  productCode: string;
  productName: string;
  quantity: number;
  salesAmount: number;
}

export interface DmsReport {
  today: string;
  periodFrom: string;
  periodTo: string;
  sales: number;
  salesCount: number;
  purchases: number;
  purchaseCount: number;
  orders: number;
  draftOrders: number;
  inventoryValue: number;
  activeProducts: number;
  receivables: number;
  payables: number;
  collection: number;
  overdueAmount: number;
  overdueCustomerCount: number;
  pendingDispatch: number;
  pendingOrders: number;
  cashBalance: number;
  bankBalance: number;
  lowStock: number;
  activeRetailers: number;
  salespersons: string[];
  dailySales: DmsReportValue[];
  salesVsPurchases: SalesVsPurchasePoint[];
  monthlySales: DmsReportValue[];
  monthlyPurchases: DmsReportValue[];
  topProducts: DmsReportValue[];
  topRetailers: DmsReportValue[];
  salespersonSales: DmsReportValue[];
  salesReturns: number;
  salesReturnCount: number;
  salespersonPerformance: SalespersonPerformanceRow[];
  recentOrders: RecentOrderRow[];
  supplierSales: DmsReportValue[];
  supplierProductSales: SupplierProductSaleRow[];
  aging: DmsReportValue[];
  paymentModes: DmsReportValue[];
  authorizedLocations?: {id:string;name:string;branchName:string}[];
  pendingTransferReceipts?: number;
  transitStockValue?: number;
  totalStockLocations?: number;
  activeStockLocations?: number;
  sellableStockValue?: number;
  nonSellableStockValue?: number;
  locationStockBreakdown?: {
    locationId: string;
    locationCode: string;
    locationName: string;
    branchName: string;
    locationType: string;
    isSellable: boolean;
    stockQuantity: number;
    stockValue: number;
  }[];
}

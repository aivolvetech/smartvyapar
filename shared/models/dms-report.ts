export interface DmsReportValue {
  label: string;
  value: number;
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
  sales: number;
  purchases: number;
  orders: number;
  inventoryValue: number;
  receivables: number;
  payables: number;
  collection: number;
  pendingDispatch: number;
  pendingOrders: number;
  cashBalance: number;
  bankBalance: number;
  lowStock: number;
  activeRetailers: number;
  dailySales: DmsReportValue[];
  monthlySales: DmsReportValue[];
  monthlyPurchases: DmsReportValue[];
  topProducts: DmsReportValue[];
  topRetailers: DmsReportValue[];
  salespersonSales: DmsReportValue[];
  supplierSales: DmsReportValue[];
  supplierProductSales: SupplierProductSaleRow[];
  aging: DmsReportValue[];
  paymentModes: DmsReportValue[];
}

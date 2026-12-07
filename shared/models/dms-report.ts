export interface DmsReportValue {
  label: string;
  value: number;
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
  aging: DmsReportValue[];
  paymentModes: DmsReportValue[];
}

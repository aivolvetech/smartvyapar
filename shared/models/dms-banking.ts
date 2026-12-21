export const BANK_MODES = ['CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'CHEQUE', 'BANK_TRANSFER'] as const;
export type BankMode = typeof BANK_MODES[number];

export type BankingRequest =
  | { action: 'list' }
  | { action: 'account'; name: string; kind: 'CASH' | 'BANK' }
  | { action: 'payment'; applyAdvance?:number; excess?:{paise:number;automatic:boolean}; tds?:{base:number;paise:number}; order?:'newest'|'oldest'; preview?:{id:string;paise:number}[]; invoiceId?: string; supplierId?: string; accountId: string; mode: BankMode; amount: number; date: string; reference?: string }
  | { action: 'reconcile'; id: string }
  | { action: 'reverse'; id: string; reason: string };

export interface BankingWorkspace {
  accounts: { id: string; name: string; kind: 'CASH' | 'BANK'; balancePaise: number }[];
  invoices: { id: string; customerId:string; invoiceDate:string; tdsRate:number; availableAdvance?:number; invoiceNumber: string; retailer: string; outstandingAmount: number }[];
  suppliers: { id: string; name: string; outstanding: number }[];
  movements: {
    id: string; tdsPaise?:number; advancePaise?:number; account: string; source: string; transactionDate: string; mode: BankMode; amountPaise: number;
    reference?: string; displayReference?: string; salesReturnId?: string; reversalOf?: string; reversed: number; reconciledAt?: string; reconciledBy?: string; recordedBy: string;
    reason?:string; reversedBy?:string; reversedDate?:string; reversalReason?:string;
  }[];
}

export type AccountParty = 'customer' | 'supplier';
export interface AccountsRequest { party: AccountParty; partyId?: string; search?: string; page?: number }
export interface AccountBalance { id: string; name: string; balance: number }
export interface AccountEntry {
  id: string; entryType: string; referenceType: string; referenceId: string; referenceNumber: string | null;
  debitAmount: number; creditAmount: number; occurredAt: string; notes: string | null; runningBalance: number;
}
export interface AccountsResult {
  balances: AccountBalance[];
  entries: AccountEntry[];
  page: number;
  totalEntries: number;
}

export interface LedgerStatementRequest { party: AccountParty; partyId: string; from?: string; to?: string }
export interface LedgerStatement {
  party: AccountParty; name: string; code: string; gstin: string|null;
  from?: string; to?: string; openingPaise: number; debitPaise: number; creditPaise: number; closingPaise: number;
  rows: {date:string; type:string; reference:string; debitPaise:number; creditPaise:number; balancePaise:number; notes:string|null}[];
}

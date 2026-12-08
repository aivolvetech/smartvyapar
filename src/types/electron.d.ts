import type { ProductBookRate, ReportDocument, ReportPage, ReportReference, ReportRequest } from '../../shared/models/report-workspace';
import type { IPCResponse } from '../../shared/types/ipc';
import type { ReturnableInvoice, ReturnInvoiceOption, SalesReturn, SalesReturnFilter, SalesReturnInput, SalesReturnSummary } from '../../shared/models/sales-return';

export interface ReportWorkspaceElectronApi {
  readReportWorkspace(input: ReportRequest): Promise<IPCResponse<ReportPage>>;
  exportReportWorkspace(input: ReportRequest, format: 'csv' | 'xlsx'): Promise<IPCResponse<{ saved: boolean }>>;
  getReportDocument(reference: ReportReference): Promise<IPCResponse<ReportDocument>>;
  listReportProductRates(id: string): Promise<IPCResponse<ProductBookRate[]>>;
}

export interface SalesReturnElectronApi {
  listSalesReturns(filter?: SalesReturnFilter): Promise<IPCResponse<SalesReturnSummary[]>>;
  getSalesReturnById(id: string): Promise<IPCResponse<SalesReturn>>;
  searchSalesReturnInvoices(query: string): Promise<IPCResponse<ReturnInvoiceOption[]>>;
  getReturnableInvoice(id: string): Promise<IPCResponse<ReturnableInvoice>>;
  createSalesReturnDraft(input: SalesReturnInput): Promise<IPCResponse<SalesReturn>>;
  updateSalesReturnDraft(id: string, input: SalesReturnInput): Promise<IPCResponse<SalesReturn>>;
  deleteSalesReturnDraft(id: string, version: number): Promise<IPCResponse<void>>;
  postSalesReturn(id: string, version?: number): Promise<IPCResponse<SalesReturn>>;
  cancelSalesReturn(id: string, reason: string, version: number): Promise<IPCResponse<SalesReturn>>;
}

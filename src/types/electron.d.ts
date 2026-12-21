import type { ProductBookRate, ReportDocument, ReportPage, ReportReference, ReportRequest } from '../../shared/models/report-workspace';
import type { IPCResponse } from '../../shared/types/ipc';
import type { ReturnableInvoice, ReturnInvoiceOption, SalesReturn, SalesReturnFilter, SalesReturnInput, SalesReturnSummary } from '../../shared/models/sales-return';
import type {
  Branch,
  BranchContextState,
  BranchCreateInput,
  BranchFilter,
  BranchUpdateInput,
  StockLocation,
  StockLocationCreateInput,
  StockLocationDetail,
  StockLocationFilter,
  StockLocationUpdateInput,
} from '../../shared/models/branch';

export interface ReportWorkspaceElectronApi {
  inventoryIntelligence?(request:import('../../shared/models/inventory-intelligence').IntelligenceRequest):Promise<IPCResponse<import('../../shared/models/inventory-intelligence').IntelligenceDashboard|boolean>>;
  openingDates?(input:import('../../shared/models/opening-dates').DateRequest): Promise<IPCResponse<import('../../shared/models/opening-dates').OpeningRow[]>>;
  onTransactionResetProgress?(callback:(stage:import('../../shared/models/transaction-reset').ResetProgress)=>void):()=>void;
  transactionReset?(request:import('../../shared/models/transaction-reset').ResetRequest):Promise<IPCResponse<import('../../shared/models/transaction-reset').ResetPreview|import('../../shared/models/transaction-reset').ResetResult|import('../../shared/models/transaction-reset').ResetHistory[]|boolean>>;
  moqReorder?(request: import('../../shared/models/moq-reorder').MoqRequest): Promise<IPCResponse<import('../../shared/models/moq-reorder').MoqReport | boolean>>;
  distributorRules?(input:import('../../shared/models/distributor').RuleRequest): Promise<IPCResponse<import('../../shared/models/distributor').RuleSet>>;
  saveFinanceEntry?(input:import('../../shared/models/finance-entry').FinanceCommand): Promise<IPCResponse<number>>;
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

export interface BranchElectronApi {
  listBranches(filter?: BranchFilter): Promise<IPCResponse<Branch[]>>;
  createBranch(input: BranchCreateInput): Promise<IPCResponse<Branch>>;
  updateBranch(id: string, input: BranchUpdateInput): Promise<IPCResponse<Branch>>;
  toggleBranchActive(id: string, isActive: boolean): Promise<IPCResponse<Branch>>;
  getBranchContext(): Promise<IPCResponse<BranchContextState | null>>;
  selectBranchContext(branchId: string): Promise<IPCResponse<BranchContextState>>;
  listStockLocations(branchIdOrFilter?: string | StockLocationFilter): Promise<IPCResponse<StockLocation[]>>;
  getStockLocationDetail(id: string): Promise<IPCResponse<StockLocationDetail>>;
  createStockLocation(input: StockLocationCreateInput): Promise<IPCResponse<StockLocation>>;
  updateStockLocation(id: string, input: StockLocationUpdateInput): Promise<IPCResponse<StockLocation>>;
  toggleStockLocationActive(id: string, isActive: boolean): Promise<IPCResponse<StockLocation>>;
  setDefaultStockLocation(id: string): Promise<IPCResponse<StockLocation>>;
  selectStockLocationContext(locationId: string): Promise<IPCResponse<BranchContextState>>;
}

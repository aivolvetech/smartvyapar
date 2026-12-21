import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  ShopCreateInput,
  CreateUnitInput, UpdateUnitInput,
  CreateCategoryInput, UpdateCategoryInput,
  CreateBrandInput, UpdateBrandInput,
  ProductListFilter,
  CreateProductRequest,
  UpdateProductRequest,
  InventorySummaryFilter,
  InventoryMovementFilter,
  CreateInventoryAdjustmentInput,
  PostOpeningStockInput,
  PostDamageInput,
  PostExpiryInput,
  PostLossInput,
  ReverseInventoryTransactionInput,
  SupplierFilter,
  CreateSupplierInput,
  UpdateSupplierInput,
  PurchaseFilter,
  PurchaseDraftInput,
} from '../../shared/types/ipc';
import {
  ImportType,
  ImportMapping,
  ImportDuplicatePolicy,
  ImportTransactionMode,
} from '../../shared/types/import';

// Expose narrow, secure APIs to the React renderer via contextBridge
// No Node.js APIs, no ipcRenderer, no native modules are exposed directly.
contextBridge.exposeInMainWorld('smartVyapar', {
  // App
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
  getDatabaseStatus: () => ipcRenderer.invoke(IPC_CHANNELS.DB_STATUS),

  // Shop
  getShop:    ()                       => ipcRenderer.invoke(IPC_CHANNELS.SHOP_GET),
  listLocalShops: () => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_SHOPS_LIST),
  createLocalShop: (input: import('../../shared/models/shop-workspace').LocalShopCreateInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.LOCAL_SHOPS_CREATE, input),
  switchLocalShop: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_SHOPS_SWITCH, id),
  createShop: (input: ShopCreateInput) => ipcRenderer.invoke(IPC_CHANNELS.SHOP_CREATE, input),
  listBranches: (filter?: import('../../shared/models/branch').BranchFilter) =>
    ipcRenderer.invoke(IPC_CHANNELS.BRANCH_LIST, filter),
  createBranch: (input: import('../../shared/models/branch').BranchCreateInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.BRANCH_CREATE, input),
  updateBranch: (id: string, input: import('../../shared/models/branch').BranchUpdateInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.BRANCH_UPDATE, { id, input }),
  toggleBranchActive: (id: string, isActive: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.BRANCH_TOGGLE_ACTIVE, { id, isActive }),
  getBranchContext: () => ipcRenderer.invoke(IPC_CHANNELS.BRANCH_CONTEXT_GET),
  selectBranchContext: (branchId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.BRANCH_CONTEXT_SELECT, branchId),
  listStockLocations: (branchId?: string | import('../../shared/models/branch').StockLocationFilter) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOCK_LOCATION_LIST, branchId),
  getStockLocationDetail: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOCK_LOCATION_DETAIL, id),
  createStockLocation: (input: import('../../shared/models/branch').StockLocationCreateInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOCK_LOCATION_CREATE, input),
  updateStockLocation: (id: string, input: import('../../shared/models/branch').StockLocationUpdateInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOCK_LOCATION_UPDATE, { id, input }),
  toggleStockLocationActive: (id: string, isActive: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOCK_LOCATION_TOGGLE_ACTIVE, { id, isActive }),
  setDefaultStockLocation: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOCK_LOCATION_SET_DEFAULT, id),
  selectStockLocationContext: (locationId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOCK_LOCATION_CONTEXT_SELECT, locationId),
  getNumberSeries: (documentType?: string) => ipcRenderer.invoke(IPC_CHANNELS.NUMBER_SERIES_GET, documentType),
  saveNumberSeries: (payload: any) => ipcRenderer.invoke(IPC_CHANNELS.NUMBER_SERIES_SAVE, payload),

  // Unit of Measure
  listUnits:  (activeOnly?: boolean)            => ipcRenderer.invoke(IPC_CHANNELS.UNIT_LIST,   { activeOnly }),
  createUnit: (input: CreateUnitInput)          => ipcRenderer.invoke(IPC_CHANNELS.UNIT_CREATE, input),
  updateUnit: (id: string, input: UpdateUnitInput) => ipcRenderer.invoke(IPC_CHANNELS.UNIT_UPDATE, { id, ...input }),

  // Category
  listCategories:  (activeOnly?: boolean)               => ipcRenderer.invoke(IPC_CHANNELS.CATEGORY_LIST,   { activeOnly }),
  createCategory:  (input: CreateCategoryInput)         => ipcRenderer.invoke(IPC_CHANNELS.CATEGORY_CREATE, input),
  updateCategory:  (id: string, input: UpdateCategoryInput) => ipcRenderer.invoke(IPC_CHANNELS.CATEGORY_UPDATE, { id, ...input }),

  // Brand
  listBrands:  (activeOnly?: boolean)             => ipcRenderer.invoke(IPC_CHANNELS.BRAND_LIST,   { activeOnly }),
  createBrand: (input: CreateBrandInput)          => ipcRenderer.invoke(IPC_CHANNELS.BRAND_CREATE, input),
  updateBrand: (id: string, input: UpdateBrandInput) => ipcRenderer.invoke(IPC_CHANNELS.BRAND_UPDATE, { id, ...input }),

  // Tax Rate
  listTaxRates: (activeOnly?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.TAX_RATE_LIST, { activeOnly }),

  // Product
  listProducts:       (filter: ProductListFilter)         => ipcRenderer.invoke(IPC_CHANNELS.PRODUCT_LIST,           filter),
  getProductById:     (id: string)                        => ipcRenderer.invoke(IPC_CHANNELS.PRODUCT_GET_BY_ID,      id),
  getProductByBarcode:(barcode: string)                   => ipcRenderer.invoke(IPC_CHANNELS.PRODUCT_GET_BY_BARCODE, barcode),
  createProduct:      (request: CreateProductRequest)     => ipcRenderer.invoke(IPC_CHANNELS.PRODUCT_CREATE,         request),
  updateProduct:      (id: string, request: UpdateProductRequest) => ipcRenderer.invoke(IPC_CHANNELS.PRODUCT_UPDATE, { id, ...request }),
  setProductActive:   (id: string, isActive: boolean)     => ipcRenderer.invoke(IPC_CHANNELS.PRODUCT_SET_ACTIVE,     { id, isActive }),
  deleteProducts: (ids:string[]) => ipcRenderer.invoke(IPC_CHANNELS.PRODUCT_DELETE, ids),

  stockTransfer: (request: import('../../shared/models/stock-transfer').TransferRequest) => ipcRenderer.invoke(IPC_CHANNELS.STOCK_TRANSFER,request),
  // Inventory
  getAdjustmentProductStock: (input: {productId:string;branchId:string;stockLocationId:string}) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_PRODUCT_STOCK,input),
  searchAdjustmentProducts: (input: InventorySummaryFilter & {branchId:string;stockLocationId:string}) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_SUMMARY,input),
  postBulkStockAdjustment: (input: import('../../shared/models/inventory').BulkInventoryAdjustmentInput) => ipcRenderer.invoke(input.adjustmentType === 'DAMAGE_OUT' ? IPC_CHANNELS.INVENTORY_POST_DAMAGE : input.adjustmentType === 'EXPIRY_OUT' ? IPC_CHANNELS.INVENTORY_POST_EXPIRY : input.adjustmentType === 'LOSS_OUT' ? IPC_CHANNELS.INVENTORY_POST_LOSS : IPC_CHANNELS.INVENTORY_POST_ADJUSTMENT,input),
  getInventorySummary: (filter: InventorySummaryFilter) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_SUMMARY, filter),
  getProductStock: (productId: string) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_PRODUCT_STOCK, productId),
  getInventoryMovements: (filter: InventoryMovementFilter) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_MOVEMENTS, filter),
  postOpeningStock: (input: PostOpeningStockInput) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_POST_OPENING, input),
  postStockAdjustment: (input: CreateInventoryAdjustmentInput) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_POST_ADJUSTMENT, input),
  postDamageStock: (input: PostDamageInput) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_POST_DAMAGE, input),
  postExpiredStock: (input: PostExpiryInput) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_POST_EXPIRY, input),
  postLostStock: (input: PostLossInput) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_POST_LOSS, input),
  reverseInventoryTransaction: (input: ReverseInventoryTransactionInput) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_REVERSE, input),
  inventoryIntelligence: (request: import('../../shared/models/inventory-intelligence').IntelligenceRequest) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_INTELLIGENCE, request),
  getInventoryDashboardSummary: () => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_DASHBOARD),
  onTransactionResetProgress: (callback:(stage:import('../../shared/models/transaction-reset').ResetProgress)=>void) => {
    const listener=(_event:unknown,stage:import('../../shared/models/transaction-reset').ResetProgress)=>callback(stage);
    ipcRenderer.on(IPC_CHANNELS.TRANSACTION_RESET_PROGRESS,listener);
    return ()=>ipcRenderer.removeListener(IPC_CHANNELS.TRANSACTION_RESET_PROGRESS,listener);
  },
  transactionReset: (request: import('../../shared/models/transaction-reset').ResetRequest) => ipcRenderer.invoke(IPC_CHANNELS.TRANSACTION_RESET, request),
  moqReorder: (request: import('../../shared/models/moq-reorder').MoqRequest) => ipcRenderer.invoke(IPC_CHANNELS.MOQ_REORDER, request),
  getSuggestiveStockReport: (settings: any) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_SUGGESTIVE_STOCK, settings),
  applySuggestedReorder: (productId: string, reorderLevel: number) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_APPLY_SUGGESTED_REORDER, { productId, reorderLevel }),
  applyAllSuggestedReorder: (items: any[]) => ipcRenderer.invoke(IPC_CHANNELS.INVENTORY_APPLY_ALL_SUGGESTED_REORDER, items),

  // Supplier
  getSuppliers: (filter: SupplierFilter) => ipcRenderer.invoke(IPC_CHANNELS.SUPPLIER_LIST, filter),
  getSupplierById: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SUPPLIER_GET_BY_ID, id),
  createSupplier: (input: CreateSupplierInput) => ipcRenderer.invoke(IPC_CHANNELS.SUPPLIER_CREATE, input),
  updateSupplier: (id: string, input: UpdateSupplierInput) => ipcRenderer.invoke(IPC_CHANNELS.SUPPLIER_UPDATE, { id, ...input }),
  setSupplierActive: (id: string, isActive: boolean) => ipcRenderer.invoke(IPC_CHANNELS.SUPPLIER_SET_ACTIVE, { id, isActive }),
  getSupplierOutstanding: (supplierId: string) => ipcRenderer.invoke(IPC_CHANNELS.SUPPLIER_OUTSTANDING, supplierId),

  // Purchase
  getPurchases: (filter: PurchaseFilter) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_LIST, filter),
  purchaseCsv: (request: import('../../shared/types/transaction-csv').TransactionCsvRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_CSV, request),
  dmsSession: () => ipcRenderer.invoke(IPC_CHANNELS.DMS_SESSION),
  accounts: (request: import('../../shared/models/accounts').AccountsRequest) => ipcRenderer.invoke(IPC_CHANNELS.DMS_ACCOUNTS, request),
  openingDates: (input: import('../../shared/models/opening-dates').DateRequest) => ipcRenderer.invoke(IPC_CHANNELS.OPENING_DATES,input),
  distributorRules:(input:import('../../shared/models/distributor').RuleRequest)=>ipcRenderer.invoke(IPC_CHANNELS.DISTRIBUTOR_RULES,input),
  saveFinanceEntry: (input: import('../../shared/models/finance-entry').FinanceCommand) =>
    ipcRenderer.invoke(IPC_CHANNELS.FINANCE_SAVE, input),
  readReportWorkspace: (input: import('../../shared/models/report-workspace').ReportRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.REPORT_WORKSPACE_READ, input),
  exportReportWorkspace: (input: import('../../shared/models/report-workspace').ReportRequest, format: 'csv' | 'xlsx') =>
    ipcRenderer.invoke(IPC_CHANNELS.REPORT_WORKSPACE_EXPORT, input, format),
  getReportDocument: (reference: import('../../shared/models/report-workspace').ReportReference) =>
    ipcRenderer.invoke(IPC_CHANNELS.REPORT_WORKSPACE_DOCUMENT, reference),
  listReportProductRates: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.REPORT_PRODUCT_RATES, id),
  listSalesReturns: (filter?: import('../../shared/models/sales-return').SalesReturnFilter) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_LIST, filter),
  getSalesReturnById: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_GET, id),
  searchSalesReturnInvoices: (query: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_SEARCH_INVOICES, query),
  getReturnableInvoice: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_RETURNABLE_INVOICE, id),
  createSalesReturnDraft: (input: import('../../shared/models/sales-return').SalesReturnInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_CREATE_DRAFT, input),
  updateSalesReturnDraft: (id: string, input: import('../../shared/models/sales-return').SalesReturnInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_UPDATE_DRAFT, id, input),
  deleteSalesReturnDraft: (id: string, version: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_DELETE_DRAFT, id, version),
  postSalesReturn: (id: string, version?: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_POST, id, version),
  cancelSalesReturn: (id: string, reason: string, version: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_RETURN_CANCEL, id, reason, version),
  commercialNotes: (request: import('../../shared/models/commercial-note').CommercialNoteRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.DMS_COMMERCIAL_NOTES, request),
  standardDashboard: () => ipcRenderer.invoke(IPC_CHANNELS.STANDARD_DASHBOARD),
  standardAccess: (request: import('../../shared/models/live-access').AccessRequest) => ipcRenderer.invoke(IPC_CHANNELS.DMS_ACCESS, request),
  dmsUsers: (request: import('../../shared/models/dms-session').DmsUserRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.DMS_USERS, request),
  dmsChangePassword: (password: string, newPassword: string) => ipcRenderer.invoke(IPC_CHANNELS.DMS_CHANGE_PASSWORD, { password, newPassword }),
  dmsCustomRoles: (request: import('../../shared/models/feature-control').CustomRoleRequest) => ipcRenderer.invoke(IPC_CHANNELS.DMS_CUSTOM_ROLES, request),
  dmsFeatureControl: (request: import('../../shared/models/feature-control').FeatureControlRequest) => ipcRenderer.invoke(IPC_CHANNELS.DMS_FEATURE_CONTROL, request),
  dmsSetupAdministrator: (username: string, password: string) => ipcRenderer.invoke(IPC_CHANNELS.DMS_SETUP_ADMIN, { username, password }),
  dmsLogin: (username: string, password: string) => ipcRenderer.invoke(IPC_CHANNELS.DMS_LOGIN, { username, password }),
  dmsLogout: () => ipcRenderer.invoke(IPC_CHANNELS.DMS_LOGOUT),
  banking: (request: import('../../shared/models/dms-banking').BankingRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.BANKING_WORKSPACE, request),
  distributorReport: (filter?: import('../../shared/models/dms-report').DmsReportFilter) => ipcRenderer.invoke(IPC_CHANNELS.DMS_REPORT, filter),
  salesOrders: (request: import('../../shared/models/sales-order').SalesOrderRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_ORDER, request),
  salesOrderCsv: (request: import('../../shared/types/transaction-csv').TransactionCsvRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.SALES_ORDER_CSV, request),
  getPurchaseById: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_GET_BY_ID, id),
  createPurchaseDraft: (input: PurchaseDraftInput) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_CREATE_DRAFT, input),
  updatePurchaseDraft: (id: string, input: PurchaseDraftInput) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_UPDATE_DRAFT, { id, ...input }),
  deletePurchaseDraft: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_DELETE_DRAFT, id),
  calculatePurchase: (input: PurchaseDraftInput) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_CALCULATE, input),
  postPurchase: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_POST, id),
  cancelPurchase: (id: string, reason: string) => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_CANCEL, { id, reason }),
  getPurchaseDashboardSummary: () => ipcRenderer.invoke(IPC_CHANNELS.PURCHASE_DASHBOARD),

  // Bulk Import
  selectImportFile: () => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_SELECT_FILE),
  registerDroppedImportFile: (payload: { fileName: string; bytes: Uint8Array | number[] }) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_REGISTER_DROPPED_FILE, payload),
  getImportTemplates: (importType: ImportType) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_GET_TEMPLATES, importType),
  getImportColumns: (importType: ImportType) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_GET_COLUMNS, importType),
  createImportJob: (payload: { importType: ImportType; fileName: string; fileHash: string; fileSize: number; worksheetName: string | null; token: string }) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_CREATE_JOB, payload),
  parseImportJob: (payload: { jobId: string; token: string; worksheetName?: string }) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_PARSE_JOB, payload),
  getColumnMappingProfile: (payload: { jobId: string; token: string }) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_MAPPING_PROFILE, payload),
  validateImport: (payload: { jobId: string; mapping: ImportMapping }) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_VALIDATE, payload),
  setImportDuplicatePolicy: (payload: { jobId: string; policy: ImportDuplicatePolicy }) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_DUPLICATE_POLICY, payload),
  executeImport: (payload: { jobId: string; transactionMode: ImportTransactionMode }) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_EXECUTE, payload),
  cancelImportJob: (jobId: string) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_CANCEL, jobId),
  getImportHistory: (filter: any) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_HISTORY, filter),
  getImportResult: (jobId: string) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_RESULT, jobId),
  getImportPreview: (payload: { jobId: string; pageIndex?: number; pageSize?: number }) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_PREVIEW, payload),
  exportImportErrorReport: (jobId: string) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_ERRORS_CSV, jobId),

  // Customer
  getCustomers: (filter: any) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_LIST, filter),
  getCustomerById: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_GET_BY_ID, id),
  createCustomer: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_CREATE, input),
  updateCustomer: (id: string, input: any) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_UPDATE, { id, ...input }),
  setCustomerActive: (id: string, isActive: boolean) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_SET_ACTIVE, { id, isActive }),
  getCustomerRelated:(customerId:string,kind:import('../../shared/models/customer').CustomerRelatedKind,page:number)=>ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_RELATED,{customerId,kind,page}),
  bulkCustomerStatus:(ids:string[],isActive:boolean)=>ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_BULK_STATUS,{ids,isActive}),
  getCustomerOutstanding: (customerId: string) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_OUTSTANDING, customerId),
  getCustomerLedger: (customerId: string, filter: any) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_LEDGER, { customerId, ...filter }),
  postCustomerOpeningBalance: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_POST_OPENING, input),
  savePriceBookItem: (input:import('../../shared/models/price-book').PriceBookItemInput)=>ipcRenderer.invoke(IPC_CHANNELS.PRICE_BOOK_ITEM_SAVE,input),
  exportPriceBook: (id:string)=>ipcRenderer.invoke(IPC_CHANNELS.PRICE_BOOK_EXPORT,id),
  createPriceBook: (input:import('../../shared/models/price-book').NewPriceBookInput)=>ipcRenderer.invoke(IPC_CHANNELS.PRICE_BOOK_CREATE,input),
  importPriceBook: (input:{id:string;csv:string;commit:boolean})=>ipcRenderer.invoke(IPC_CHANNELS.PRICE_BOOK_IMPORT,input),
  listPriceBooks: () => ipcRenderer.invoke(IPC_CHANNELS.PRICE_BOOK_LIST),
  listPriceBookPrices: (id: string, search: string, page: number) => ipcRenderer.invoke(IPC_CHANNELS.PRICE_BOOK_PRICES, id, search, page),
  getCustomerPaymentOptions: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_PAYMENT_OPTIONS, id),
  recordCustomerPayment: (input: import('../../shared/types/ipc').RecordCustomerPaymentInput) => ipcRenderer.invoke(IPC_CHANNELS.CUSTOMER_RECORD_PAYMENT, input),

  // Sales Draft (Phase 6.3)
  createDraftSalesInvoice: (shopId: string, customerId: string) => ipcRenderer.invoke(IPC_CHANNELS.SALES_CREATE_DRAFT, { shopId, customerId }),
  getDraftSalesInvoice: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SALES_GET_DRAFT, id),
  listDraftSalesInvoices: (shopId: string) => ipcRenderer.invoke(IPC_CHANNELS.SALES_LIST_DRAFTS, shopId),
  saveDraftSalesInvoice: (id: string, input: any) => ipcRenderer.invoke(IPC_CHANNELS.SALES_SAVE_DRAFT, { id, input }),
  holdSalesInvoice: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SALES_HOLD_BILL, id),
  resumeSalesInvoice: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SALES_RESUME_BILL, id),
  deleteDraftSalesInvoice: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SALES_DELETE_DRAFT, id),
  getSalesHistory: (filter: any) => ipcRenderer.invoke(IPC_CHANNELS.SALES_HISTORY, filter),

  // POS / Billing (Phase 6.4)
  searchPOSProducts: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_SEARCH_PRODUCTS, input),
  resolvePOSProductByBarcode: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_RESOLVE_BARCODE, input),
  listHeldPOSBills: (shopId: string) => ipcRenderer.invoke(IPC_CHANNELS.POS_LIST_HELD, { shopId }),
  repricePOSCartForCustomer: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_REPRICE_CART, input),
  createPOSDraft: (shopId: string, customerId: string) => ipcRenderer.invoke(IPC_CHANNELS.POS_CREATE_DRAFT, { shopId, customerId }),
  getPOSDraft: (id: string, shopId?: string) => ipcRenderer.invoke(IPC_CHANNELS.POS_GET_DRAFT, { id, shopId }),
  savePOSDraft: (id: string, input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_SAVE_DRAFT, { id, input }),
  addPOSDraftLine: (id: string, input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_ADD_LINE, { id, input }),
  updatePOSDraftLine: (id: string, lineId: string, input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_UPDATE_LINE, { id, lineId, input }),
  removePOSDraftLine: (id: string, lineId: string) => ipcRenderer.invoke(IPC_CHANNELS.POS_REMOVE_LINE, { id, lineId }),
  holdPOSDraft: (id: string, shopId?: string) => ipcRenderer.invoke(IPC_CHANNELS.POS_HOLD_BILL, { id, shopId }),
  resumePOSDraft: (id: string, shopId?: string) => ipcRenderer.invoke(IPC_CHANNELS.POS_RESUME_BILL, { id, shopId }),
  deletePOSDraft: (id: string, shopId?: string) => ipcRenderer.invoke(IPC_CHANNELS.POS_DELETE_DRAFT, { id, shopId }),
  postPOSSale: (id: string, payments: any[], version: number, paymentContext?: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_POST_SALE, { id, payments, version, paymentContext }),
  calculatePOSCart: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_CALCULATE_CART, input),
  receiveCustomerPayment: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_RECEIVE_PAYMENT, input),
  cancelSale: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.POS_CANCEL_SALE, input),
  getSalesDashboardSummary: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.SALES_DASHBOARD, input),
  printWindow: (payload: { html: string }) => ipcRenderer.invoke(IPC_CHANNELS.PRINT_WINDOW, payload),
  getDocumentSettings: (scope: import('../../shared/models/document-template').DocumentSettingsScope) => ipcRenderer.invoke(IPC_CHANNELS.DOCUMENT_SETTINGS_GET, scope),
  saveDocumentSettings: (scope: import('../../shared/models/document-template').DocumentSettingsScope, settings: import('../../shared/models/document-template').DocumentTemplateSettings) => ipcRenderer.invoke(IPC_CHANNELS.DOCUMENT_SETTINGS_SAVE, {scope, settings}),
  outputSalesOrder: (id: string, mode: import('../../shared/models/document-template').DocumentOutputMode) => ipcRenderer.invoke(IPC_CHANNELS.DOCUMENT_ORDER_OUTPUT, {id, mode}),
  outputLedgerStatement: (request:import('../../shared/models/accounts').LedgerStatementRequest,mode:'download'|'print')=>ipcRenderer.invoke(IPC_CHANNELS.DOCUMENT_ORDER_OUTPUT,{...request,id:request.partyId,mode,kind:'ledger'}),
  outputSalesInvoice: (id:string,mode:import('../../shared/models/document-template').DocumentOutputMode)=>ipcRenderer.invoke(IPC_CHANNELS.DOCUMENT_ORDER_OUTPUT,{id,mode,kind:'invoice'}),
  resetBranchDocumentSettings:()=>ipcRenderer.invoke(IPC_CHANNELS.DOCUMENT_SETTINGS_SAVE,{scope:'branch',reset:true}),

  // Data Management (Phase 6.6.2)
  exportBusinessData: (scope: string) => ipcRenderer.invoke(IPC_CHANNELS.DATA_EXPORT, { scope }),
  validateImportFile: (mode: string, skipUnchanged: boolean) => ipcRenderer.invoke(IPC_CHANNELS.DATA_IMPORT_PREVIEW, { mode, skipUnchanged }),
  executeImportPlan: (jobId: string) => ipcRenderer.invoke(IPC_CHANNELS.DATA_IMPORT_EXECUTE, { jobId }),
  downloadImportErrors: (jobId: string) => ipcRenderer.invoke(IPC_CHANNELS.DATA_IMPORT_DOWNLOAD_ERRORS, { jobId }),
});

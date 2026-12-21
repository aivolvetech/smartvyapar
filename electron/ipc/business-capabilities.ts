import type { Capability, FeatureId } from '../../shared/models/feature-control';
import { IPC_CHANNELS as channel } from '../../shared/types/ipc';

const byChannel: Readonly<Record<string, Capability>> = {
  [channel.APP_GET_INFO]: 'application.view',
  [channel.BANKING_WORKSPACE]: 'banking.view',
  [channel.BRANCH_CONTEXT_GET]: 'branches.view',
  [channel.BRANCH_CONTEXT_SELECT]: 'branches.view',
  [channel.BRANCH_CREATE]: 'branches.create',
  [channel.BRANCH_LIST]: 'branches.view',
  [channel.BRANCH_TOGGLE_ACTIVE]: 'branches.activate',
  [channel.BRANCH_UPDATE]: 'branches.editDraft',
  [channel.BRAND_CREATE]: 'products.create',
  [channel.BRAND_LIST]: 'products.view',
  [channel.BRAND_UPDATE]: 'products.editDraft',
  [channel.CATEGORY_CREATE]: 'products.create',
  [channel.CATEGORY_LIST]: 'products.view',
  [channel.CATEGORY_UPDATE]: 'products.editDraft',
  [channel.CUSTOMER_CREATE]: 'customers.create',
  [channel.CUSTOMER_GET_BY_ID]: 'customers.view',
  [channel.CUSTOMER_LEDGER]: 'customers.view',
  [channel.CUSTOMER_LIST]: 'customers.view',
  [channel.CUSTOMER_OUTSTANDING]: 'customers.view',
  [channel.CUSTOMER_PAYMENT_OPTIONS]: 'customers.view',
  [channel.CUSTOMER_POST_OPENING]: 'customers.post',
  [channel.CUSTOMER_RECORD_PAYMENT]: 'customers.post',
  [channel.CUSTOMER_SET_ACTIVE]: 'customers.activate',
  [channel.CUSTOMER_RELATED]: 'customers.view',
  [channel.CUSTOMER_BULK_STATUS]: 'customers.activate',
  [channel.CUSTOMER_UPDATE]: 'customers.editDraft',
  [channel.TRANSACTION_RESET]: 'data.export',
  [channel.DATA_EXPORT]: 'data.export',
  [channel.DATA_IMPORT_DOWNLOAD_ERRORS]: 'data.import',
  [channel.DATA_IMPORT_EXECUTE]: 'data.import',
  [channel.DATA_IMPORT_PREVIEW]: 'data.import',
  [channel.DB_STATUS]: 'application.view',
  [channel.DMS_ACCOUNTS]: 'accounts.view',
  [channel.DMS_COMMERCIAL_NOTES]: 'creditNotes.view',
  [channel.DMS_CUSTOM_ROLES]: 'users.manageSettings',
  [channel.DMS_FEATURE_CONTROL]: 'users.manageSettings',
  [channel.DMS_REPORT]: 'dashboard.view',
  [channel.STANDARD_DASHBOARD]: 'dashboard.view',
  [channel.DMS_ACCESS]: 'users.manageSettings',
  [channel.DMS_USERS]: 'users.manageSettings',
  [channel.IMPORT_CANCEL]: 'import.cancel',
  [channel.IMPORT_CREATE_JOB]: 'import.import',
  [channel.IMPORT_DUPLICATE_POLICY]: 'import.import',
  [channel.IMPORT_ERRORS_CSV]: 'import.import',
  [channel.IMPORT_EXECUTE]: 'import.import',
  [channel.IMPORT_GET_COLUMNS]: 'import.import',
  [channel.IMPORT_GET_TEMPLATES]: 'import.import',
  [channel.IMPORT_HISTORY]: 'import.import',
  [channel.IMPORT_MAPPING_PROFILE]: 'import.import',
  [channel.IMPORT_PARSE_JOB]: 'import.import',
  [channel.IMPORT_PREVIEW]: 'import.import',
  [channel.IMPORT_REGISTER_DROPPED_FILE]: 'import.import',
  [channel.IMPORT_RESULT]: 'import.import',
  [channel.IMPORT_SELECT_FILE]: 'import.import',
  [channel.IMPORT_VALIDATE]: 'import.import',
  [channel.INVENTORY_APPLY_ALL_SUGGESTED_REORDER]: 'inventory.editDraft',
  [channel.INVENTORY_APPLY_SUGGESTED_REORDER]: 'inventory.editDraft',
  [channel.INVENTORY_DASHBOARD]: 'inventory.view',
  [channel.INVENTORY_INTELLIGENCE]: 'inventory.view',
  [channel.INVENTORY_MOVEMENTS]: 'inventory.view',
  [channel.INVENTORY_POST_ADJUSTMENT]: 'stockAdjustments.post',
  [channel.INVENTORY_POST_DAMAGE]: 'stockAdjustments.post',
  [channel.INVENTORY_POST_EXPIRY]: 'stockAdjustments.post',
  [channel.INVENTORY_POST_LOSS]: 'stockAdjustments.post',
  [channel.OPENING_DATES]: 'inventory.post',
  [channel.INVENTORY_POST_OPENING]: 'inventory.post',
  [channel.INVENTORY_PRODUCT_STOCK]: 'inventory.view',
  [channel.INVENTORY_REVERSE]: 'stockAdjustments.reverse',
  [channel.MOQ_REORDER]: 'inventory.view',
  [channel.INVENTORY_SUGGESTIVE_STOCK]: 'inventory.view',
  [channel.STOCK_TRANSFER]: 'stockTransfers.view',
  [channel.INVENTORY_SUMMARY]: 'inventory.view',
  [channel.LOCAL_SHOPS_CREATE]: 'companyWorkspace.create',
  [channel.NUMBER_SERIES_GET]: 'documents.view',
  [channel.NUMBER_SERIES_SAVE]: 'documents.manageSettings',
  [channel.POS_ADD_LINE]: 'pos.editDraft',
  [channel.POS_CALCULATE_CART]: 'pos.view',
  [channel.POS_CANCEL_SALE]: 'pos.cancel',
  [channel.POS_CREATE_DRAFT]: 'pos.create',
  [channel.POS_DELETE_DRAFT]: 'pos.deleteDraft',
  [channel.POS_GET_DRAFT]: 'pos.view',
  [channel.POS_HOLD_BILL]: 'pos.editDraft',
  [channel.POS_LIST_HELD]: 'pos.view',
  [channel.POS_POST_SALE]: 'pos.post',
  [channel.POS_RECEIVE_PAYMENT]: 'pos.post',
  [channel.POS_REMOVE_LINE]: 'pos.editDraft',
  [channel.POS_REPRICE_CART]: 'pos.editDraft',
  [channel.POS_RESOLVE_BARCODE]: 'pos.view',
  [channel.POS_RESUME_BILL]: 'pos.editDraft',
  [channel.POS_SAVE_DRAFT]: 'pos.editDraft',
  [channel.POS_SEARCH_PRODUCTS]: 'pos.view',
  [channel.POS_UPDATE_LINE]: 'pos.editDraft',
  [channel.PRICE_BOOK_ITEM_SAVE]: 'priceBooks.editDraft',
  [channel.PRICE_BOOK_EXPORT]: 'priceBooks.export',
  [channel.PRICE_BOOK_CREATE]: 'priceBooks.create',
  [channel.PRICE_BOOK_IMPORT]: 'priceBooks.import',
  [channel.PRICE_BOOK_LIST]: 'priceBooks.view',
  [channel.PRICE_BOOK_PRICES]: 'priceBooks.view',
  [channel.PRINT_WINDOW]: 'documents.print',
  [channel.DOCUMENT_SETTINGS_GET]: 'documents.view',
  [channel.DOCUMENT_SETTINGS_SAVE]: 'documents.manageSettings',
  [channel.DOCUMENT_ORDER_OUTPUT]: 'documents.print',
  [channel.PRODUCT_CREATE]: 'products.create',
  [channel.PRODUCT_GET_BY_BARCODE]: 'products.view',
  [channel.PRODUCT_GET_BY_ID]: 'products.view',
  [channel.PRODUCT_LIST]: 'products.view',
  [channel.PRODUCT_SET_ACTIVE]: 'products.activate',
  [channel.PRODUCT_DELETE]: 'products.activate',
  [channel.PRODUCT_UPDATE]: 'products.editDraft',
  [channel.PURCHASE_CALCULATE]: 'purchase.view',
  [channel.PURCHASE_CANCEL]: 'purchase.cancel',
  [channel.PURCHASE_CREATE_DRAFT]: 'purchase.create',
  [channel.PURCHASE_CSV]: 'purchase.import',
  [channel.PURCHASE_DASHBOARD]: 'purchase.view',
  [channel.PURCHASE_DELETE_DRAFT]: 'purchase.deleteDraft',
  [channel.PURCHASE_GET_BY_ID]: 'purchase.view',
  [channel.PURCHASE_LIST]: 'purchase.view',
  [channel.PURCHASE_POST]: 'purchase.post',
  [channel.PURCHASE_UPDATE_DRAFT]: 'purchase.editDraft',
  [channel.REPORT_PRODUCT_RATES]: 'reports.view',
  [channel.REPORT_WORKSPACE_DOCUMENT]: 'reports.view',
  [channel.REPORT_WORKSPACE_EXPORT]: 'reports.export',
  [channel.FINANCE_SAVE]: 'reports.viewFinancialReports',
  [channel.REPORT_WORKSPACE_READ]: 'reports.view',
  [channel.SALES_CREATE_DRAFT]: 'salesInvoices.create',
  [channel.SALES_DASHBOARD]: 'dashboard.view',
  [channel.SALES_DELETE_DRAFT]: 'salesInvoices.deleteDraft',
  [channel.SALES_GET_DRAFT]: 'salesInvoices.view',
  [channel.SALES_HISTORY]: 'salesInvoices.view',
  [channel.SALES_HOLD_BILL]: 'salesInvoices.editDraft',
  [channel.SALES_LIST_DRAFTS]: 'salesInvoices.view',
  [channel.SALES_ORDER]: 'salesInvoices.view',
  [channel.SALES_ORDER_CSV]: 'salesOrders.import',
  [channel.SALES_RESUME_BILL]: 'salesInvoices.editDraft',
  [channel.SALES_RETURN_CANCEL]: 'salesReturns.cancel',
  [channel.SALES_RETURN_CREATE_DRAFT]: 'salesReturns.create',
  [channel.SALES_RETURN_DELETE_DRAFT]: 'salesReturns.deleteDraft',
  [channel.SALES_RETURN_GET]: 'salesReturns.view',
  [channel.SALES_RETURN_LIST]: 'salesReturns.view',
  [channel.SALES_RETURN_POST]: 'salesReturns.post',
  [channel.SALES_RETURN_RETURNABLE_INVOICE]: 'salesReturns.view',
  [channel.SALES_RETURN_SEARCH_INVOICES]: 'salesReturns.view',
  [channel.SALES_RETURN_UPDATE_DRAFT]: 'salesReturns.editDraft',
  [channel.SALES_SAVE_DRAFT]: 'salesInvoices.editDraft',
  [channel.SHOP_CREATE]: 'companyProfile.create',
  [channel.SHOP_GET]: 'companyProfile.view',
  [channel.STOCK_LOCATION_LIST]: 'branches.view',
  [channel.STOCK_LOCATION_DETAIL]: 'stockLocations.view',
  [channel.STOCK_LOCATION_CREATE]: 'stockLocations.create',
  [channel.STOCK_LOCATION_UPDATE]: 'stockLocations.edit',
  [channel.STOCK_LOCATION_TOGGLE_ACTIVE]: 'stockLocations.deactivate',
  [channel.STOCK_LOCATION_SET_DEFAULT]: 'stockLocations.setDefault',
  [channel.STOCK_LOCATION_CONTEXT_SELECT]: 'branches.view',
  [channel.SUPPLIER_CREATE]: 'suppliers.create',
  [channel.SUPPLIER_GET_BY_ID]: 'suppliers.view',
  [channel.SUPPLIER_LIST]: 'suppliers.view',
  [channel.SUPPLIER_OUTSTANDING]: 'suppliers.view',
  [channel.SUPPLIER_SET_ACTIVE]: 'suppliers.activate',
  [channel.SUPPLIER_UPDATE]: 'suppliers.editDraft',
  [channel.TAX_RATE_LIST]: 'products.view',
  [channel.UNIT_CREATE]: 'products.create',
  [channel.UNIT_LIST]: 'products.view',
  [channel.UNIT_UPDATE]: 'products.editDraft',
};

const saleOrderActions: Readonly<Record<string, Capability>> = {
  list: 'salesOrders.view', monthly:'salesOrders.view', get: 'salesOrders.view', preview: 'salesOrders.view',
};
const bankingActions: Readonly<Record<string, Capability>> = {
  list: 'banking.view', account: 'banking.manageSettings', payment: 'banking.post',
  reconcile: 'banking.editDraft', reverse: 'banking.reverse',
};
const notesActions: Readonly<Record<string, string>> = {
  list: 'view', draft: 'create', post: 'post', reverse: 'reverse',
};

function lookup<T>(record: Readonly<Record<string, T>>, key: unknown): T | undefined {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

export function capabilityFor(registeredChannel: string, payload: unknown): Capability | undefined {
  const request = typeof payload === 'object' && payload !== null ? payload as Record<string, unknown> : {};
  switch (registeredChannel) {
    case channel.SALES_ORDER:
      if (request.action === 'save' || request.action === 'quickCsv') return request.id === undefined ? 'salesOrders.create' : 'salesOrders.editDraft';
      if (request.action === 'advance') {
        if (request.status === 'CONFIRMED') return 'salesOrders.confirm';
        if (request.status === 'INVOICED') return 'salesOrders.post';
        if (request.status === 'CANCELLED') return 'salesOrders.cancel';
        if (request.status === 'DISPATCHED' || request.status === 'CLOSED') return 'salesOrders.post';
        return undefined;
      }
      return lookup(saleOrderActions, request.action);
    case channel.STOCK_TRANSFER:
      return lookup({locations:'stockTransfers.view',list:'stockTransfers.view',products:'stockTransfers.view',get:'stockTransfers.view',create:'stockTransfers.create',edit:'stockTransfers.editDraft',csv:'stockTransfers.import',stock:'stockTransfers.view',confirm:'stockTransfers.confirm',dispatch:'stockTransfers.post',receive:'stockTransfers.post',cancel:'stockTransfers.cancel',reverse:'stockTransfers.reverse',discrepancy:'stockTransfers.discrepancy',report:'stockTransfers.view',damageLocations:'stockTransfers.view',settle:'stockTransfers.post'} as const,request.action);
    case channel.DISTRIBUTOR_RULES:
      return lookup({scheme:'purchase.view',commission:'reports.viewFinancialReports',moq:'inventory.view'} as const,request.kind);
    case channel.BANKING_WORKSPACE:
      return lookup(bankingActions, request.action);
    case channel.DMS_COMMERCIAL_NOTES: {
      const action = lookup(notesActions, request.action);
      const feature = request.kind === 'CREDIT' ? 'creditNotes' : request.kind === 'DEBIT' ? 'debitNotes' : undefined;
      return action && feature ? `${feature}.${action}` : undefined;
    }
    case channel.STOCK_LOCATION_TOGGLE_ACTIVE:
      return request.isActive === true ? 'stockLocations.activate' : 'stockLocations.deactivate';
    default:
      return lookup(byChannel, registeredChannel);
  }
}

export const implementedFeatures = [...new Set([
  ...Object.values(byChannel).map(capability => capability.split('.')[0] as FeatureId), 'debitNotes' as const, 'outstanding' as const,
])];

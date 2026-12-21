import { guardedOperation } from './reset-maintenance-gate';
import { getDatabaseConnection } from '../database/database-connection';
import { ROLE_TEMPLATES, overviewPermissions } from '../../shared/models/feature-control';
import type { Capability } from '../../shared/models/feature-control';
import { capabilityFor } from './business-capabilities';
import { featureAccessAllowed } from '../services/feature-control.service';
import { branchContextService } from '../services/branch-context.service';
import { app, ipcMain, IpcMainInvokeEvent } from 'electron';
import path from 'path';
import { pathToFileURL } from 'url';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { getDmsSession } from '../services/dms-session.service';
import { assertCustomerVisible, resolveCustomerFinanceScope, resolveSalesOrderScope } from '../services/sales-order-scope.service';
import { authorizeWorkbookExport } from '../services/workbook-export-access.service';
import { logError } from '../utils/logger';

export function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url;
  if (!url) {
    logError('Security Alert', new Error('IPC request received with missing senderFrame URL.'));
    return false;
  }

  if (event.senderFrame !== event.sender.mainFrame) return false;
  let origin: URL;
  try { origin = new URL(url); } catch { return false; }
  const application = pathToFileURL(path.join(app.getAppPath(), 'dist', 'index.html'));
  if (!app.isPackaged && origin.origin === 'http://localhost:5173') return true;
  if (origin.protocol === 'file:' && origin.pathname === application.pathname && origin.host === application.host) return true;

  logError('Security Alert', new Error('Unauthorized IPC sender blocked.'));
  return false;
}

const bankingChannels = new Set<string>([
  IPC_CHANNELS.DMS_ACCOUNTS,
  IPC_CHANNELS.SHOP_GET, IPC_CHANNELS.SALES_HISTORY,
  IPC_CHANNELS.CUSTOMER_LIST, IPC_CHANNELS.CUSTOMER_LEDGER, IPC_CHANNELS.CUSTOMER_OUTSTANDING,
  IPC_CHANNELS.SUPPLIER_LIST, IPC_CHANNELS.SUPPLIER_OUTSTANDING, IPC_CHANNELS.BANKING_WORKSPACE,
  IPC_CHANNELS.BRANCH_LIST, IPC_CHANNELS.BRANCH_CONTEXT_GET, IPC_CHANNELS.BRANCH_CONTEXT_SELECT,
  IPC_CHANNELS.STOCK_LOCATION_LIST,
]);

const orderBranchChannels = new Set<string>([
  IPC_CHANNELS.DOCUMENT_ORDER_OUTPUT,
  IPC_CHANNELS.DOCUMENT_SETTINGS_GET, IPC_CHANNELS.DOCUMENT_SETTINGS_SAVE,
  IPC_CHANNELS.BRANCH_LIST,
  IPC_CHANNELS.BRANCH_CONTEXT_GET,
  IPC_CHANNELS.BRANCH_CONTEXT_SELECT,
  IPC_CHANNELS.STOCK_LOCATION_LIST,
  IPC_CHANNELS.STOCK_LOCATION_CONTEXT_SELECT,
]);

const companyContextChannels = new Set<string>([
  IPC_CHANNELS.PRICE_BOOK_LIST,IPC_CHANNELS.PRICE_BOOK_PRICES,IPC_CHANNELS.PRICE_BOOK_CREATE,IPC_CHANNELS.PRICE_BOOK_IMPORT,IPC_CHANNELS.PRICE_BOOK_ITEM_SAVE,IPC_CHANNELS.PRICE_BOOK_EXPORT,
  IPC_CHANNELS.STANDARD_DASHBOARD,
  IPC_CHANNELS.DMS_ACCESS,
  ...orderBranchChannels,
  IPC_CHANNELS.BRANCH_CREATE, IPC_CHANNELS.BRANCH_UPDATE, IPC_CHANNELS.BRANCH_TOGGLE_ACTIVE,
  IPC_CHANNELS.STOCK_LOCATION_DETAIL, IPC_CHANNELS.STOCK_LOCATION_CREATE, IPC_CHANNELS.STOCK_LOCATION_UPDATE,
  IPC_CHANNELS.STOCK_LOCATION_TOGGLE_ACTIVE, IPC_CHANNELS.STOCK_LOCATION_SET_DEFAULT,
  IPC_CHANNELS.DMS_USERS, IPC_CHANNELS.DMS_CUSTOM_ROLES, IPC_CHANNELS.DMS_FEATURE_CONTROL, IPC_CHANNELS.LOCAL_SHOPS_CREATE,
  IPC_CHANNELS.APP_GET_INFO, IPC_CHANNELS.DB_STATUS,
  IPC_CHANNELS.SHOP_GET, IPC_CHANNELS.SHOP_CREATE,
  IPC_CHANNELS.TRANSACTION_RESET, IPC_CHANNELS.NUMBER_SERIES_GET, IPC_CHANNELS.NUMBER_SERIES_SAVE,
]);

const branchPurchaseReads = new Set<string>([
 IPC_CHANNELS.PURCHASE_LIST, IPC_CHANNELS.PURCHASE_GET_BY_ID, IPC_CHANNELS.PURCHASE_DASHBOARD,
 IPC_CHANNELS.SUPPLIER_LIST, IPC_CHANNELS.SUPPLIER_GET_BY_ID, IPC_CHANNELS.SUPPLIER_OUTSTANDING,
]);
const branchPurchaseWrites = new Set<string>([
 IPC_CHANNELS.PURCHASE_CREATE_DRAFT, IPC_CHANNELS.PURCHASE_UPDATE_DRAFT, IPC_CHANNELS.PURCHASE_DELETE_DRAFT,
 IPC_CHANNELS.PURCHASE_CALCULATE, IPC_CHANNELS.PURCHASE_POST, IPC_CHANNELS.PURCHASE_CANCEL, IPC_CHANNELS.PURCHASE_CSV,
]);
const purchaseMasterReads = new Set<string>([IPC_CHANNELS.PRODUCT_LIST, IPC_CHANNELS.TAX_RATE_LIST, IPC_CHANNELS.UNIT_LIST]);
// Only operations whose service and queries have been migrated may bypass the Main-only gate.
const branchInventoryReads = new Set<string>([
  IPC_CHANNELS.MOQ_REORDER, IPC_CHANNELS.INVENTORY_SUMMARY, IPC_CHANNELS.INVENTORY_PRODUCT_STOCK,
  IPC_CHANNELS.INVENTORY_MOVEMENTS, IPC_CHANNELS.INVENTORY_DASHBOARD, IPC_CHANNELS.INVENTORY_INTELLIGENCE,
]);
const branchInventoryWrites = new Set<string>([
  IPC_CHANNELS.OPENING_DATES, IPC_CHANNELS.INVENTORY_POST_OPENING, IPC_CHANNELS.INVENTORY_POST_ADJUSTMENT,
  IPC_CHANNELS.INVENTORY_POST_DAMAGE, IPC_CHANNELS.INVENTORY_POST_EXPIRY,
  IPC_CHANNELS.INVENTORY_POST_LOSS, IPC_CHANNELS.INVENTORY_REVERSE,
]);

const branchSalesReads = new Set<string>([
  IPC_CHANNELS.SALES_HISTORY, IPC_CHANNELS.SALES_GET_DRAFT, IPC_CHANNELS.SALES_LIST_DRAFTS,
  IPC_CHANNELS.SALES_DASHBOARD, IPC_CHANNELS.POS_SEARCH_PRODUCTS, IPC_CHANNELS.POS_RESOLVE_BARCODE,
  IPC_CHANNELS.POS_LIST_HELD, IPC_CHANNELS.POS_GET_DRAFT,
  IPC_CHANNELS.SALES_RETURN_LIST, IPC_CHANNELS.SALES_RETURN_GET,
  IPC_CHANNELS.SALES_RETURN_SEARCH_INVOICES, IPC_CHANNELS.SALES_RETURN_RETURNABLE_INVOICE,
  IPC_CHANNELS.CUSTOMER_LEDGER, IPC_CHANNELS.CUSTOMER_OUTSTANDING, IPC_CHANNELS.CUSTOMER_PAYMENT_OPTIONS,
]);
const branchSalesWrites = new Set<string>([
  IPC_CHANNELS.SALES_CREATE_DRAFT, IPC_CHANNELS.SALES_SAVE_DRAFT, IPC_CHANNELS.SALES_HOLD_BILL,
  IPC_CHANNELS.SALES_RESUME_BILL, IPC_CHANNELS.SALES_DELETE_DRAFT,
  IPC_CHANNELS.POS_REPRICE_CART, IPC_CHANNELS.POS_CREATE_DRAFT, IPC_CHANNELS.POS_SAVE_DRAFT,
  IPC_CHANNELS.POS_ADD_LINE, IPC_CHANNELS.POS_UPDATE_LINE, IPC_CHANNELS.POS_REMOVE_LINE,
  IPC_CHANNELS.POS_HOLD_BILL, IPC_CHANNELS.POS_RESUME_BILL, IPC_CHANNELS.POS_DELETE_DRAFT,
  IPC_CHANNELS.POS_POST_SALE, IPC_CHANNELS.POS_CALCULATE_CART, IPC_CHANNELS.POS_RECEIVE_PAYMENT,
  IPC_CHANNELS.POS_CANCEL_SALE, IPC_CHANNELS.SALES_RETURN_CREATE_DRAFT, IPC_CHANNELS.SALES_RETURN_UPDATE_DRAFT,
  IPC_CHANNELS.SALES_RETURN_DELETE_DRAFT, IPC_CHANNELS.SALES_RETURN_POST, IPC_CHANNELS.SALES_RETURN_CANCEL,
  IPC_CHANNELS.CUSTOMER_RECORD_PAYMENT,
]);
const salesMasterReads = new Set<string>([
  IPC_CHANNELS.CUSTOMER_LIST, IPC_CHANNELS.CUSTOMER_GET_BY_ID, IPC_CHANNELS.PRODUCT_LIST,
  IPC_CHANNELS.PRODUCT_GET_BY_ID, IPC_CHANNELS.PRODUCT_GET_BY_BARCODE, IPC_CHANNELS.UNIT_LIST,
  IPC_CHANNELS.TAX_RATE_LIST,
]);
const customerFinanceById = new Set<string>([
  IPC_CHANNELS.CUSTOMER_GET_BY_ID, IPC_CHANNELS.CUSTOMER_LEDGER, IPC_CHANNELS.CUSTOMER_OUTSTANDING,
  IPC_CHANNELS.CUSTOMER_PAYMENT_OPTIONS, IPC_CHANNELS.CUSTOMER_RECORD_PAYMENT,
]);

export function authorizeFinancialReport(senderId: number, capability: Capability) {
  const user = getDmsSession(senderId).user;
  if (!user || user.mustChangePassword || !featureAccessAllowed(user, capability) ||
      (capability.startsWith('reports.') && !featureAccessAllowed(user, 'reports.view')) ||
      ((user.standardRole || user.role !== 'ADMIN') && !(['reports.viewFinancialReports', 'reports.viewProfitMargin',
        'reports.viewStockValuation'] as const).every(right => featureAccessAllowed(user, right)))) {
    throw new Error('Financial report access is required.');
  }
  if (capability === 'dashboard.view' && (user.standardRole || user.role !== 'ADMIN') &&
      !overviewPermissions.every(right => featureAccessAllowed(user, right))) {
    throw new Error('Dashboard financial data is restricted.');
  }
  if (user.standardRole && !featureAccessAllowed(user,'salesOrders.viewAll')) throw new Error('Branch-wide sales order access required.');
  if (resolveCustomerFinanceScope(user) !== undefined) throw new Error('These reports require branch-wide sales visibility.');
  const scope=branchContextService.requireInventoryScope(senderId);
  // Unallocated account balances cannot be narrowed to individual warehouses.
  if(user.standardRole || user.role!=='ADMIN') {
    const allowed=scope.locationIds??[];
    const all=getDatabaseConnection().prepare('SELECT id FROM StockLocation WHERE branchId IN (SELECT value FROM json_each(?))').all(JSON.stringify(scope.branchIds)) as {id:string}[];
    if(all.some(l=>!allowed.includes(l.id)))throw new Error('Financial reports require all-location visibility within the selected branch.');
  }
  return { user, scope };
}

export function handleBusinessIpc(
  channel: string,
  listener: Parameters<typeof ipcMain.handle>[1],
): void {
  ipcMain.handle(channel, (event, ...args) => guardedOperation(() => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    const session = getDmsSession(event.sender.id);
    const role = session.user?.role;
    const restricted = !!session.user?.standardRole || role !== 'ADMIN';
    if (session.user?.mustChangePassword) return { success: false, error: 'Change your temporary password to continue.' };
    if (session.enabled && !role) return { success: false, error: 'Sign in to this company to continue.' };
    const capability = capabilityFor(channel, args[0]);
    try {
      if (!capability || !session.user || !featureAccessAllowed(session.user, capability)) {
        return { success: false, error: 'Your role does not have access to this action.' };
      }
      if (restricted && channel === IPC_CHANNELS.SALES_DASHBOARD) {
        authorizeFinancialReport(event.sender.id, 'dashboard.view');
      }
      if (session.user.standardRole && (channel === IPC_CHANNELS.DMS_CUSTOM_ROLES || channel === IPC_CHANNELS.DMS_FEATURE_CONTROL)) {
        return {success:false,error:'Legacy access configuration is closed.'};
      }
      if (session.user.customRoleId || session.user.standardRole) {
        const user = session.user;
        if (channel === IPC_CHANNELS.SALES_ORDER && args[0]?.action === 'quickCsv' && !featureAccessAllowed(user, 'salesOrders.import')) {
          return { success: false, error: 'Order import access is required.' };
        }
      }
      if (channel === IPC_CHANNELS.PURCHASE_CSV && ((args[0]?.importDrafts && !featureAccessAllowed(session.user,'purchase.create')) || (args[0]?.postPurchases && !featureAccessAllowed(session.user,'purchase.post')))) return {success:false,error:'Purchase submission access required.'};
      if (channel === IPC_CHANNELS.SALES_ORDER_CSV && args[0]?.importDrafts === true &&
          !featureAccessAllowed(session.user, 'salesOrders.create')) {
        return { success: false, error: 'You do not have permission to create sales drafts.' };
      }
      const locationAdmin = session.user.standardRole==='COMPANY_ADMIN' && [
        IPC_CHANNELS.STOCK_LOCATION_DETAIL, IPC_CHANNELS.STOCK_LOCATION_UPDATE, IPC_CHANNELS.STOCK_LOCATION_CREATE,
        IPC_CHANNELS.STOCK_LOCATION_TOGGLE_ACTIVE, IPC_CHANNELS.STOCK_LOCATION_SET_DEFAULT,
      ].some(c=>c===channel);
      if (session.user.assignedBankAccountsOnly && !locationAdmin &&
          !orderBranchChannels.has(channel) && channel !== IPC_CHANNELS.BANKING_WORKSPACE && channel !== IPC_CHANNELS.SHOP_GET) {
        return { success: false, error: 'This operation requires company-wide banking access.' };
      }
      if (restricted && !bankingSensitiveAccess(channel, args[0]).every(right => featureAccessAllowed(session.user!, right))) {
        return { success: false, error: 'Your role does not have access to the financial information required for this action.' };
      }
    } catch {
      return { success: false, error: 'Company authorization is unavailable.' };
    }
    if (channel === IPC_CHANNELS.DATA_EXPORT) {
      try { authorizeWorkbookExport(event.sender.id, args[0]?.scope); }
      catch (error) { return { success: false, error: error instanceof Error ? error.message : 'Export authorization is unavailable.' }; }
    } else if (branchInventoryReads.has(channel) || branchInventoryWrites.has(channel) || (channel===IPC_CHANNELS.DISTRIBUTOR_RULES && args[0]?.kind==='moq')) {
      try {
        if (!session.user || !featureAccessAllowed(session.user, 'inventory.view') ||
            (restricted && !featureAccessAllowed(session.user, 'inventory.viewValuation'))) {
          return { success: false, error: 'Inventory and stock valuation access are required.' };
        }
        // Explicit bulk location is validated by its inventory handler; do not require a global location selection.
        const explicitBulk = [IPC_CHANNELS.INVENTORY_POST_ADJUSTMENT,IPC_CHANNELS.INVENTORY_POST_DAMAGE,IPC_CHANNELS.INVENTORY_POST_EXPIRY,IPC_CHANNELS.INVENTORY_POST_LOSS].some(c=>c===channel) && Array.isArray(args[0]?.lines) && typeof args[0]?.stockLocationId === 'string';
        branchContextService.requireInventoryScope(event.sender.id, branchInventoryWrites.has(channel) && !explicitBulk);
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'Inventory branch authorization is unavailable.' };
      }
    } else if (channel === IPC_CHANNELS.STOCK_TRANSFER) {
      try {
        if (!session.user || !featureAccessAllowed(session.user, 'stockTransfers.view') ||
            !featureAccessAllowed(session.user, 'inventory.view') ||
            (restricted && ((!session.user.standardRole && !session.user.customRoleId) || session.user.assignedStockLocationsOnly ||
              !featureAccessAllowed(session.user, 'inventory.viewValuation')))) {
          throw new Error('Stock transfer and inventory access required.');
        }
        const transferWrite = capability !== 'stockTransfers.view' && capability !== 'stockTransfers.import';
        branchContextService.requireInventoryScope(event.sender.id, restricted && transferWrite);
      } catch(error){return {success:false,error:error instanceof Error?error.message:'Transfer authorization unavailable.'};}
    } else if (branchSalesReads.has(channel) || branchSalesWrites.has(channel) || salesMasterReads.has(channel) ||
        channel === IPC_CHANNELS.SALES_ORDER || channel === IPC_CHANNELS.SALES_ORDER_CSV ||
        channel === IPC_CHANNELS.DMS_COMMERCIAL_NOTES || (channel === IPC_CHANNELS.DMS_ACCOUNTS && args[0]?.party === 'customer')) {
      try {
        const write = branchSalesWrites.has(channel) || channel === IPC_CHANNELS.SALES_ORDER_CSV ||
          (channel === IPC_CHANNELS.SALES_ORDER && !['list', 'get','monthly'].includes(args[0]?.action)) ||
          (channel === IPC_CHANNELS.DMS_COMMERCIAL_NOTES && args[0]?.action !== 'list');
        const scope = branchContextService.requireInventoryScope(event.sender.id, write);
        if (write && args[0]?.branchId !== undefined && args[0].branchId !== scope.writeBranchId) {
          throw new Error('Requested branch does not match the active branch.');
        }
        const user = session.user!;
        const visibility = resolveSalesOrderScope(user);
        if (customerFinanceById.has(channel)) {
          const customerId = channel === IPC_CHANNELS.CUSTOMER_LEDGER || channel === IPC_CHANNELS.CUSTOMER_RECORD_PAYMENT
            ? args[0]?.customerId : args[0];
          assertCustomerVisible(resolveCustomerFinanceScope(user), customerId);
        }
        if ((visibility.ownerUserIds !== undefined || visibility.customerIds !== undefined) &&
            (branchSalesReads.has(channel) || branchSalesWrites.has(channel)) && !customerFinanceById.has(channel) &&
            !(user.roleTemplate === 'POS_CASHIER' && channel.startsWith('pos:'))) {
          throw new Error('This operation requires branch-wide sales visibility.');
        }
      } catch (error) { return { success: false, error: error instanceof Error ? error.message : 'Sales branch authorization is unavailable.' }; }
    } else if (channel === IPC_CHANNELS.BANKING_WORKSPACE) {
      try { branchContextService.requireInventoryScope(event.sender.id, args[0]?.action !== 'list'); }
      catch (error) { return { success:false,error:error instanceof Error ? error.message : 'Banking branch authorization is unavailable.' }; }
    } else if (channel === IPC_CHANNELS.FINANCE_SAVE || channel === IPC_CHANNELS.DMS_REPORT || channel === IPC_CHANNELS.REPORT_WORKSPACE_READ ||
        channel === IPC_CHANNELS.REPORT_WORKSPACE_EXPORT || channel === IPC_CHANNELS.REPORT_WORKSPACE_DOCUMENT) {
      try {
        authorizeFinancialReport(event.sender.id, capability!);
      } catch (error) { return { success: false, error: error instanceof Error ? error.message : 'Report branch authorization is unavailable.' }; }
    } else if (branchPurchaseReads.has(channel) || branchPurchaseWrites.has(channel) ||
        (purchaseMasterReads.has(channel) && session.user && featureAccessAllowed(session.user,'purchase.view')) ||
        (channel === IPC_CHANNELS.DMS_ACCOUNTS && args[0]?.party === 'supplier')) {
      try {
        const scope = branchContextService.requireInventoryScope(event.sender.id, branchPurchaseWrites.has(channel));
        if (branchPurchaseWrites.has(channel) && args[0]?.branchId !== undefined && args[0].branchId !== scope.writeBranchId)
          throw new Error('Requested branch does not match the active branch.');
        if (capability?.startsWith('purchase.') && restricted &&
          (!featureAccessAllowed(session.user!, 'products.viewPurchasePrice') || !featureAccessAllowed(session.user!, 'outstanding.supplierBalance')))
          throw new Error('Purchase price and supplier balance access are required.');
      } catch (error) { return { success:false,error:error instanceof Error ? error.message : 'Purchase branch authorization is unavailable.' }; }
    } else if (!companyContextChannels.has(channel)) {
      try {
        branchContextService.assertLegacyOperations(event.sender.id);
        if ([IPC_CHANNELS.CUSTOMER_UPDATE, IPC_CHANNELS.CUSTOMER_SET_ACTIVE, IPC_CHANNELS.CUSTOMER_POST_OPENING].some(value => value === channel)) {
          const customerId = channel === IPC_CHANNELS.CUSTOMER_POST_OPENING ? args[0]?.customerId : args[0]?.id;
          assertCustomerVisible(resolveCustomerFinanceScope(session.user!), customerId);
        }
      } catch {
        return { success: false, error: 'This operation is only available in the Main Branch context.' };
      }
    }
    if (session.user && (session.user.standardRole || Boolean(session.user.customRoleId) || ROLE_TEMPLATES[session.user.roleTemplate].surface === 'WORKSPACE')) {
      const user = session.user;
      if ((channel === IPC_CHANNELS.CUSTOMER_GET_BY_ID && user.roleTemplate === 'POS_CASHIER') ||
          (user.roleTemplate === 'POS_CASHIER' && !posCashierChannelAllowed(channel, args[0], user.userId))) {
        return { success: false, error: 'This record is outside your workspace access.' };
      }
      if (channel === IPC_CHANNELS.PURCHASE_CSV) {
        const request = args[0] as { importDrafts?: boolean; postPurchases?: boolean } | undefined;
        if ((request?.importDrafts && !featureAccessAllowed(user, 'purchase.create')) ||
            (request?.postPurchases && !featureAccessAllowed(user, 'purchase.post'))) {
          return { success: false, error: 'You do not have permission to create or post these purchases.' };
        }
      }
      if (capability?.startsWith('purchase.') && !featureAccessAllowed(user, 'products.viewPurchasePrice')) {
        return { success: false, error: 'This purchase response requires purchase price access.' };
      }
      if ((capability.startsWith('inventory.') || capability.startsWith('stockAdjustments.')) &&
          !featureAccessAllowed(user, 'inventory.viewValuation')) {
        return { success: false, error: 'This inventory response requires stock valuation access.' };
      }
      if (capability?.startsWith('reports.') &&
          (!featureAccessAllowed(user, 'reports.viewFinancialReports') ||
            !featureAccessAllowed(user, 'reports.viewProfitMargin') ||
            !featureAccessAllowed(user, 'reports.viewStockValuation'))) {
        return { success: false, error: 'This report requires access to the financial fields it contains.' };
      }
      const limitedLookups = new Set<string>([IPC_CHANNELS.CUSTOMER_LIST, IPC_CHANNELS.SHOP_GET, IPC_CHANNELS.APP_GET_INFO, IPC_CHANNELS.SUPPLIER_LIST, IPC_CHANNELS.SUPPLIER_GET_BY_ID]);
      const productLookup = channel === IPC_CHANNELS.PRODUCT_LIST || channel === IPC_CHANNELS.PRODUCT_GET_BY_ID ||
        channel === IPC_CHANNELS.PRODUCT_GET_BY_BARCODE;
      if (limitedLookups.has(channel) || (productLookup && !featureAccessAllowed(user, 'products.viewPurchasePrice'))) {
        return Promise.resolve(listener(event, ...args)).then(result => limitOrderLookup(channel, result));
      }
      return listener(event, ...args);
    }
    if (role === 'ADMIN') return listener(event, ...args);
    if (role === 'BANKING' && bankingChannels.has(channel)) {
      if (channel === IPC_CHANNELS.CUSTOMER_LIST || channel === IPC_CHANNELS.SHOP_GET) {
        return Promise.resolve(listener(event, ...args)).then(result => limitOrderLookup(channel, result));
      }
      if (channel === IPC_CHANNELS.SALES_HISTORY) {
        return listener(event, { ...args[0], status: 'POSTED' });
      }
      return listener(event, ...args);
    }
    if (role === 'ORDER_CREATION') {
      if (orderBranchChannels.has(channel)) return listener(event, ...args);
      if (channel === IPC_CHANNELS.CUSTOMER_LIST || channel === IPC_CHANNELS.PRODUCT_LIST ||
          channel === IPC_CHANNELS.PRODUCT_GET_BY_ID || channel === IPC_CHANNELS.SHOP_GET) {
        return Promise.resolve(listener(event, ...args)).then(result => limitOrderLookup(channel, result));
      }
      if (channel === IPC_CHANNELS.PURCHASE_CSV && ((args[0]?.importDrafts && !featureAccessAllowed(session.user,'purchase.create')) || (args[0]?.postPurchases && !featureAccessAllowed(session.user,'purchase.post')))) return {success:false,error:'Purchase submission access required.'};
      if (channel === IPC_CHANNELS.SALES_ORDER_CSV) return listener(event, ...args);
      if (channel === IPC_CHANNELS.SALES_ORDER &&
          (['list', 'get','monthly', 'preview', 'save', 'quickCsv'].includes(args[0]?.action) ||
           (args[0]?.action === 'advance' && args[0]?.status === 'CONFIRMED'))) {
        return listener(event, ...args);
      }
    }
    return { success: false, error: 'Your role does not have access to this action.' };
  }));
}

function limitOrderLookup(channel: string, value: { success?: boolean; data?: Record<string, unknown> }) {
  if (!value.success || !value.data) return value;
  const supplierKeys = ['id', 'supplierCode', 'name', 'phone', 'gstNumber', 'email', 'address', 'state', 'city', 'postalCode',
    'billingAddressLine1', 'billingAddressLine2', 'shippingAddressLine1', 'shippingAddressLine2', 'paymentTermsDays', 'isActive'];
  const keys = channel === IPC_CHANNELS.APP_GET_INFO ? ['dbStatus']
    : channel === IPC_CHANNELS.SUPPLIER_LIST || channel === IPC_CHANNELS.SUPPLIER_GET_BY_ID ? supplierKeys
    : channel === IPC_CHANNELS.CUSTOMER_LIST
    ? ['id', 'customerCode', 'name', 'phone', 'gstNumber', 'address', 'city', 'state', 'pincode', 'defaultDiscountPercent', 'paymentTermsDays', 'customerType', 'isActive', 'isWalkIn', 'updatedAt']
    : channel === IPC_CHANNELS.SHOP_GET
      ? ['id', 'name', 'address', 'billingAddress', 'shippingAddress', 'gstNumber', 'freightEnabled', 'freightTaxTreatment',
        'freightSacCode', 'freightUom', 'freightGstRate', 'merchantUpiId', 'allowNegativeStockGlobally']
      : ['id', 'productCode', 'name', 'sellingPrice', 'unitShortName', 'hsnSacCode', 'taxRate', 'weight', 'weightUnit', 'allowedUoms', 'printName', 'description', 'sku', 'barcodes', 'mrp', 'categoryName',
        'brandName', 'unitName', 'productType', 'isActive', 'updatedAt', 'createdAt', 'version', 'locationStock', 'primaryBarcode', 'trackInventory'];
  const pick = (row: Record<string, unknown>) => Object.fromEntries(keys.map(key => [key, row[key]]));
  if (Array.isArray(value.data.items)) {
    return { success: true, data: { pagination: value.data.pagination, items: value.data.items.map(pick) } };
  }
  return { success: true, data: pick(value.data) };
}

function bankingSensitiveAccess(channel: string, payload: unknown): Capability[] {
  if (channel === IPC_CHANNELS.REPORT_PRODUCT_RATES) return ['products.viewPurchasePrice', 'priceBooks.view'];
  if (channel === IPC_CHANNELS.DMS_COMMERCIAL_NOTES || channel === IPC_CHANNELS.CUSTOMER_POST_OPENING) {
    return ['outstanding.customerBalance'];
  }
  if (channel === IPC_CHANNELS.DMS_ACCOUNTS) {
    const party = typeof payload === 'object' && payload !== null ? (payload as { party?: unknown }).party : undefined;
    return party === 'customer' ? ['outstanding.customerBalance'] : ['outstanding.supplierBalance'];
  }
  if (channel === IPC_CHANNELS.SALES_HISTORY || channel === IPC_CHANNELS.CUSTOMER_LEDGER ||
      channel === IPC_CHANNELS.CUSTOMER_OUTSTANDING || channel === IPC_CHANNELS.CUSTOMER_PAYMENT_OPTIONS ||
      channel === IPC_CHANNELS.CUSTOMER_GET_BY_ID || channel === IPC_CHANNELS.CUSTOMER_RECORD_PAYMENT) {
    return ['outstanding.customerBalance'];
  }
  if (channel === IPC_CHANNELS.SUPPLIER_OUTSTANDING || channel === IPC_CHANNELS.SUPPLIER_LIST || channel === IPC_CHANNELS.SUPPLIER_GET_BY_ID) return ['outstanding.supplierBalance'];
  return [];
}

const cashierChannels = new Set<string>([
  IPC_CHANNELS.POS_SEARCH_PRODUCTS, IPC_CHANNELS.POS_RESOLVE_BARCODE, IPC_CHANNELS.POS_LIST_HELD,
  IPC_CHANNELS.POS_CREATE_DRAFT, IPC_CHANNELS.POS_GET_DRAFT, IPC_CHANNELS.POS_SAVE_DRAFT,
  IPC_CHANNELS.POS_ADD_LINE, IPC_CHANNELS.POS_UPDATE_LINE, IPC_CHANNELS.POS_REMOVE_LINE,
  IPC_CHANNELS.POS_HOLD_BILL, IPC_CHANNELS.POS_RESUME_BILL, IPC_CHANNELS.POS_DELETE_DRAFT,
  IPC_CHANNELS.POS_REPRICE_CART, IPC_CHANNELS.POS_CALCULATE_CART, IPC_CHANNELS.POS_POST_SALE,
]);

function posCashierChannelAllowed(channel: string, payload: unknown, userId: string): boolean {
  if (!channel.startsWith('pos:')) return true;
  if (!cashierChannels.has(channel)) return false;
  if (typeof payload !== 'object' || payload === null) return false;
  const request = payload as { shopId?: unknown; id?: unknown; invoiceId?: unknown };
  const db = getDatabaseConnection();
  const company = db.prepare('SELECT id FROM Shop LIMIT 1').get() as { id: string } | undefined;
  if (!company || (request.shopId !== undefined && request.shopId !== company.id)) return false;
  const recordId = channel === IPC_CHANNELS.POS_REPRICE_CART ? request.invoiceId : request.id;
  if (recordId !== undefined) return typeof recordId === 'string' && Boolean(db.prepare(
    'SELECT 1 FROM SalesInvoice WHERE id = ? AND shopId = ? AND posOwnerUserId = ?',
  ).get(recordId, company.id, userId));
  return channel === IPC_CHANNELS.POS_CREATE_DRAFT || channel === IPC_CHANNELS.POS_LIST_HELD ||
    channel === IPC_CHANNELS.POS_SEARCH_PRODUCTS || channel === IPC_CHANNELS.POS_RESOLVE_BARCODE ||
    channel === IPC_CHANNELS.POS_CALCULATE_CART;
}

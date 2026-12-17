import { featureAccessAllowed } from '../services/feature-control.service';
import { branchContextService } from '../services/branch-context.service';
import { orderAccessScope } from '../services/live-access.service';
import { handleBusinessIpc, isTrustedSender } from './security';
import { IPC_CHANNELS, IPCResponse } from '../../shared/types/ipc';
import { logError, logInfo } from '../utils/logger';
import { SalesService } from '../services/sales.service';
import { SalesBarcodeResolutionService } from '../services/sales-barcode-resolution.service';
import { POSProductSearchService } from '../services/pos-product-search.service';
import { SalesOrderService } from '../services/sales-order.service';
import { SalesCsvService } from '../services/import/sales-csv.service';
import { SalesOrderRequest } from '../../shared/models/sales-order';
import { getDmsSession } from '../services/dms-session.service';
import { TransactionCsvRequest, TransactionCsvResult } from '../../shared/types/transaction-csv';

const orders = new SalesOrderService();
const ordersCsv = new SalesCsvService();

export function registerSalesIpc() {
  handleBusinessIpc(IPC_CHANNELS.SALES_ORDER, (event, request: SalesOrderRequest): IPCResponse<unknown> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const user = getDmsSession(event.sender.id).user;
      if (!user) throw new Error('Sign in to continue.');
      const scope = { canViewReturns:featureAccessAllowed(user,'salesReturns.view'), ...orderAccessScope(user, !['list','get','monthly'].includes(request.action)), branchScope: branchContextService.requireInventoryScope(event.sender.id, !['list', 'get','monthly'].includes(request.action)) };
      switch (request.action) {
        case 'list': {
          if (!Number.isSafeInteger(request.page) || request.page < 1 || request.page > 100000) throw new Error('Invalid page.');
          return { success: true, data: orders.list(request.search, request.page, request.status, scope,request.filters) };
        }
        case 'monthly': return {success:true,data:orders.monthly(request.year,scope)};
        case 'get':
          return { success: true, data: orders.get(request.id, scope) };
        case 'quickCsv':
          return {success:true,data:orders.quickCsv(request.csv,request.input,request.id,scope)};
        case 'preview': {
          if(request.fillAvailable) {
            if(!request.id || !featureAccessAllowed(user,'salesOrders.post')) throw Error('Invoice posting access required.');
            return {success:true,data:orders.availableToBill(request.id,scope)};
          }
          const { totalPaise, lines, calculated } = orders.preview(request.input, request.id, request.input.orderDate, scope);
          return { success: true, data: { totalPaise, lines, calculated } };
        }
        case 'save':
          return { success: true, data: orders.save(request.input, request.id, user.userId, user.username, scope) };
        case 'advance':
          if(request.closeBalance!==undefined && !featureAccessAllowed(user,'salesOrders.cancel'))
            throw Error('Order cancellation access required.');
          return { success: true, data: orders.advance(request.id, request.status, user.username, request.reason, user.userId, scope, request.selection, request.closeBalance) };
        default:
          throw new Error('Unknown sales order action.');
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Sales order action failed.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.SALES_ORDER_CSV, (event, request: TransactionCsvRequest): IPCResponse<TransactionCsvResult> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const user = getDmsSession(event.sender.id).user;
      if (!user) throw new Error('Sign in to continue.');
      return { success: true, data: ordersCsv.run(request, user.userId, user.username, { ...orderAccessScope(user,true), branchScope: branchContextService.requireInventoryScope(event.sender.id, true) }) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Sales order CSV processing failed.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.SALES_HISTORY, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const shopId = typeof payload?.shopId === 'string' ? payload.shopId.trim() : '';
      if (!shopId) return { success: false, error: 'Shop ID is required.' };
      const statuses = ['DRAFT', 'HELD', 'POSTED', 'CANCELLED'];
      const paymentStatuses = ['UNPAID', 'PARTIALLY_PAID', 'PAID'];
      if (payload.status && !statuses.includes(payload.status)) return { success: false, error: 'Invalid sale status.' };
      if (payload.paymentStatus && !paymentStatuses.includes(payload.paymentStatus)) return { success: false, error: 'Invalid payment status.' };
      const page = payload.page === undefined ? 1 : Number(payload.page);
      const pageSize = payload.pageSize === undefined ? 25 : Number(payload.pageSize);
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 200) {
        return { success: false, error: 'Invalid pagination.' };
      }
      const result = new SalesService(branchContextService.requireInventoryScope(event.sender.id)).listSalesHistory({
        shopId,
        dateFrom: typeof payload.dateFrom === 'string' && payload.dateFrom ? payload.dateFrom : undefined,
        dateTo: typeof payload.dateTo === 'string' && payload.dateTo ? payload.dateTo : undefined,
        invoiceNumber: typeof payload.invoiceNumber === 'string' && payload.invoiceNumber.trim() ? payload.invoiceNumber.trim() : undefined,
        customerId: typeof payload.customerId === 'string' && payload.customerId ? payload.customerId : undefined,
        paymentStatus: payload.paymentStatus || undefined,
        status: payload.status || undefined,
        page,
        pageSize,
      });
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC sales:history failed', err);
      return { success: false, error: err.message === 'SALE_NOT_FOUND' ? 'SALE_NOT_FOUND' : 'Failed to load sales history.' };
    }
  });

  // Existing Sales Draft (Phase 6.3)
  handleBusinessIpc(IPC_CHANNELS.SALES_CREATE_DRAFT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.shopId || !payload?.customerId) {
        return { success: false, error: 'Shop ID and Customer ID are required to create a draft.' };
      }
      logInfo('IPC Invoked: sales:createDraft');
      const draft = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).createDraft(String(payload.shopId), String(payload.customerId));
      return { success: true, data: draft };
    } catch (err: any) {
      logError('IPC sales:createDraft failed', err);
      return { success: false, error: err.message || 'Failed to create draft sales invoice.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.SALES_GET_DRAFT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      let id = '';
      let shopId: string | undefined;
      if (payload && typeof payload === 'object') {
        id = String(payload.id || '');
        shopId = payload.shopId ? String(payload.shopId) : undefined;
      } else {
        id = String(payload || '');
      }
      if (!id) return { success: false, error: 'Sales invoice ID is required.' };
      logInfo(`IPC Invoked: sales:getDraft for ID: ${id}`);
      const detail = new SalesService(branchContextService.requireInventoryScope(event.sender.id)).getDraft(id, shopId);
      return { success: true, data: detail };
    } catch (err: any) {
      logError('IPC sales:getDraft failed', err);
      return { success: false, error: err.message || 'Failed to retrieve sales invoice draft.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.SALES_LIST_DRAFTS, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const shopId = String(payload || '');
      if (!shopId) return { success: false, error: 'Shop ID is required to list drafts.' };
      logInfo(`IPC Invoked: sales:listDrafts for shop: ${shopId}`);
      const list = new SalesService(branchContextService.requireInventoryScope(event.sender.id)).listDrafts(shopId);
      return { success: true, data: list };
    } catch (err: any) {
      logError('IPC sales:listDrafts failed', err);
      return { success: false, error: err.message || 'Failed to list sales drafts.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.SALES_SAVE_DRAFT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const input = payload?.input;
      if (!id) return { success: false, error: 'Sales invoice ID is required.' };
      if (!input || typeof input !== 'object') {
        return { success: false, error: 'Invalid draft payload.' };
      }
      logInfo(`IPC Invoked: sales:saveDraft for ID: ${id}`);
      const updated = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).saveDraft(id, input);
      return { success: true, data: updated };
    } catch (err: any) {
      logError('IPC sales:saveDraft failed', err);
      return { success: false, error: err.message || 'Failed to save sales draft.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.SALES_HOLD_BILL, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      let id = '';
      let shopId: string | undefined;
      if (payload && typeof payload === 'object') {
        id = String(payload.id || '');
        shopId = payload.shopId ? String(payload.shopId) : undefined;
      } else {
        id = String(payload || '');
      }
      if (!id) return { success: false, error: 'Sales invoice ID is required.' };
      logInfo(`IPC Invoked: sales:holdBill for ID: ${id}`);
      new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).holdBill(id, shopId);
      return { success: true, data: null };
    } catch (err: any) {
      logError('IPC sales:holdBill failed', err);
      return { success: false, error: err.message || 'Failed to hold sales invoice.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.SALES_RESUME_BILL, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      let id = '';
      let shopId: string | undefined;
      if (payload && typeof payload === 'object') {
        id = String(payload.id || '');
        shopId = payload.shopId ? String(payload.shopId) : undefined;
      } else {
        id = String(payload || '');
      }
      if (!id) return { success: false, error: 'Sales invoice ID is required.' };
      logInfo(`IPC Invoked: sales:resumeBill for ID: ${id}`);
      new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).resumeBill(id, shopId);
      return { success: true, data: null };
    } catch (err: any) {
      logError('IPC sales:resumeBill failed', err);
      return { success: false, error: err.message || 'Failed to resume sales invoice.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.SALES_DELETE_DRAFT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      let id = '';
      let shopId: string | undefined;
      if (payload && typeof payload === 'object') {
        id = String(payload.id || '');
        shopId = payload.shopId ? String(payload.shopId) : undefined;
      } else {
        id = String(payload || '');
      }
      if (!id) return { success: false, error: 'Sales invoice ID is required.' };
      logInfo(`IPC Invoked: sales:deleteDraft for ID: ${id}`);
      new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).deleteDraft(id, shopId);
      return { success: true, data: null };
    } catch (err: any) {
      logError('IPC sales:deleteDraft failed', err);
      return { success: false, error: err.message || 'Failed to delete sales draft.' };
    }
  });

  // POS / Billing (Phase 6.4) IPC Handlers
  handleBusinessIpc(IPC_CHANNELS.POS_SEARCH_PRODUCTS, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.shopId) return { success: false, error: 'Shop ID is required.' };
      const result = new POSProductSearchService(branchContextService.requireInventoryScope(event.sender.id)).searchPOSProducts({
        shopId: String(payload.shopId),
        query: String(payload.query || ''),
        customerId: payload.customerId ? String(payload.customerId) : undefined,
        draftDate: payload.draftDate ? String(payload.draftDate) : undefined,
        page: payload.page ? Number(payload.page) : undefined,
        pageSize: payload.pageSize ? Number(payload.pageSize) : undefined,
      });
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC pos:searchProducts failed', err);
      return { success: false, error: err.message || 'Failed to search POS products.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_RESOLVE_BARCODE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.shopId || !payload?.barcode) {
        return { success: false, error: 'Shop ID and Barcode are required.' };
      }
      const result = new SalesBarcodeResolutionService(branchContextService.requireInventoryScope(event.sender.id)).resolveProductByBarcode({
        shopId: String(payload.shopId),
        barcode: String(payload.barcode),
        customerId: payload.customerId ? String(payload.customerId) : undefined,
        draftDate: payload.draftDate ? String(payload.draftDate) : undefined,
      });
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC pos:resolveBarcode failed', err);
      return { success: false, error: err.message || 'Failed to resolve barcode.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_LIST_HELD, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.shopId) return { success: false, error: 'Shop ID is required.' };
      const user = getDmsSession(event.sender.id).user;
      const list = new SalesService(branchContextService.requireInventoryScope(event.sender.id)).listHeldBillsForPOS(String(payload.shopId),
        user?.roleTemplate === 'POS_CASHIER' ? user.userId : undefined);
      return { success: true, data: list };
    } catch (err: any) {
      logError('IPC pos:listHeld failed', err);
      return { success: false, error: err.message || 'Failed to list held bills.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_REPRICE_CART, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.invoiceId || !payload?.customerId) {
        return { success: false, error: 'Invoice ID and Customer ID are required.' };
      }
      const result = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).repriceCartForCustomer(String(payload.invoiceId), String(payload.customerId));
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC pos:repriceCart failed', err);
      return { success: false, error: err.message || 'Failed to reprice cart.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_CREATE_DRAFT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.shopId || !payload?.customerId) {
        return { success: false, error: 'Shop ID and Customer ID are required.' };
      }
      const user = getDmsSession(event.sender.id).user;
      const draft = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).createDraftForPOS(String(payload.shopId), String(payload.customerId),
        user?.roleTemplate === 'POS_CASHIER' ? user.userId : undefined);
      return { success: true, data: draft };
    } catch (err: any) {
      logError('IPC pos:createDraft failed', err);
      return { success: false, error: err.message || 'Failed to create POS draft.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_GET_DRAFT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const shopId = payload?.shopId ? String(payload.shopId) : undefined;
      if (!id) return { success: false, error: 'Invoice ID is required.' };
      const draft = new SalesService(branchContextService.requireInventoryScope(event.sender.id)).getDraftForPOS(id, shopId);
      return { success: true, data: draft };
    } catch (err: any) {
      logError('IPC pos:getDraft failed', err);
      return { success: false, error: err.message || 'Failed to retrieve POS draft.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_SAVE_DRAFT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const input = payload?.input;
      if (!id || !input) return { success: false, error: 'Invoice ID and input payload are required.' };
      const updated = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).saveDraftFromPOS(id, input);
      return { success: true, data: updated };
    } catch (err: any) {
      logError('IPC pos:saveDraft failed', err);
      return { success: false, error: err.message || 'Failed to save POS draft.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_ADD_LINE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const input = payload?.input;
      if (!id || !input) return { success: false, error: 'Invoice ID and input line details are required.' };
      const updated = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).addDraftLine(id, input);
      return { success: true, data: updated };
    } catch (err: any) {
      logError('IPC pos:addLine failed', err);
      return { success: false, error: err.message || 'Failed to add line item.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_UPDATE_LINE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const lineId = String(payload?.lineId || '');
      const input = payload?.input;
      if (!id || !lineId || !input) return { success: false, error: 'Invoice ID, Line ID and input line details are required.' };
      const updated = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).updateDraftLine(id, lineId, input);
      return { success: true, data: updated };
    } catch (err: any) {
      logError('IPC pos:updateLine failed', err);
      return { success: false, error: err.message || 'Failed to update line item.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_REMOVE_LINE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const lineId = String(payload?.lineId || '');
      if (!id || !lineId) return { success: false, error: 'Invoice ID and Line ID are required.' };
      const updated = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).removeDraftLine(id, lineId);
      return { success: true, data: updated };
    } catch (err: any) {
      logError('IPC pos:removeLine failed', err);
      return { success: false, error: err.message || 'Failed to remove line item.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_HOLD_BILL, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const shopId = payload?.shopId ? String(payload.shopId) : undefined;
      if (!id) return { success: false, error: 'Invoice ID is required.' };
      new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).holdBill(id, shopId);
      return { success: true, data: null };
    } catch (err: any) {
      logError('IPC pos:holdBill failed', err);
      return { success: false, error: err.message || 'Failed to hold POS draft.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_RESUME_BILL, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const shopId = payload?.shopId ? String(payload.shopId) : undefined;
      if (!id) return { success: false, error: 'Invoice ID is required.' };
      const draft = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).resumeBillForPOS(id, shopId);
      return { success: true, data: draft };
    } catch (err: any) {
      logError('IPC pos:resumeBill failed', err);
      return { success: false, error: err.message || 'Failed to resume POS draft.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_DELETE_DRAFT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const shopId = payload?.shopId ? String(payload.shopId) : undefined;
      if (!id) return { success: false, error: 'Invoice ID is required.' };
      new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).deleteDraft(id, shopId);
      return { success: true, data: null };
    } catch (err: any) {
      logError('IPC pos:deleteDraft failed', err);
      return { success: false, error: err.message || 'Failed to delete POS draft.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_POST_SALE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = String(payload?.id || '');
      const payments = payload?.payments;
      const version = Number(payload?.version);
      const paymentContext = payload?.paymentContext;

      if (!id) return { success: false, error: 'Invoice ID is required.' };
      if (!Array.isArray(payments)) return { success: false, error: 'Payments array is required.' };
      if (isNaN(version)) return { success: false, error: 'Version is required.' };

      logInfo(`IPC Invoked: pos:postSale for ID: ${id}`);
      const posted = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).postSale(id, payments, version, paymentContext);
      return { success: true, data: posted };
    } catch (err: any) {
      logError('IPC pos:postSale failed', err);
      return { success: false, error: err.message || 'Failed to post POS sale.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_CALCULATE_CART, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const { shopId, customerId, lines, invoiceDiscountType, invoiceDiscountValue, freightAmount } = payload || {};
      if (!shopId) return { success: false, error: 'Shop ID is required.' };
      if (!customerId) return { success: false, error: 'Customer ID is required.' };
      if (!Array.isArray(lines)) return { success: false, error: 'Lines must be an array.' };

      const cart = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).calculatePOSCartInMem(shopId, customerId, lines, invoiceDiscountType || 'NONE', invoiceDiscountValue || 0, freightAmount || 0);
      return { success: true, data: cart };
    } catch (err: any) {
      logError('IPC pos:calculateCart failed', err);
      return { success: false, error: err.message || 'Failed to calculate POS cart.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_RECEIVE_PAYMENT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const { invoiceId, paymentMode, amount, referenceNumber, paymentContext } = payload || {};
      if (!invoiceId) return { success: false, error: 'Invoice ID is required.' };
      if (!paymentMode) return { success: false, error: 'Payment mode is required.' };
      if (amount === undefined) return { success: false, error: 'Amount is required.' };

      const result = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).receiveCustomerPayment(invoiceId, paymentMode, amount, referenceNumber, paymentContext);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC pos:receivePayment failed', err);
      return { success: false, error: err.message || 'Failed to process outstanding payment.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.POS_CANCEL_SALE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const { invoiceId, reason, version } = payload || {};
      if (!invoiceId) return { success: false, error: 'Invoice ID is required.' };
      if (!reason) return { success: false, error: 'Cancellation reason is required.' };
      if (version === undefined) return { success: false, error: 'Version is required.' };

      const result = new SalesService(branchContextService.requireInventoryScope(event.sender.id, true)).cancelSale(invoiceId, reason, Number(version), getDmsSession(event.sender.id).user?.username);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC pos:cancelSale failed', err);
      return { success: false, error: err.message || 'Failed to cancel sale.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.SALES_DASHBOARD, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const { shopId, dateFrom, dateTo, rangeType } = payload || {};
      if (!shopId) return { success: false, error: 'Shop ID is required.' };

      const result = new SalesService(branchContextService.requireInventoryScope(event.sender.id)).getSalesDashboardSummary(shopId, { shopId, dateFrom, dateTo, rangeType });
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC sales:dashboard failed', err);
      return { success: false, error: err.message || 'Failed to load sales dashboard summary.' };
    }
  });
}

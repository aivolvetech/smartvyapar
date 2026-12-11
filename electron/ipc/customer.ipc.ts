import { branchContextService } from '../services/branch-context.service';
import { resolveSalesOrderScope } from '../services/sales-order-scope.service';
import { handleBusinessIpc, isTrustedSender } from './security';
import { IPC_CHANNELS, IPCResponse, CustomerFilter } from '../../shared/types/ipc';
import { logError, logInfo } from '../utils/logger';
import { getDmsSession } from '../services/dms-session.service';
import type { RecordCustomerPaymentInput } from '../../shared/types/ipc';
import { featureAccessAllowed } from '../services/feature-control.service';
import { getDatabaseConnection } from '../database/database-connection';
import { CustomerService } from '../services/customer.service';
import { CustomerLedgerService } from '../services/customer-ledger.service';

const customerService = new CustomerService();

function customerFilter(payload: any): CustomerFilter {
  return {
    search: typeof payload?.search === 'string' ? payload.search : undefined,
    customerType: ['WALK_IN', 'RETAIL', 'WHOLESALE', 'DISTRIBUTOR', 'CORPORATE'].includes(payload?.customerType)
      ? payload.customerType
      : undefined,
    isActive: typeof payload?.isActive === 'boolean' ? payload.isActive : undefined,
    excludeWalkIn: payload?.excludeWalkIn === true,
    outstandingState: ['ALL', 'DUE', 'ADVANCE', 'ZERO'].includes(payload?.outstandingState)
      ? payload.outstandingState
      : 'ALL',
    page: typeof payload?.page === 'number' && payload.page > 0 ? payload.page : 1,
    pageSize: typeof payload?.pageSize === 'number' && payload.pageSize > 0 && payload.pageSize <= 200
      ? payload.pageSize
      : 25,
    sortBy: ['customerCode', 'name', 'customerType', 'outstanding', 'updatedAt'].includes(payload?.sortBy)
      ? payload.sortBy
      : 'name',
    sortDirection: payload?.sortDirection === 'DESC' ? 'DESC' : 'ASC',
  };
}

export function registerCustomerIpc() {
  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_LIST, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const user = getDmsSession(event.sender.id).user;
      if (!user) throw new Error('Sign in to continue.');
      const filter = customerFilter(payload);
      if (user.role !== 'ADMIN') {
        filter.outstandingState = 'ALL';
        if (filter.sortBy === 'outstanding') filter.sortBy = 'name';
      }
      return { success: true, data: new CustomerService(branchContextService.requireInventoryScope(event.sender.id)).listCustomers(filter, resolveSalesOrderScope(user).customerIds) };
    } catch (err: any) {
      logError('IPC customer:list failed', err);
      return { success: false, error: err.message || 'Failed to list customers.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_GET_BY_ID, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: new CustomerService(branchContextService.requireInventoryScope(event.sender.id)).getCustomerById(String(payload || '')) };
    } catch (err: any) {
      logError('IPC customer:getById failed', err);
      return { success: false, error: err.message || 'Failed to retrieve customer details.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_CREATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload || typeof payload !== 'object') return { success: false, error: 'Invalid customer payload.' };
      logInfo('IPC Invoked: customer:create');
      const user=getDmsSession(event.sender.id).user;
      if(payload.isActive!==undefined&&(typeof payload.isActive!=='boolean'||!user||!featureAccessAllowed(user,'customers.activate')))throw new Error('Customer status permission required.');
      return { success:true,data:getDatabaseConnection().transaction(()=>{const saved=customerService.createCustomer(payload);return payload.isActive===false?customerService.setCustomerActive(saved.id,false):saved;})() };
    } catch (err: any) {
      logError('IPC customer:create failed', err);
      return { success: false, error: err.message || 'Failed to create customer.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_UPDATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.id) return { success: false, error: 'Customer ID is required.' };
      const { id, ...input } = payload;
      logInfo('IPC Invoked: customer:update');
      const user=getDmsSession(event.sender.id).user;
      if(input.isActive!==undefined&&(typeof input.isActive!=='boolean'||!user||!featureAccessAllowed(user,'customers.activate')))throw new Error('Customer status permission required.');
      return {success:true,data:getDatabaseConnection().transaction(()=>{const saved=customerService.updateCustomer(id,input);return input.isActive!==undefined&&input.isActive!==saved.isActive?customerService.setCustomerActive(id,input.isActive):saved;})()};
    } catch (err: any) {
      logError('IPC customer:update failed', err);
      return { success: false, error: err.message || 'Failed to update customer.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_SET_ACTIVE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.id || typeof payload.isActive !== 'boolean') return { success: false, error: 'Invalid customer status payload.' };
      return { success: true, data: customerService.setCustomerActive(payload.id, payload.isActive) };
    } catch (err: any) {
      logError('IPC customer:setActive failed', err);
      return { success: false, error: err.message || 'Failed to update customer status.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_OUTSTANDING, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: new CustomerLedgerService(branchContextService.requireInventoryScope(event.sender.id)).outstanding(String(payload || '')) };
    } catch (err: any) {
      logError('IPC customer:outstanding failed', err);
      return { success: false, error: err.message || 'Failed to retrieve outstanding.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_LEDGER, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.customerId) return { success: false, error: 'Customer ID is required.' };
      const page = typeof payload.page === 'number' && payload.page > 0 ? payload.page : 1;
      const pageSize = typeof payload.pageSize === 'number' && payload.pageSize > 0 ? payload.pageSize : 25;
      return { success: true, data: new CustomerLedgerService(branchContextService.requireInventoryScope(event.sender.id)).getCustomerLedger(payload.customerId, { page, pageSize }) };
    } catch (err: any) {
      logError('IPC customer:ledger failed', err);
      return { success: false, error: err.message || 'Failed to retrieve ledger.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_POST_OPENING, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload || typeof payload !== 'object') return { success: false, error: 'Invalid opening balance payload.' };
      return { success: true, data: new CustomerLedgerService(branchContextService.requireInventoryScope(event.sender.id, true)).postOpeningBalance(payload) };
    } catch (err: any) {
      logError('IPC customer:postOpening failed', err);
      return { success: false, error: err.message || 'Failed to post opening balance.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_PAYMENT_OPTIONS, (event, customerId: string) => {
    try {
      return { success: true, data: new CustomerLedgerService(branchContextService.requireInventoryScope(event.sender.id)).paymentOptions(customerId) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not load payment options.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CUSTOMER_RECORD_PAYMENT, async (event, payload: RecordCustomerPaymentInput): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload || typeof payload !== 'object' || !payload.customerId) {
        return { success: false, error: 'Invalid payment payload.' };
      }
      logInfo(`IPC Invoked: customer:recordPayment for customer ${payload.customerId}`);
      const entry = new CustomerLedgerService(branchContextService.requireInventoryScope(event.sender.id, true)).recordCustomerDirectPayment(payload, getDmsSession(event.sender.id).user?.username);
      return { success: true, data: entry };
    } catch (err: any) {
      logError('IPC customer:recordPayment failed', err);
      return { success: false, error: err.message || 'Failed to record customer payment.' };
    }
  });
}

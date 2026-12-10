import { branchContextService } from '../services/branch-context.service';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import type { SalesReturnFilter, SalesReturnInput } from '../../shared/models/sales-return';
import { ShopRepository } from '../database/repositories/shop.repository';
import { getDmsSession } from '../services/dms-session.service';
import { SalesReturnService } from '../services/sales-return.service';
import { handleBusinessIpc } from './security';

export function registerSalesReturnIpc() {
  const register = <Args extends unknown[], Result>(
    channel: string,
    action: (service: SalesReturnService, shopId: string, actor: string, ...args: Args) => Result,
  ) => handleBusinessIpc(channel, (event, ...args: Args) => {
    try {
      const { user } = getDmsSession(event.sender.id);
      const shop = new ShopRepository().getShop();
      if (!shop) throw new Error('Set up your company profile first.');
      return { success: true, data: action(new SalesReturnService(branchContextService.requireInventoryScope(event.sender.id)), shop.id, user?.username ?? 'Desktop', ...args) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Sales return action failed.' };
    }
  });

  register(IPC_CHANNELS.SALES_RETURN_LIST, (service, shop, _actor, filter?: SalesReturnFilter) => service.repository.list(shop, filter));
  register(IPC_CHANNELS.SALES_RETURN_GET, (service, shop, _actor, id: string) => service.repository.get(shop, id));
  register(IPC_CHANNELS.SALES_RETURN_SEARCH_INVOICES, (service, shop, _actor, query: string) => service.repository.searchInvoices(shop, query));
  register(IPC_CHANNELS.SALES_RETURN_RETURNABLE_INVOICE, (service, shop, _actor, id: string) => service.repository.returnableInvoice(shop, id));
  register(IPC_CHANNELS.SALES_RETURN_CREATE_DRAFT, (service, shop, actor, input: SalesReturnInput) => service.saveDraft(shop, actor, input));
  register(IPC_CHANNELS.SALES_RETURN_UPDATE_DRAFT, (service, shop, actor, id: string, input: SalesReturnInput) => service.saveDraft(shop, actor, input, id));
  register(IPC_CHANNELS.SALES_RETURN_DELETE_DRAFT, (service, shop, _actor, id: string, version: number) => service.deleteDraft(shop, id, version));
  register(IPC_CHANNELS.SALES_RETURN_POST, (service, shop, actor, id: string, version?: number) => service.post(shop, actor, id, version));
  register(IPC_CHANNELS.SALES_RETURN_CANCEL, (service, shop, actor, id: string, reason: string, version: number) => service.cancel(shop, actor, id, reason, version));
}

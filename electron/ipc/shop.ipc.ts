import { guardedOperation } from './reset-maintenance-gate';
import { ipcMain } from 'electron';
const guardedHandle:typeof ipcMain.handle=(channel,listener)=>ipcMain.handle(channel,(event,...args)=>guardedOperation(()=>listener(event,...args)));
import type { LocalShopCreateInput } from '../../shared/models/shop-workspace';
import { featureAccessAllowed } from '../services/feature-control.service';
import { getDmsSession } from '../services/dms-session.service';
import { listLocalShops, createLocalShop, switchLocalShop } from '../services/local-shop-workspace.service';
import { ShopService, readShopProfile } from '../services/shop.service';
import { NumberSeriesRepository } from '../database/repositories/number-series.repository';
import { handleBusinessIpc, isTrustedSender } from './security';
import { IPC_CHANNELS, IPCResponse, ShopData, ShopCreateInput } from '../../shared/types/ipc';
import { logError, logInfo } from '../utils/logger';

const shopService = new ShopService();
const numberSeriesRepo = new NumberSeriesRepository();

export function registerShopIpc() {
  // The sign-in screen can choose a shop. The target database still requires its own user session.
  const canSelectShop = (event: Parameters<typeof isTrustedSender>[0]) => {
    if (!isTrustedSender(event)) return false;
    const { user } = getDmsSession(event.sender.id);
    return !user || (!user.mustChangePassword && (user.standardRole ? featureAccessAllowed(user,'companyWorkspace.create') : user.role === 'ADMIN'));
  };
  guardedHandle(IPC_CHANNELS.LOCAL_SHOPS_LIST, (event) => {
    if (!canSelectShop(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: listLocalShops() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not load local shops.' };
    }
  });
  guardedHandle(IPC_CHANNELS.LOCAL_SHOPS_SWITCH, (event, id: string) => {
    if (!canSelectShop(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: switchLocalShop(id) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not switch shops.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.LOCAL_SHOPS_CREATE, async (_event, input: LocalShopCreateInput) => {
    try {
      return { success: true, data: await createLocalShop(input) };
    } catch (error) {
      logError('IPC local shop creation failed', error);
      return { success: false, error: error instanceof Error ? error.message : 'Could not create the shop.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.SHOP_GET, async (event): Promise<IPCResponse<ShopData | null>> => {
    if (!isTrustedSender(event)) {
      return { success: false, error: 'Access denied: Untrusted application frame.' };
    }
    
    try {
      logInfo('IPC Invoked: shop:get');
      const shop = await shopService.getShop();
      return { success: true, data: shop };
    } catch (err) {
      logError('IPC shop:get failed', err);
      return { success: false, error: 'The local database could not be read.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.SHOP_CREATE, async (event, payload: ShopCreateInput): Promise<IPCResponse<ShopData>> => {
    if (!isTrustedSender(event)) {
      return { success: false, error: 'Access denied: Untrusted application frame.' };
    }
    
    try {
      // Don't log full sensitive payloads (even if it's just shop name, it's good practice)
      logInfo('IPC Invoked: shop:create');
      
      const result = await shopService.createOrUpdateShop(readShopProfile(payload));
      return { success: true, data: result };
    } catch (err) {
      logError('IPC shop:create failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'The shop details could not be saved to the database.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.NUMBER_SERIES_GET, async (event, documentType?: string) => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const shop = await shopService.getShop();
      if (!shop) return { success: false, error: 'Shop profile is not configured.' };
      return { success: true, data: numberSeriesRepo.get(shop.id, documentType || 'SALES_INVOICE') };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to load number series.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.NUMBER_SERIES_SAVE, async (event, payload: any) => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const shop = await shopService.getShop();
      if (!shop) return { success: false, error: 'Shop profile is not configured.' };
      return { success: true, data: numberSeriesRepo.save(shop.id, payload) };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save number series.' };
    }
  });
}

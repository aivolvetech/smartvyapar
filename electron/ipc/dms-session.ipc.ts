import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { getDmsSession, loginDemo, logoutDemo, manageDmsUsers } from '../services/dms-session.service';
import { DmsUserRequest } from '../../shared/models/dms-session';
import { handleBusinessIpc, isTrustedSender } from './security';
import { BankingRequest } from '../../shared/models/dms-banking';
import { DmsBankingService } from '../services/dms-banking.service';
import { DmsReportRepository } from '../database/repositories/dms-report.repository';
import { ShopRepository } from '../database/repositories/shop.repository';

const banking = new DmsBankingService();

export function registerDmsSessionIpc() {
  handleBusinessIpc(IPC_CHANNELS.DMS_USERS, (event, request: DmsUserRequest) => {
    try {
      return { success: true, data: manageDmsUsers(event.sender.id, request) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not manage users.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_REPORT, () => {
    try {
      const shop = new ShopRepository().getShop();
      if (!shop) return { success: false, error: 'Distributor profile is required.' };
      const today = new Date().toISOString().slice(0, 10);
      return { success: true, data: new DmsReportRepository().overview(shop.id, today) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Distributor report failed.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.BANKING_WORKSPACE, (event, request: BankingRequest) => {
    try {
      const actor = getDmsSession(event.sender.id).user?.username ?? 'desktop';
      return { success: true, data: banking.run(request, actor) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Banking action failed.' };
    }
  });
  ipcMain.handle(IPC_CHANNELS.DMS_SESSION, event => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    return { success: true, data: getDmsSession(event.sender.id) };
  });
  ipcMain.handle(IPC_CHANNELS.DMS_LOGIN, (event, request) => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = event.sender.id;
      const previous = getDmsSession(id).user;
      const data = loginDemo(id, request?.username, request?.password);
      if (!previous) event.sender.once('destroyed', () => logoutDemo(id));
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Login failed.' };
    }
  });
  ipcMain.handle(IPC_CHANNELS.DMS_LOGOUT, event => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    logoutDemo(event.sender.id);
    return { success: true };
  });
}

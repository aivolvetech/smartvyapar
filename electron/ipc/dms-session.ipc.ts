import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { getDmsSession, loginDemo, logoutDemo, manageDmsUsers } from '../services/dms-session.service';
import { DmsUserRequest } from '../../shared/models/dms-session';
import { handleBusinessIpc, isTrustedSender } from './security';
import { BankingRequest } from '../../shared/models/dms-banking';
import { DmsBankingService } from '../services/dms-banking.service';
import { DmsReportRepository } from '../database/repositories/dms-report.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { AccountsRepository } from '../database/repositories/accounts.repository';
import type { AccountsRequest } from '../../shared/models/accounts';
import type { CommercialNoteRequest } from '../../shared/models/commercial-note';
import { CommercialNoteService } from '../services/commercial-note.service';

const banking = new DmsBankingService();

export function registerDmsSessionIpc() {
  handleBusinessIpc(IPC_CHANNELS.DMS_COMMERCIAL_NOTES, (event, request: CommercialNoteRequest) => {
    try {
      const session = getDmsSession(event.sender.id);
      if (session.user?.role !== 'ADMIN') throw new Error('Administrator access required.');
      const shop = new ShopRepository().getShop();
      if (!shop) throw new Error('Set up your company profile first.');
      return { success: true, data: new CommercialNoteService().run(shop.id, session.user.username, request) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not save the note.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_ACCOUNTS, (_event, request: AccountsRequest) => {
    try {
      const shop = new ShopRepository().getShop();
      if (!shop) return { success: false, error: 'Set up your company profile first.' };
      return { success: true, data: new AccountsRepository().read(shop.id, request) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not load accounts.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_USERS, (event, request: DmsUserRequest) => {
    try {
      return { success: true, data: manageDmsUsers(event.sender.id, request) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not manage users.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_REPORT, (_event, filter?: import('../../shared/models/dms-report').DmsReportFilter) => {
    try {
      const shop = new ShopRepository().getShop();
      if (!shop) return { success: false, error: 'Distributor profile is required.' };
      const today = new Date().toISOString().slice(0, 10);
      return { success: true, data: new DmsReportRepository().overview(shop.id, today, filter) };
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

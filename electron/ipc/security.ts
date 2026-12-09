import { app, ipcMain, IpcMainInvokeEvent } from 'electron';
import path from 'path';
import { pathToFileURL } from 'url';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { getDmsSession } from '../services/dms-session.service';
import { logError } from '../utils/logger';

export function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url;
  if (!url) {
    logError('Security Alert', new Error('IPC request received with missing senderFrame URL.'));
    return false;
  }

  if (event.senderFrame !== event.sender.mainFrame) return false;
  const origin = new URL(url);
  const application = pathToFileURL(path.join(app.getAppPath(), 'dist', 'index.html'));
  if (!app.isPackaged && origin.origin === 'http://localhost:5173') return true;
  if (origin.protocol === 'file:' && origin.pathname === application.pathname && origin.host === application.host) return true;

  logError('Security Alert', new Error(`Unauthorized IPC sender blocked: ${url}`));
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
  IPC_CHANNELS.BRANCH_LIST,
  IPC_CHANNELS.BRANCH_CONTEXT_GET,
  IPC_CHANNELS.BRANCH_CONTEXT_SELECT,
  IPC_CHANNELS.STOCK_LOCATION_LIST,
]);

export function handleBusinessIpc(
  channel: string,
  listener: Parameters<typeof ipcMain.handle>[1],
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    const session = getDmsSession(event.sender.id);
    const role = session.user?.role;
    if (!session.enabled || role === 'ADMIN') return listener(event, ...args);
    if (role === 'BANKING' && bankingChannels.has(channel)) {
      if (channel === IPC_CHANNELS.SALES_HISTORY) {
        return listener(event, { ...args[0], status: 'POSTED' });
      }
      return listener(event, ...args);
    }
    if (role === 'ORDER_CREATION') {
      if (orderBranchChannels.has(channel)) return listener(event, ...args);
      if (channel === IPC_CHANNELS.SALES_ORDER_CSV) return listener(event, ...args);
      if (channel === IPC_CHANNELS.SALES_ORDER &&
          (['list', 'get', 'preview', 'save'].includes(args[0]?.action) ||
           (args[0]?.action === 'advance' && args[0]?.status === 'CONFIRMED'))) {
        return listener(event, ...args);
      }
    }
    return { success: false, error: 'Your role does not have access to this action.' };
  });
}

import { transactionReset } from '../services/transaction-reset.service';
import type { ResetRequest } from '../../shared/models/transaction-reset';
import { parseCenterScope } from '../../shared/models/export-center';
import { exportCenter } from '../services/export-center.service';
import { authorizeWorkbookExport } from '../services/workbook-export-access.service';
import { dialog } from 'electron';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { handleBusinessIpc, isTrustedSender } from './security';
import { DataExportService } from '../services/data-export.service';
import { DataImportService } from '../services/data-import.service';
import { branchContextService } from '../services/branch-context.service';
import { getDmsSession } from '../services/dms-session.service';
import { featureAccessAllowed } from '../services/feature-control.service';

function authorizeWorkbookImport(senderId: number) {
  const user = getDmsSession(senderId).user;
  if (user?.role !== 'ADMIN' || user.mustChangePassword || !featureAccessAllowed(user, 'data.import')) {
    throw new Error('Workbook import requires administrator access.');
  }
  branchContextService.assertLegacyOperations(senderId);
  return user;
}

export function registerDataManagementIpc(): void {
  handleBusinessIpc(IPC_CHANNELS.TRANSACTION_RESET,async(event,request:ResetRequest)=>{
    try{return {success:true,data:await transactionReset(event.sender.id,request,stage=>{if(!event.sender.isDestroyed())event.sender.send(IPC_CHANNELS.TRANSACTION_RESET_PROGRESS,stage);})};}
    catch(e){return {success:false,error:e instanceof Error?e.message:'Transaction reset failed.'};}
  });
  const importService = new DataImportService();
  const importOwners = new Map<string, ReturnType<typeof authorizeWorkbookImport>>();
  const requireOwnedImport = (senderId: number, jobId: string) => {
    const user = authorizeWorkbookImport(senderId);
    if (importOwners.get(jobId) !== user) throw new Error('Validate the workbook again in the active session.');
  };

  // 1. Export Data
  handleBusinessIpc(IPC_CHANNELS.DATA_EXPORT, async (event, payload: { scope: string }): Promise<any> => {
    if (!isTrustedSender(event)) {
      return { success: false, error: 'Unauthorized IPC sender blocked.' };
    }

    try {
      const initial = authorizeWorkbookExport(event.sender.id, payload?.scope);
      const center=parseCenterScope(initial.scope);
      const extension=center?.format==='JSON'?'json':'xlsx';
      const { filePath } = await dialog.showSaveDialog({
        title: center?.kind==='gst'?'Export draft CA working package':'Export Business Data',
        defaultPath: (center?.kind==='gst'?'SmartVyapar_CA_Draft_'+center.month:'Smart_Vyapar_Data_'+new Date().toISOString().slice(0,10))+'.'+extension,
        filters: [{ name: extension==='json'?'JSON Files':'Excel Files', extensions: [extension] }]
      });

      if (!filePath) {
        return { success: false, error: 'Export cancelled' };
      }

      const current = authorizeWorkbookExport(event.sender.id, initial.scope);
      if (!isTrustedSender(event) || current.user !== initial.user ||
          JSON.stringify(current.branchScope) !== JSON.stringify(initial.branchScope)) {
        throw new Error('Authorization or branch changed during export. Retry.');
      }
      if(center) exportCenter(filePath,current.scope,event.sender.id);
      else await new DataExportService().exportBusinessData(filePath, current.scope, event.sender.id);
      return { success: true, data: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // 2. Validate Import File & Generate Preview
  handleBusinessIpc(IPC_CHANNELS.DATA_IMPORT_PREVIEW, async (event, payload: { mode: 'CREATE_AND_UPDATE' | 'CREATE_ONLY' | 'UPDATE_ONLY'; skipUnchanged: boolean }): Promise<any> => {
    if (!isTrustedSender(event)) {
      return { success: false, error: 'Unauthorized IPC sender blocked.' };
    }

    try {
      const user = authorizeWorkbookImport(event.sender.id);
      const { filePaths } = await dialog.showOpenDialog({
        title: 'Select Import Excel File',
        properties: ['openFile'],
        filters: [{ name: 'Excel Files', extensions: ['xlsx'] }]
      });

      if (!filePaths || filePaths.length === 0) {
        return { success: false, error: 'Import cancelled' };
      }
      if (!isTrustedSender(event) || authorizeWorkbookImport(event.sender.id) !== user) {
        throw new Error('Authorization changed during workbook selection.');
      }

      const filePath = filePaths[0];
      const summary = await importService.validateImportFile(filePath, payload.mode, payload.skipUnchanged);
      importOwners.set(summary.jobId, user);
      return { success: true, data: summary };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // 3. Execute Import Plan
  handleBusinessIpc(IPC_CHANNELS.DATA_IMPORT_EXECUTE, async (event, payload: { jobId: string }): Promise<any> => {
    if (!isTrustedSender(event)) {
      return { success: false, error: 'Unauthorized IPC sender blocked.' };
    }

    try {
      requireOwnedImport(event.sender.id, payload.jobId);
      const result = await importService.executeImportPlan(payload.jobId);
      importOwners.delete(payload.jobId);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // 4. Download Import Errors
  handleBusinessIpc(IPC_CHANNELS.DATA_IMPORT_DOWNLOAD_ERRORS, async (event, payload: { jobId: string }): Promise<any> => {
    if (!isTrustedSender(event)) {
      return { success: false, error: 'Unauthorized IPC sender blocked.' };
    }

    try {
      requireOwnedImport(event.sender.id, payload.jobId);
      const { filePath } = await dialog.showSaveDialog({
        title: 'Save Validation Errors',
        defaultPath: 'Import_Errors.xlsx',
        filters: [{ name: 'Excel Files', extensions: ['xlsx'] }]
      });

      if (!filePath) {
        return { success: false, error: 'Download cancelled' };
      }
      if (!isTrustedSender(event)) throw new Error('Access denied.');
      requireOwnedImport(event.sender.id, payload.jobId);

      importService.downloadImportErrors(payload.jobId, filePath);
      return { success: true, data: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}

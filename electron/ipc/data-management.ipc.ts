import { branchContextService } from '../services/branch-context.service';
import { dialog } from 'electron';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { handleBusinessIpc, isTrustedSender } from './security';
import { DataExportService } from '../services/data-export.service';
import { DataImportService } from '../services/data-import.service';

export function registerDataManagementIpc(): void {
  const importService = new DataImportService();

  // 1. Export Data
  handleBusinessIpc(IPC_CHANNELS.DATA_EXPORT, async (event, payload: { scope: string }): Promise<any> => {
    if (!isTrustedSender(event)) {
      return { success: false, error: 'Unauthorized IPC sender blocked.' };
    }

    try {
      const branchScope = branchContextService.requireInventoryScope(event.sender.id);
      const { filePath } = await dialog.showSaveDialog({
        title: 'Export Business Data',
        defaultPath: `Smart_Vyapar_Data_${new Date().toISOString().slice(0, 10)}.xlsx`,
        filters: [{ name: 'Excel Files', extensions: ['xlsx'] }]
      });

      if (!filePath) {
        return { success: false, error: 'Export cancelled' };
      }

      const current = branchContextService.requireInventoryScope(event.sender.id);
      if (JSON.stringify(current) !== JSON.stringify(branchScope)) throw new Error('Branch changed during export. Retry.');
      await new DataExportService(branchScope).exportBusinessData(filePath, payload.scope);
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
      const { filePaths } = await dialog.showOpenDialog({
        title: 'Select Import Excel File',
        properties: ['openFile'],
        filters: [{ name: 'Excel Files', extensions: ['xlsx'] }]
      });

      if (!filePaths || filePaths.length === 0) {
        return { success: false, error: 'Import cancelled' };
      }

      const filePath = filePaths[0];
      const summary = await importService.validateImportFile(filePath, payload.mode, payload.skipUnchanged);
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
      const result = await importService.executeImportPlan(payload.jobId);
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
      const { filePath } = await dialog.showSaveDialog({
        title: 'Save Validation Errors',
        defaultPath: 'Import_Errors.xlsx',
        filters: [{ name: 'Excel Files', extensions: ['xlsx'] }]
      });

      if (!filePath) {
        return { success: false, error: 'Download cancelled' };
      }

      importService.downloadImportErrors(payload.jobId, filePath);
      return { success: true, data: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}

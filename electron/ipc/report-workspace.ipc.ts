import { branchContextService } from '../services/branch-context.service';
import { dialog } from 'electron';
import { writeFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import type { ReportCell, ReportReference, ReportRequest } from '../../shared/models/report-workspace';
import { ReportWorkspaceRepository } from '../database/repositories/report-workspace.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { authorizeFinancialReport, handleBusinessIpc, isTrustedSender } from './security';
import { logError } from '../utils/logger';

function result<T>(action: () => T) {
  try {
    return { success: true as const, data: action() };
  } catch (error) {
    logError('Report workspace request failed', error);
    return { success: false as const, error: error instanceof Error ? error.message : 'Could not load report.' };
  }
}

function shopId() {
  const shop = new ShopRepository().getShop();
  if (!shop) throw new Error('Set up your company profile first.');
  return shop.id;
}

function csvValue(value: ReportCell): ReportCell {
  // Spreadsheet apps can execute expressions in CSV text cells. Preserve numeric amounts as numbers.
  return typeof value === 'string' && /^[\s]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
}

export function registerReportWorkspaceIpc() {
  const repository = new ReportWorkspaceRepository();
  const today = () => new Date().toISOString().slice(0,10);
  handleBusinessIpc(IPC_CHANNELS.REPORT_WORKSPACE_READ, (_event, input: ReportRequest) =>
    result(() => new ReportWorkspaceRepository(branchContextService.requireInventoryScope(_event.sender.id)).read(shopId(), today(), input)));
  handleBusinessIpc(IPC_CHANNELS.REPORT_WORKSPACE_DOCUMENT, (_event, reference: ReportReference) =>
    result(() => new ReportWorkspaceRepository(branchContextService.requireInventoryScope(_event.sender.id)).document(shopId(), today(), reference)));
  handleBusinessIpc(IPC_CHANNELS.REPORT_PRODUCT_RATES, (_event, productId: string) =>
    result(() => { shopId(); return repository.productRates(productId, today()); }));

  handleBusinessIpc(IPC_CHANNELS.REPORT_WORKSPACE_EXPORT, async (_event, input: ReportRequest, format: 'csv' | 'xlsx') => {
    try {
      if (format !== 'csv' && format !== 'xlsx') throw new Error('Choose CSV or Excel.');
      const date = today();
      const { user, scope } = authorizeFinancialReport(_event.sender.id, 'reports.export');
      const company = shopId();
      const page = new ReportWorkspaceRepository(scope).read(company, date, input, true);
      if (page.pending) throw new Error(page.pending);
      if (!page.rows.length) throw new Error('There are no matching report rows to export.');
      const destination = await dialog.showSaveDialog({
        defaultPath: `SmartVyapar-${input.report}-${input.view}-${date}.${format}`,
        filters: [{ name: format === 'csv' ? 'CSV' : 'Excel workbook', extensions: [format] }],
      });
      if (destination.canceled || !destination.filePath) return { success: true, data: { saved: false } };
      const current = authorizeFinancialReport(_event.sender.id, 'reports.export');
      if (!isTrustedSender(_event) || current.user !== user || shopId() !== company ||
          JSON.stringify(scope) !== JSON.stringify(current.scope)) {
        throw new Error('The company or branch changed during export. Retry from the active workspace.');
      }

      const values: ReportCell[][] = [page.columns.map(({ label }) => label),
        ...page.rows.map((row) => page.columns.map(({ key }) => row.values[key] ?? null))];
      if (Object.values(page.totals).some((value) => value != null)) {
        values.push(page.columns.map(({key}, index) => index === 0 ? 'Filtered total' : page.totals[key] ?? null));
      }
      if (format === 'csv') {
        const worksheet = XLSX.utils.aoa_to_sheet(values.map((row) => row.map(csvValue)));
        writeFileSync(destination.filePath, '\uFEFF' + XLSX.utils.sheet_to_csv(worksheet), 'utf8');
      } else {
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(values), 'Report');
        if (page.metrics.length || page.note) {
          const summary = page.metrics.map(({label,value}) => [label, value] as ReportCell[]);
          if (page.note) summary.push(['Notes', page.note]);
          XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(summary), 'Summary');
        }
        XLSX.writeFile(workbook, destination.filePath);
      }
      return { success: true, data: { saved: true } };
    } catch (error) {
      logError('Report export failed', error);
      return { success: false, error: error instanceof Error ? error.message : 'Could not export report.' };
    }
  });
}

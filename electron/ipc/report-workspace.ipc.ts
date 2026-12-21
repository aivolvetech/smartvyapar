import {distributorRules} from '../database/repositories/distributor-rules';
import type {RuleRequest} from '../../shared/models/distributor';
import { openingDates } from '../database/repositories/opening-dates';
import type { DateRequest } from '../../shared/models/opening-dates';
import { getDmsSession } from '../services/dms-session.service';
import { featureAccessAllowed } from '../services/feature-control.service';
import { saveFinanceEntry } from '../database/repositories/finance-entry';
import type { FinanceCommand } from '../../shared/models/finance-entry';
import { readFinancialSummary } from '../database/repositories/financial-summary';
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
  handleBusinessIpc(IPC_CHANNELS.OPENING_DATES,(event,input:DateRequest)=>result(()=>{
    const user=getDmsSession(event.sender.id).user;
    if(!user || user.mustChangePassword || !['COMPANY_OWNER','COMPANY_ADMIN'].includes(user.standardRole ?? user.roleTemplate)
      || !featureAccessAllowed(user,'inventory.post')) throw Error('Company administrator with stock posting access required.');
    const scope=branchContextService.requireInventoryScope(event.sender.id,true);
    if(!scope.writeBranchId||!scope.writeLocationId)throw Error('Select a branch and warehouse first.');
    return openingDates(shopId(),scope.writeBranchId,scope.writeLocationId,user.userId,input);
  }));
  handleBusinessIpc(IPC_CHANNELS.DISTRIBUTOR_RULES,(event,input:RuleRequest)=>result(()=>{
    const id=event.sender.id,user=getDmsSession(id).user;
    if(!user||user.mustChangePassword||!['scheme','moq','commission'].includes(input.kind)||
      !featureAccessAllowed(user,input.kind==='scheme'?'purchase.view':input.kind==='moq'?'inventory.view':'reports.viewFinancialReports'))throw Error('Access denied.');
    const scope=input.kind==='commission'?authorizeFinancialReport(id,'reports.viewFinancialReports').scope:branchContextService.requireInventoryScope(id);
    if(!scope.writeBranchId)throw Error('Choose a single branch in the top bar.');
    const editable=['COMPANY_ADMIN','COMPANY_OWNER'].includes(user.standardRole??user.roleTemplate);
    return distributorRules(shopId(),scope.writeBranchId,user.username,editable,input,scope);
  }));
  handleBusinessIpc(IPC_CHANNELS.FINANCE_SAVE, (event, input:FinanceCommand) => result(()=>{
    const {user,scope}=authorizeFinancialReport(event.sender.id,'reports.viewFinancialReports');
    if(user.standardRole ? !['COMPANY_OWNER','COMPANY_ADMIN'].includes(user.standardRole) : user.role!=='ADMIN')
      throw Error('Company Owner or Company Admin required.');
    if(!scope.writeBranchId) throw Error('Select one branch in the top bar to save.');
    return saveFinanceEntry(shopId(),scope.writeBranchId,user.username,input);
  }));
  handleBusinessIpc(IPC_CHANNELS.REPORT_WORKSPACE_READ, (_event, input: ReportRequest) =>
    result(() => {
      if (input.report === 'sales' && ['financial-summary','financial-documents'].includes(input.view)) {
        const { scope, user } = authorizeFinancialReport(_event.sender.id, 'reports.viewFinancialReports');
        const report=readFinancialSummary(shopId(), scope, input.dateFrom, input.dateTo, input.view === 'financial-documents', !user.assignedBankAccountsOnly && featureAccessAllowed(user,'banking.view') && ['COMPANY_ADMIN','COMPANY_OWNER'].includes(user.standardRole ?? user.roleTemplate));
        const admin=user.standardRole?['COMPANY_OWNER','COMPANY_ADMIN'].includes(user.standardRole):user.role==='ADMIN';
        for(const {values} of report.rows) if(values.branch)values.editable=admin&&scope.writeBranchId===values.bid?1:0;
        return report;
      }
      return new ReportWorkspaceRepository(branchContextService.requireInventoryScope(_event.sender.id)).read(shopId(), today(), input);
    }));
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
      const combined = input.combinedProductHistory === true;
      if (combined && (format !== 'xlsx' || input.report !== 'purchase' || input.view !== 'item-lines' || !input.productId?.trim())) {
        throw new Error('Choose a product for the history workbook.');
      }
      const reader = new ReportWorkspaceRepository(scope);
      const page = reader.read(company, date, input, true);
      const sales = combined ? reader.read(company, date, { ...input, report: 'sales' }, true) : undefined;
      if (page.pending) throw new Error(page.pending);
      if (!page.rows.length && !sales?.rows.length) throw new Error('There are no matching report rows to export.');
      const destination = await dialog.showSaveDialog({
        defaultPath: combined ? `Product-History-${date}.xlsx` : `SmartVyapar-${input.report}-${input.view}-${date}.${format}`,
        filters: [{ name: format === 'csv' ? 'CSV' : 'Excel workbook', extensions: [format] }],
      });
      if (destination.canceled || !destination.filePath) return { success: true, data: { saved: false } };
      const current = authorizeFinancialReport(_event.sender.id, 'reports.export');
      if (!isTrustedSender(_event) || current.user !== user || shopId() !== company ||
          JSON.stringify(scope) !== JSON.stringify(current.scope)) {
        throw new Error('The company or branch changed during export. Retry from the active workspace.');
      }

      if (sales) {
        const book = XLSX.utils.book_new();
        for (const [title, report] of [['Purchases', page], ['Sales', sales]] as const) {
          const data: ReportCell[][] = [[...report.columns.map(c => c.label), 'Rate excl. GST']];
          for (const { values } of report.rows) {
            const { quantity, taxable } = values;
            const rate = typeof quantity === 'number' && quantity && typeof taxable === 'number'
              ? Number((taxable / quantity).toFixed(2)) : null;
            data.push([...report.columns.map(c => values[c.key] ?? null), rate]);
          }
          data.push(report.columns.map((c, i) => i === 0 ? 'Filtered total' : report.totals[c.key] ?? null));
          const sheet = XLSX.utils.aoa_to_sheet(data);
          sheet['!cols'] = data[0].map(() => ({ wch: 22 }));
          XLSX.utils.book_append_sheet(book, sheet, title);
        }
        const summary: ReportCell[][] = [['From', input.dateFrom || 'All'], ['Through', input.dateTo || 'All']];
        for (const report of [page, sales]) {
          for (const metric of report.metrics) {
            if (/Base Unit|Est[.]/.test(metric.label)) summary.push([metric.label, metric.value]);
          }
        }
        const info = XLSX.utils.aoa_to_sheet(summary);
        info['!cols'] = [{wch: 34}, {wch: 20}];
        XLSX.utils.book_append_sheet(book, info, 'Summary');
        XLSX.writeFile(book, destination.filePath);
        return { success: true, data: { saved: true } };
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

/** Shared, allowlisted export requests. No SQL or raw table names from the renderer. */
export const EXPORT_GROUPS = [
  ['MASTERS','Products, customers, suppliers & pricing'],
  ['ORGANIZATION','Company, branches & warehouses'],
  ['PURCHASE','Purchase documents & lines'],
  ['SALES','Sales orders, invoices, returns & payments'],
  ['INVENTORY','Stock movements, adjustments & transfers'],
  ['FINANCE','Banking, ledgers & commercial notes'],
  ['ACCESS','Users, role assignments & audit metadata'],
] as const;
export type ExportGroup = typeof EXPORT_GROUPS[number][0];
export type CenterRequest = {kind:'center';format:'XLSX'|'JSON';groups:ExportGroup[]} | {kind:'gst';format:'XLSX';month:string};
export function parseCenterScope(value:string):CenterRequest|null {
  if(value.startsWith('CENTER:')){
    const parts=value.split(':');
    const groups=parts[2]?.split(',')??[];
    if(parts.length!==3||!['XLSX','JSON'].includes(parts[1])||!groups.length||new Set(groups).size!==groups.length||groups.some(g=>!EXPORT_GROUPS.some(x=>x[0]===g)))throw Error('Choose valid export modules and format.');
    return {kind:'center',format:parts[1] as 'XLSX'|'JSON',groups:groups as ExportGroup[]};
  }
  if(value.startsWith('GST:')){
    const month=value.slice(4);
    if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw Error('Choose a valid return month.');
    return {kind:'gst',format:'XLSX',month};
  }
  return null;
}

import type {Capability} from './feature-control';
/** Export is read-only: use the registered source read permissions, not posting rights. */
export const EXPORT_GROUP_RIGHTS:Record<ExportGroup,readonly Capability[]>={
 MASTERS:['products.view','products.viewPurchasePrice','priceBooks.view','customers.view','suppliers.view','outstanding.customerBalance','outstanding.supplierBalance'],
 ORGANIZATION:['companyProfile.view','branches.view','stockLocations.view'],
 PURCHASE:['purchase.view','products.viewPurchasePrice','outstanding.supplierBalance'],
 SALES:['salesOrders.view','salesOrders.viewAll','salesInvoices.view','salesReturns.view','outstanding.customerBalance','products.viewPurchasePrice'],
 INVENTORY:['inventory.view','inventory.viewValuation','stockTransfers.view'],
 FINANCE:['banking.view','banking.viewCashBalance','banking.viewBankBalance','accounts.view','outstanding.customerBalance','outstanding.supplierBalance','creditNotes.view','debitNotes.view'],
 ACCESS:['users.manageSettings'],
};
export const GST_EXPORT_RIGHTS:readonly Capability[]=['salesInvoices.view','salesReturns.view','purchase.view','products.viewPurchasePrice','outstanding.customerBalance','outstanding.supplierBalance','reports.view','reports.viewFinancialReports','creditNotes.view','debitNotes.view'];
export function requiredExportRights(request:CenterRequest):Capability[]{
 return [...new Set<Capability>(request.kind==='gst'?GST_EXPORT_RIGHTS:request.groups.flatMap(group=>EXPORT_GROUP_RIGHTS[group]))];
}
export function missingExportRights(request:CenterRequest,has:(right:Capability)=>boolean):Capability[]{
 return requiredExportRights(request).filter(right=>!has(right));
}

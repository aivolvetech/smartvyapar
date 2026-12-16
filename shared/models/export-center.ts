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

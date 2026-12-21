import * as XLSX from 'xlsx';
import { matchingMoq, type MoqReport } from '../../shared/models/moq-reorder';

export function buildMoqWorkbook(report: MoqReport, supplierId: string|null, search: string) {
  const rows=matchingMoq(report.products,supplierId,search);
  if(!rows.length) throw Error('No below-minimum products match the current filters.');
  const groups=new Map<string,typeof rows>();
  for(const p of rows){const key=p.supplierId??'';const group=groups.get(key)??[];group.push(p);groups.set(key,group);}
  const book=XLSX.utils.book_new();
  for(const group of groups.values()){
    const first=group[0];
    const sheet=XLSX.utils.aoa_to_sheet([['Branch','Supplier Code','Supplier Name','Product Code','Product Name','Unit','Current Stock','Minimum Stock','MOQ','Stock Shortage','Suggested Order Qty'],
      ...group.map(p=>[report.branchName,p.supplierCode??'',p.supplierName??'Unassigned Supplier',p.productCode,p.productName,p.unit,p.stock,p.minimum,p.moq,p.shortage,p.orderQty])]);
    sheet['!cols']=[{wch:22},{wch:18},{wch:28},{wch:22},{wch:42},{wch:10},...Array.from({length:5},()=>({wch:17}))];
    const base=(first.supplierName??'Unassigned Supplier').replace(/[\\/:?*\[\]]/g,' ').replace(/^'+|'+$/g,'').trim()||'Supplier';
    let name=base.slice(0,31),n=2;
    while(book.SheetNames.some(s=>s.toLowerCase()===name.toLowerCase())){const suffix=' '+n++;name=base.slice(0,31-suffix.length)+suffix;}
    XLSX.utils.book_append_sheet(book,sheet,name);
  }
  return book;
}

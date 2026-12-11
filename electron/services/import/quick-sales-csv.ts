import * as XLSX from 'xlsx';
import type {QuickSalesCsvRow} from '../../../shared/models/sales-order';
/** Strict two-column CSV; raw text preserves leading zeros in item codes. */
export function parseQuickSalesCsv(csv:string):QuickSalesCsvRow[]{
 if(typeof csv!=='string'||!csv.trim()||Buffer.byteLength(csv)>2_000_000)throw new Error('Select a nonempty CSV up to 2 MB.');
 const workbook=XLSX.read(csv.replace(/^\uFEFF/,''),{type:'string',raw:true,FS:',',cellFormula:false,sheetRows:502});
 const records=XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]],{header:1,blankrows:true,defval:''});
 const headers=(records.shift()??[]).map(v=>String(v).trim().toLowerCase().replace(/[ _-]/g,''));
 if(headers.length!==2||new Set(headers).size!==2||!headers.some(h=>h==='productcode'||h==='itemcode')||!headers.some(h=>h==='quantity'||h==='qty'))throw new Error('CSV must contain ProductCode and Quantity columns only.');
 const codeIndex=headers.findIndex(h=>h==='productcode'||h==='itemcode'),qtyIndex=1-codeIndex;
 if(records.length>500)throw new Error('Upload at most 500 rows.');
 const rows:QuickSalesCsvRow[]=[];
 records.forEach((cells,index)=>{
  if(!cells.some(v=>String(v).trim()))return;
  const productCode=String(cells[codeIndex]??'').trim(),quantity=String(cells[qtyIndex]??'').trim(),n=Number(quantity);
  const error=cells.length>2&&cells.slice(2).some(v=>String(v).trim())?'Unexpected additional CSV columns.':!productCode?'Product code is required.':!/^\d+(\.\d+)?$/.test(quantity)||!Number.isFinite(n)||n<=0||n>1e9?'Enter a positive quantity up to 1,000,000,000.':undefined;
  rows.push({rowNumber:index+2,productCode,quantity,error});
 });
 if(!rows.length)throw new Error('CSV contains no product rows.');
 return rows;
}

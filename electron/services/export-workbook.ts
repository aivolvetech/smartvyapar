import * as XLSX from 'xlsx';

export type ExportSheet = {name:string;rows:Record<string,unknown>[];headers:string[]};

export function excelSheetNames(names:readonly string[]):string[]{
 const used=new Set(['sheet_index']);
 return names.map(source=>{
   const clean=source.replace(/[\\/?:*\[\]\x00-\x1f]/g,'_').replace(/^'+|'+$/g,'').trim()||'Sheet';
   let name=clean.slice(0,31).replace(/'+$/g,'')||'Sheet';
   let n=2;
   while(used.has(name.toLowerCase())){
     const suffix='_'+n++;
     name=clean.slice(0,31-suffix.length)+suffix;
   }
   used.add(name.toLowerCase());
   return name;
 });
}

/** A shared writer with deterministic unique Excel names and lossless source mapping. */
export function buildExportWorkbook(sheets:readonly ExportSheet[]){
 const workbook=XLSX.utils.book_new();
 const names=excelSheetNames(sheets.map(s=>s.name));
 const mapping=sheets.map((s,i)=>({Source:s.name,Worksheet:names[i],Records:s.rows.length}));
 XLSX.utils.book_append_sheet(workbook,XLSX.utils.json_to_sheet(mapping,{header:['Source','Worksheet','Records']}),'SHEET_INDEX');
 sheets.forEach((s,i)=>{
   XLSX.utils.book_append_sheet(workbook,XLSX.utils.json_to_sheet(s.rows,{header:s.headers}),names[i]);
 });
 return workbook;
}

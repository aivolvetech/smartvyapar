import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {app} from 'electron';
import * as XLSX from 'xlsx';
import {getDatabaseConnection} from '../database/database-connection';
import {authorizeWorkbookExport} from './workbook-export-access.service';
import {parseCenterScope, type ExportGroup} from '../../shared/models/export-center';

type Row=Record<string,unknown>;
type Sheet={name:string;rows:Row[];headers:string[]};
// Fixed business-only table allowlist. Authentication and arbitrary configuration blobs
// are never included. User and audit sheets use explicit safe projections.
const tables:Record<ExportGroup,readonly string[]> = {
 MASTERS:['UnitOfMeasure','ProductCategory','Brand','TaxRate','Product','ProductUOM','ProductBarcode','PriceBook','ProductPrice','StorePriceBook','Customer','Supplier'],
 ORGANIZATION:['Branch','StockLocation'],
 PURCHASE:['PurchaseInvoice','PurchaseInvoiceLine'],
 SALES:['SalesOrder','SalesOrderLine','SalesOrderEvent','SalesInvoice','SalesInvoiceLine','SalesPayment','SalesReturn','SalesReturnLine'],
 INVENTORY:['InventoryOpeningBalance','InventoryTransaction','InventoryAdjustment','InventoryAdjustmentLine','StockTransfer','StockTransferLine','StockTransferEvent','StockTransferReceiptLine','StockTransferDiscrepancyDecision'],
 FINANCE:['BankAccount','BankMovement','CustomerLedgerEntry','SupplierLedgerEntry','CommercialNote'],
 ACCESS:['DmsUserBranch','DmsUserCustomer','DmsUserBankAccount','DmsUserStockLocation'],
};
export function exportCenter(destination:string,scope:string,senderId:number):boolean{
 const authorized=authorizeWorkbookExport(senderId,scope);
 const request=parseCenterScope(authorized.scope);
 if(!request)throw Error('Invalid export request.');
 const db=getDatabaseConnection();
 const sheets:Sheet[]=[];
 const add=(name:string,sql:string,...params:string[])=>{
   const statement=db.prepare(sql);
   const rows=statement.all(...params) as Row[];
   if(rows.length>200000)throw Error(name+' exceeds 200,000 rows. Export a smaller module or period.');
   sheets.push({name,rows,headers:statement.columns().map(c=>c.name)});
 };
 const info=(name:string,rows:Row[])=>sheets.push({name,rows,headers:Object.keys(rows[0]??{})});
 // One consistent read snapshot; never post or change business data.
 db.transaction(()=>{
   const companies=db.prepare('SELECT id,name,gstNumber FROM Shop').all() as {id:string;name:string;gstNumber:string|null}[];
   if(companies.length!==1)throw Error('A single isolated company workspace is required.');
   const company=companies[0];
   info('MANIFEST',[{companyId:company.id,company:company.name,appVersion:app.getVersion(),exportedAt:new Date().toISOString(),kind:request.kind,period:request.kind==='gst'?request.month:'All dates',scope:'All company branches and warehouses',purpose:'Read-only working data; not a restorable backup or portal-ready return'}]);
   if(request.kind==='center'){
     for(const group of request.groups){
       for(const table of tables[group]){
         // Branch.profile is deliberately excluded; it is an extensible configuration blob.
         if(table==='Branch')add(table,'SELECT id,shopId,code,name,branchType,isActive,isDefault,phone,email,billingAddress,shippingAddress,createdAt,updatedAt FROM Branch');
         else add(table,'SELECT * FROM "'+table+'"');
       }
       if(group==='ORGANIZATION')add('Shop','SELECT id,name,phone,address,gstNumber,createdAt,updatedAt FROM Shop');
       if(group==='INVENTORY')add('STOCK_BY_LOCATION','SELECT branchId,stockLocationId,productId,SUM(quantity) quantityOnHand FROM InventoryTransaction GROUP BY branchId,stockLocationId,productId');
       if(group==='ACCESS'){
         add('DmsUser','SELECT userId,username,role,standardRoleId,isActive,defaultBranchId,managerId,deniedPermissions FROM DmsUser');
         add('DmsSecurityEvent','SELECT id,shopId,actorUserId,action,entity,occurredAt FROM DmsSecurityEvent');
       }
     }
   }else{
     const month=request.month;
     // Draft CA evidence, not a statutory return. Keep registrations separate in source rows;
     // never infer historical purchase tax identity from a changing master.
     const monthFilter=(field:string)=>'substr('+field+',1,7)=?';
     add('SALES_REGISTER','SELECT i.*, json_extract(i.taxIdentitySnapshot,\'$.sellerGstin\') AS recordedSellerGstin,json_extract(i.taxIdentitySnapshot,\'$.customerGstin\') AS recordedCustomerGstin FROM SalesInvoice i WHERE i.status IN (\'POSTED\',\'CANCELLED\') AND '+monthFilter('i.invoiceDate'),month);
     add('SALES_LINES','SELECT l.* FROM SalesInvoiceLine l JOIN SalesInvoice i ON i.id=l.salesInvoiceId WHERE i.status IN (\'POSTED\',\'CANCELLED\') AND '+monthFilter('i.invoiceDate'),month);
     add('PURCHASE_REGISTER','SELECT i.*,s.gstNumber AS currentSupplierGstin_NOT_HISTORICAL FROM PurchaseInvoice i JOIN Supplier s ON s.id=i.supplierId WHERE i.status IN (\'POSTED\',\'CANCELLED\') AND '+monthFilter('i.invoiceDate'),month);
     add('PURCHASE_LINES','SELECT l.* FROM PurchaseInvoiceLine l JOIN PurchaseInvoice i ON i.id=l.purchaseInvoiceId WHERE i.status IN (\'POSTED\',\'CANCELLED\') AND '+monthFilter('i.invoiceDate'),month);
     add('SALES_RETURNS','SELECT r.*,i.taxIdentitySnapshot AS originalInvoiceTaxIdentity FROM SalesReturn r JOIN SalesInvoice i ON i.id=r.salesInvoiceId WHERE r.status IN (\'POSTED\',\'CANCELLED\') AND '+monthFilter('r.returnDate'),month);
     add('RETURN_LINES','SELECT l.* FROM SalesReturnLine l JOIN SalesReturn r ON r.id=l.salesReturnId WHERE r.status IN (\'POSTED\',\'CANCELLED\') AND '+monthFilter('r.returnDate'),month);
     add('COMMERCIAL_NOTES','SELECT * FROM CommercialNote WHERE status IN (\'POSTED\',\'REVERSED\') AND (substr(postedAt,1,7)=? OR substr(reversedAt,1,7)=?)',month,month);
     add('SALES_TAX_REVIEW','SELECT id,invoiceNumber,branchId,invoiceDate,grandTotal,taxIdentitySnapshot,placeOfSupply FROM SalesInvoice WHERE status=\'POSTED\' AND '+monthFilter('invoiceDate')+' AND (taxIdentitySnapshot IS NULL OR json_valid(taxIdentitySnapshot)=0 OR CASE WHEN json_valid(taxIdentitySnapshot) THEN json_extract(taxIdentitySnapshot,\'$.sellerGstin\') IS NULL ELSE 1 END OR placeOfSupply IS NULL)',month);
     info('CA_CHECKLIST',[
       {item:'Registration',status:'REVIEW REQUIRED',action:'Separate each GSTIN using historical tax identity; reconcile all branches.'},
       {item:'GSTR-1 / HSN / documents issued',status:'NOT GENERATED',action:'Review outward register, returns, cancellations, tax identity, UQC and statutory classifications.'},
       {item:'Purchase GST identity',status:'REVIEW REQUIRED',action:'Supplier GSTIN is current master only. Verify original supplier invoices and place of supply.'},
       {item:'GSTR-2B / IMS',status:'NOT RECONCILED',action:'Obtain portal statement and reconcile eligible ITC with original invoices.'},
       {item:'GSTR-3B',status:'NOT GENERATED',action:'CA to calculate tax-head-wise liability, eligible ITC, reversals, RCM and portal balances.'},
       {item:'Commercial notes',status:'REVIEW REQUIRED',action:'Commercial amounts are not automatically GST credit or debit notes.'},
       {item:'Filing',status:'DRAFT ONLY',action:'Not a portal JSON or filing-ready return. CA to validate and file.'},
     ]);
   }
 })();
 const expectedExt=request.format==='JSON'?'.json':'.xlsx';
 if(path.extname(destination).toLowerCase()!==expectedExt)throw Error('Choose the correct file extension.');
 const tmp=path.join(path.dirname(destination),'.smartvyapar-'+randomUUID()+'.tmp');
 try{
   if(request.format==='JSON')fs.writeFileSync(tmp,JSON.stringify({schemaVersion:1,sheets},null,2),'utf8');
   else{
     const wb=XLSX.utils.book_new();
     for(const sheet of sheets)XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(sheet.rows,{header:sheet.headers}),sheet.name);
     fs.writeFileSync(tmp,XLSX.write(wb,{type:'buffer',bookType:'xlsx'}));
   }
   fs.renameSync(tmp,destination);
 }finally{fs.rmSync(tmp,{force:true});}
 return true;
}

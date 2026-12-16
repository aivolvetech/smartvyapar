import {readLedgerStatement,renderLedgerStatement} from '../services/ledger-statement.service';
import {resolveCustomerFinanceScope} from '../services/sales-order-scope.service';
import type {LedgerStatementRequest} from '../../shared/models/accounts';
import { BrowserWindow, dialog, type IpcMainInvokeEvent } from 'electron';
import { writeFile, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { handleBusinessIpc, isTrustedSender } from './security';
import { getDmsSession } from '../services/dms-session.service';
import { featureAccessAllowed } from '../services/feature-control.service';
import { branchContextService } from '../services/branch-context.service';
import { orderAccessScope } from '../services/live-access.service';
import { SalesOrderService } from '../services/sales-order.service';
import { ShopRepository } from '../database/repositories/shop.repository';
import { BranchRepository } from '../database/repositories/branch.repository';
import { inventoryReadLocationIds } from '../database/repositories/inventory-branch-scope';
import { SalesService } from '../services/sales.service';
import { readDocumentSettings, saveDocumentSettings, resetBranchDocumentSettings } from '../services/document-settings.service';
import { renderSalesOrderDocument, renderSalesInvoiceDocument } from '../services/document-template.service';
import type { Capability } from '../../shared/models/feature-control';

const shops = new ShopRepository(), branches = new BranchRepository(), orders = new SalesOrderService();
function authorize(event: IpcMainInvokeEvent, capability: Capability) {
  const user = getDmsSession(event.sender.id).user;
  if (!isTrustedSender(event) || !user || user.mustChangePassword || !featureAccessAllowed(user, capability)) throw new Error('Document access denied.');
  const shop = shops.getShop();
  if (!shop) throw new Error('Company unavailable.');
  return {user, shop};
}
function settingsContext(event: IpcMainInvokeEvent, scope: unknown, write: boolean) {
  const {user,shop} = authorize(event, write ? 'documents.manageSettings' : 'documents.view');
  if (scope !== 'company' && scope !== 'branch') throw new Error('Invalid settings scope.');
  if (scope === 'company' && write && user.role !== 'ADMIN') throw new Error('Company administrator required.');
  const branchId = scope === 'branch' ? branchContextService.requireInventoryScope(event.sender.id).writeBranchId : null;
  if (scope === 'branch' && !branchId) throw new Error('Select an individual branch.');
  const branch = branchId ? branches.findById(shop.id,branchId) : null;
  if (branchId && !branch) throw new Error('Branch unavailable.');
  return {user,shop,branchId,branchName:branch?.name ?? null};
}
function loadOrder(event: IpcMainInvokeEvent, id: string) {
  const {user,shop} = authorize(event,'documents.print');
  if (!featureAccessAllowed(user,'salesOrders.view')) throw new Error('Sales order access denied.');
  const scope = branchContextService.requireInventoryScope(event.sender.id);
  const order = orders.get(id,{...orderAccessScope(user),branchScope:scope});
  if (!order.branchId || !scope.branchIds.includes(order.branchId) || !order.stockLocationId ||
      !inventoryReadLocationIds(shop.id,scope).includes(order.stockLocationId)) throw new Error('Order is outside the active stock location.');
  const branch = branches.findById(shop.id,order.branchId);
  if (!branch) throw new Error('Order branch unavailable.');
  const settings = readDocumentSettings(shop.id,order.branchId).settings;
  const html = renderSalesOrderDocument(order,{name:shop.name,address:branch.billingAddress ?? shop.billingAddress ?? shop.address,gstin:branch.profile?.gstNumber ?? shop.gstNumber,logoDataUrl:shop.companyProfile?.logoDataUrl},settings);
  return {user,shop,scope,reference:order.reference,html};
}
function loadInvoice(event:IpcMainInvokeEvent,id:string){
 const {user,shop}=authorize(event,'documents.print');
 // Fail closed until invoice owner/assigned-customer scope is supported here.
 if(user.role!=='ADMIN'||!featureAccessAllowed(user,'salesInvoices.view'))throw new Error('Company administrator invoice access required.');
 const scope=branchContextService.requireInventoryScope(event.sender.id);
 const detail=new SalesService(scope).getDraft(id,shop.id),i=detail.invoice;
 if(!i.branchId||!scope.branchIds.includes(i.branchId)||!i.stockLocationId||!inventoryReadLocationIds(shop.id,scope).includes(i.stockLocationId))throw new Error('Invoice outside active branch/location.');
 const branch=branches.findById(shop.id,i.branchId);if(!branch)throw new Error('Invoice branch unavailable.');
 const settings=readDocumentSettings(shop.id,i.branchId).settings;
 const html=renderSalesInvoiceDocument(detail,{name:shop.name,address:branch.billingAddress??shop.billingAddress??shop.address,logoDataUrl:shop.companyProfile?.logoDataUrl},settings);
 return {user,shop,scope,reference:i.invoiceNumber??i.draftReference,html};
}
function loadLedger(event:IpcMainInvokeEvent,id:string,payload:Record<string,unknown>){
 const {user,shop}=authorize(event,'documents.print');
 const party=payload.party;
 if(party!=='customer'&&party!=='supplier')throw Error('Invalid account type.');
 if(!featureAccessAllowed(user,'accounts.view')||!featureAccessAllowed(user,party==='customer'?'outstanding.customerBalance':'outstanding.supplierBalance'))throw Error('Account finance access required.');
 if(payload.mode==='download'&&!featureAccessAllowed(user,'data.export'))throw Error('Export access required.');
 if(user.assignedBankAccountsOnly||user.assignedStockLocationsOnly)throw Error('Ledger statements require branch-wide financial access.');
 const scope=branchContextService.requireInventoryScope(event.sender.id);
 const all=branches.listLocationsByBranch(shop.id).filter(l=>scope.branchIds.includes(l.branchId));
 if(all.some(l=>!scope.locationIds?.includes(l.id)))throw Error('Ledger statements require all warehouses in the authorized branch.');
 const branch=scope.branchIds.length===1?branches.findById(shop.id,scope.branchIds[0]):null;
 const name=branch?.name??scope.branchIds.map(id=>branches.findById(shop.id,id)?.name??id).join(', ');
 const req={party,partyId:id,from:payload.from,to:payload.to} as LedgerStatementRequest;
 const statement=readLedgerStatement(shop.id,scope,req,party==='customer'?resolveCustomerFinanceScope(user):undefined);
 const html=renderLedgerStatement(statement,{name:shop.name,address:branch?.billingAddress??shop.billingAddress??shop.address,gstin:branch?.profile?.gstNumber??shop.gstNumber,logoDataUrl:shop.companyProfile?.logoDataUrl},name,readDocumentSettings(shop.id,branch?.id??null).settings);
 return {user,shop,scope,reference:statement.code,html};
}
function failure(error: unknown) {return {success:false,error:error instanceof Error ? error.message : 'Document operation failed.'};}
export function registerDocumentIpc() {
  handleBusinessIpc(IPC_CHANNELS.DOCUMENT_SETTINGS_GET,(event,scope:unknown)=>{
    try {const c=settingsContext(event,scope,false);return {success:true,data:{...readDocumentSettings(c.shop.id,c.branchId),branchName:c.branchName}};} catch(error){return failure(error);}
  });
  handleBusinessIpc(IPC_CHANNELS.DOCUMENT_SETTINGS_SAVE,(event,payload:unknown)=>{
    try {
      if (!payload || typeof payload !== 'object') throw new Error('Invalid settings request.');
      const p=payload as Record<string,unknown>, c=settingsContext(event,p.scope,true);
      if(p.reset===true){if(!c.branchId||c.user.role!=='ADMIN')throw new Error('Company administrator and individual branch required.');return {success:true,data:{...resetBranchDocumentSettings(c.shop.id,c.branchId,c.user.userId),branchName:c.branchName}};}
      const settings=saveDocumentSettings(c.shop.id,c.branchId,p.settings,c.user.userId);
      return {success:true,data:{settings,inherited:false,branchName:c.branchName}};
    } catch(error){return failure(error);}
  });
  handleBusinessIpc(IPC_CHANNELS.DOCUMENT_ORDER_OUTPUT,async(event,payload:unknown)=>{
    let win: BrowserWindow | undefined;
    let keep=false;
    try {
      if (!payload || typeof payload !== 'object') throw new Error('Invalid document request.');
      const {id,mode,kind='order'}=payload as Record<string,unknown>;
      if(kind!=='order'&&kind!=='invoice'&&kind!=='ledger')throw new Error('Invalid document type.');
      const load=kind==='ledger'?(e:IpcMainInvokeEvent,id:string)=>loadLedger(e,id,payload as Record<string,unknown>):kind==='invoice'?loadInvoice:loadOrder;
      if (typeof id !== 'string' || !id || id.length>128 || !['preview','download','print'].includes(String(mode))) throw new Error('Invalid document request.');
      if(kind==='ledger'&&mode==='preview')throw Error('Use PDF download or print preview from the print dialog.');
      const original=load(event,id);
      const verify=()=>{
        const now=load(event,id);
        if(now.user!==original.user || now.shop.id!==original.shop.id || JSON.stringify(now.scope)!==JSON.stringify(original.scope) || now.html!==original.html) throw new Error('Workspace or document changed. Retry the action.');
      };
      const parent=BrowserWindow.fromWebContents(event.sender);
      win=new BrowserWindow({show:false,width:960,height:820,...(parent?{parent}:{}),title:kind==='ledger'?'Ledger Statement':kind==='invoice'?'Invoice PDF':'Sales Order PDF',webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,javascript:false}});
      const windowRef=win;
      win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      win.webContents.on('will-navigate',e=>e.preventDefault());
      await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(original.html));
      verify();
      if(mode==='preview'){
        if(!parent)throw new Error('Preview parent unavailable.');
        const close=()=>{if(!windowRef.isDestroyed())windowRef.destroy();};
        parent.webContents.once('did-start-navigation',close);
        windowRef.once('closed',()=>{if(!parent.isDestroyed())parent.webContents.removeListener('did-start-navigation',close);});
        windowRef.show(); keep=true;
        return {success:true,data:{completed:true}};
      }
      if(mode==='download'){
        const pdf=await win.webContents.printToPDF({pageSize:'A4',printBackground:true,preferCSSPageSize:true,displayHeaderFooter:true,headerTemplate:'<span></span>',footerTemplate:'<div style="font-size:8px;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'});
        const options={defaultPath:(kind==='ledger'?'Ledger-':kind==='invoice'?'Invoice-':'Sales-Order-')+original.reference.replace(/[^a-zA-Z0-9_-]/g,'_')+'.pdf',filters:[{name:'PDF',extensions:['pdf']}]};
        const result=parent?await dialog.showSaveDialog(parent,options):await dialog.showSaveDialog(options);
        if(result.canceled||!result.filePath)return {success:true,data:{completed:false}};
        verify();
        const temp=result.filePath+'.'+randomUUID()+'.tmp';
        try{await writeFile(temp,pdf,{flag:'wx'});verify();await rename(temp,result.filePath);}finally{await unlink(temp).catch(()=>undefined);}
        return {success:true,data:{completed:true}};
      }
      verify();
      const completed=await new Promise<boolean>((resolve,reject)=>windowRef.webContents.print({silent:false,printBackground:true,pageSize:'A4'},(ok,reason)=>ok?resolve(true):reject(new Error(reason||'Printing cancelled.'))));
      return {success:true,data:{completed}};
    }catch(error){return failure(error);}finally{if(!keep&&win&&!win.isDestroyed())win.destroy();}
  });
}

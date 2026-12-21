import { dialog } from 'electron';
import {inventoryIntelligence,inventoryIntelligenceWorkbook} from '../services/inventory-intelligence.service';
import {validateIntelligenceRequest} from '../database/repositories/inventory-intelligence.queries';
import type {IntelligenceRequest} from '../../shared/models/inventory-intelligence';
import * as XLSX from 'xlsx';
import { getDatabaseConnection } from '../database/database-connection';
import { saveBranchSupplierMapping } from '../database/repositories/moq-reorder.queries';
import { readMoqReport } from '../database/repositories/moq-reorder.repository';
import { buildMoqWorkbook } from '../services/moq-export.service';
import { featureAccessAllowed } from '../services/feature-control.service';
import type { MoqRequest } from '../../shared/models/moq-reorder';
import { handleBusinessIpc, isTrustedSender } from './security';
import {
  CreateInventoryAdjustmentInput,
  InventoryMovementFilter,
  InventorySummaryFilter,
  IPC_CHANNELS,
  IPCResponse,
} from '../../shared/types/ipc';
import { StockTransferService } from '../services/stock-transfer.service';
import { getDmsSession } from '../services/dms-session.service';
import { ShopRepository } from '../database/repositories/shop.repository';
import type { TransferRequest,TransferResponse } from '../../shared/models/stock-transfer';
import { inventoryWriteLocationId } from '../database/repositories/inventory-branch-scope';
import type { BulkInventoryAdjustmentInput } from '../../shared/models/inventory';
import { InventoryService } from '../services/inventory.service';
import { branchContextService } from '../services/branch-context.service';
import { logError, logInfo } from '../utils/logger';

const inventoryService = new InventoryService(); // Main-only shared reorder settings

function scopedInventory(senderId: number, write = false, payload?: unknown): InventoryService {
  const scope = branchContextService.requireInventoryScope(senderId, write);
  if (write && payload && typeof payload === 'object' && 'branchId' in payload && payload.branchId !== scope.writeBranchId) {
    throw new Error('Requested branch does not match the active branch.');
  }
  return new InventoryService(scope);
}
// An explicit location is still validated against the authenticated active branch and assignments.
function adjustmentLocationInventory(senderId: number, payload: {branchId?:string;stockLocationId?:string}): InventoryService {
  const scope = branchContextService.requireInventoryScope(senderId);
  const shop = new ShopRepository().getShop();
  if (!shop || !scope.writeBranchId || payload.branchId !== scope.writeBranchId || typeof payload.stockLocationId !== 'string' || !payload.stockLocationId.trim()) throw new Error('Select an authorized branch and stock location.');
  const id = inventoryWriteLocationId(shop.id, scope, 'allowStockAdjustment', payload.stockLocationId);
  return new InventoryService({...scope,writeLocationId:id,locationIds:[id]});
}
const summarySort = ['productCode', 'productName', 'quantityOnHand', 'lastMovementAt'];
const movementSort = ['occurredAt', 'postedAt', 'productCode', 'transactionType', 'quantity'];
const movementTypes = ['OPENING', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'DAMAGE_OUT', 'EXPIRY_OUT', 'LOSS_OUT', 'PURCHASE_IN', 'SALE_OUT', 'SALE_RETURN_IN', 'PURCHASE_RETURN_OUT', 'TRANSFER_IN', 'TRANSFER_OUT', 'REVERSAL'];
const stockStatuses = ['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK', 'NEGATIVE_STOCK', 'OVER_STOCK'];

function page(value: any): number {
  return typeof value === 'number' && value > 0 ? Math.floor(value) : 1;
}

function pageSize(value: any): number {
  return typeof value === 'number' && value > 0 && value <= 200 ? Math.floor(value) : 25;
}

export function registerInventoryIpc() {
  handleBusinessIpc(IPC_CHANNELS.MOQ_REORDER,async(event,request:MoqRequest)=>{
    try{
      const sender=event.sender.id;
      const access=()=>{
        const user=getDmsSession(sender).user,shop=new ShopRepository().getShop();
        if(!user||!shop||!featureAccessAllowed(user,'inventory.view'))throw Error('Inventory access required.');
        if(request?.action==='export'&&!featureAccessAllowed(user,'reports.export'))throw Error('Export access required.');
        const scope=branchContextService.requireInventoryScope(sender);
        return {user,shop,scope};
      };
      const initial=access();
      const role=initial.user.standardRole??initial.user.roleTemplate;
      const canMap=['COMPANY_OWNER','COMPANY_ADMIN','BRANCH_MANAGER_ADMIN','BRANCH_ADMIN'].includes(role??'') &&
        !initial.user.assignedStockLocationsOnly && featureAccessAllowed(initial.user,'products.editDraft');
      const read=()=>({...readMoqReport(initial.shop.id,initial.scope),canMap});
      if(request?.action==='map'){
        if(!canMap)throw Error('Branch supplier mapping permission required.');
        const report=read();
        if(request.branchId!==report.branchId)throw Error('Branch changed. Refresh the report.');
        saveBranchSupplierMapping(getDatabaseConnection(),initial.shop.id,report.branchId,initial.user.userId,request.productIds,request.mode,request.supplierId);
        return {success:true,data:read()};
      }
      if(request?.action==='read')return {success:true,data:read()};
      if(request?.action!=='export'||typeof request.search!=='string'||(request.supplierId!==null&&typeof request.supplierId!=='string'))throw Error('Invalid reorder request.');
      if(request.branchId!==initial.scope.writeBranchId)throw Error('Branch changed. Refresh the report.');
      const {filePath}=await dialog.showSaveDialog({title:'Export supplier reorder list',defaultPath:'MOQ-Reorder.xlsx',filters:[{name:'Excel',extensions:['xlsx']}]});
      if(!filePath)return {success:false,error:'Export cancelled'};
      const current=access();
      if(!isTrustedSender(event)||current.user!==initial.user||current.shop.id!==initial.shop.id||JSON.stringify(current.scope)!==JSON.stringify(initial.scope))throw Error('Authorization or branch changed. Refresh the report.');
      XLSX.writeFile(buildMoqWorkbook(read(),request.supplierId,request.search),filePath);
      return {success:true,data:true};
    }catch(e){return {success:false,error:e instanceof Error?e.message:'Smart Reorder failed.'};}
  });
  handleBusinessIpc(IPC_CHANNELS.STOCK_TRANSFER,(event,request:TransferRequest):IPCResponse<TransferResponse>=>{
    try{
      const user=getDmsSession(event.sender.id).user,shop=new ShopRepository().getShop();
      if (!user || !shop) throw new Error('Sign in to the company to continue.');
      const context=branchContextService.getContext(event.sender.id);
      if(!context)throw new Error('Select an authorized branch context.');
      const scope=branchContextService.requireInventoryScope(event.sender.id);
      // Two explicit endpoints replace the single-location display selection within the authorized scope.
      const service=new StockTransferService(shop.id,{...scope,writeLocationId:null},{id:user.userId,name:user.username});
      switch(request.action){
        case 'locations':return {success:true,data:service.listLocations()};
        case 'list':return {success:true,data:service.list(request.page,request.search,request.status)};
        case 'products':return {success:true,data:service.searchProducts(request.sourceLocationId,request.search)};
        case 'get':return {success:true,data:service.get(request.id)};
        case 'create':return {success:true,data:service.create(request.input)};
        case 'edit':return {success:true,data:service.edit(request.id,request.version,request.input)};
        case 'csv':return {success:true,data:service.csv(request.sourceLocationId,request.csv)};
        case 'stock':return {success:true,data:service.stock(request.sourceLocationId,request.productIds)};
        case 'confirm':return {success:true,data:service.confirm(request.id,request.version)};
        case 'dispatch':return {success:true,data:service.dispatch(request.id,request.version)};
        case 'receive':return {success:true,data:service.receive(request.id,request.version,request.items)};
        case 'cancel':return {success:true,data:service.cancel(request.id,request.version,request.reason)};
        case 'reverse':return {success:true,data:service.reverse(request.id,request.version,request.reason)};
        case 'discrepancy':return {success:true,data:service.discrepancy(request.id,request.version,request.lineId,request.quantity,request.kind,request.reason)};
        case 'damageLocations':return {success:true,data:service.damageLocations(request.id)};
        case 'settle':return {success:true,data:service.settle(request.id,request.version,request.eventId,request.decision,request.reason,request.damageLocationId)};
        case 'report':return {success:true,data:service.report(request.page,request.search,request.mode)};
        default:throw new Error('Unknown stock transfer action.');
      }
    }catch(error){return {success:false,error:error instanceof Error?error.message:'Stock transfer failed.'};}
  });
  handleBusinessIpc(IPC_CHANNELS.INVENTORY_SUMMARY, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const filter: InventorySummaryFilter = {
        search: typeof payload?.search === 'string' ? payload.search : undefined,
        categoryId: typeof payload?.categoryId === 'string' ? payload.categoryId : undefined,
        stockStatus: stockStatuses.includes(payload?.stockStatus) ? payload.stockStatus : undefined,
        isActive: typeof payload?.isActive === 'boolean' ? payload.isActive : true,
        page: page(payload?.page),
        pageSize: pageSize(payload?.pageSize),
        sortBy: summarySort.includes(payload?.sortBy) ? payload.sortBy : 'productCode',
        sortDirection: payload?.sortDirection === 'DESC' ? 'DESC' : 'ASC',
      };
      return { success: true, data: (payload?.stockLocationId ? adjustmentLocationInventory(event.sender.id,payload) : scopedInventory(event.sender.id)).getInventorySummary(filter) };
    } catch (err: any) {
      logError('IPC inventory:summary failed', err);
      return { success: false, error: err.message || 'Failed to load inventory summary.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_PRODUCT_STOCK, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (payload && typeof payload === 'object' && typeof payload.productId === 'string') {
        return {success:true,data:adjustmentLocationInventory(event.sender.id,payload).getProductStock(payload.productId)};
      }
      if (typeof payload !== 'string' || !payload.trim()) return { success: false, error: 'Product ID is required.' };
      return { success: true, data: scopedInventory(event.sender.id).getProductStock(payload) };
    } catch (err: any) {
      logError('IPC inventory:productStock failed', err);
      return { success: false, error: err.message || 'Failed to load product stock.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_MOVEMENTS, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const filter: InventoryMovementFilter = {
        productId: typeof payload?.productId === 'string' ? payload.productId : undefined,
        search: typeof payload?.search === 'string' ? payload.search : undefined,
        transactionType: movementTypes.includes(payload?.transactionType) ? payload.transactionType : undefined,
        referenceNumber: typeof payload?.referenceNumber === 'string' ? payload.referenceNumber : undefined,
        dateFrom: typeof payload?.dateFrom === 'string' ? payload.dateFrom : undefined,
        dateTo: typeof payload?.dateTo === 'string' ? payload.dateTo : undefined,
        reversed: typeof payload?.reversed === 'boolean' ? payload.reversed : undefined,
        page: page(payload?.page),
        pageSize: pageSize(payload?.pageSize),
        sortBy: movementSort.includes(payload?.sortBy) ? payload.sortBy : 'occurredAt',
        sortDirection: payload?.sortDirection === 'ASC' ? 'ASC' : 'DESC',
      };
      return { success: true, data: scopedInventory(event.sender.id).getInventoryMovements(filter) };
    } catch (err: any) {
      logError('IPC inventory:movements failed', err);
      return { success: false, error: err.message || 'Failed to load inventory movements.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_POST_OPENING, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      logInfo('IPC Invoked: inventory:postOpening');
      return { success: true, data: scopedInventory(event.sender.id, true, payload).postOpeningStock(payload) };
    } catch (err: any) {
      logError('IPC inventory:postOpening failed', err);
      return { success: false, error: err.message || 'Failed to post opening stock.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_POST_ADJUSTMENT, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (Array.isArray(payload?.lines)) {
        if (!["ADJUSTMENT_IN","ADJUSTMENT_OUT"].includes(payload.adjustmentType)) throw new Error('Invalid adjustment type.');
        return {success:true,data:adjustmentLocationInventory(event.sender.id,payload).postBulkAdjustment(payload as BulkInventoryAdjustmentInput)};
      }
      if (!['ADJUSTMENT_IN', 'ADJUSTMENT_OUT'].includes(payload?.adjustmentType)) {
        return { success: false, error: 'Invalid adjustment type.' };
      }
      const input: CreateInventoryAdjustmentInput = payload;
      logInfo(`IPC Invoked: inventory:postAdjustment ${input.adjustmentType}`);
      return { success: true, data: scopedInventory(event.sender.id, true, payload).postAdjustment(input) };
    } catch (err: any) {
      logError('IPC inventory:postAdjustment failed', err);
      return { success: false, error: err.message || 'Failed to post stock adjustment.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_POST_DAMAGE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (Array.isArray(payload?.lines)) {
        if (!["DAMAGE_OUT"].includes(payload.adjustmentType)) throw new Error('Invalid adjustment type.');
        return {success:true,data:adjustmentLocationInventory(event.sender.id,payload).postBulkAdjustment(payload as BulkInventoryAdjustmentInput)};
      }
      logInfo('IPC Invoked: inventory:postDamage');
      return { success: true, data: scopedInventory(event.sender.id, true, payload).postDamage(payload) };
    } catch (err: any) {
      logError('IPC inventory:postDamage failed', err);
      return { success: false, error: err.message || 'Failed to post damaged stock.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_POST_EXPIRY, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (Array.isArray(payload?.lines)) {
        if (!["EXPIRY_OUT"].includes(payload.adjustmentType)) throw new Error('Invalid adjustment type.');
        return {success:true,data:adjustmentLocationInventory(event.sender.id,payload).postBulkAdjustment(payload as BulkInventoryAdjustmentInput)};
      }
      logInfo('IPC Invoked: inventory:postExpiry');
      return { success: true, data: scopedInventory(event.sender.id, true, payload).postExpiry(payload) };
    } catch (err: any) {
      logError('IPC inventory:postExpiry failed', err);
      return { success: false, error: err.message || 'Failed to post expired stock.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_POST_LOSS, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (Array.isArray(payload?.lines)) {
        if (!["LOSS_OUT"].includes(payload.adjustmentType)) throw new Error('Invalid adjustment type.');
        return {success:true,data:adjustmentLocationInventory(event.sender.id,payload).postBulkAdjustment(payload as BulkInventoryAdjustmentInput)};
      }
      logInfo('IPC Invoked: inventory:postLoss');
      return { success: true, data: scopedInventory(event.sender.id, true, payload).postLoss(payload) };
    } catch (err: any) {
      logError('IPC inventory:postLoss failed', err);
      return { success: false, error: err.message || 'Failed to post lost stock.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_REVERSE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      logInfo('IPC Invoked: inventory:reverse');
      return { success: true, data: scopedInventory(event.sender.id, true, payload).reverseTransaction(payload, true) };
    } catch (err: any) {
      logError('IPC inventory:reverse failed', err);
      return { success: false, error: err.message || 'Failed to reverse inventory transaction.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_INTELLIGENCE,async(event,request:IntelligenceRequest)=>{
    try{
      validateIntelligenceRequest(request);
      const access=()=>{
        const user=getDmsSession(event.sender.id).user,shop=new ShopRepository().getShop();
        if(!isTrustedSender(event)||!user||!shop||!featureAccessAllowed(user,'inventory.view')||!featureAccessAllowed(user,'inventory.viewValuation'))throw Error('Inventory and stock valuation access required.');
        if(request.action==='export'&&!featureAccessAllowed(user,'reports.export'))throw Error('Export access required.');
        const scope=branchContextService.requireInventoryScope(event.sender.id);
        return {user,shop,scope};
      };
      const initial=access();
      if(request.action==='read')return {success:true,data:inventoryIntelligence(initial.shop.id,initial.scope,request).dashboard};
      const {filePath}=await dialog.showSaveDialog({title:'Export filtered inventory',defaultPath:'Inventory-Intelligence.xlsx',filters:[{name:'Excel',extensions:['xlsx']}]});
      if(!filePath)return {success:false,error:'Export cancelled.'};
      const current=access();
      if(current.user!==initial.user||current.shop.id!==initial.shop.id||JSON.stringify(current.scope)!==JSON.stringify(initial.scope))throw Error('Authorization or branch changed. Refresh the dashboard.');
      const {dashboard,filtered}=inventoryIntelligence(current.shop.id,current.scope,request);
      XLSX.writeFile(inventoryIntelligenceWorkbook(dashboard,filtered,request),filePath);
      return {success:true,data:true};
    }catch(error){logError('Inventory intelligence operation failed',error);return {success:false,error:'Could not complete inventory dashboard request. Verify your access and selected scope.'};}
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_DASHBOARD, async (event): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: scopedInventory(event.sender.id).getInventoryDashboardSummary() };
    } catch (err: any) {
      logError('IPC inventory:dashboard failed', err);
      return { success: false, error: err.message || 'Failed to load inventory dashboard.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_SUGGESTIVE_STOCK, async (event, settings: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: inventoryService.getSuggestiveStock(settings || {}) };
    } catch (err: any) {
      logError('IPC inventory:suggestiveStock failed', err);
      return { success: false, error: err.message || 'Failed to calculate suggestive stock.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_APPLY_SUGGESTED_REORDER, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: inventoryService.applySuggestedReorder(payload.productId, payload.reorderLevel) };
    } catch (err: any) {
      logError('IPC inventory:applySuggestedReorder failed', err);
      return { success: false, error: err.message || 'Failed to apply suggested reorder level.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.INVENTORY_APPLY_ALL_SUGGESTED_REORDER, async (event, items: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: inventoryService.applyAllSuggestedReorder(items) };
    } catch (err: any) {
      logError('IPC inventory:applyAllSuggestedReorder failed', err);
      return { success: false, error: err.message || 'Failed to apply all suggested reorder levels.' };
    }
  });

  logInfo('Inventory IPC handlers registered.');
}


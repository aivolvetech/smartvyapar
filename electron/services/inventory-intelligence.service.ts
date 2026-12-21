import * as XLSX from 'xlsx';
import {getDatabaseConnection} from '../database/database-connection';
import {inventoryReadBranchIds,inventoryReadLocationIds,type InventoryBranchScope} from '../database/repositories/inventory-branch-scope';
import {readInventoryIntelligence} from '../database/repositories/inventory-intelligence.queries';
import type {IntelligenceRequest,IntelligenceDashboard,IntelligenceRow} from '../../shared/models/inventory-intelligence';

export function inventoryIntelligence(shopId:string,scope:InventoryBranchScope,request:IntelligenceRequest){
  const branches=inventoryReadBranchIds(shopId,scope);
  const locations=inventoryReadLocationIds(shopId,scope);
  const reorderLocations=scope.writeBranchId&&branches.length===1?inventoryReadLocationIds(shopId,{...scope,writeLocationId:null}):null;
  const now=new Date();
  const today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  return readInventoryIntelligence(getDatabaseConnection(),shopId,branches,locations,reorderLocations,request,today);
}
export function inventoryIntelligenceWorkbook(d:IntelligenceDashboard,rows:IntelligenceRow[],request:IntelligenceRequest){
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
    ['Scope',d.scope],['Activity period (days)',d.periodDays],['Product filter',request.filter],['Brand filter',request.brand??'All'],['Search',request.search],['Filtered products',rows.length],
    ['Scope total active tracked products',d.totalProducts],['Scope recorded stock value (INR)',d.stockValue],['Products with uncosted balances',d.uncosted],['Positive stock with future-dated movement only',d.futureOnly],['Positive stock with unknown movement date',d.unknownDate],
    ['Valuation basis','Recorded weighted inbound cost per location; reversed cost entries excluded. Missing cost is not estimated.'],
    ['Quantity note','Quantities use each product base unit; mixed-unit totals are indicative.'],['Aging basis','Days since last recorded movement; not FIFO age.']
  ]),'Scope');
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows.map(p=>({'Product Code':p.code,Product:p.name,Brand:p.brand,Unit:p.unit,Stock:p.stock,Minimum:p.minimum,Status:p.status,'Recorded Value INR':p.value,'Uncosted balance':p.incompleteCost?'Yes':'No','Last Movement':p.lastMovement,'Next Future Movement':p.nextMovement,'Last Sale':p.lastSale,'Sold in period':p.sold,'Inactive 90+ days':p.dead?'Yes':'No'}))),'Filtered Inventory');
  return book;
}

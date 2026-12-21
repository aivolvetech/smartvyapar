import type Database from 'better-sqlite3-multiple-ciphers';
import { moqQuantity, type MoqReport, type MoqProduct } from '../../../shared/models/moq-reorder';
import type { Rule } from '../../../shared/models/distributor';

export function readMoqReportForScope(db:Database.Database,shopId:string,branchId:string,locations:readonly string[]):MoqReport {
  const branch = db.prepare('SELECT name FROM Branch WHERE id=? AND shopId=?').get(branchId,shopId) as {name:string}|undefined;
  if(!branch||!locations.length)throw Error('No authorized branch warehouses.');
  const valid=db.prepare('SELECT COUNT(*) count FROM StockLocation WHERE shopId=? AND branchId=? AND id IN (SELECT value FROM json_each(?))').get(shopId,branchId,JSON.stringify(locations)) as {count:number};
  if(valid.count!==locations.length)throw Error('Invalid branch warehouse scope.');
  const ruleRow = db.prepare("SELECT payload FROM DistributorRuleVersion WHERE shopId=? AND branchId=? AND kind='moq' ORDER BY version DESC LIMIT 1").get(shopId, branchId) as {payload:string}|undefined;
  const rules = new Map<string,Rule>((ruleRow ? JSON.parse(ruleRow.payload) as Rule[] : []).map(r=>[r.target,r]));
  type Row = Omit<MoqProduct,'minimum'|'moq'|'shortage'|'orderQty'|'below'> & {masterMinimum:number|null};
  const rows = db.prepare(`
    SELECT p.id productId,p.productCode,p.name productName,COALESCE(u.shortName,'PCS') unit,
      s.id supplierId,s.supplierCode,s.name supplierName,COALESCE(st.stock,0) stock,p.minimumStockLevel masterMinimum
    FROM Product p LEFT JOIN Supplier s ON s.id=p.defaultSupplierId AND s.isActive=1
    LEFT JOIN UnitOfMeasure u ON u.id=p.primaryUnitId
    LEFT JOIN (SELECT productId,SUM(quantity) stock FROM InventoryTransaction WHERE shopId=? AND branchId=?
      AND stockLocationId IN (SELECT value FROM json_each(?)) GROUP BY productId) st ON st.productId=p.id
    WHERE p.isActive=1 AND p.trackInventory=1 ORDER BY s.name,p.name,p.id
  `).all(shopId,branchId,JSON.stringify(locations)) as Row[];
  const products=rows.map(({masterMinimum,...p})=>{
    const r=rules.get(p.productId),minimum=r?.threshold??masterMinimum,moq=r?.extra??null;
    return {...p,minimum,moq,...moqQuantity(p.stock,minimum,moq)};
  });
  return {branchId,branchName:branch.name,products};
}

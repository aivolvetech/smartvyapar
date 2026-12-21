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
      s.id supplierId,s.supplierCode,s.name supplierName, CASE WHEN m.productId IS NULL THEN 'DEFAULT' ELSE 'BRANCH' END supplierSource,COALESCE(st.stock,0) stock,p.minimumStockLevel masterMinimum
    FROM Product p LEFT JOIN BranchProductSupplier m ON m.productId=p.id AND m.shopId=? AND m.branchId=?
    LEFT JOIN Supplier s ON s.id=CASE WHEN m.productId IS NULL THEN p.defaultSupplierId ELSE m.supplierId END AND s.isActive=1
    LEFT JOIN UnitOfMeasure u ON u.id=p.primaryUnitId
    LEFT JOIN (SELECT productId,SUM(quantity) stock FROM InventoryTransaction WHERE shopId=? AND branchId=?
      AND stockLocationId IN (SELECT value FROM json_each(?)) GROUP BY productId) st ON st.productId=p.id
    WHERE p.isActive=1 AND p.trackInventory=1 ORDER BY s.name,p.name,p.id
  `).all(shopId,branchId,shopId,branchId,JSON.stringify(locations)) as Row[];
  const products=rows.map(({masterMinimum,...p})=>{
    const r=rules.get(p.productId),minimum=r?.threshold??masterMinimum,moq=r?.extra??null;
    return {...p,minimum,moq,...moqQuantity(p.stock,minimum,moq)};
  });
  const suppliers=db.prepare('SELECT id,name,supplierCode code FROM Supplier WHERE isActive=1 ORDER BY name,id').all() as NonNullable<MoqReport['suppliers']>;
  return {branchId,branchName:branch.name,products,suppliers};
}

export function saveBranchSupplierMapping(db:Database.Database,shopId:string,branchId:string,actor:string,productIds:string[],mode:'BRANCH'|'DEFAULT',supplierId:string|null){
  if(!Array.isArray(productIds)||!productIds.length||productIds.length>500||new Set(productIds).size!==productIds.length||
    productIds.some(id=>typeof id!=='string'||!id)||!['BRANCH','DEFAULT'].includes(mode)||
    (supplierId!==null&&(typeof supplierId!=='string'||!supplierId))||(mode==='DEFAULT'&&supplierId!==null)) throw Error('Invalid supplier mapping.');
  db.transaction(()=>{
    if(!db.prepare('SELECT 1 FROM Branch WHERE id=? AND shopId=? AND isActive=1').get(branchId,shopId))throw Error('Invalid branch.');
    if(supplierId!==null&&!db.prepare('SELECT 1 FROM Supplier WHERE id=? AND isActive=1').get(supplierId))throw Error('Supplier unavailable.');
    const product=db.prepare('SELECT 1 FROM Product WHERE id=? AND isActive=1 AND trackInventory=1');
    const upsert=db.prepare('INSERT INTO BranchProductSupplier(shopId,branchId,productId,supplierId) VALUES (?,?,?,?) ON CONFLICT(shopId,branchId,productId) DO UPDATE SET supplierId=excluded.supplierId');
    const remove=db.prepare('DELETE FROM BranchProductSupplier WHERE shopId=? AND branchId=? AND productId=?');
    for(const id of productIds){
      if(!product.get(id))throw Error('Product unavailable.');
      if(mode==='DEFAULT')remove.run(shopId,branchId,id);else upsert.run(shopId,branchId,id,supplierId);
    }
    db.prepare("INSERT INTO DmsSecurityEvent(shopId,actorUserId,action,entity,details,occurredAt) VALUES (?,?,'BRANCH_SUPPLIER_MAPPING','Branch',?,?)").run(shopId,actor,JSON.stringify({branchId,productIds,mode,supplierId}),new Date().toISOString());
  }).immediate();
}

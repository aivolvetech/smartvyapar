import type Database from 'better-sqlite3-multiple-ciphers';
import {stockReport} from './stock-tax-return-report.queries';
import type {IntelligenceRequest,IntelligenceRow,IntelligenceDashboard} from '../../../shared/models/inventory-intelligence';
import {readMoqReportForScope} from './moq-reorder.queries';

const filters=['ALL','HEALTHY','LOW','ZERO','NEGATIVE','OVER','DEAD','FAST','SLOW','UNCOSTED','UNCONFIGURED','FUTURE','UNKNOWN_DATE'];
export function validateIntelligenceRequest(input:IntelligenceRequest){
  if(!input||!['read','export'].includes(input.action)||![30,60,90].includes(input.days)||!filters.includes(input.filter)||
    typeof input.search!=='string'||input.search.length>200||(input.brand!==null&&(typeof input.brand!=='string'||input.brand.length>200))||
    !Number.isSafeInteger(input.page)||input.page<1)throw Error('Invalid inventory dashboard filters.');
}
export function readInventoryIntelligence(db:Database.Database,shop:string,branches:readonly string[],locations:readonly string[],
    reorderLocations:readonly string[]|null,request:IntelligenceRequest,today:string):{dashboard:IntelligenceDashboard; filtered:IntelligenceRow[]}{
  validateIntelligenceRequest(request);
  const jb=JSON.stringify(branches),jl=JSON.stringify(locations);
  const valid=db.prepare('SELECT COUNT(*) count FROM StockLocation WHERE shopId=? AND branchId IN (SELECT value FROM json_each(?)) AND id IN (SELECT value FROM json_each(?))').get(shop,jb,jl) as {count:number};
  if(!branches.length||!locations.length||valid.count!==locations.length)throw Error('Invalid inventory scope.');
  const scopeNames=db.prepare('SELECT b.name branch,l.name location FROM StockLocation l JOIN Branch b ON b.id=l.branchId WHERE l.shopId=? AND l.branchId IN (SELECT value FROM json_each(?)) AND l.id IN (SELECT value FROM json_each(?)) ORDER BY b.name,l.name').all(shop,jb,jl) as {branch:string;location:string}[];
  const scope=scopeNames.length===1?scopeNames[0].branch+' · '+scopeNames[0].location:branches.length===1?scopeNames[0].branch+' · '+locations.length+' authorized warehouses':branches.length+' branches · '+locations.length+' warehouses';
  const params={shop,purchaseBranches:jb,locations:jl,today,dateFrom:null,dateTo:null,search:'',productId:null,party:'',salesperson:'',paymentMode:'',documentId:null,days:request.days};
  const valuation=stockReport('location').sql;
  // Use the exact existing financial stock report, including reversal-aware per-location cost.
  const rows=db.prepare(`WITH valued AS (${valuation}), product_value AS (
    SELECT sku,SUM(closing) stock,SUM(value) value,MAX(CASE WHEN closing<>0 AND value IS NULL THEN 1 ELSE 0 END) incompleteCost FROM valued GROUP BY sku
  ), activity AS (
    SELECT t.productId,MAX(CASE WHEN date(substr(t.occurredAt,1,10))<=@today THEN date(substr(t.occurredAt,1,10)) END) lastMovement,
      MIN(CASE WHEN date(substr(t.occurredAt,1,10))>@today THEN date(substr(t.occurredAt,1,10)) END) nextMovement,
      MAX(CASE WHEN t.transactionType='SALE_OUT' AND t.reversalOfTransactionId IS NULL AND NOT EXISTS(SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId=t.id AND r.shopId=t.shopId AND r.branchId=t.branchId)
       AND substr(t.occurredAt,1,10)<=@today THEN substr(t.occurredAt,1,10) END) lastSale,
      SUM(CASE WHEN t.transactionType='SALE_OUT' AND t.reversalOfTransactionId IS NULL AND NOT EXISTS(SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId=t.id AND r.shopId=t.shopId AND r.branchId=t.branchId)
       AND substr(t.occurredAt,1,10) BETWEEN date(@today,'-'||(@days-1)||' days') AND @today THEN -t.quantity ELSE 0 END) sold
    FROM InventoryTransaction t WHERE t.shopId=@shop AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND t.stockLocationId IN (SELECT value FROM json_each(@locations)) GROUP BY t.productId
  ) SELECT p.id productId,p.productCode code,p.name name,COALESCE(b.name,'Unbranded') brand,COALESCE(u.shortName,'—') unit,
    COALESCE(v.stock,0) stock,p.minimumStockLevel minimum,v.value,COALESCE(v.incompleteCost,0) incompleteCost,a.lastMovement,a.nextMovement,a.lastSale,COALESCE(a.sold,0) sold,
    CASE WHEN COALESCE(v.stock,0)<0 THEN 'NEGATIVE' WHEN COALESCE(v.stock,0)=0 THEN 'ZERO'
      WHEN p.maximumStockLevel IS NOT NULL AND v.stock>p.maximumStockLevel THEN 'OVER'
      WHEN p.minimumStockLevel IS NOT NULL AND v.stock<=p.minimumStockLevel THEN 'LOW' WHEN p.minimumStockLevel IS NULL THEN 'UNCONFIGURED' ELSE 'HEALTHY' END status
    FROM Product p LEFT JOIN product_value v ON v.sku=p.productCode LEFT JOIN activity a ON a.productId=p.id
    LEFT JOIN Brand b ON b.id=p.brandId LEFT JOIN UnitOfMeasure u ON u.id=p.primaryUnitId
    WHERE p.productType='GOODS' AND p.isActive=1 AND p.trackInventory=1 ORDER BY p.productCode,p.id`).all(params) as (Omit<IntelligenceRow,'dead'|'velocity'|'incompleteCost'>&{incompleteCost:number})[];
  const dayAge=(day:string|null)=>day===null?null:Math.max(0,Math.floor((Date.parse(today)-Date.parse(day))/86400000));
  const productRows:IntelligenceRow[]=rows.map(r=>({...r,incompleteCost:Boolean(r.incompleteCost),
    dead:r.stock>0&&r.lastMovement!==null&&(dayAge(r.lastMovement)??0)>=90,
    velocity:r.sold>0?'FAST':r.stock>0?'SLOW':'NONE'}));
  // Fast / slow here are activity buckets, never a fabricated industry velocity threshold.
  const health=(['HEALTHY','LOW','ZERO','NEGATIVE','OVER','UNCONFIGURED'] as const).map(label=>({label,count:productRows.filter(p=>p.status===label).length}));
  const aging=['0–30 days','31–60 days','61–89 days','90+ days','Future-dated only','Unknown date'].map(label=>({label,count:0}));
  const brands=new Map<string,IntelligenceDashboard['brands'][number]>();
  let stockValue=0,totalStock=0,uncosted=0,dead=0,fast=0,slow=0,futureOnly=0,unknownDate=0;
  for(const p of productRows){
    totalStock+=p.stock;stockValue+=Math.round((p.value??0)*100);if(p.incompleteCost)uncosted++;
    if(p.dead)dead++;if(p.velocity==='FAST')fast++;if(p.velocity==='SLOW')slow++;
    const b=brands.get(p.brand)??{name:p.brand,stock:0,value:0,products:0};b.stock+=p.stock;b.value+=Math.round((p.value??0)*100);b.products++;brands.set(p.brand,b);
    if(p.stock>0){const age=dayAge(p.lastMovement);if(age===null){if(p.nextMovement){futureOnly++;aging[4].count++;}else{unknownDate++;aging[5].count++;}}else aging[age<=30?0:age<=60?1:age<90?2:3].count++;}
  }
  const trend=db.prepare(`WITH RECURSIVE days(day) AS (SELECT date(@today,'-'||(@days-1)||' days') UNION ALL SELECT date(day,'+1 day') FROM days WHERE day<@today),
    events AS (
      SELECT substr(t.occurredAt,1,10) day,t.transactionType,ABS(t.quantity) quantity,ABS(t.quantity*t.unitCost) value
      FROM InventoryTransaction t WHERE t.shopId=@shop AND t.branchId IN (SELECT value FROM json_each(@purchaseBranches)) AND t.stockLocationId IN (SELECT value FROM json_each(@locations))
      AND substr(t.occurredAt,1,10) BETWEEN date(@today,'-'||(@days-1)||' days') AND @today
      AND t.reversalOfTransactionId IS NULL AND NOT EXISTS(SELECT 1 FROM InventoryTransaction r WHERE r.reversalOfTransactionId=t.id AND r.shopId=t.shopId AND r.branchId=t.branchId)
    ) SELECT d.day,COALESCE(SUM(CASE WHEN e.transactionType='PURCHASE_IN' THEN e.quantity END),0) purchase,
      COALESCE(SUM(CASE WHEN e.transactionType='SALE_OUT' THEN e.quantity END),0) sales,
      COALESCE(SUM(CASE WHEN e.transactionType IN ('ADJUSTMENT_IN','ADJUSTMENT_OUT') THEN e.quantity END),0) adjustments,
      COALESCE(SUM(CASE WHEN e.transactionType='DAMAGE_OUT' THEN e.quantity END),0) damage,
      COALESCE(SUM(CASE WHEN e.transactionType='EXPIRY_OUT' THEN e.quantity END),0) expiry,
      COALESCE(SUM(CASE WHEN e.transactionType='LOSS_OUT' THEN e.quantity END),0) loss,
      COALESCE(SUM(CASE WHEN e.transactionType='DAMAGE_OUT' THEN e.value END),0) damageValue,
      COALESCE(SUM(CASE WHEN e.transactionType='EXPIRY_OUT' THEN e.value END),0) expiryValue,
      COALESCE(SUM(CASE WHEN e.transactionType='LOSS_OUT' THEN e.value END),0) lossValue
    FROM days d LEFT JOIN events e ON e.day=d.day GROUP BY d.day ORDER BY d.day`).all(params) as (IntelligenceDashboard['trend'][number]&IntelligenceDashboard['alerts'])[];
  const alerts=trend.reduce((a,r)=>({damage:a.damage+r.damage,expiry:a.expiry+r.expiry,loss:a.loss+r.loss,damageValue:a.damageValue+r.damageValue,expiryValue:a.expiryValue+r.expiryValue,lossValue:a.lossValue+r.lossValue}),{damage:0,expiry:0,loss:0,damageValue:0,expiryValue:0,lossValue:0});
  let reorder:IntelligenceDashboard['reorder']=null;
  if(branches.length===1&&reorderLocations?.length){
    const report=readMoqReportForScope(db,shop,branches[0],reorderLocations);
    const supplierGroups=new Map<string|null,NonNullable<IntelligenceDashboard['reorder']>['suppliers'][number]>();
    for(const p of report.products.filter(p=>p.below)){
      const group=supplierGroups.get(p.supplierId)??{id:p.supplierId,name:p.supplierName??'Unassigned supplier',count:0,orderQty:0};
      group.count++;group.orderQty+=p.orderQty;supplierGroups.set(p.supplierId,group);
    }
    const suppliers=[...supplierGroups.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
    reorder={branch:report.branchName,total:suppliers.reduce((n,g)=>n+g.count,0),suppliers};
  }
  const search=request.search.trim().toLowerCase();
  const filtered=productRows.filter(p=>(!search||(p.code+' '+p.name).toLowerCase().includes(search))&&(request.brand===null||p.brand===request.brand)&&
    (request.filter==='ALL'||request.filter===p.status||(request.filter==='DEAD'&&p.dead)||(request.filter==='FAST'&&p.velocity==='FAST')||(request.filter==='SLOW'&&p.velocity==='SLOW')||(request.filter==='UNCOSTED'&&p.incompleteCost)||(request.filter==='FUTURE'&&p.stock>0&&!p.lastMovement&&!!p.nextMovement)||(request.filter==='UNKNOWN_DATE'&&p.stock>0&&!p.lastMovement&&!p.nextMovement)));
  if(request.filter==='FAST')filtered.sort((a,b)=>b.sold-a.sold||a.code.localeCompare(b.code));
  const pageSize=25,page=Math.min(request.page,Math.max(1,Math.ceil(filtered.length/pageSize)));
  return {dashboard:{scope,periodDays:request.days,totalProducts:productRows.length,totalStock,stockValue:stockValue/100,uncosted,futureOnly,unknownDate,health,dead,fast,slow,
    brands:[...brands.values()].map(b=>({...b,value:b.value/100})).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name)),aging,trend,alerts,reorder,
    rows:filtered.slice((page-1)*pageSize,page*pageSize),filteredCount:filtered.length,page,pageSize},filtered};
}

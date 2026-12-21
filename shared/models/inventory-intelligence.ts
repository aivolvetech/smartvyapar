export type IntelligenceFilter = 'ALL'|'HEALTHY'|'LOW'|'ZERO'|'NEGATIVE'|'OVER'|'DEAD'|'FAST'|'SLOW'|'UNCOSTED'|'UNCONFIGURED'|'FUTURE'|'UNKNOWN_DATE';
export interface IntelligenceRequest {
  action:'read'|'export'; days:30|60|90; filter:IntelligenceFilter; search:string; brand:string|null; page:number;
}
export interface IntelligenceRow {
  productId:string; code:string; name:string; brand:string; unit:string; stock:number; minimum:number|null;
  value:number|null; incompleteCost:boolean; lastMovement:string|null; nextMovement:string|null; sold:number; lastSale:string|null;
  status:'HEALTHY'|'LOW'|'ZERO'|'NEGATIVE'|'OVER'|'UNCONFIGURED'; dead:boolean; velocity:'FAST'|'SLOW'|'NONE';
}
export interface IntelligenceDashboard {
  scope:string; periodDays:number; totalProducts:number; totalStock:number; stockValue:number; uncosted:number; futureOnly:number; unknownDate:number;
  health:{label:IntelligenceRow['status']; count:number}[]; dead:number; fast:number; slow:number;
  brands:{name:string; stock:number; value:number; products:number}[];
  aging:{label:string; count:number}[];
  trend:{day:string; purchase:number; sales:number; adjustments:number; damage:number; expiry:number; loss:number}[];
  alerts:{damage:number; expiry:number; loss:number; damageValue:number; expiryValue:number; lossValue:number};
  reorder:{branch:string; total:number; suppliers:{id:string|null; name:string; count:number; orderQty:number}[]}|null;
  rows:IntelligenceRow[]; filteredCount:number; page:number; pageSize:number;
}

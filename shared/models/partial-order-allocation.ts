/** Quantity selection and cumulative paise allocation for a future posting transaction.
 * The caller must supply persisted, authorized quantities and original discount amounts. */
export function allocatePartialPaise(totalPaise:number,ordered:number,already:number,next:number):number {
 if(!Number.isSafeInteger(totalPaise)||totalPaise<0||![ordered,already,next].every(Number.isFinite)||ordered<=0||already<0||next<=0||already+next>ordered+1e-6)throw Error('Invalid fulfillment allocation.');
 const cumulative=(q:number)=>q>=ordered-1e-6?totalPaise:Math.round(totalPaise*q/ordered);
 return cumulative(already+next)-cumulative(already);
}
export interface PartialStockLine {position:number;productId:string;pending:number;factor:number;decimalPlaces:number;availableBase:number|null}
export function selectAvailableQuantities(lines:readonly PartialStockLine[]):{position:number;quantity:number}[]{
 const remaining=new Map<string,number>();
 return lines.map(l=>{
  if(!Number.isFinite(l.pending)||l.pending<0||!Number.isFinite(l.factor)||l.factor<=0||!Number.isInteger(l.decimalPlaces)||l.decimalPlaces<0||l.decimalPlaces>6||l.availableBase!==null&&!Number.isFinite(l.availableBase))throw Error('Invalid stock allocation basis.');
  if(l.availableBase===null)return {position:l.position,quantity:l.pending};
  const stock=Math.min(remaining.get(l.productId)??Infinity,Math.max(0,l.availableBase));
  const scale=10**l.decimalPlaces;
  const quantity=Math.min(l.pending,Math.floor(stock/l.factor*scale+1e-9)/scale);
  remaining.set(l.productId,Math.max(0,stock-quantity*l.factor));
  return {position:l.position,quantity};
 });
}

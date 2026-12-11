import type {SalesOrderLineInput} from './sales-order';
const normalize=(v:string)=>v.trim().toLowerCase().replace(/\s+/g,' ');
/** Keep all populated manual rows; merge only equal UOM and percentage discounts with zero flat discount. */
export function appendQuickSalesLines(existing:SalesOrderLineInput[],incoming:SalesOrderLineInput[],defaultDiscount=0):SalesOrderLineInput[]{
 const next=existing.filter(l=>l.productCode.trim()).map(l=>({...l}));
 for(const line of incoming){
  const match=next.find(l=>normalize(l.productCode)===normalize(line.productCode)&&normalize(l.uom)===normalize(line.uom)&&(l.discountPercent??defaultDiscount)===(line.discountPercent??defaultDiscount)&&(l.extraDiscountPercent??0)===(line.extraDiscountPercent??0)&&(l.extraDiscountAmount??0)===0&&(line.extraDiscountAmount??0)===0&&Number.isFinite(l.quantity)&&l.quantity>0);
  if(match)match.quantity=Number((match.quantity+line.quantity).toPrecision(15));
  else next.push({...line});
 }
 if(next.length>500)throw new Error('An order may contain at most 500 product lines.');
 return next;
}

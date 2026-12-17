/** Read-only fulfillment facts for the existing single-invoice lifecycle.
 * Never infer an allocation from order status or from a mutable product master. */
export interface FulfillmentOrderLine {position:number;productId:string;unitId:string;quantity:number}
export interface FulfillmentInvoiceLine {productId:string;unitId:string|null;quantity:number}
export interface FulfillmentLine {position:number;ordered:number;invoiced:number|null;pending:number|null; returned?:number|null; net?:number|null; cancelled?:number}
export interface FulfillmentSummary {
 state:'PARTIAL_CLOSED'|'UNBILLED'|'PARTIAL'|'FULL'|'CANCELLED'|'REVIEW';
 lines:FulfillmentLine[];
 invoiceCount:number;
}
const tolerance=1e-6;
export function deriveLegacyFulfillment(order:readonly FulfillmentOrderLine[],invoice:readonly FulfillmentInvoiceLine[],invoiceStatus:string|null,orderStatus:string,linked:boolean):FulfillmentSummary {
 const review=():FulfillmentSummary=>({state:'REVIEW',invoiceCount:linked?1:0,lines:order.map(l=>({position:l.position,ordered:l.quantity,invoiced:null,pending:null}))});
 if(!order.length||order.some(l=>!Number.isFinite(l.quantity)||l.quantity<=0))return review();
 const billedLifecycle=['INVOICED','DISPATCHED','CLOSED'].includes(orderStatus);
 if(linked&&invoiceStatus!=='POSTED'&&invoiceStatus!=='CANCELLED')return review();
 if(!linked&&billedLifecycle)return review();
 if(orderStatus==='CANCELLED'&&invoiceStatus==='POSTED')return review();
 if(!linked||invoiceStatus==='CANCELLED'){
   if(linked||billedLifecycle)return review(); // historical reversals require reconciliation, not automatic reopening
   return {state:orderStatus==='CANCELLED'?'CANCELLED':'UNBILLED',invoiceCount:0,lines:order.map(l=>({position:l.position,ordered:l.quantity,invoiced:0,pending:orderStatus==='CANCELLED'?0:l.quantity}))};
 }
 const key=(l:{productId:string;unitId:string|null})=>JSON.stringify([l.productId,l.unitId]);
 const orderGroups=new Map<string,FulfillmentOrderLine[]>();
 for(const l of order){const k=key(l);orderGroups.set(k,[...(orderGroups.get(k)??[]),l]);}
 const quantities=new Map<string,number>();
 for(const l of invoice){
   const k=key(l);
   if(!orderGroups.has(k)||!Number.isFinite(l.quantity)||l.quantity<=0)return review();
   quantities.set(k,(quantities.get(k)??0)+l.quantity);
 }
 if(!invoice.length)return review();
 const lines:FulfillmentLine[]=[];
 for(const [k,group] of orderGroups){
   const ordered=group.reduce((n,l)=>n+l.quantity,0), billed=quantities.get(k)??0;
   if(billed>ordered+tolerance)return review();
   // Duplicate product/UOM is only unambiguous when the entire group or none is billed.
   if(group.length>1&&billed>tolerance&&Math.abs(billed-ordered)>tolerance)return review();
   for(const l of group){
     const invoiced=group.length===1?Math.min(l.quantity,billed):billed<=tolerance?0:l.quantity;
     lines.push({position:l.position,ordered:l.quantity,invoiced,pending:Math.max(0,Number((l.quantity-invoiced).toFixed(6)))});
   }
 }
 lines.sort((a,b)=>a.position-b.position);
 return {state:lines.every(l=>l.pending===0)?'FULL':'PARTIAL',lines,invoiceCount:1};
}

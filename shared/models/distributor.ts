export type Due={id:string;customerId:string;invoiceDate:string;outstandingAmount:number;invoiceNumber:string;tdsRate:number};
export function allocate(rows:Due[],id:string,amount:number,order:'newest'|'oldest'){
  const chosen=rows.find(r=>r.id===id);
  if(!chosen||!Number.isSafeInteger(Math.round(amount*100))||amount<=0)return [];
  let left=Math.round(amount*100);
  return rows.filter(r=>r.customerId===chosen.customerId).sort((a,b)=>
    (order==='newest'?-1:1)*(a.invoiceDate.localeCompare(b.invoiceDate)||a.invoiceNumber.localeCompare(b.invoiceNumber)||a.id.localeCompare(b.id)))
    .flatMap(r=>{
      const paise=Math.min(left,Math.round(r.outstandingAmount*100));
      if(paise<=0)return [];
      left-=paise;
      return [{id:r.id,paise}];
    });
}
export type RuleKind='scheme'|'moq'|'commission';
export type Rule={kind:RuleKind; target:string; threshold:number; rate:number; extra:number; start:string; end:string};
export type RuleRequest={approve?:{repId:string;start:string;end:string;paise:number};kind:RuleKind; branch?:string; version?:number; rules?:Rule[]};
export type RuleSet={branch:string; version:number; rules:Rule[]; editable:boolean};
export function validateRules(kind:RuleKind,rules:Rule[]){
  if(!Array.isArray(rules)||rules.length>2000)throw Error('Invalid rules.');
  const seen=new Set<string>();
  for(const r of rules){
    if(r.kind!==kind||typeof r.target!=='string'||!r.target.trim()||r.target!==r.target.trim()||r.target.length>160||
      ![r.rate,r.threshold,r.extra].every(n=>Number.isFinite(n)&&n>=0&&n<=1e9)||r.rate>100||
      (kind==='scheme'&&(!r.threshold||(!r.rate&&!r.extra)))||
      (kind==='moq'&&!r.extra))throw Error('Check target, quantities and percentage (0–100).');
    if(kind==='commission'&&(!r.extra||rules.some(o=>o.target===r.target&&o.extra!==r.extra)))throw Error('Use one positive target per DSR.');
    if(kind==='scheme'){
      for(const d of [r.start,r.end])if(typeof d!=='string'||!/^\d{4}-\d\d-\d\d$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)throw Error('Enter valid scheme dates.');
      if(r.start>r.end)throw Error('Check date range.');
      if(rules.some(o=>o!==r&&o.target===r.target&&o.threshold===r.threshold&&o.start<=r.end&&o.end>=r.start))throw Error('Overlapping scheme slabs.');
    }
    const key=JSON.stringify([r.target,kind==='moq'?0:r.threshold,kind==='scheme'?r.start:'']);
    if(seen.has(key))throw Error('Duplicate rule.');
    seen.add(key);
  }
}
export function tier(rules:Rule[],target:string,value:number,date=''){
  return rules.filter(r=>r.target===target&&value>=r.threshold&&(r.kind!=='scheme'||(date>=r.start&&date<=r.end))).sort((a,b)=>b.threshold-a.threshold)[0];
}
export function schemeLine(line:any,rules:Rule[],supplier:string,day:string){
  const r=tier(rules,supplier,Number(line.quantity),day);
  if(!r||Number(line.discountValue)||!(line.unitPrice>0))return line;
  const free=Math.floor(line.quantity/r.threshold)*r.extra;
  const discountValue=Math.round((free*line.unitPrice+line.quantity*line.unitPrice*r.rate/100)*100)/100;
  return discountValue>0?{...line,quantity:Number(line.quantity)+free,discountType:'AMOUNT',discountValue}:line;
}

export function reorder(min:number,moq:number,stock:number,suggested:number){
  return stock<=min||suggested>0?Math.max(suggested,moq,Math.ceil(min-stock)):0;
}

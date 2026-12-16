import {getDatabaseConnection} from '../database/database-connection';
import {inventoryReadBranchIds,type InventoryBranchScope} from '../database/repositories/inventory-branch-scope';
import type {LedgerStatement,LedgerStatementRequest} from '../../shared/models/accounts';
import {escapeDocumentText as e,type DocumentCompanyIdentity} from './document-template.service';
import {validateDocumentTemplate,type DocumentTemplateSettings} from '../../shared/models/document-template';
function validDate(s:unknown):s is string {
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
 const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;
}
export function readLedgerStatement(shopId:string,scope:InventoryBranchScope,req:LedgerStatementRequest,customerIds?:readonly string[]):LedgerStatement{
 if(!req||!['customer','supplier'].includes(req.party)||typeof req.partyId!=='string'||!req.partyId||req.partyId.length>128)throw Error('Select a valid account.');
 if((req.from!==undefined&&!validDate(req.from))||(req.to!==undefined&&!validDate(req.to))||(req.from&&req.to&&req.from>req.to))throw Error('Choose a valid statement period.');
 const customer=req.party==='customer', table=customer?'Customer':'Supplier',key=customer?'customerId':'supplierId', code=customer?'customerCode':'supplierCode';
 if(customer&&customerIds!==undefined&&!customerIds.includes(req.partyId))throw Error('Account outside authorized visibility.');
 const db=getDatabaseConnection(),branches=JSON.stringify(inventoryReadBranchIds(shopId,scope));
 return db.transaction(()=>{
 const party=db.prepare('SELECT name,'+code+' AS code,gstNumber AS gstin FROM '+table+' WHERE id=?'+(customer?' AND shopId=? AND isWalkIn=0':'')).get(...(customer?[req.partyId,shopId]:[req.partyId])) as {name:string;code:string;gstin:string|null}|undefined;
 if(!party)throw Error('Account unavailable.');
 const where='shopId=? AND '+key+'=? AND branchId IN (SELECT value FROM json_each(?))';
 const binds=[shopId,req.partyId,branches];
 const day="date(occurredAt,'localtime')";
 const opening=req.from?(db.prepare('SELECT COALESCE(SUM(ROUND(debitAmount*100)-ROUND(creditAmount*100)),0) AS total FROM '+table+'LedgerEntry WHERE '+where+' AND '+day+'<?').get(...binds,req.from) as {total:number}).total:0;
 const records=db.prepare('SELECT '+day+' AS date,entryType AS type,COALESCE(referenceNumber,referenceType) AS reference,ROUND(debitAmount*100) AS debitPaise,ROUND(creditAmount*100) AS creditPaise,notes FROM '+table+'LedgerEntry WHERE '+where+' AND (? IS NULL OR '+day+'>=?) AND (? IS NULL OR '+day+'<=?) ORDER BY occurredAt,createdAt,id LIMIT 10001').all(...binds,req.from??null,req.from??null,req.to??null,req.to??null) as Omit<LedgerStatement['rows'][number],'balancePaise'>[];
 if(records.length>10000)throw Error('Statement exceeds 10,000 transactions. Select a shorter period; no rows were omitted.');
 let running=opening,debit=0,credit=0;
 const rows=records.map(r=>{debit+=r.debitPaise;credit+=r.creditPaise;running+=r.debitPaise-r.creditPaise;return {...r,balancePaise:running};});
 if(![opening,debit,credit,running].every(Number.isSafeInteger))throw Error('Statement amount exceeds safe precision.');
 return {...party,party:req.party,from:req.from,to:req.to,openingPaise:opening,debitPaise:debit,creditPaise:credit,closingPaise:running,rows};
 })();
}
const amount=(p:number)=>new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.abs(p)/100);
const balance=(p:number)=>amount(p)+(p>0?' Dr':p<0?' Cr':' Nil');
const image=(s:unknown)=>typeof s==='string'&&s.length<=400000&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)?s:null;
export function renderLedgerStatement(s:LedgerStatement,company:DocumentCompanyIdentity,branch:string,raw:DocumentTemplateSettings):string{
 const settings=validateDocumentTemplate(raw),logo=image(company.logoDataUrl),signature=image(settings.signatureDataUrl);
 const title=s.party==='customer'?'CUSTOMER LEDGER STATEMENT':'SUPPLIER LEDGER STATEMENT';
 const meaning=s.closingPaise===0?'Settled':s.party==='customer'?(s.closingPaise>0?'Receivable':'Customer advance'):(s.closingPaise<0?'Payable':'Supplier advance');
 const cells=(v:unknown[])=>'<tr>'+v.map((x,i)=>'<td'+(i>=3&&i<=5?' class="num"':'')+'>'+e(x)+'</td>').join('')+'</tr>';
 return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#14243b;margin:0}header{display:flex;gap:14px;align-items:center;border-bottom:2px solid #245a91;padding-bottom:12px}h1{font-size:19px;text-align:center;color:#245a91}h2{margin:0;font-size:17px}p{margin:5px 0}img{max-width:90px;max-height:65px;object-fit:contain}.meta,.summary{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px;background:#eff4f8;margin:12px 0;break-inside:avoid}small{display:block;color:#526477}strong{display:block;margin-top:4px;font-size:13px}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}th{background:#14243b;color:white;text-align:left}td,th{padding:6px 4px;overflow-wrap:anywhere;border-bottom:1px solid #dbe3ec}tr{break-inside:avoid}.num{text-align:right;font-variant-numeric:tabular-nums}tbody tr:nth-child(even){background:#f4f7fa}.wm{position:fixed;top:48%;left:50%;width:100%;text-align:center;pointer-events:none;z-index:5;font-weight:bold}footer{margin-top:18px;border-top:1px solid #cbd5e1;padding-top:8px;color:#526477}</style></head><body>
 ${settings.watermarkEnabled?'<div class="wm" style="color:'+settings.watermarkColor+';opacity:'+settings.watermarkOpacity/100+';font-size:'+settings.watermarkFontSize+'pt;transform:translate(-50%,-50%) rotate(-'+settings.watermarkRotation+'deg)">'+(settings.watermarkMode==='LOGO'&&logo?'<img style="max-width:45%;max-height:260px" src="'+e(logo)+'">':'ACCOUNT STATEMENT')+'</div>':''}
 <header>${settings.showLogo&&logo?'<img src="'+e(logo)+'" alt="Company logo">':''}<div><h2>${e(company.name)}</h2><p>${e(company.address)}</p><p>GSTIN: ${e(company.gstin)}</p></div></header>
 <h1>${title}</h1><p style="text-align:center">${e(s.from??'Beginning')} — ${e(s.to??'All recorded dates')}</p>
 <div class="meta"><div><small>Account name</small><strong>${e(s.name)}</strong></div><div><small>Account code</small><strong>${e(s.code)}</strong></div><div><small>GSTIN</small>${e(s.gstin)}</div><div><small>Branch scope (all warehouses)</small>${e(branch)}</div></div>
 <div class="summary">${[['Opening balance',balance(s.openingPaise)],['Total debit',amount(s.debitPaise)],['Total credit',amount(s.creditPaise)],['Closing balance',balance(s.closingPaise)+' — '+meaning]].map(([k,v])=>'<div><small>'+e(k)+'</small><strong>INR '+e(v)+'</strong></div>').join('')}</div>
 <table><colgroup><col style="width:12%"><col style="width:15%"><col style="width:15%"><col style="width:14%"><col style="width:14%"><col style="width:15%"><col style="width:15%"></colgroup><thead><tr><th>Date</th><th>Particulars</th><th>Reference</th><th class="num">Debit (INR)</th><th class="num">Credit (INR)</th><th class="num">Balance (INR)</th><th>Remarks</th></tr></thead><tbody>
 ${s.rows.map(r=>cells([r.date,r.type.replaceAll('_',' '),r.reference,amount(r.debitPaise),amount(r.creditPaise),balance(r.balancePaise),r.notes??''])).join('')||'<tr><td colspan="7">No transactions in selected period.</td></tr>'}</tbody></table>
 <div class="summary"><div><small>Closing balance</small><strong>INR ${e(balance(s.closingPaise))}</strong></div><div><small>Account status</small><strong>${e(meaning)}</strong></div></div>
 <div style="text-align:right;break-inside:avoid">${signature?'<img src="'+e(signature)+'" alt="Signature">':''}<p>Authorized Signatory</p></div><footer>Computer-generated account statement · SmartVyapar DMS · ${s.rows.length} transactions · Current master details</footer></body></html>`;
}

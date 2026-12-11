import { documentWatermark, validateDocumentTemplate, type DocumentTemplateSettings } from '../../shared/models/document-template';
import type { SalesInvoiceDetail } from '../../shared/models/sales';
import type { SalesOrderDetail } from '../../shared/models/sales-order';
import { formatWeight, formatTotalWeight } from '../../shared/models/weight';

export interface DocumentCompanyIdentity {
  name: string;
  address?: string | null;
  gstin?: string | null;
  logoDataUrl?: string | null;
}
export function escapeDocumentText(value: unknown): string {
  return String(value ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const e = escapeDocumentText;
const safeImage=(value:unknown):string|null=>typeof value==='string'&&value.length<=400000&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)?value:null;
const rupees=(value:number|null|undefined)=>value==null?'—':money(Math.round(value*100));

/** Pure trusted HTML template. Uses saved order total; never recalculates GST from mutable masters. */
export function renderSalesOrderDocument(order: SalesOrderDetail, company: DocumentCompanyIdentity, raw: DocumentTemplateSettings): string {
  const settings = validateDocumentTemplate(raw);
  const watermark = documentWatermark(order.status, settings);
  const logoWatermark = settings.watermarkEnabled && settings.watermarkMode==='LOGO' && !['DRAFT','CANCELLED'].includes(order.status) && safeImage(company.logoDataUrl);
  const signature=safeImage(settings.signatureDataUrl);
  const logo = settings.showLogo && company.logoDataUrl && company.logoDataUrl.length < 400000 &&
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(company.logoDataUrl) ? company.logoDataUrl : null;
  const meta = (label: string, value: unknown) => '<div><small>' + e(label) + '</small><strong>' + e(value) + '</strong></div>';
  const rows = order.lines.map((line, i) => '<tr><td>' + (i+1) + '</td><td>' + e(line.productName ?? line.productCode) +
    '<small>' + e(line.productCode) + '</small></td><td>' + e(line.uom) + '</td><td class="num">' + e(line.quantity) + '</td>' +
    (settings.showWeight ? '<td class="num">' + e(formatWeight(line)) + '</td>' : '') +
    '<td class="num">' + (line.pricePaise == null ? '—' : e(money(line.pricePaise))) + '</td><td class="num">'+e(line.discountPercent??0)+'% + '+e(line.extraDiscountPercent??0)+'%<small>'+e(rupees(line.extraDiscountAmount))+'</small></td></tr>').join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>
  @page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#14243b;margin:0}
  header{display:flex;justify-content:space-between;gap:16px;border-bottom:1px solid #245a91;padding-bottom:12px}
  h1{font-size:22px;margin:0;color:#245a91}h2{font-size:17px;margin:0}h3{font-size:12px;margin:14px 0 5px}
  small{display:block;color:#526477;margin-top:3px}strong{display:block;margin-top:3px} .identity{display:flex;gap:10px;align-items:center}
  img{max-width:70px;max-height:52px;object-fit:contain}.meta,.addresses{display:grid;gap:10px;margin-top:12px}
  .meta{grid-template-columns:repeat(3,1fr);background:#eff4f8;padding:10px;border-radius:6px}
  .addresses{grid-template-columns:1fr 1fr}.addresses>div,.summary{border:1px solid #cbd5e1;border-radius:6px;padding:10px;overflow-wrap:anywhere}
  table{width:100%;border-collapse:collapse;table-layout:auto}thead{display:table-header-group}th{background:#14243b;color:white;text-align:left}
  td,th{padding:7px 5px;overflow-wrap:anywhere}tr{break-inside:avoid}tbody tr:nth-child(even){background:#eff4f8}.num{text-align:right}
  .summary{margin-top:14px;break-inside:avoid}.total{background:#14243b;color:white;padding:10px;font-size:16px;display:flex;justify-content:space-between}
  .watermark{position:fixed;top:48%;left:50%;width:100%;text-align:center;pointer-events:none;z-index:5;font-weight:bold;overflow-wrap:anywhere}
  .note{color:#526477;margin-top:12px}footer{border-top:1px solid #cbd5e1;margin-top:18px;padding-top:7px;color:#526477}
  </style></head><body>
  ${logoWatermark ? '<div class="watermark" style="opacity:'+settings.watermarkOpacity/100+';transform:translate(-50%,-50%) rotate(-'+settings.watermarkRotation+'deg)"><img style="max-width:45%;max-height:260px" src="'+e(logoWatermark)+'" alt="Company watermark"></div>' : watermark ? '<div class="watermark" style="color:'+watermark.color+';opacity:'+watermark.opacity/100+';font-size:'+settings.watermarkFontSize+'pt;transform:translate(-50%,-50%) rotate(-'+settings.watermarkRotation+'deg)">'+e(watermark.text)+'</div>' : ''}
  <header><div class="identity">${logo ? '<img alt="Company logo" src="'+e(logo)+'">' : ''}<div><h2>${e(company.name)}</h2><small>${e(company.address)}</small><small>GSTIN: ${e(company.gstin)}</small></div></div>
  <div style="text-align:right"><h1>SALES ORDER</h1><small>NOT A TAX INVOICE</small><strong>${e(order.status)}</strong></div></header>
  <div class="meta">${meta('ORDER REFERENCE',order.reference)}${meta('ORDER DATE',order.orderDate)}${meta('DELIVERY DATE',order.deliveryDate)}
  ${meta('BRANCH',order.branchName)}${meta('STOCK LOCATION',order.stockLocationName)}${meta('PLACE OF SUPPLY',order.placeOfSupply)}</div>
  <div class="addresses"><div><small>BILL TO</small><strong>${e(order.retailerName)}</strong><div>${e(order.billingAddress)}</div><small>GSTIN: ${e(order.customerGstNumber)}</small></div>
  <div><small>SHIP TO</small><strong>${e(order.retailerName)}</strong><div>${e(order.shippingAddress)}</div></div></div>
  <h3>ITEM DETAILS</h3><table><thead><tr><th>#</th><th>Description / Code</th><th>UOM</th><th class="num">Qty</th>${settings.showWeight?'<th class="num">Weight</th>':''}<th class="num">Unit Rate</th><th class="num">Saved discounts</th></tr></thead><tbody>${rows}</tbody></table>
  ${settings.showWeight ? '<small>Total weight: '+e(formatTotalWeight(order.lines) || '—')+'</small>' : ''}
  <div class="summary">${meta('Salesperson',order.salesperson)}${meta('Payment terms',order.paymentTerms)}${meta('Notes',order.notes)}
  <small>Freight (recorded): ${order.freightAmount == null ? '—' : e(money(Math.round(order.freightAmount*100)))}</small>
  <div class="total"><span>ORDER TOTAL (saved)</span><b>${e(money(order.totalPaise))}</b></div>
  <small>Saved freight tax: ${e(rupees(order.freightTaxAmount))} · Saved round off: ${e(rupees(order.roundOff))}</small>
  ${order.invoiceId && order.invoiceGrandTotal!=null ? '<h3>Linked invoice totals (not order tax)</h3>'+[['Invoice',order.invoiceNumber],['Subtotal',rupees(order.invoiceSubtotal)],['Discount',rupees(order.invoiceDiscountTotal)],['Taxable',rupees(order.invoiceTaxableAmount)],['CGST',rupees(order.invoiceCgstTotal)],['SGST',rupees(order.invoiceSgstTotal)],['IGST',rupees(order.invoiceIgstTotal)],['Cess',rupees(order.invoiceCessTotal)],['Round off',rupees(order.invoiceRoundOff)],['Invoice total',rupees(order.invoiceGrandTotal)]].map(([k,v])=>meta(String(k),v)).join('') : ''}
  <div class="note">Order acknowledgement only. Historical order HSN and line tax snapshots are not available. Product and address labels reflect current master data.</div></div>
  <div style="text-align:right;margin-top:24px;break-inside:avoid">${signature?'<img style="max-width:140px;max-height:65px" alt="Signature" src="'+e(signature)+'">':''}<p>Authorized Signatory</p></div><footer>Generated by SmartVyapar | Offline DMS</footer></body></html>`;
}

/** Invoice amounts come exclusively from persisted invoice/line snapshots. */
export function renderSalesInvoiceDocument(detail:SalesInvoiceDetail,company:DocumentCompanyIdentity,raw:DocumentTemplateSettings):string{
 const s=validateDocumentTemplate(raw),i=detail.invoice;
 const posted=i.status==='POSTED', status=i.status==='HELD'?'DRAFT':i.status;
 const wm=documentWatermark(status,{...s,watermarkText:s.watermarkText==='SALES ORDER'?'TAX INVOICE':s.watermarkText});
 const logo=safeImage(company.logoDataUrl), signature=safeImage(s.signatureDataUrl);
 const logoWm=posted&&s.watermarkEnabled&&s.watermarkMode==='LOGO'&&logo;
 const tax=i.taxIdentitySnapshot;
 const groups=new Map<string,{hsn:string;rate:number;taxable:number;cgst:number;sgst:number;igst:number;cess:number}>();
 for(const l of detail.lines){
 const hsn=l.hsnSacCodeSnapshot||'Not recorded',key=hsn+'|'+l.taxRateSnapshot+'|'+l.cgstRate+'|'+l.sgstRate+'|'+l.igstRate;
 const g=groups.get(key)??{hsn,rate:l.taxRateSnapshot,taxable:0,cgst:0,sgst:0,igst:0,cess:0};
 g.taxable+=Math.round(l.taxableAmount*100);g.cgst+=Math.round(l.cgstAmount*100);g.sgst+=Math.round(l.sgstAmount*100);g.igst+=Math.round(l.igstAmount*100);g.cess+=Math.round(l.cessAmount*100);groups.set(key,g);
 }
 const tr=(values:unknown[])=>'<tr>'+values.map((v,n)=>'<td class="'+(n?'num':'')+'">'+e(v)+'</td>').join('')+'</tr>';
 const sums=[['Subtotal',i.subtotal],['Line discounts',i.lineDiscountTotal],['Invoice discount',i.invoiceDiscountTotal],['Taxable amount',i.taxableAmount],['CGST',i.cgstTotal],['SGST',i.sgstTotal],['IGST',i.igstTotal],['Cess',i.cessTotal],['Freight',i.freightAmount],['Freight tax (included as recorded)',i.freightTaxAmount],['Round off',i.roundOff],['Grand total',i.grandTotal]] as const;
 return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:10px Arial,sans-serif;color:#14243b}header{border-bottom:2px solid #245a91;display:flex;justify-content:space-between;gap:12px}h1{font-size:24px;color:#245a91}h2{font-size:15px}table{width:100%;border-collapse:collapse;margin:8px 0}thead{display:table-header-group}th{background:#14243b;color:white;padding:6px;text-align:left}td{padding:6px;border-bottom:1px solid #dbe3ec;overflow-wrap:anywhere}.num{text-align:right}tr{break-inside:avoid}.summary{break-inside:avoid;width:52%;margin-left:auto}.wm{position:fixed;top:48%;left:50%;width:100%;text-align:center;pointer-events:none;font-weight:bold;z-index:5}img{max-width:80px;max-height:60px}small{color:#526477}</style></head><body>
 ${logoWm?'<div class="wm" style="opacity:'+s.watermarkOpacity/100+';transform:translate(-50%,-50%) rotate(-'+s.watermarkRotation+'deg)"><img style="max-width:45%;max-height:260px" src="'+e(logoWm)+'"></div>':wm?'<div class="wm" style="color:'+wm.color+';opacity:'+wm.opacity/100+';font-size:'+s.watermarkFontSize+'pt;transform:translate(-50%,-50%) rotate(-'+s.watermarkRotation+'deg)">'+e(wm.text)+'</div>':''}
 <header><div>${s.showLogo&&logo?'<img src="'+e(logo)+'" alt="Company logo">':''}<h2>${e(company.name)}</h2><p>${e(company.address)}</p><p>Saved seller GSTIN: ${e(tax?.sellerGstin)}</p></div><div><h1>${posted?'TAX INVOICE':'INVOICE — '+e(i.status)}</h1><p>${e(i.invoiceNumber??i.draftReference)}</p><p>Date: ${e(i.invoiceDate)}</p><p>Due: ${e(i.dueDate)}</p></div></header>
 <p>Saved customer GSTIN: ${e(tax?.customerGstin)} · Place of supply: ${e(tax?.placeOfSupply)}</p><small>Company name/address are current profile details. Historical customer name/address are not recorded in this template. Missing tax identity is not reconstructed.</small>
 <h2>Items</h2><table><thead><tr>${['Product / Code','HSN','UOM','Qty',...(s.showWeight?['Weight']:[]),'Rate','Discount','Taxable','GST %','CGST','SGST','IGST','Cess','Total'].map(v=>'<th>'+e(v)+'</th>').join('')}</tr></thead><tbody>
 ${detail.lines.map(l=>tr([l.productNameSnapshot+' / '+l.productCodeSnapshot,l.hsnSacCodeSnapshot,l.unitNameSnapshot,l.transactionQuantity??l.quantity,...(s.showWeight?[formatWeight(l)]:[]),rupees(l.unitPrice),rupees(l.discountAmount+l.invoiceDiscountAllocation),rupees(l.taxableAmount),l.taxRateSnapshot,rupees(l.cgstAmount),rupees(l.sgstAmount),rupees(l.igstAmount),rupees(l.cessAmount),rupees(l.lineTotal)])).join('')}</tbody></table>
 <h2>HSN / GST summary — saved item tax amounts</h2><table><thead><tr><th>HSN</th><th>GST %</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>IGST</th><th>Cess</th></tr></thead><tbody>${[...groups.values()].map(g=>tr([g.hsn,g.rate,money(g.taxable),money(g.cgst),money(g.sgst),money(g.igst),money(g.cess)])).join('')}</tbody></table>
 <small>Item summary excludes separately recorded freight. Invoice totals below are persisted header values.</small><table class="summary"><tbody>${sums.map(([k,v])=>tr([k,rupees(v)])).join('')}</tbody></table>
 <p>${e(i.notes)}</p><div style="text-align:right;break-inside:avoid">${signature?'<img src="'+e(signature)+'" alt="Signature">':''}<p>Authorized Signatory</p></div><small>SmartVyapar · Offline DMS · ${e(i.status)}</small></body></html>`;
}

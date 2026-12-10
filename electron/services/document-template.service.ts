import { documentWatermark, validateDocumentTemplate, type DocumentTemplateSettings } from '../../shared/models/document-template';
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

/** Pure trusted HTML template. Uses saved order total; never recalculates GST from mutable masters. */
export function renderSalesOrderDocument(order: SalesOrderDetail, company: DocumentCompanyIdentity, raw: DocumentTemplateSettings): string {
  const settings = validateDocumentTemplate(raw);
  const watermark = documentWatermark(order.status, settings);
  const logo = settings.showLogo && company.logoDataUrl && company.logoDataUrl.length < 400000 &&
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(company.logoDataUrl) ? company.logoDataUrl : null;
  const meta = (label: string, value: unknown) => '<div><small>' + e(label) + '</small><strong>' + e(value) + '</strong></div>';
  const rows = order.lines.map((line, i) => '<tr><td>' + (i+1) + '</td><td>' + e(line.productName ?? line.productCode) +
    '<small>' + e(line.productCode) + '</small></td><td>' + e(line.uom) + '</td><td class="num">' + e(line.quantity) + '</td>' +
    (settings.showWeight ? '<td class="num">' + e(formatWeight(line)) + '</td>' : '') +
    '<td class="num">' + (line.pricePaise == null ? '—' : e(money(line.pricePaise))) + '</td></tr>').join('');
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
  ${watermark ? '<div class="watermark" style="color:'+watermark.color+';opacity:'+watermark.opacity/100+';font-size:'+settings.watermarkFontSize+'pt;transform:translate(-50%,-50%) rotate(-'+settings.watermarkRotation+'deg)">'+e(watermark.text)+'</div>' : ''}
  <header><div class="identity">${logo ? '<img alt="Company logo" src="'+e(logo)+'">' : ''}<div><h2>${e(company.name)}</h2><small>${e(company.address)}</small><small>GSTIN: ${e(company.gstin)}</small></div></div>
  <div style="text-align:right"><h1>SALES ORDER</h1><small>NOT A TAX INVOICE</small><strong>${e(order.status)}</strong></div></header>
  <div class="meta">${meta('ORDER REFERENCE',order.reference)}${meta('ORDER DATE',order.orderDate)}${meta('DELIVERY DATE',order.deliveryDate)}
  ${meta('BRANCH',order.branchName)}${meta('STOCK LOCATION',order.stockLocationName)}${meta('PLACE OF SUPPLY',order.placeOfSupply)}</div>
  <div class="addresses"><div><small>BILL TO</small><strong>${e(order.retailerName)}</strong><div>${e(order.billingAddress)}</div><small>GSTIN: ${e(order.customerGstNumber)}</small></div>
  <div><small>SHIP TO</small><strong>${e(order.retailerName)}</strong><div>${e(order.shippingAddress)}</div></div></div>
  <h3>ITEM DETAILS</h3><table><thead><tr><th>#</th><th>Description / Code</th><th>UOM</th><th class="num">Qty</th>${settings.showWeight?'<th class="num">Weight</th>':''}<th class="num">Unit Rate</th></tr></thead><tbody>${rows}</tbody></table>
  ${settings.showWeight ? '<small>Total weight: '+e(formatTotalWeight(order.lines) || '—')+'</small>' : ''}
  <div class="summary">${meta('Salesperson',order.salesperson)}${meta('Payment terms',order.paymentTerms)}${meta('Notes',order.notes)}
  <small>Freight (recorded): ${order.freightAmount == null ? '—' : e(money(Math.round(order.freightAmount*100)))}</small>
  <div class="total"><span>ORDER TOTAL (saved)</span><b>${e(money(order.totalPaise))}</b></div>
  <div class="note">Order acknowledgement only. Detailed historical tax and discount breakdown is unavailable in this template until order snapshots are supported.</div></div>
  <p style="text-align:right;margin-top:32px">Authorized Signatory</p><footer>Generated by SmartVyapar | Offline DMS</footer></body></html>`;
}

import { deriveLegacyFulfillment, type FulfillmentOrderLine, type FulfillmentInvoiceLine } from '../../../shared/models/order-fulfillment';
import { getDatabaseConnection } from '../database-connection';
import {emptyMonths,monthBounds,type SalesListFilters} from '../../../shared/models/monthly-transactions';
import { inventoryReadBranchIds, inventoryReadLocationIds } from './inventory-branch-scope';
import { SalesOrderDetail, SalesOrderInput, SalesOrderLine, SalesOrderStatus, SalesOrderSummary, SalesOrderScope } from '../../../shared/models/sales-order';

const orderColumns = `
  o.id, o.branchId, o.stockLocationId,
  (SELECT sl.name FROM StockLocation sl WHERE sl.id = o.stockLocationId) AS stockLocationName,
  o.reference, o.orderDate, o.deliveryDate, o.salesperson, o.paymentTerms, o.notes,
  o.status, o.invoiceId, o.totalPaise, o.createdAt, o.placeOfSupply, o.retailerDiscountPercent,
  o.freightAmount, o.freightTaxTreatment, o.freightTaxAmount, o.roundOff
`;

const summary = `
  SELECT ${orderColumns}, c.customerCode AS retailerCode, c.name AS retailerName, i.invoiceNumber,
    CASE WHEN o.status='CONFIRMED' THEN (SELECT COUNT(*) FROM SalesOrderLine l WHERE l.orderId=o.id
      AND ROUND(l.quantity-COALESCE((SELECT SUM(a.quantity) FROM SalesOrderInvoiceAllocation a JOIN SalesInvoice h ON h.id=a.invoiceId AND h.status='POSTED'
        WHERE a.orderId=o.id AND a.orderLinePosition=l.position),0),6)>0) END AS pendingLines,
    (SELECT b.name FROM Branch b WHERE b.id=o.branchId AND b.shopId=o.shopId) AS branchName
  FROM SalesOrder o JOIN Customer c ON c.id = o.customerId
  LEFT JOIN SalesInvoice i ON i.id = o.invoiceId AND i.shopId=o.shopId AND i.branchId=o.branchId
`;

const withinScope = `
  o.branchId IN (SELECT value FROM json_each(?))
  AND o.stockLocationId IN (SELECT value FROM json_each(?))
  AND (? IS NULL OR o.ownerUserId IN (SELECT value FROM json_each(?)))
  AND (? IS NULL OR o.customerId IN (SELECT value FROM json_each(?)))
`;

function scopeBindings(shopId: string, scope: SalesOrderScope) {
  const owners = scope.ownerUserIds === undefined ? null : JSON.stringify(scope.ownerUserIds);
  const customers = scope.customerIds === undefined ? null : JSON.stringify(scope.customerIds);
  return [JSON.stringify(inventoryReadBranchIds(shopId, scope.branchScope)), JSON.stringify(inventoryReadLocationIds(shopId,scope.branchScope)), owners, owners, customers, customers];
}

export class SalesOrderRepository {
  list(shopId: string, search: string, page: number, status: string, scope: SalesOrderScope = {}, filters:SalesListFilters={}): SalesOrderSummary[] {
    return getDatabaseConnection().prepare(`${summary}
      WHERE o.shopId = ? AND ${withinScope} AND (? = '' OR (?='BACKORDER' AND o.status='CONFIRMED' AND o.invoiceId IS NULL) OR o.status = ? OR (?='INVOICED' AND o.status IN ('DISPATCHED','CLOSED')))
        AND (?='' OR o.orderDate>=?) AND (?='' OR o.orderDate<=?) AND (?='' OR c.customerCode=?) AND (?='' OR instr(lower(COALESCE(o.salesperson,'')),lower(?)))
        AND (instr(lower(o.reference), ?) OR instr(lower(c.name), ?) OR instr(lower(c.customerCode), ?))
      ORDER BY o.createdAt DESC, o.rowid DESC LIMIT 25 OFFSET ?
    `).all(shopId, ...scopeBindings(shopId, scope), status, status, status, status, filters.dateFrom??'',filters.dateFrom??'',filters.dateTo??'',filters.dateTo??'',filters.customerCode??'',filters.customerCode??'',filters.salesperson??'',filters.salesperson??'',search, search, search, (page - 1) * 25) as SalesOrderSummary[];
  }

  monthly(shopId:string,year:number,scope:SalesOrderScope={}){
    const {start,end}=monthBounds(year);const db=getDatabaseConnection();const months=emptyMonths();
    const counts=db.prepare(`SELECT CAST(substr(o.orderDate,6,2) AS INTEGER) month,COUNT(*) total,
      SUM(o.status='DRAFT') draft,SUM(o.status='CONFIRMED') confirmed,
      SUM(o.status IN ('INVOICED','DISPATCHED','CLOSED')) invoiced,SUM(o.status='CANCELLED') cancelled
      FROM SalesOrder o WHERE o.shopId=? AND ${withinScope} AND o.orderDate>=? AND o.orderDate<? GROUP BY month`)
      .all(shopId,...scopeBindings(shopId,scope),start,end) as {month:number;total:number;draft:number;confirmed:number;invoiced:number;cancelled:number}[];
    for(const row of counts)if(months[row.month-1])Object.assign(months[row.month-1],row);
    // Only linked posted invoices visible through authorized orders; POS-only invoices are separate.
    const amounts=db.prepare(`SELECT CAST(substr(i.invoiceDate,6,2) AS INTEGER) month,SUM(ROUND(i.grandTotal*100)) amountPaise
      FROM SalesInvoice i WHERE i.shopId=? AND i.status='POSTED' AND i.invoiceDate>=? AND i.invoiceDate<?
      AND i.stockLocationId IN (SELECT value FROM json_each(?))
      AND EXISTS (SELECT 1 FROM SalesOrder o JOIN SalesOrderInvoiceLink k ON k.orderId=o.id WHERE k.invoiceId=i.id AND o.stockLocationId=i.stockLocationId AND o.customerId=i.customerId AND o.shopId=i.shopId AND o.branchId=i.branchId AND ${withinScope}) GROUP BY month`)
      .all(shopId,start,end,JSON.stringify(inventoryReadLocationIds(shopId,scope.branchScope)),...scopeBindings(shopId,scope)) as {month:number;amountPaise:number}[];
    for(const row of amounts)if(months[row.month-1])months[row.month-1].amountPaise=row.amountPaise;
    return months;
  }

  get(shopId: string, id: string, scope: SalesOrderScope = {}): SalesOrderDetail {
    const db = getDatabaseConnection();
    const order = db.prepare(`
      SELECT ${orderColumns}, c.customerCode AS retailerCode, c.name AS retailerName,
             c.phone AS customerPhone, c.gstNumber AS customerGstNumber,
             NULLIF(TRIM(COALESCE(c.billingAddressLine1, '') ||
               CASE WHEN c.billingAddressLine2 IS NOT NULL AND TRIM(c.billingAddressLine2) <> '' THEN ', ' || c.billingAddressLine2 ELSE '' END ||
               CASE WHEN c.city IS NOT NULL AND TRIM(c.city) <> '' THEN ', ' || c.city ELSE '' END ||
               CASE WHEN c.state IS NOT NULL AND TRIM(c.state) <> '' THEN ', ' || c.state ELSE '' END ||
               CASE WHEN c.postalCode IS NOT NULL AND TRIM(c.postalCode) <> '' THEN ' - ' || c.postalCode ELSE '' END), '') AS billingAddress,
             NULLIF(TRIM(COALESCE(c.shippingAddressLine1, '') ||
               CASE WHEN c.shippingAddressLine2 IS NOT NULL AND TRIM(c.shippingAddressLine2) <> '' THEN ', ' || c.shippingAddressLine2 ELSE '' END ||
               CASE WHEN c.city IS NOT NULL AND TRIM(c.city) <> '' THEN ', ' || c.city ELSE '' END ||
               CASE WHEN c.state IS NOT NULL AND TRIM(c.state) <> '' THEN ', ' || c.state ELSE '' END ||
               CASE WHEN c.postalCode IS NOT NULL AND TRIM(c.postalCode) <> '' THEN ' - ' || c.postalCode ELSE '' END), '') AS shippingAddress,
             pb.name AS priceBookName,
             (SELECT b.name FROM Branch b WHERE b.id=o.branchId AND b.shopId=o.shopId) AS branchName,
             i.invoiceNumber,
             i.subtotal AS invoiceSubtotal,
             (COALESCE(i.lineDiscountTotal, 0) + COALESCE(i.invoiceDiscountTotal, 0)) AS invoiceDiscountTotal,
             i.taxableAmount AS invoiceTaxableAmount,
             i.cgstTotal AS invoiceCgstTotal,
             i.sgstTotal AS invoiceSgstTotal,
             i.igstTotal AS invoiceIgstTotal,
             i.cessTotal AS invoiceCessTotal,
             i.roundOff AS invoiceRoundOff,
             i.grandTotal AS invoiceGrandTotal
      FROM SalesOrder o
      JOIN Customer c ON c.id = o.customerId
      LEFT JOIN PriceBook pb ON pb.id = c.priceBookId
      LEFT JOIN SalesInvoice i ON i.id = o.invoiceId AND i.shopId=o.shopId AND i.branchId=o.branchId
      WHERE o.shopId = ? AND o.id = ? AND ${withinScope}
    `).get(shopId, id, ...scopeBindings(shopId, scope)) as SalesOrderDetail | undefined;
    if (!order) throw new Error('Sales order was not found.');
    order.lines = db.prepare(`
      SELECT p.productCode, p.hsnSacCode, p.name AS productName, u.shortName AS uom, l.quantity,
             l.pricePaise, l.weight, l.weightUnit,
             COALESCE(l.discountPercent, 0) AS discountPercent,
             COALESCE(l.extraDiscountPercent, 0) AS extraDiscountPercent,
             COALESCE(l.extraDiscountAmount, 0) AS extraDiscountAmount,
             COALESCE(tr.rate, 0) AS gstRate
      FROM SalesOrderLine l
      JOIN Product p ON p.id = l.productId
      JOIN UnitOfMeasure u ON u.id = l.unitId
      LEFT JOIN TaxRate tr ON tr.id = p.taxRateId
      WHERE l.orderId = ? ORDER BY l.position
    `).all(id) as SalesOrderDetail['lines'];
    order.history = db.prepare('SELECT status, occurredAt, actor, reason FROM SalesOrderEvent WHERE orderId = ? ORDER BY id')
      .all(id) as SalesOrderDetail['history'];
    const fulfillmentLines = db.prepare('SELECT position,productId,unitId,quantity FROM SalesOrderLine WHERE orderId=? ORDER BY position').all(id) as FulfillmentOrderLine[];
    // Existing order scope is already enforced above. Require exact company, customer,
    // branch and warehouse agreement before exposing any invoice-derived facts.
    const linked = order.invoiceId ? db.prepare(`
      SELECT i.id,i.status FROM SalesInvoice i JOIN SalesOrder o ON o.invoiceId=i.id
      WHERE o.id=? AND o.shopId=? AND i.shopId=o.shopId AND i.customerId=o.customerId
        AND i.branchId=o.branchId AND i.stockLocationId=o.stockLocationId
    `).get(id,shopId) as {id:string;status:string}|undefined : undefined;
    const billedLines = linked?.status==='POSTED' ? db.prepare('SELECT productId,unitId,transactionQuantity AS quantity FROM SalesInvoiceLine WHERE salesInvoiceId=?').all(linked.id) as FulfillmentInvoiceLine[] : [];
    order.fulfillment=deriveLegacyFulfillment(fulfillmentLines,billedLines,linked?.status??null,order.status,!!order.invoiceId);
    const links = db.prepare(`
      SELECT i.id,i.invoiceNumber,i.status,i.invoiceDate,i.grandTotal,i.freightAmount,
        (SELECT group_concat(q.label, ' · ') FROM (
          SELECT rtrim(rtrim(printf('%.6f', sum(il.transactionQuantity)), '0'), '.') || ' ' || u.shortName AS label
          FROM SalesInvoiceLine il JOIN UnitOfMeasure u ON u.id=il.unitId
          WHERE il.salesInvoiceId=i.id AND il.transactionQuantity IS NOT NULL
          GROUP BY il.unitId ORDER BY u.shortName
        ) q) AS quantities
      FROM SalesOrderInvoiceLink k
      JOIN SalesOrder o ON o.id=k.orderId JOIN SalesInvoice i ON i.id=k.invoiceId
      WHERE o.id=? AND i.shopId=o.shopId AND i.customerId=o.customerId
      AND i.branchId=o.branchId AND i.stockLocationId=o.stockLocationId ORDER BY k.rowid
    `).all(id) as NonNullable<SalesOrderDetail['linkedInvoices']>;
    order.linkedInvoices = links;
    const allocated = db.prepare(`
      SELECT a.orderLinePosition AS position,a.invoiceId,a.quantity,il.extraDiscountAmount
      FROM SalesOrderInvoiceAllocation a JOIN SalesInvoice i ON i.id=a.invoiceId
      JOIN SalesInvoiceLine il ON il.id=a.invoiceLineId AND il.salesInvoiceId=i.id
      WHERE a.orderId=? AND i.status='POSTED'
    `).all(id) as {position:number;invoiceId:string;quantity:number;extraDiscountAmount:number|null}[];
    if (allocated.length) {
      const totals = new Map<number,number>();
      const active = new Set(links.filter(i=>i.status==='POSTED').map(i=>i.id));
      const billed = new Set(allocated.map(a=>a.invoiceId));
      let review = links.some(i=>!['POSTED','CANCELLED'].includes(i.status)) || active.size!==billed.size;
      order.billedDiscountPaise = order.lines.map(()=>0);
      for (const a of allocated) {
        if (!active.has(a.invoiceId) || !order.lines[a.position]) { review=true; continue; }
        order.billedDiscountPaise[a.position] += Math.round((a.extraDiscountAmount??0)*100);
        totals.set(a.position,(totals.get(a.position)??0)+a.quantity);
      }
      const lines = fulfillmentLines.map(l=>{
        const invoiced = Number((totals.get(l.position)??0).toFixed(6));
        const pending = Number((l.quantity-invoiced).toFixed(6));
        if (pending<0) review=true;
        return {position:l.position,ordered:l.quantity,invoiced,pending};
      });
      const full = lines.every(l=>l.pending===0);
      const closedBalance = !full && order.status==='CLOSED' && !order.invoiceId &&
        order.history.some(e=>e.status==='CLOSED' && e.reason?.startsWith('Remaining quantity cancelled: '));
      if (full ? !['INVOICED','DISPATCHED','CLOSED'].includes(order.status) : !closedBalance && order.status!=='CONFIRMED') review=true;
      order.fulfillment = {invoiceCount:active.size,state:review?'REVIEW':closedBalance?'PARTIAL_CLOSED':full?'FULL':'PARTIAL',
        lines:review?lines.map(l=>({...l,invoiced:null,pending:null})):lines};
    }
    const facts = order.fulfillment;
    // Return quantities are recorded against invoice line.quantity (base units).
    // Convert using each original line's ratio, including historical UOM mappings.
    const returns = db.prepare(`
      SELECT r.id,r.returnNumber AS number,r.returnDate AS date,r.status,i.invoiceNumber,
        a.orderLinePosition AS position,il.productId,il.unitId,rl.returnedQty,rl.invoicedQty,
        COALESCE(a.quantity,il.transactionQuantity) AS originalQty
      FROM SalesOrderInvoiceLink k JOIN SalesOrder o ON o.id=k.orderId
      JOIN SalesInvoice i ON i.id=k.invoiceId AND i.shopId=o.shopId AND i.branchId=o.branchId
        AND i.customerId=o.customerId AND i.stockLocationId=o.stockLocationId AND i.status='POSTED'
      JOIN SalesReturn r ON r.salesInvoiceId=i.id AND r.shopId=i.shopId AND r.branchId=i.branchId AND r.customerId=i.customerId
      JOIN SalesReturnLine rl ON rl.salesReturnId=r.id
      JOIN SalesInvoiceLine il ON il.id=rl.salesInvoiceLineId AND il.salesInvoiceId=i.id
      LEFT JOIN SalesOrderInvoiceAllocation a ON a.orderId=o.id AND a.invoiceId=i.id AND a.invoiceLineId=il.id
      WHERE o.id=? AND r.status IN ('POSTED','CANCELLED') AND r.returnNumber IS NOT NULL
      ORDER BY r.returnDate,r.rowid
    `).all(id) as {id:string;number:string;date:string;status:string;invoiceNumber:string;
      position:number|null;productId:string;unitId:string;returnedQty:number;invoicedQty:number;originalQty:number}[];
    const notes = new Map<string,NonNullable<SalesOrderDetail['creditNotes']>[number]>();
    const returned = new Map<number,number>();
    const unknown = new Set<number>();
    for (const row of returns) {
      const {number,date,status,invoiceNumber} = row;
      notes.set(row.id,{number,date,status,invoiceNumber});
      if (status!=='POSTED') continue;
      const targets = fulfillmentLines.filter(l=>l.productId===row.productId && l.unitId===row.unitId &&
        (row.position===null || row.position===l.position));
      if (targets.length!==1 || !(row.invoicedQty>0 && row.originalQty>0)) {
        for (const item of targets.length ? targets : fulfillmentLines) unknown.add(item.position);
        continue;
      }
      const pos=targets[0].position;
      returned.set(pos,(returned.get(pos)??0)+row.returnedQty*row.originalQty/row.invoicedQty);
    }
    if (scope.canViewReturns) order.creditNotes=Array.from(notes.values());
    for (const line of facts.lines) {
      line.cancelled = facts.state==='PARTIAL_CLOSED' ? line.pending??0 : facts.state==='CANCELLED' ? line.ordered : 0;
      if (facts.state==='PARTIAL_CLOSED') line.pending=0;
      const qty=Number((returned.get(line.position)??0).toFixed(6));
      if (line.invoiced===null || unknown.has(line.position) || qty>line.invoiced) {
        line.net=null; line.returned=null;
      } else {
        line.returned=qty; line.net=Number((line.invoiced-qty).toFixed(6));
      }
    }
    return order;
  }

  duplicate(shopId: string, customerId: string, reference: string, excludeId?: string): boolean {
    return !!getDatabaseConnection().prepare(
      'SELECT 1 FROM SalesOrder WHERE shopId = ? AND customerId = ? AND reference = ? AND id <> ?',
    ).get(shopId, customerId, reference, excludeId ?? '');
  }

  save(id: string, shopId: string, customerId: string, input: SalesOrderInput & {
    freightTaxTreatment?: string | null;
    freightTaxAmount?: number;
    roundOff?: number;
    stockLocationId?: string | null;
  }, totalPaise: number, lines: SalesOrderLine[], editing: boolean, actorUserId?: string, actor?: string, branchId?: string) {
    const db = getDatabaseConnection();
    const fields = [customerId, input.reference, input.orderDate, input.deliveryDate || null, input.salesperson || null,
      input.paymentTerms || null, input.placeOfSupply || null, Number(input.freightAmount ?? 0),
      input.freightTaxTreatment || null, Number(input.freightTaxAmount ?? 0), Number(input.roundOff ?? 0),
      input.notes || null, input.retailerDiscountPercent ?? 0, totalPaise, input.stockLocationId ?? null];
    if (editing) {
      db.prepare(`UPDATE SalesOrder SET customerId = ?, reference = ?, orderDate = ?, deliveryDate = ?, salesperson = ?,
        paymentTerms = ?, placeOfSupply = ?, freightAmount = ?, freightTaxTreatment = ?, freightTaxAmount = ?, roundOff = ?,
        notes = ?, retailerDiscountPercent = ?, totalPaise = ?, stockLocationId = COALESCE(?, stockLocationId),
        modifiedByUserId = COALESCE(?, modifiedByUserId)
        WHERE id = ?`).run(...fields, actorUserId ?? null, id);
      db.prepare('DELETE FROM SalesOrderLine WHERE orderId = ?').run(id);
    } else {
      db.prepare(`INSERT INTO SalesOrder (customerId, reference, orderDate, deliveryDate, salesperson, paymentTerms,
        placeOfSupply, freightAmount, freightTaxTreatment, freightTaxAmount, roundOff, notes, retailerDiscountPercent, totalPaise, stockLocationId,
        id, shopId, status, createdByUserId, ownerUserId, modifiedByUserId, branchId)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?)`)
        .run(...fields, id, shopId, actorUserId ?? null, actorUserId ?? null, actorUserId ?? null, branchId ?? null);
      this.recordEvent(id, 'DRAFT', actor ?? null);
    }
    const insert = db.prepare('INSERT INTO SalesOrderLine (orderId, position, productId, unitId, quantity, pricePaise, discountPercent, extraDiscountPercent, extraDiscountAmount, weight, weightUnit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    lines.forEach((line, index) =>
      insert.run(id, index, line.productId, line.unitId, line.quantity, line.pricePaise, line.discountPercent ?? 0, line.extraDiscountPercent ?? 0, line.extraDiscountAmount ?? 0, line.weight ?? null, line.weightUnit ?? null),
    );
  }

  advance(id: string, status: SalesOrderStatus, invoiceId: string | null, actor: string, reason: string | null, actorUserId?: string) {
    getDatabaseConnection().prepare(`
      UPDATE SalesOrder SET status = ?, invoiceId = ?, modifiedByUserId = COALESCE(?, modifiedByUserId),
        approvedByUserId = CASE WHEN ? = 'CONFIRMED' THEN COALESCE(?, approvedByUserId) ELSE approvedByUserId END
      WHERE id = ?
    `).run(status, invoiceId, actorUserId ?? null, status, actorUserId ?? null, id);
    this.recordEvent(id, status, actor, reason);
  }

  private recordEvent(id: string, status: SalesOrderStatus, actor: string | null = null, reason: string | null = null) {
    getDatabaseConnection().prepare('INSERT INTO SalesOrderEvent (orderId, status, actor, reason) VALUES (?, ?, ?, ?)')
      .run(id, status, actor, reason);
  }
}

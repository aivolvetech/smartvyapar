import { getDatabaseConnection } from '../database-connection';
import { SalesOrderDetail, SalesOrderInput, SalesOrderLine, SalesOrderStatus, SalesOrderSummary } from '../../../shared/models/sales-order';

const summary = `
  SELECT o.*, c.customerCode AS retailerCode, c.name AS retailerName, i.invoiceNumber
  FROM SalesOrder o JOIN Customer c ON c.id = o.customerId
  LEFT JOIN SalesInvoice i ON i.id = o.invoiceId
`;

export class SalesOrderRepository {
  list(shopId: string, search: string, page: number, status: string): SalesOrderSummary[] {
    return getDatabaseConnection().prepare(`${summary}
      WHERE o.shopId = ? AND (? = '' OR o.status = ?)
        AND (instr(lower(o.reference), ?) OR instr(lower(c.name), ?) OR instr(lower(c.customerCode), ?))
      ORDER BY o.createdAt DESC, o.rowid DESC LIMIT 25 OFFSET ?
    `).all(shopId, status, status, search, search, search, (page - 1) * 25) as SalesOrderSummary[];
  }

  get(shopId: string, id: string): SalesOrderDetail {
    const db = getDatabaseConnection();
    const order = db.prepare(`${summary} WHERE o.shopId = ? AND o.id = ?`).get(shopId, id) as SalesOrderDetail | undefined;
    if (!order) throw new Error('Sales order was not found.');
    order.lines = db.prepare(`
      SELECT p.productCode, u.shortName AS uom, l.quantity,
             COALESCE(l.discountPercent, 0) AS discountPercent,
             COALESCE(l.extraDiscountPercent, 0) AS extraDiscountPercent
      FROM SalesOrderLine l JOIN Product p ON p.id = l.productId
      JOIN UnitOfMeasure u ON u.id = l.unitId WHERE l.orderId = ? ORDER BY l.position
    `).all(id) as SalesOrderDetail['lines'];
    order.history = db.prepare('SELECT status, occurredAt, actor, reason FROM SalesOrderEvent WHERE orderId = ? ORDER BY id')
      .all(id) as SalesOrderDetail['history'];
    return order;
  }

  duplicate(shopId: string, customerId: string, reference: string, excludeId?: string): boolean {
    return !!getDatabaseConnection().prepare(
      'SELECT 1 FROM SalesOrder WHERE shopId = ? AND customerId = ? AND reference = ? AND id <> ?',
    ).get(shopId, customerId, reference, excludeId ?? '');
  }

  save(id: string, shopId: string, customerId: string, input: SalesOrderInput, totalPaise: number, lines: SalesOrderLine[], editing: boolean) {
    const db = getDatabaseConnection();
    const fields = [customerId, input.reference, input.orderDate, input.deliveryDate || null, input.salesperson || null,
      input.paymentTerms || null, input.notes || null, input.retailerDiscountPercent ?? 0, totalPaise];
    if (editing) {
      db.prepare(`UPDATE SalesOrder SET customerId = ?, reference = ?, orderDate = ?, deliveryDate = ?, salesperson = ?,
        paymentTerms = ?, notes = ?, retailerDiscountPercent = ?, totalPaise = ? WHERE id = ?`).run(...fields, id);
      db.prepare('DELETE FROM SalesOrderLine WHERE orderId = ?').run(id);
    } else {
      db.prepare(`INSERT INTO SalesOrder (customerId, reference, orderDate, deliveryDate, salesperson, paymentTerms,
        notes, retailerDiscountPercent, totalPaise, id, shopId, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT')`).run(...fields, id, shopId);
      this.recordEvent(id, 'DRAFT');
    }
    const insert = db.prepare('INSERT INTO SalesOrderLine (orderId, position, productId, unitId, quantity, pricePaise, discountPercent, extraDiscountPercent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    lines.forEach((line, index) =>
      insert.run(id, index, line.productId, line.unitId, line.quantity, line.pricePaise, line.discountPercent ?? 0, line.extraDiscountPercent ?? 0),
    );
  }

  advance(id: string, status: SalesOrderStatus, invoiceId: string | null, actor: string, reason: string | null) {
    getDatabaseConnection().prepare('UPDATE SalesOrder SET status = ?, invoiceId = ? WHERE id = ?').run(status, invoiceId, id);
    this.recordEvent(id, status, actor, reason);
  }

  private recordEvent(id: string, status: SalesOrderStatus, actor: string | null = null, reason: string | null = null) {
    getDatabaseConnection().prepare('INSERT INTO SalesOrderEvent (orderId, status, actor, reason) VALUES (?, ?, ?, ?)')
      .run(id, status, actor, reason);
  }
}

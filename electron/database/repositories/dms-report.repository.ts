import { getDatabaseConnection } from '../database-connection';
import { InventoryReportRepository } from './inventory-report.repository';
import { DmsReport, DmsReportValue, SupplierProductSaleRow } from '../../../shared/models/dms-report';

export class DmsReportRepository {
  overview(shopId: string, today: string): DmsReport {
    const db = getDatabaseConnection();
    const total = (sql: string, ...args: string[]) => (db.prepare(sql).get(...args) as { value: number }).value;
    const series = (sql: string, ...args: string[]) => db.prepare(sql).all(...args) as DmsReportValue[];
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() - 29);
    const periodStart = date.toISOString().slice(0, 10);
    const inventory = new InventoryReportRepository().dashboardSummary(shopId);
    return {
      today,
      sales: total("SELECT COALESCE(SUM(grandTotal), 0) value FROM SalesInvoice WHERE shopId = ? AND status = 'POSTED' AND invoiceDate = ?", shopId, today),
      purchases: total("SELECT COALESCE(SUM(grandTotal), 0) value FROM PurchaseInvoice WHERE shopId = ? AND status = 'POSTED' AND invoiceDate = ?", shopId, today),
      orders: total("SELECT COUNT(*) value FROM SalesOrder WHERE shopId = ? AND orderDate = ? AND status <> 'CANCELLED'", shopId, today),
      inventoryValue: total(`SELECT COALESCE(SUM(stock * COALESCE(cachedPurchasePrice, 0)), 0) value FROM (
        SELECT SUM(t.quantity) stock, p.cachedPurchasePrice FROM InventoryTransaction t JOIN Product p ON p.id = t.productId
        WHERE t.shopId = ? GROUP BY p.id)`, shopId),
      receivables: total(`SELECT COALESCE(SUM(balance),0) value FROM (
        SELECT SUM(debitAmount - creditAmount) balance FROM CustomerLedgerEntry WHERE shopId = ?
        GROUP BY customerId HAVING balance > 0)`, shopId),
      payables: total(`SELECT COALESCE(SUM(balance),0) value FROM (
        SELECT SUM(creditAmount - debitAmount) balance FROM SupplierLedgerEntry WHERE shopId = ?
        GROUP BY supplierId HAVING balance > 0)`, shopId),
      collection: total(`SELECT COALESCE(SUM(p.amount),0) value FROM SalesPayment p JOIN SalesInvoice i ON i.id = p.salesInvoiceId
        WHERE i.shopId = ? AND p.paymentDate = ? AND p.status = 'CAPTURED' AND p.paymentMode <> 'CREDIT'`, shopId, today),
      pendingDispatch: total("SELECT COUNT(*) value FROM SalesOrder WHERE shopId = ? AND status = 'INVOICED'", shopId),
      pendingOrders: total("SELECT COUNT(*) value FROM SalesOrder WHERE shopId = ? AND status IN ('DRAFT', 'CONFIRMED')", shopId),
      cashBalance: total(`SELECT COALESCE(SUM(m.amountPaise), 0) / 100.0 value FROM BankMovement m
        JOIN BankAccount a ON a.id = m.accountId WHERE a.shopId = ? AND a.kind = 'CASH'`, shopId),
      bankBalance: total(`SELECT COALESCE(SUM(m.amountPaise), 0) / 100.0 value FROM BankMovement m
        JOIN BankAccount a ON a.id = m.accountId WHERE a.shopId = ? AND a.kind = 'BANK'`, shopId),
      lowStock: inventory.lowStockProducts,
      activeRetailers: total('SELECT COUNT(*) value FROM Customer WHERE shopId = ? AND isActive = 1 AND isWalkIn = 0', shopId),
      dailySales: series(`SELECT invoiceDate label, SUM(grandTotal) value FROM SalesInvoice
        WHERE shopId = ? AND status = 'POSTED' AND invoiceDate BETWEEN ? AND ? GROUP BY label ORDER BY label`, shopId, periodStart, today),
      monthlySales: series(`SELECT substr(invoiceDate,1,7) label, SUM(grandTotal) value FROM SalesInvoice
        WHERE shopId = ? AND status = 'POSTED' GROUP BY label ORDER BY label DESC LIMIT 12`, shopId),
      monthlyPurchases: series(`SELECT substr(invoiceDate,1,7) label, SUM(grandTotal) value FROM PurchaseInvoice
        WHERE shopId = ? AND status = 'POSTED' GROUP BY label ORDER BY label DESC LIMIT 12`, shopId),
      topProducts: series(`SELECT MAX(l.productNameSnapshot) label, SUM(l.lineTotal) value
        FROM SalesInvoiceLine l JOIN SalesInvoice i ON i.id = l.salesInvoiceId
        WHERE i.shopId = ? AND i.status = 'POSTED' GROUP BY l.productId ORDER BY value DESC LIMIT 10`, shopId),
      topRetailers: series(`SELECT MAX(c.name) label, SUM(i.grandTotal) value
        FROM SalesInvoice i JOIN Customer c ON c.id = i.customerId
        WHERE i.shopId = ? AND i.status = 'POSTED' AND c.isWalkIn = 0
        GROUP BY c.id ORDER BY value DESC LIMIT 10`, shopId),
      salespersonSales: series(`SELECT COALESCE(NULLIF(o.salesperson, ''), 'Unassigned') label, SUM(i.grandTotal) value
        FROM SalesOrder o JOIN SalesInvoice i ON i.id = o.invoiceId
        WHERE o.shopId = ? AND i.status = 'POSTED' GROUP BY label ORDER BY value DESC LIMIT 20`, shopId),
      supplierSales: series(`SELECT COALESCE(s.name, 'Untagged Supplier') label, SUM(l.lineTotal) value
        FROM SalesInvoiceLine l
        JOIN SalesInvoice i ON i.id = l.salesInvoiceId
        JOIN Product p ON p.id = l.productId
        LEFT JOIN Supplier s ON s.id = p.defaultSupplierId
        WHERE i.shopId = ? AND i.status = 'POSTED'
        GROUP BY COALESCE(s.id, 'UNTAGGED') ORDER BY value DESC LIMIT 25`, shopId),
      supplierProductSales: db.prepare(`
        SELECT COALESCE(s.id, 'UNTAGGED') AS supplierId,
               COALESCE(s.name, 'Untagged Supplier') AS supplierName,
               p.id AS productId,
               p.productCode AS productCode,
               MAX(l.productNameSnapshot) AS productName,
               SUM(l.quantity) AS quantity,
               SUM(l.lineTotal) AS salesAmount
        FROM SalesInvoiceLine l
        JOIN SalesInvoice i ON i.id = l.salesInvoiceId
        JOIN Product p ON p.id = l.productId
        LEFT JOIN Supplier s ON s.id = p.defaultSupplierId
        WHERE i.shopId = ? AND i.status = 'POSTED'
        GROUP BY COALESCE(s.id, 'UNTAGGED'), p.id
        ORDER BY salesAmount DESC LIMIT 200
      `).all(shopId) as SupplierProductSaleRow[],
      aging: series(`SELECT CASE
        WHEN days <= 0 THEN 'Current'
        WHEN days <= 30 THEN '1–30 days'
        WHEN days <= 60 THEN '31–60 days'
        ELSE '61+ days' END label, SUM(outstandingAmount) value
        FROM (SELECT julianday(?) - julianday(COALESCE(dueDate, invoiceDate)) days, outstandingAmount
          FROM SalesInvoice WHERE shopId = ? AND status = 'POSTED' AND outstandingAmount > 0)
        GROUP BY label ORDER BY MIN(days)`, today, shopId),
      paymentModes: series(`SELECT COALESCE(m.mode, p.paymentMode) label, SUM(p.amount) value
        FROM SalesPayment p JOIN SalesInvoice i ON i.id = p.salesInvoiceId LEFT JOIN BankMovement m ON m.paymentId = p.id
        WHERE i.shopId = ? AND p.status = 'CAPTURED' AND p.paymentMode <> 'CREDIT'
        GROUP BY label ORDER BY value DESC`, shopId),
    };
  }
}

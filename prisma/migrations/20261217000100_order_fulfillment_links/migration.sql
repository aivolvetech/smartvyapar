-- Additive staged relationship. Existing SalesOrder.invoiceId remains authoritative
-- until all invoice consumers and partial posting are migrated. No guessed line backfill.
CREATE TABLE SalesOrderInvoiceLink (
 orderId TEXT NOT NULL REFERENCES SalesOrder(id),
 invoiceId TEXT NOT NULL UNIQUE REFERENCES SalesInvoice(id),
 source TEXT NOT NULL CHECK(source IN ('LEGACY','FULFILLMENT')),
 createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(orderId,invoiceId)
);
CREATE TABLE SalesOrderInvoiceAllocation (
 orderId TEXT NOT NULL,
 orderLinePosition INTEGER NOT NULL,
 invoiceId TEXT NOT NULL,
 invoiceLineId TEXT NOT NULL UNIQUE REFERENCES SalesInvoiceLine(id),
 quantity REAL NOT NULL CHECK(quantity>0 AND quantity<=1000000000),
 PRIMARY KEY(orderId,orderLinePosition,invoiceLineId),
 FOREIGN KEY(orderId,orderLinePosition) REFERENCES SalesOrderLine(orderId,position),
 FOREIGN KEY(orderId,invoiceId) REFERENCES SalesOrderInvoiceLink(orderId,invoiceId)
);
CREATE INDEX idx_order_invoice_allocation_line ON SalesOrderInvoiceAllocation(orderId,orderLinePosition);
CREATE TABLE SalesOrderFulfillmentMigrationIssue (
 orderId TEXT PRIMARY KEY REFERENCES SalesOrder(id),
 legacyInvoiceId TEXT NOT NULL,
 reason TEXT NOT NULL,
 recordedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER order_invoice_link_validate BEFORE INSERT ON SalesOrderInvoiceLink
WHEN NOT EXISTS (
 SELECT 1 FROM SalesOrder o JOIN SalesInvoice i ON i.id=NEW.invoiceId
 WHERE o.id=NEW.orderId AND o.shopId=i.shopId AND o.customerId=i.customerId
 AND o.branchId=i.branchId AND o.stockLocationId=i.stockLocationId
 AND i.status IN ('POSTED','CANCELLED')
 AND (NEW.source<>'LEGACY' OR o.invoiceId=i.id)
)
BEGIN SELECT RAISE(ABORT,'Invalid order invoice relationship'); END;
CREATE TRIGGER order_invoice_allocation_validate BEFORE INSERT ON SalesOrderInvoiceAllocation
WHEN NOT EXISTS (
 SELECT 1 FROM SalesOrderLine o JOIN SalesInvoiceLine i ON i.id=NEW.invoiceLineId
 JOIN SalesInvoice h ON h.id=i.salesInvoiceId
 WHERE o.orderId=NEW.orderId AND o.position=NEW.orderLinePosition
 AND i.salesInvoiceId=NEW.invoiceId AND o.productId=i.productId AND o.unitId=i.unitId
 AND ABS(i.quantity-NEW.quantity)<=0.000001 AND h.status='POSTED'
 AND NEW.quantity+COALESCE((SELECT SUM(a.quantity) FROM SalesOrderInvoiceAllocation a
 JOIN SalesInvoice x ON x.id=a.invoiceId WHERE a.orderId=o.orderId AND a.orderLinePosition=o.position
 AND x.status='POSTED'),0)<=o.quantity+0.000001
)
BEGIN SELECT RAISE(ABORT,'Invalid or excessive order invoice allocation'); END;
CREATE TRIGGER order_invoice_link_no_update BEFORE UPDATE ON SalesOrderInvoiceLink
BEGIN SELECT RAISE(ABORT,'Order invoice links are immutable'); END;
CREATE TRIGGER order_invoice_link_no_delete BEFORE DELETE ON SalesOrderInvoiceLink
BEGIN SELECT RAISE(ABORT,'Order invoice links are immutable'); END;
CREATE TRIGGER order_invoice_allocation_no_update BEFORE UPDATE ON SalesOrderInvoiceAllocation
BEGIN SELECT RAISE(ABORT,'Order invoice allocations are immutable'); END;
CREATE TRIGGER order_invoice_allocation_no_delete BEFORE DELETE ON SalesOrderInvoiceAllocation
BEGIN SELECT RAISE(ABORT,'Order invoice allocations are immutable'); END;

-- Record invalid historical references for manual reconciliation, without changing documents.
INSERT INTO SalesOrderFulfillmentMigrationIssue(orderId,legacyInvoiceId,reason)
SELECT o.id,o.invoiceId,'Invoice identity, scope or lifecycle mismatch'
FROM SalesOrder o LEFT JOIN SalesInvoice i ON i.id=o.invoiceId
WHERE o.invoiceId IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM SalesInvoice x WHERE x.id=o.invoiceId AND x.shopId=o.shopId AND x.customerId=o.customerId
 AND x.branchId=o.branchId AND x.stockLocationId=o.stockLocationId AND x.status IN ('POSTED','CANCELLED')
);
INSERT INTO SalesOrderInvoiceLink(orderId,invoiceId,source)
SELECT o.id,o.invoiceId,'LEGACY' FROM SalesOrder o
WHERE o.invoiceId IS NOT NULL AND NOT EXISTS(SELECT 1 FROM SalesOrderFulfillmentMigrationIssue m WHERE m.orderId=o.id);

-- Mirror future full billing without altering its posting flow.
CREATE TRIGGER order_invoice_link_mirror AFTER UPDATE OF invoiceId ON SalesOrder
WHEN NEW.invoiceId IS NOT NULL AND NEW.invoiceId IS NOT OLD.invoiceId
BEGIN
 INSERT INTO SalesOrderInvoiceLink(orderId,invoiceId,source) VALUES(NEW.id,NEW.invoiceId,'LEGACY');
END;

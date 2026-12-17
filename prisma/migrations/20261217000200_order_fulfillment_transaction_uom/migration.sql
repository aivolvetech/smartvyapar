-- Compare quantities in original transaction UOM, never base stock units.
DROP TRIGGER order_invoice_allocation_validate;
CREATE TRIGGER order_invoice_allocation_validate BEFORE INSERT ON SalesOrderInvoiceAllocation
WHEN NOT EXISTS (
 SELECT 1 FROM SalesOrderLine o JOIN SalesInvoiceLine i ON i.id=NEW.invoiceLineId
 JOIN SalesInvoice h ON h.id=i.salesInvoiceId
 WHERE o.orderId=NEW.orderId AND o.position=NEW.orderLinePosition
 AND i.salesInvoiceId=NEW.invoiceId AND o.productId=i.productId AND o.unitId=i.unitId
 AND ABS(i.transactionQuantity-NEW.quantity)<=0.000001 AND h.status='POSTED'
 AND NEW.quantity+COALESCE((SELECT SUM(a.quantity) FROM SalesOrderInvoiceAllocation a
 JOIN SalesInvoice x ON x.id=a.invoiceId WHERE a.orderId=o.orderId AND a.orderLinePosition=o.position
 AND x.status='POSTED'),0)<=o.quantity+0.000001
)
BEGIN SELECT RAISE(ABORT,'Invalid or excessive order invoice allocation'); END;

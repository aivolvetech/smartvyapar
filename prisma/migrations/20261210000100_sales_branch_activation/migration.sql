ALTER TABLE SalesInvoice ADD COLUMN placeOfSupply TEXT;

-- Preserve the existing legacy defaults and immutable ownership triggers.
DROP TRIGGER sales_order_branch_insert_guard;
CREATE TRIGGER sales_order_branch_insert_guard BEFORE INSERT ON SalesOrder
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId
 WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Sales order requires an active company branch'); END;

DROP TRIGGER sales_invoice_branch_insert_guard;
CREATE TRIGGER sales_invoice_branch_insert_guard BEFORE INSERT ON SalesInvoice
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId
 WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Sales invoice requires an active company branch'); END;

DROP TRIGGER sales_return_branch_insert_guard;
CREATE TRIGGER sales_return_branch_insert_guard BEFORE INSERT ON SalesReturn
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId
 WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
 OR NOT EXISTS (SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.salesInvoiceId
 AND i.shopId=NEW.shopId AND i.customerId=NEW.customerId)
BEGIN SELECT RAISE(ABORT,'Sales return requires a matching customer and active company branch'); END;

DROP TRIGGER commercial_note_branch_guard;
CREATE TRIGGER commercial_note_branch_guard BEFORE INSERT ON CommercialNote
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId
 JOIN Customer c ON c.shopId=s.id AND c.id=NEW.customerId
 WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Commercial note requires a customer and active company branch'); END;

DROP TRIGGER customer_ledger_branch_insert_guard;
CREATE TRIGGER customer_ledger_branch_insert_guard BEFORE INSERT ON CustomerLedgerEntry
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId
 JOIN Customer c ON c.shopId=s.id AND c.id=NEW.customerId
 WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
 OR (NEW.referenceType='SALES_INVOICE' AND NOT EXISTS (
 SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.referenceId AND i.shopId=NEW.shopId
 AND i.customerId=NEW.customerId AND i.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))))
 OR (NEW.referenceType='SALES_PAYMENT' AND NOT EXISTS (
 SELECT 1 FROM SalesPayment p JOIN SalesInvoice i ON i.id=p.salesInvoiceId
 WHERE p.id=NEW.referenceId AND i.shopId=NEW.shopId AND i.customerId=NEW.customerId
 AND i.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))))
 OR (NEW.referenceType IN ('SALES_RETURN','SALES_RETURN_REVERSAL') AND NOT EXISTS (
 SELECT 1 FROM SalesReturn r WHERE r.id=NEW.referenceId AND r.shopId=NEW.shopId AND r.customerId=NEW.customerId
 AND r.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))))
 OR (NEW.referenceType IN ('COMMERCIAL_NOTE','COMMERCIAL_NOTE_REVERSAL') AND NOT EXISTS (
 SELECT 1 FROM CommercialNote n WHERE n.id=NEW.referenceId AND n.shopId=NEW.shopId AND n.customerId=NEW.customerId
 AND n.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))))
BEGIN SELECT RAISE(ABORT,'Customer ledger reference is outside its company, branch or customer'); END;

DROP TRIGGER inventory_secondary_branch_manual_only;
CREATE TRIGGER inventory_secondary_branch_manual_only BEFORE INSERT ON InventoryTransaction
WHEN COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)) IS NOT (SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)
 AND NEW.transactionType NOT IN ('OPENING','ADJUSTMENT_IN','ADJUSTMENT_OUT','DAMAGE_OUT','EXPIRY_OUT','LOSS_OUT','REVERSAL','PURCHASE_IN','SALE_OUT','SALE_RETURN_IN')
BEGIN SELECT RAISE(ABORT,'This transaction type is not branch-enabled'); END;

CREATE TRIGGER inventory_sale_branch_reference BEFORE INSERT ON InventoryTransaction
WHEN NEW.transactionType='SALE_OUT' AND (
 NEW.referenceType IS NOT 'SALES_INVOICE' OR NOT EXISTS (
 SELECT 1 FROM SalesInvoice i JOIN SalesInvoiceLine l ON l.salesInvoiceId=i.id
 WHERE i.id=NEW.referenceId AND i.shopId=NEW.shopId AND l.productId=NEW.productId
 AND i.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))
 AND l.inventoryTransactionId IS NULL))
BEGIN SELECT RAISE(ABORT,'Sale stock requires a matching invoice line in the same branch'); END;

CREATE TRIGGER inventory_sales_return_branch_reference BEFORE INSERT ON InventoryTransaction
WHEN NEW.transactionType='SALE_RETURN_IN' AND (
 NEW.referenceType IS NOT 'SALES_RETURN' OR NOT EXISTS (
 SELECT 1 FROM SalesReturn r JOIN SalesReturnLine l ON l.salesReturnId=r.id
 WHERE r.id=NEW.referenceId AND r.shopId=NEW.shopId AND l.productId=NEW.productId
 AND r.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))
 AND l.inventoryTransactionId IS NULL))
BEGIN SELECT RAISE(ABORT,'Returned stock requires a matching return line in the same branch'); END;

CREATE TRIGGER sales_line_inventory_branch_reference BEFORE UPDATE OF inventoryTransactionId ON SalesInvoiceLine
WHEN NEW.inventoryTransactionId IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM SalesInvoice i JOIN InventoryTransaction t ON t.id=NEW.inventoryTransactionId
 WHERE i.id=NEW.salesInvoiceId AND t.shopId=i.shopId AND t.branchId=i.branchId AND t.productId=NEW.productId
 AND t.referenceType='SALES_INVOICE' AND t.referenceId=i.id AND t.transactionType='SALE_OUT')
BEGIN SELECT RAISE(ABORT,'Sales line inventory reference is outside its branch'); END;

DROP TRIGGER bank_branch_guard;
CREATE TRIGGER bank_branch_guard BEFORE INSERT ON BankMovement WHEN NOT EXISTS (
 SELECT 1 FROM BankAccount a JOIN Shop s ON s.id=a.shopId
 JOIN Branch b ON b.shopId=s.id AND b.id=COALESCE(NEW.branchId,s.legacyBranchId) AND b.isActive=1
 WHERE a.id=NEW.accountId
 AND (NEW.reversalOf IS NULL OR EXISTS (SELECT 1 FROM BankMovement m
   WHERE m.id=NEW.reversalOf AND m.accountId=a.id AND m.branchId=b.id AND m.reversalOf IS NULL
   AND m.mode=NEW.mode AND m.amountPaise=-NEW.amountPaise))
 AND (NEW.supplierId IS NULL OR EXISTS (SELECT 1 FROM Supplier p WHERE p.id=NEW.supplierId))
 AND (NEW.paymentId IS NULL OR EXISTS (SELECT 1 FROM SalesPayment p JOIN SalesInvoice i ON i.id=p.salesInvoiceId
   WHERE p.id=NEW.paymentId AND i.shopId=s.id AND i.branchId=b.id))
 AND (NEW.salesReturnId IS NULL OR EXISTS (SELECT 1 FROM SalesReturn r
   WHERE r.id=NEW.salesReturnId AND r.shopId=s.id AND r.branchId=b.id))
 AND (NEW.customerReceiptId IS NULL OR EXISTS (SELECT 1 FROM CustomerLedgerEntry l
   WHERE l.id=NEW.customerReceiptId AND l.shopId=s.id AND l.branchId=b.id AND l.entryType='RECEIPT'))
 AND (b.id=s.legacyBranchId OR NEW.reversalOf IS NOT NULL OR NEW.supplierId IS NOT NULL
   OR NEW.paymentId IS NOT NULL OR NEW.salesReturnId IS NOT NULL OR NEW.customerReceiptId IS NOT NULL))
BEGIN SELECT RAISE(ABORT,'Bank movement branch or reference is invalid'); END;

CREATE TRIGGER sales_return_line_inventory_branch_reference BEFORE UPDATE OF inventoryTransactionId ON SalesReturnLine
WHEN NEW.inventoryTransactionId IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM SalesReturn r JOIN InventoryTransaction t ON t.id=NEW.inventoryTransactionId
 WHERE r.id=NEW.salesReturnId AND t.shopId=r.shopId AND t.branchId=r.branchId AND t.productId=NEW.productId
 AND t.referenceType='SALES_RETURN' AND t.referenceId=r.id AND t.transactionType='SALE_RETURN_IN')
BEGIN SELECT RAISE(ABORT,'Sales return line inventory reference is outside its branch'); END;
CREATE TRIGGER sales_order_invoice_customer_insert BEFORE INSERT ON SalesOrder
WHEN NEW.invoiceId IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.invoiceId AND i.customerId=NEW.customerId)
BEGIN SELECT RAISE(ABORT,'Order invoice must belong to the same customer'); END;

CREATE TRIGGER sales_order_invoice_customer_update BEFORE UPDATE OF invoiceId,customerId ON SalesOrder
WHEN NEW.invoiceId IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.invoiceId AND i.customerId=NEW.customerId)
BEGIN SELECT RAISE(ABORT,'Order invoice must belong to the same customer'); END;

CREATE TRIGGER sales_return_invoice_customer_update BEFORE UPDATE OF salesInvoiceId,customerId ON SalesReturn
WHEN NOT EXISTS (SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.salesInvoiceId
 AND i.shopId=NEW.shopId AND i.branchId=NEW.branchId AND i.customerId=NEW.customerId)
BEGIN SELECT RAISE(ABORT,'Return requires a matching branch invoice and customer'); END;

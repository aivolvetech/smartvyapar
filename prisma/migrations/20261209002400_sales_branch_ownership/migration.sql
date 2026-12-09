-- Sales ownership foundation. No secondary sales writes enabled in this migration.
-- Existing history belongs to the pinned historical branch, never the mutable default.
ALTER TABLE SalesOrder ADD COLUMN branchId TEXT REFERENCES Branch(id);
UPDATE SalesOrder SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=SalesOrder.shopId);
ALTER TABLE SalesInvoice ADD COLUMN branchId TEXT REFERENCES Branch(id);
UPDATE SalesInvoice SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=SalesInvoice.shopId);
ALTER TABLE SalesReturn ADD COLUMN branchId TEXT REFERENCES Branch(id);
UPDATE SalesReturn SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=SalesReturn.shopId);
ALTER TABLE CustomerLedgerEntry ADD COLUMN branchId TEXT REFERENCES Branch(id);
UPDATE CustomerLedgerEntry SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=CustomerLedgerEntry.shopId);
CREATE TEMP TABLE sv_sales_branch_validation (invalidCount INTEGER CHECK (invalidCount=0));
INSERT INTO sv_sales_branch_validation SELECT COUNT(*) FROM SalesOrder t LEFT JOIN Branch b ON b.id=t.branchId AND b.shopId=t.shopId WHERE b.id IS NULL;
INSERT INTO sv_sales_branch_validation SELECT COUNT(*) FROM SalesInvoice t LEFT JOIN Branch b ON b.id=t.branchId AND b.shopId=t.shopId WHERE b.id IS NULL;
INSERT INTO sv_sales_branch_validation SELECT COUNT(*) FROM SalesReturn t LEFT JOIN Branch b ON b.id=t.branchId AND b.shopId=t.shopId WHERE b.id IS NULL;
INSERT INTO sv_sales_branch_validation SELECT COUNT(*) FROM CustomerLedgerEntry t LEFT JOIN Branch b ON b.id=t.branchId AND b.shopId=t.shopId WHERE b.id IS NULL;
INSERT INTO sv_sales_branch_validation SELECT COUNT(*) FROM SalesOrder o LEFT JOIN SalesInvoice i ON i.id=o.invoiceId AND i.shopId=o.shopId AND i.branchId=o.branchId WHERE o.invoiceId IS NOT NULL AND i.id IS NULL;
INSERT INTO sv_sales_branch_validation SELECT COUNT(*) FROM SalesReturn r LEFT JOIN SalesInvoice i ON i.id=r.salesInvoiceId AND i.shopId=r.shopId AND i.branchId=r.branchId WHERE i.id IS NULL;
DROP TABLE sv_sales_branch_validation;
CREATE INDEX idx_sales_order_branch_date ON SalesOrder(shopId,branchId,orderDate);
CREATE INDEX idx_sales_invoice_branch_date ON SalesInvoice(shopId,branchId,invoiceDate);
CREATE INDEX idx_sales_return_branch_date ON SalesReturn(shopId,branchId,returnDate);
CREATE INDEX idx_customer_ledger_branch_party ON CustomerLedgerEntry(shopId,branchId,customerId,occurredAt);
CREATE TRIGGER sales_order_branch_insert_guard BEFORE INSERT ON SalesOrder
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId AND s.legacyBranchId=b.id WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Sales transaction requires the active historical branch until branch activation'); END;
CREATE TRIGGER sales_order_branch_stamp AFTER INSERT ON SalesOrder WHEN NEW.branchId IS NULL
BEGIN UPDATE SalesOrder SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId) WHERE id=NEW.id; END;
CREATE TRIGGER sales_order_branch_immutable BEFORE UPDATE OF branchId,shopId ON SalesOrder
WHEN NEW.shopId IS NOT OLD.shopId OR NEW.branchId IS NULL OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
 OR NOT EXISTS (SELECT 1 FROM Branch b WHERE b.id=NEW.branchId AND b.shopId=NEW.shopId)
BEGIN SELECT RAISE(ABORT,'Sales transaction branch cannot be changed'); END;
CREATE TRIGGER sales_invoice_branch_insert_guard BEFORE INSERT ON SalesInvoice
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId AND s.legacyBranchId=b.id WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Sales transaction requires the active historical branch until branch activation'); END;
CREATE TRIGGER sales_invoice_branch_stamp AFTER INSERT ON SalesInvoice WHEN NEW.branchId IS NULL
BEGIN UPDATE SalesInvoice SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId) WHERE id=NEW.id; END;
CREATE TRIGGER sales_invoice_branch_immutable BEFORE UPDATE OF branchId,shopId ON SalesInvoice
WHEN NEW.shopId IS NOT OLD.shopId OR NEW.branchId IS NULL OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
 OR NOT EXISTS (SELECT 1 FROM Branch b WHERE b.id=NEW.branchId AND b.shopId=NEW.shopId)
BEGIN SELECT RAISE(ABORT,'Sales transaction branch cannot be changed'); END;
CREATE TRIGGER sales_return_branch_insert_guard BEFORE INSERT ON SalesReturn
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId AND s.legacyBranchId=b.id WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Sales transaction requires the active historical branch until branch activation'); END;
CREATE TRIGGER sales_return_branch_stamp AFTER INSERT ON SalesReturn WHEN NEW.branchId IS NULL
BEGIN UPDATE SalesReturn SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId) WHERE id=NEW.id; END;
CREATE TRIGGER sales_return_branch_immutable BEFORE UPDATE OF branchId,shopId ON SalesReturn
WHEN NEW.shopId IS NOT OLD.shopId OR NEW.branchId IS NULL OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
 OR NOT EXISTS (SELECT 1 FROM Branch b WHERE b.id=NEW.branchId AND b.shopId=NEW.shopId)
BEGIN SELECT RAISE(ABORT,'Sales transaction branch cannot be changed'); END;
CREATE TRIGGER customer_ledger_branch_insert_guard BEFORE INSERT ON CustomerLedgerEntry
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId AND s.legacyBranchId=b.id WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Sales transaction requires the active historical branch until branch activation'); END;
CREATE TRIGGER customer_ledger_branch_stamp AFTER INSERT ON CustomerLedgerEntry WHEN NEW.branchId IS NULL
BEGIN UPDATE CustomerLedgerEntry SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId) WHERE id=NEW.id; END;
CREATE TRIGGER customer_ledger_branch_immutable BEFORE UPDATE OF branchId,shopId ON CustomerLedgerEntry
WHEN NEW.shopId IS NOT OLD.shopId OR NEW.branchId IS NULL OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
 OR NOT EXISTS (SELECT 1 FROM Branch b WHERE b.id=NEW.branchId AND b.shopId=NEW.shopId)
BEGIN SELECT RAISE(ABORT,'Sales transaction branch cannot be changed'); END;
CREATE TRIGGER sales_order_invoice_branch_insert BEFORE INSERT ON SalesOrder
WHEN NEW.invoiceId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.invoiceId AND i.shopId=NEW.shopId AND i.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)))
BEGIN SELECT RAISE(ABORT,'Sales invoice reference is outside the transaction branch'); END;
CREATE TRIGGER sales_order_invoice_branch_update BEFORE UPDATE OF invoiceId,branchId,shopId ON SalesOrder
WHEN NEW.invoiceId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.invoiceId AND i.shopId=NEW.shopId AND i.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)))
BEGIN SELECT RAISE(ABORT,'Sales invoice reference is outside the transaction branch'); END;
CREATE TRIGGER sales_return_invoice_branch_insert BEFORE INSERT ON SalesReturn
WHEN NOT EXISTS (SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.salesInvoiceId AND i.shopId=NEW.shopId AND i.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)))
BEGIN SELECT RAISE(ABORT,'Sales invoice reference is outside the transaction branch'); END;
CREATE TRIGGER sales_return_invoice_branch_update BEFORE UPDATE OF salesInvoiceId,branchId,shopId ON SalesReturn
WHEN NOT EXISTS (SELECT 1 FROM SalesInvoice i WHERE i.id=NEW.salesInvoiceId AND i.shopId=NEW.shopId AND i.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)))
BEGIN SELECT RAISE(ABORT,'Sales invoice reference is outside the transaction branch'); END;

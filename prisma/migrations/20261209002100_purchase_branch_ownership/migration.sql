-- Purchase ownership foundation only. Secondary purchase operations remain disabled.
ALTER TABLE PurchaseInvoice ADD COLUMN branchId TEXT REFERENCES Branch(id);
ALTER TABLE SupplierLedgerEntry ADD COLUMN branchId TEXT REFERENCES Branch(id);
UPDATE PurchaseInvoice SET branchId = (SELECT legacyBranchId FROM Shop WHERE id = PurchaseInvoice.shopId);
UPDATE SupplierLedgerEntry SET branchId = (SELECT legacyBranchId FROM Shop WHERE id = SupplierLedgerEntry.shopId);
CREATE TEMP TABLE sv_purchase_branch_validation (invalidCount INTEGER CHECK (invalidCount = 0));
INSERT INTO sv_purchase_branch_validation SELECT COUNT(*) FROM PurchaseInvoice p LEFT JOIN Branch b ON b.id=p.branchId AND b.shopId=p.shopId WHERE b.id IS NULL;
INSERT INTO sv_purchase_branch_validation SELECT COUNT(*) FROM SupplierLedgerEntry l LEFT JOIN Branch b ON b.id=l.branchId AND b.shopId=l.shopId WHERE b.id IS NULL;
INSERT INTO sv_purchase_branch_validation SELECT COUNT(*) FROM SupplierLedgerEntry l LEFT JOIN PurchaseInvoice p ON p.id=l.referenceId AND p.shopId=l.shopId AND p.branchId=l.branchId AND p.supplierId=l.supplierId WHERE l.referenceType='PURCHASE_INVOICE' AND p.id IS NULL;
DROP TABLE sv_purchase_branch_validation;
CREATE INDEX idx_purchase_branch_date ON PurchaseInvoice(shopId,branchId,invoiceDate);
CREATE INDEX idx_supplier_ledger_branch_party ON SupplierLedgerEntry(shopId,branchId,supplierId);
-- Maintain existing legacy writers until all purchase and accounting paths are scoped.
CREATE TRIGGER purchase_branch_insert_guard BEFORE INSERT ON PurchaseInvoice
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId AND s.legacyBranchId=b.id WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Purchase requires the active historical branch until branch posting is enabled'); END;
CREATE TRIGGER purchase_branch_stamp AFTER INSERT ON PurchaseInvoice WHEN NEW.branchId IS NULL
BEGIN UPDATE PurchaseInvoice SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId) WHERE id=NEW.id; END;
CREATE TRIGGER purchase_branch_immutable BEFORE UPDATE OF branchId,shopId ON PurchaseInvoice
WHEN NEW.shopId IS NOT OLD.shopId OR NEW.branchId IS NULL OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
 OR NOT EXISTS (SELECT 1 FROM Branch b WHERE b.id=NEW.branchId AND b.shopId=NEW.shopId)
BEGIN SELECT RAISE(ABORT,'Purchase branch cannot be changed'); END;
CREATE TRIGGER supplier_ledger_branch_insert_guard BEFORE INSERT ON SupplierLedgerEntry
WHEN NOT EXISTS (SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId AND s.legacyBranchId=b.id WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
 OR (NEW.referenceType='PURCHASE_INVOICE' AND NOT EXISTS (SELECT 1 FROM PurchaseInvoice p WHERE p.id=NEW.referenceId AND p.shopId=NEW.shopId AND p.supplierId=NEW.supplierId AND p.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))))
BEGIN SELECT RAISE(ABORT,'Supplier ledger requires a matching historical branch and purchase reference'); END;
CREATE TRIGGER supplier_ledger_branch_stamp AFTER INSERT ON SupplierLedgerEntry WHEN NEW.branchId IS NULL
BEGIN UPDATE SupplierLedgerEntry SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId) WHERE id=NEW.id; END;
CREATE TRIGGER supplier_ledger_branch_immutable BEFORE UPDATE OF branchId,shopId ON SupplierLedgerEntry
WHEN NEW.shopId IS NOT OLD.shopId OR NEW.branchId IS NULL OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
 OR NOT EXISTS (SELECT 1 FROM Branch b WHERE b.id=NEW.branchId AND b.shopId=NEW.shopId)
BEGIN SELECT RAISE(ABORT,'Supplier ledger branch cannot be changed'); END;

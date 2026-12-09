-- Preserve existing cash/bank history in the historical branch.
ALTER TABLE BankMovement ADD COLUMN branchId TEXT REFERENCES Branch(id);
UPDATE BankMovement SET branchId=(SELECT s.legacyBranchId FROM BankAccount a JOIN Shop s ON s.id=a.shopId WHERE a.id=BankMovement.accountId);
CREATE TEMP TABLE sv_bank_branch_validation(n INTEGER CHECK(n=0));
INSERT INTO sv_bank_branch_validation SELECT COUNT(*) FROM BankMovement m JOIN BankAccount a ON a.id=m.accountId LEFT JOIN Branch b ON b.id=m.branchId AND b.shopId=a.shopId WHERE b.id IS NULL;
DROP TABLE sv_bank_branch_validation;
CREATE INDEX idx_bank_movement_branch_account ON BankMovement(branchId,accountId,transactionDate);
CREATE TRIGGER bank_branch_guard BEFORE INSERT ON BankMovement WHEN
 NOT EXISTS(SELECT 1 FROM BankAccount a JOIN Shop s ON s.id=a.shopId JOIN Branch b ON b.shopId=s.id AND b.id=COALESCE(NEW.branchId,s.legacyBranchId) WHERE a.id=NEW.accountId AND b.isActive=1)
 OR (NEW.reversalOf IS NOT NULL AND NOT EXISTS(SELECT 1 FROM BankMovement m WHERE m.id=NEW.reversalOf AND m.accountId=NEW.accountId AND m.branchId=COALESCE(NEW.branchId,(SELECT s.legacyBranchId FROM BankAccount a JOIN Shop s ON s.id=a.shopId WHERE a.id=NEW.accountId))))
 OR (COALESCE(NEW.branchId,(SELECT s.legacyBranchId FROM BankAccount a JOIN Shop s ON s.id=a.shopId WHERE a.id=NEW.accountId)) IS NOT (SELECT s.legacyBranchId FROM BankAccount a JOIN Shop s ON s.id=a.shopId WHERE a.id=NEW.accountId)
 AND NEW.supplierId IS NULL AND NOT EXISTS(SELECT 1 FROM BankMovement m WHERE m.id=NEW.reversalOf AND m.supplierId IS NOT NULL))
BEGIN SELECT RAISE(ABORT,'Bank movement branch or reference is invalid'); END;
CREATE TRIGGER bank_branch_stamp AFTER INSERT ON BankMovement WHEN NEW.branchId IS NULL
BEGIN UPDATE BankMovement SET branchId=(SELECT s.legacyBranchId FROM BankAccount a JOIN Shop s ON s.id=a.shopId WHERE a.id=NEW.accountId) WHERE id=NEW.id; END;
CREATE TRIGGER bank_branch_immutable BEFORE UPDATE OF branchId,accountId ON BankMovement WHEN NEW.accountId IS NOT OLD.accountId OR NEW.branchId IS NULL OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
BEGIN SELECT RAISE(ABORT,'Bank movement ownership cannot change'); END;
DROP TRIGGER supplier_ledger_branch_insert_guard;
CREATE TRIGGER supplier_ledger_branch_insert_guard BEFORE INSERT ON SupplierLedgerEntry
WHEN NOT EXISTS (SELECT 1 FROM Branch b WHERE b.shopId=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)))
 OR (NEW.referenceType='PURCHASE_INVOICE' AND NOT EXISTS (SELECT 1 FROM PurchaseInvoice p WHERE p.id=NEW.referenceId AND p.shopId=NEW.shopId AND p.supplierId=NEW.supplierId AND p.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))))
 OR (COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)) IS NOT (SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)
 AND NOT ((NEW.referenceType='PURCHASE_INVOICE' AND NEW.entryType IN ('PURCHASE','PURCHASE_CANCELLATION')) OR (NEW.referenceType='BANK_MOVEMENT' AND NEW.entryType IN ('PAYMENT','ADJUSTMENT'))))
BEGIN SELECT RAISE(ABORT,'Supplier ledger reference or transaction type is outside the enabled branch scope'); END;

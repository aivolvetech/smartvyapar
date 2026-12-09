-- Enable purchase documents and their stock/ledger effects in assigned branches.
-- Supplier payments and other commercial transaction types remain historical-branch-only.
DROP TRIGGER purchase_branch_insert_guard;
CREATE TRIGGER purchase_branch_insert_guard BEFORE INSERT ON PurchaseInvoice
WHEN NOT EXISTS (SELECT 1 FROM Branch b WHERE b.shopId=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)))
BEGIN SELECT RAISE(ABORT,'Purchase requires an active company branch'); END;
DROP TRIGGER supplier_ledger_branch_insert_guard;
CREATE TRIGGER supplier_ledger_branch_insert_guard BEFORE INSERT ON SupplierLedgerEntry
WHEN NOT EXISTS (SELECT 1 FROM Branch b WHERE b.shopId=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)))
 OR (NEW.referenceType='PURCHASE_INVOICE' AND NOT EXISTS (SELECT 1 FROM PurchaseInvoice p WHERE p.id=NEW.referenceId AND p.shopId=NEW.shopId AND p.supplierId=NEW.supplierId AND p.branchId=COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId))))
 OR (COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)) IS NOT (SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)
 AND NOT (NEW.referenceType='PURCHASE_INVOICE' AND NEW.entryType IN ('PURCHASE','PURCHASE_CANCELLATION')))
BEGIN SELECT RAISE(ABORT,'Supplier ledger reference or transaction type is outside the enabled branch scope'); END;
DROP TRIGGER inventory_secondary_branch_manual_only;
CREATE TRIGGER inventory_secondary_branch_manual_only BEFORE INSERT ON InventoryTransaction
WHEN COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)) IS NOT (SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)
 AND NEW.transactionType NOT IN ('OPENING','ADJUSTMENT_IN','ADJUSTMENT_OUT','DAMAGE_OUT','EXPIRY_OUT','LOSS_OUT','REVERSAL','PURCHASE_IN')
BEGIN SELECT RAISE(ABORT,'This transaction type is not branch-enabled yet'); END;
CREATE TRIGGER inventory_purchase_branch_reference BEFORE INSERT ON InventoryTransaction
WHEN NEW.transactionType='PURCHASE_IN' AND COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)) IS NOT (SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)
 AND (NEW.referenceType IS NOT 'PURCHASE_INVOICE' OR NOT EXISTS (
 SELECT 1 FROM PurchaseInvoice p JOIN PurchaseInvoiceLine l ON l.purchaseInvoiceId=p.id
 WHERE p.id=NEW.referenceId AND p.shopId=NEW.shopId AND p.branchId=NEW.branchId
 AND p.status='DRAFT' AND l.productId=NEW.productId AND l.inventoryTransactionId IS NULL))
BEGIN SELECT RAISE(ABORT,'Purchase stock requires a matching draft and product in the active branch'); END;
CREATE TRIGGER purchase_line_branch_reference BEFORE UPDATE OF inventoryTransactionId ON PurchaseInvoiceLine
WHEN NEW.inventoryTransactionId IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM PurchaseInvoice p JOIN InventoryTransaction t ON t.id=NEW.inventoryTransactionId
 WHERE p.id=NEW.purchaseInvoiceId AND t.shopId=p.shopId AND t.branchId=p.branchId
 AND t.productId=NEW.productId AND t.referenceType='PURCHASE_INVOICE' AND t.referenceId=p.id AND t.transactionType='PURCHASE_IN')
BEGIN SELECT RAISE(ABORT,'Purchase line inventory reference is outside its branch'); END;

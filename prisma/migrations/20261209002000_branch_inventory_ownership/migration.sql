-- Branch inventory checkpoint: existing stock remains in its immutable legacy branch.
-- Only manual inventory movements may be written to additional branches until the
-- purchase, sales, returns, and accounting services are explicitly branch-scoped.

-- Older direct shop creation paths could have left a company without a branch.
INSERT INTO Branch (id, shopId, code, name, branchType, isActive, isDefault,
  phone, billingAddress, shippingAddress, createdAt, updatedAt)
SELECT lower(hex(randomblob(16))), s.id, 'MAIN', 'Main Branch', 'MAIN', 1, 1,
  s.phone, COALESCE(s.billingAddress, s.address), s.shippingAddress, s.createdAt, s.updatedAt
FROM Shop s WHERE NOT EXISTS (SELECT 1 FROM Branch b WHERE b.shopId = s.id);

UPDATE Shop SET legacyBranchId = (
  SELECT b.id FROM Branch b WHERE b.shopId = Shop.id
  ORDER BY CASE WHEN b.code = 'MAIN' THEN 0 WHEN b.branchType = 'MAIN' THEN 1 ELSE 2 END,
           b.createdAt, b.id LIMIT 1
) WHERE legacyBranchId IS NULL;

INSERT INTO StockLocation (id, shopId, branchId, code, name, locationType,
  isActive, isDefault, createdAt, updatedAt)
SELECT lower(hex(randomblob(16))), b.shopId, b.id, b.code || '-LOC',
  CASE WHEN b.code = 'MAIN' THEN 'Main Godown' ELSE b.name || ' Godown' END,
  'GODOWN', 1, 1, b.createdAt, b.updatedAt
FROM Branch b JOIN Shop s ON s.legacyBranchId = b.id AND s.id = b.shopId
WHERE NOT EXISTS (SELECT 1 FROM StockLocation l WHERE l.branchId = b.id);

ALTER TABLE InventoryTransaction ADD COLUMN branchId TEXT REFERENCES Branch(id);
UPDATE InventoryTransaction SET branchId = (SELECT legacyBranchId FROM Shop WHERE id = InventoryTransaction.shopId);

ALTER TABLE InventoryAdjustment ADD COLUMN branchId TEXT REFERENCES Branch(id);
-- An adjustment historically had no company column. Infer ownership from its
-- linked ledger, or the single-company workspace when no linked movement exists.
UPDATE InventoryAdjustment SET branchId = COALESCE(
  (SELECT CASE WHEN COUNT(DISTINCT t.branchId) = 1 THEN MIN(t.branchId) END
   FROM InventoryTransaction t WHERE t.referenceType = 'INVENTORY_ADJUSTMENT'
     AND t.referenceId = InventoryAdjustment.id),
  (SELECT CASE WHEN COUNT(*) = 1 THEN MIN(legacyBranchId) END FROM Shop)
);

-- Abort the enclosing migration transaction rather than guess ambiguous history.
CREATE TEMP TABLE sv_inventory_branch_validation (invalidCount INTEGER CHECK (invalidCount = 0));
INSERT INTO sv_inventory_branch_validation SELECT COUNT(*) FROM InventoryTransaction t
  LEFT JOIN Branch b ON b.id = t.branchId AND b.shopId = t.shopId WHERE b.id IS NULL;
INSERT INTO sv_inventory_branch_validation SELECT COUNT(*) FROM InventoryAdjustment a
  LEFT JOIN Branch b ON b.id = a.branchId WHERE b.id IS NULL;
INSERT INTO sv_inventory_branch_validation SELECT COUNT(*) FROM InventoryTransaction t
  JOIN InventoryAdjustment a ON t.referenceType = 'INVENTORY_ADJUSTMENT' AND t.referenceId = a.id
  WHERE t.branchId IS NOT a.branchId;
INSERT INTO sv_inventory_branch_validation SELECT COUNT(*) FROM Shop s
  LEFT JOIN Branch b ON b.id = s.legacyBranchId AND b.shopId = s.id WHERE b.id IS NULL;
DROP TABLE sv_inventory_branch_validation;

CREATE INDEX idx_inventory_branch_product ON InventoryTransaction(shopId, branchId, productId);
CREATE INDEX idx_inventory_branch_date ON InventoryTransaction(shopId, branchId, occurredAt);
CREATE INDEX idx_adjustment_branch ON InventoryAdjustment(branchId, occurredAt);

CREATE TRIGGER inventory_branch_insert_guard BEFORE INSERT ON InventoryTransaction
WHEN NOT EXISTS (
  SELECT 1 FROM Branch b WHERE b.shopId = NEW.shopId AND b.isActive = 1
    AND b.id = COALESCE(NEW.branchId, (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId))
)
BEGIN SELECT RAISE(ABORT, 'Inventory movement requires an active company branch'); END;

-- Compatibility for existing Main-only invoice, return, and raw migration writers.
-- New branch-aware writers always supply their branch explicitly.
CREATE TRIGGER inventory_branch_stamp_legacy AFTER INSERT ON InventoryTransaction
WHEN NEW.branchId IS NULL
BEGIN
  UPDATE InventoryTransaction SET branchId = (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId)
  WHERE id = NEW.id;
END;

CREATE TRIGGER inventory_branch_immutable BEFORE UPDATE OF branchId, shopId ON InventoryTransaction
WHEN NEW.shopId IS NOT OLD.shopId OR NEW.branchId IS NULL
  OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
  OR NOT EXISTS (SELECT 1 FROM Branch b WHERE b.id = NEW.branchId AND b.shopId = NEW.shopId)
BEGIN SELECT RAISE(ABORT, 'Inventory movement branch cannot be changed'); END;

CREATE TRIGGER inventory_branch_reference_guard BEFORE INSERT ON InventoryTransaction
WHEN (NEW.reversalOfTransactionId IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM InventoryTransaction t WHERE t.id = NEW.reversalOfTransactionId
    AND t.shopId = NEW.shopId AND t.productId = NEW.productId
    AND t.branchId = COALESCE(NEW.branchId, (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId))
)) OR (NEW.sourceTransactionId IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM InventoryTransaction t WHERE t.id = NEW.sourceTransactionId
    AND t.shopId = NEW.shopId AND t.productId = NEW.productId
    AND t.branchId = COALESCE(NEW.branchId, (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId))
)) OR (NEW.referenceType = 'INVENTORY_ADJUSTMENT' AND NOT EXISTS (
  SELECT 1 FROM InventoryAdjustment a WHERE a.id = NEW.referenceId
    AND a.branchId = COALESCE(NEW.branchId, (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId))
))
BEGIN SELECT RAISE(ABORT, 'Inventory reference is outside the movement branch'); END;

CREATE TRIGGER inventory_secondary_branch_manual_only BEFORE INSERT ON InventoryTransaction
WHEN COALESCE(NEW.branchId, (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId))
  IS NOT (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId)
  AND NEW.transactionType NOT IN ('OPENING','ADJUSTMENT_IN','ADJUSTMENT_OUT','DAMAGE_OUT','EXPIRY_OUT','LOSS_OUT','REVERSAL')
BEGIN SELECT RAISE(ABORT, 'This transaction type is not branch-enabled yet'); END;

CREATE TRIGGER inventory_adjustment_branch_insert_guard BEFORE INSERT ON InventoryAdjustment
WHEN NEW.branchId IS NULL OR NOT EXISTS (SELECT 1 FROM Branch b WHERE b.id = NEW.branchId AND b.isActive = 1)
BEGIN SELECT RAISE(ABORT, 'Adjustment requires an active branch'); END;

CREATE TRIGGER inventory_adjustment_branch_immutable BEFORE UPDATE OF branchId ON InventoryAdjustment
WHEN NEW.branchId IS NOT OLD.branchId
BEGIN SELECT RAISE(ABORT, 'Adjustment branch cannot be changed'); END;

CREATE TRIGGER legacy_branch_pin_immutable BEFORE UPDATE OF legacyBranchId ON Shop
WHEN OLD.legacyBranchId IS NOT NULL AND NEW.legacyBranchId IS NOT OLD.legacyBranchId
BEGIN SELECT RAISE(ABORT, 'Historical branch cannot be changed'); END;

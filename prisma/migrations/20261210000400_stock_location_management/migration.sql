-- SL-01..04: Stock Location Management & Location-Wise Inventory Ownership (Forward-only)
-- Preserves all historical stock balances, costs, financial totals, and branch ownership.

-- 1. Preserve existing user-to-location assignments while rebuilding StockLocation
CREATE TEMP TABLE _sv_user_stock_loc_backup AS
SELECT userId, locationId FROM DmsUserStockLocation;

DROP TABLE IF EXISTS DmsUserStockLocation;

CREATE TABLE StockLocation_v2 (
  id TEXT PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  branchId TEXT NOT NULL REFERENCES Branch(id),
  code TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL COLLATE NOCASE,
  locationType TEXT NOT NULL DEFAULT 'GODOWN' CHECK (
    locationType IN (
      'GODOWN',
      'WAREHOUSE',
      'RETAIL_OUTLET',
      'RETURN_LOCATION',
      'DAMAGED_LOCATION',
      'QUARANTINE_LOCATION',
      'OTHER',
      'STORE',
      'SHOWROOM',
      'DAMAGED',
      'TRANSIT'
    )
  ),
  description TEXT,
  address TEXT,
  contactPerson TEXT,
  contactNumber TEXT,
  isDefault INTEGER NOT NULL DEFAULT 0,
  allowSales INTEGER NOT NULL DEFAULT 1,
  allowPurchaseReceipt INTEGER NOT NULL DEFAULT 1,
  allowSalesReturn INTEGER NOT NULL DEFAULT 1,
  allowStockAdjustment INTEGER NOT NULL DEFAULT 1,
  isActive INTEGER NOT NULL DEFAULT 1,
  createdBy TEXT,
  createdAt TEXT NOT NULL,
  modifiedBy TEXT,
  updatedAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (shopId, code),
  UNIQUE (shopId, name)
);

INSERT INTO StockLocation_v2 (
  id, shopId, branchId, code, name, locationType,
  description, address, contactPerson, contactNumber,
  isDefault, allowSales, allowPurchaseReceipt, allowSalesReturn, allowStockAdjustment,
  isActive, createdBy, createdAt, modifiedBy, updatedAt, version
)
SELECT
  id, shopId, branchId, code, name, locationType,
  NULL, NULL, NULL, NULL,
  isDefault,
  CASE WHEN locationType IN ('DAMAGED', 'DAMAGED_LOCATION', 'QUARANTINE_LOCATION', 'RETURN_LOCATION', 'TRANSIT') THEN 0 ELSE 1 END,
  CASE WHEN locationType IN ('DAMAGED', 'DAMAGED_LOCATION', 'QUARANTINE_LOCATION', 'RETAIL_OUTLET', 'SHOWROOM', 'TRANSIT') THEN 0 ELSE 1 END,
  CASE WHEN locationType IN ('DAMAGED', 'DAMAGED_LOCATION', 'QUARANTINE_LOCATION', 'TRANSIT') THEN 0 ELSE 1 END,
  1,
  isActive, 'System', createdAt, 'System', updatedAt, 1
FROM StockLocation;

DROP TABLE StockLocation;
ALTER TABLE StockLocation_v2 RENAME TO StockLocation;

CREATE INDEX idx_stock_location_branch ON StockLocation(branchId, isActive);
CREATE INDEX idx_stock_location_shop_code ON StockLocation(shopId, code);
CREATE UNIQUE INDEX idx_stock_location_one_default_per_branch
  ON StockLocation(branchId) WHERE isDefault = 1 AND isActive = 1;

CREATE TABLE DmsUserStockLocation (
  userId TEXT NOT NULL REFERENCES DmsUser(userId),
  locationId TEXT NOT NULL REFERENCES StockLocation(id),
  PRIMARY KEY (userId, locationId)
);

INSERT OR IGNORE INTO DmsUserStockLocation (userId, locationId)
SELECT b.userId, b.locationId
FROM _sv_user_stock_loc_backup b
JOIN StockLocation l ON l.id = b.locationId;

DROP TABLE _sv_user_stock_loc_backup;

CREATE INDEX idx_dms_user_stock_location ON DmsUserStockLocation(locationId);

-- Prevent moving a StockLocation to a different branch or company after creation
CREATE TRIGGER stock_location_branch_immutable BEFORE UPDATE OF branchId, shopId ON StockLocation
WHEN NEW.branchId IS NOT OLD.branchId OR NEW.shopId IS NOT OLD.shopId
BEGIN
  SELECT RAISE(ABORT, 'Stock location cannot be moved to another branch or company');
END;

-- 2. Pin historical default stock location per branch so future default changes never alter history
ALTER TABLE Branch ADD COLUMN historicalLocationId TEXT REFERENCES StockLocation(id);

INSERT INTO StockLocation (
  id, shopId, branchId, code, name, locationType,
  isDefault, allowSales, allowPurchaseReceipt, allowSalesReturn, allowStockAdjustment,
  isActive, createdBy, createdAt, modifiedBy, updatedAt, version
)
SELECT
  lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  b.shopId,
  b.id,
  b.code || '-LOC',
  CASE WHEN b.code = 'MAIN' THEN 'Main Godown' ELSE b.name || ' Godown' END,
  'GODOWN',
  1, 1, 1, 1, 1,
  1, 'System', b.createdAt, 'System', b.updatedAt, 1
FROM Branch b
WHERE NOT EXISTS (SELECT 1 FROM StockLocation l WHERE l.branchId = b.id);

UPDATE Branch SET historicalLocationId = (
  SELECT l.id FROM StockLocation l
  WHERE l.branchId = Branch.id AND l.shopId = Branch.shopId
  ORDER BY l.isDefault DESC, l.isActive DESC, l.createdAt ASC, l.id ASC
  LIMIT 1
)
WHERE historicalLocationId IS NULL;

CREATE TRIGGER branch_historical_location_pin AFTER INSERT ON StockLocation
WHEN (SELECT historicalLocationId FROM Branch WHERE id = NEW.branchId) IS NULL
BEGIN
  UPDATE Branch SET historicalLocationId = NEW.id WHERE id = NEW.branchId;
END;

CREATE TRIGGER branch_historical_location_immutable BEFORE UPDATE OF historicalLocationId ON Branch
WHEN OLD.historicalLocationId IS NOT NULL AND NEW.historicalLocationId IS NOT OLD.historicalLocationId
BEGIN
  SELECT RAISE(ABORT, 'Historical stock location mapping cannot be changed');
END;

-- 3. Add stockLocationId to physical inventory & commercial transaction tables
ALTER TABLE InventoryTransaction ADD COLUMN stockLocationId TEXT REFERENCES StockLocation(id);
ALTER TABLE InventoryAdjustment ADD COLUMN stockLocationId TEXT REFERENCES StockLocation(id);
ALTER TABLE PurchaseInvoice ADD COLUMN stockLocationId TEXT REFERENCES StockLocation(id);
ALTER TABLE SalesOrder ADD COLUMN stockLocationId TEXT REFERENCES StockLocation(id);
ALTER TABLE SalesInvoice ADD COLUMN stockLocationId TEXT REFERENCES StockLocation(id);
ALTER TABLE SalesReturn ADD COLUMN stockLocationId TEXT REFERENCES StockLocation(id);

-- 4. Deterministic historical backfill using pinned Branch.historicalLocationId
UPDATE InventoryTransaction
SET stockLocationId = (
  SELECT b.historicalLocationId
  FROM Branch b
  WHERE b.id = COALESCE(InventoryTransaction.branchId, (SELECT legacyBranchId FROM Shop WHERE id = InventoryTransaction.shopId))
);

UPDATE InventoryAdjustment
SET stockLocationId = COALESCE(
  (
    SELECT CASE WHEN COUNT(DISTINCT t.stockLocationId) = 1 THEN MIN(t.stockLocationId) END
    FROM InventoryTransaction t
    WHERE t.referenceType = 'INVENTORY_ADJUSTMENT' AND t.referenceId = InventoryAdjustment.id
  ),
  (
    SELECT b.historicalLocationId
    FROM Branch b
    WHERE b.id = COALESCE(InventoryAdjustment.branchId, (SELECT legacyBranchId FROM Shop LIMIT 1))
  )
);

UPDATE PurchaseInvoice
SET stockLocationId = (
  SELECT b.historicalLocationId
  FROM Branch b
  WHERE b.id = COALESCE(PurchaseInvoice.branchId, (SELECT legacyBranchId FROM Shop WHERE id = PurchaseInvoice.shopId))
);

UPDATE SalesOrder
SET stockLocationId = (
  SELECT b.historicalLocationId
  FROM Branch b
  WHERE b.id = COALESCE(SalesOrder.branchId, (SELECT legacyBranchId FROM Shop WHERE id = SalesOrder.shopId))
);

UPDATE SalesInvoice
SET stockLocationId = (
  SELECT b.historicalLocationId
  FROM Branch b
  WHERE b.id = COALESCE(SalesInvoice.branchId, (SELECT legacyBranchId FROM Shop WHERE id = SalesInvoice.shopId))
);

UPDATE SalesReturn
SET stockLocationId = (
  SELECT b.historicalLocationId
  FROM Branch b
  WHERE b.id = COALESCE(SalesReturn.branchId, (SELECT legacyBranchId FROM Shop WHERE id = SalesReturn.shopId))
);

-- 5. Strict migration integrity validation: abort rather than guess ambiguous ownership
CREATE TEMP TABLE sv_stock_location_validation (invalidCount INTEGER CHECK (invalidCount = 0));

INSERT INTO sv_stock_location_validation
SELECT COUNT(*) FROM Branch b
LEFT JOIN StockLocation l ON l.id = b.historicalLocationId AND l.branchId = b.id AND l.shopId = b.shopId
WHERE l.id IS NULL;

INSERT INTO sv_stock_location_validation
SELECT COUNT(*) FROM InventoryTransaction t
LEFT JOIN StockLocation l ON l.id = t.stockLocationId AND l.shopId = t.shopId AND l.branchId = t.branchId
WHERE l.id IS NULL;

INSERT INTO sv_stock_location_validation
SELECT COUNT(*) FROM InventoryAdjustment a
LEFT JOIN StockLocation l ON l.id = a.stockLocationId AND l.branchId = a.branchId
WHERE l.id IS NULL;

INSERT INTO sv_stock_location_validation
SELECT COUNT(*) FROM PurchaseInvoice p
LEFT JOIN StockLocation l ON l.id = p.stockLocationId AND l.shopId = p.shopId AND l.branchId = p.branchId
WHERE l.id IS NULL;

INSERT INTO sv_stock_location_validation
SELECT COUNT(*) FROM SalesOrder o
LEFT JOIN StockLocation l ON l.id = o.stockLocationId AND l.shopId = o.shopId AND l.branchId = o.branchId
WHERE l.id IS NULL;

INSERT INTO sv_stock_location_validation
SELECT COUNT(*) FROM SalesInvoice i
LEFT JOIN StockLocation l ON l.id = i.stockLocationId AND l.shopId = i.shopId AND l.branchId = i.branchId
WHERE l.id IS NULL;

INSERT INTO sv_stock_location_validation
SELECT COUNT(*) FROM SalesReturn r
LEFT JOIN StockLocation l ON l.id = r.stockLocationId AND l.shopId = r.shopId AND l.branchId = r.branchId
WHERE l.id IS NULL;

DROP TABLE sv_stock_location_validation;

-- 6. Composite indexes for location-wise stock, movements, and documents
CREATE INDEX idx_inventory_location_product ON InventoryTransaction(shopId, stockLocationId, productId);
CREATE INDEX idx_inventory_location_date ON InventoryTransaction(shopId, stockLocationId, occurredAt);
CREATE INDEX idx_adjustment_location ON InventoryAdjustment(stockLocationId, occurredAt);
CREATE INDEX idx_purchase_location ON PurchaseInvoice(shopId, stockLocationId, status);
CREATE INDEX idx_sales_order_location ON SalesOrder(shopId, stockLocationId, status);
CREATE INDEX idx_sales_invoice_location ON SalesInvoice(shopId, stockLocationId, status);
CREATE INDEX idx_sales_return_location ON SalesReturn(shopId, stockLocationId, status);

-- 7. Location ownership & immutability triggers on InventoryTransaction
CREATE TRIGGER inventory_location_insert_guard BEFORE INSERT ON InventoryTransaction
WHEN NEW.stockLocationId IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM StockLocation l
  WHERE l.id = NEW.stockLocationId
    AND l.shopId = NEW.shopId
    AND l.branchId = COALESCE(NEW.branchId, (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId))
    AND l.isActive = 1
)
BEGIN
  SELECT RAISE(ABORT, 'Inventory movement requires an active stock location in the same branch');
END;

CREATE TRIGGER inventory_location_stamp_legacy AFTER INSERT ON InventoryTransaction
WHEN NEW.stockLocationId IS NULL
BEGIN
  UPDATE InventoryTransaction
  SET stockLocationId = (
    SELECT b.historicalLocationId
    FROM Branch b
    WHERE b.id = COALESCE(NEW.branchId, (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId))
  )
  WHERE id = NEW.id;
END;

CREATE TRIGGER inventory_location_immutable BEFORE UPDATE OF stockLocationId ON InventoryTransaction
WHEN OLD.stockLocationId IS NOT NULL AND NEW.stockLocationId IS NOT OLD.stockLocationId
BEGIN
  SELECT RAISE(ABORT, 'Inventory movement stock location cannot be changed');
END;

CREATE TRIGGER inventory_location_reversal_guard BEFORE INSERT ON InventoryTransaction
WHEN NEW.reversalOfTransactionId IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM InventoryTransaction t
  WHERE t.id = NEW.reversalOfTransactionId
    AND t.shopId = NEW.shopId
    AND t.productId = NEW.productId
    AND t.stockLocationId = COALESCE(
      NEW.stockLocationId,
      (SELECT b.historicalLocationId FROM Branch b WHERE b.id = COALESCE(NEW.branchId, (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId)))
    )
)
BEGIN
  SELECT RAISE(ABORT, 'Inventory reversal must target the original stock location');
END;

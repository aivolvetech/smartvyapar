-- =============================================================================
-- Migration: 20260820121600_phase661_multi_uom
-- Smart Vyapar Phase 6.6.1 — Multi-UOM & Conversion Engine
-- =============================================================================

-- 1. Create ProductUOM table --------------------------------------------------
CREATE TABLE "ProductUOM" (
    "id"               TEXT NOT NULL PRIMARY KEY,
    "productId"        TEXT NOT NULL,
    "uomId"            TEXT NOT NULL,
    "conversionFactor" REAL NOT NULL,
    "isBaseUOM"        INTEGER NOT NULL DEFAULT 0,
    "purchaseAllowed"  INTEGER NOT NULL DEFAULT 1,
    "salesAllowed"     INTEGER NOT NULL DEFAULT 1,
    "isActive"         INTEGER NOT NULL DEFAULT 1,
    "createdAt"        TEXT NOT NULL,
    "updatedAt"        TEXT NOT NULL,
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE,
    FOREIGN KEY ("uomId") REFERENCES "UnitOfMeasure"("id"),
    UNIQUE ("productId", "uomId")
);

CREATE INDEX "ProductUOM_productId_idx" ON "ProductUOM"("productId");
CREATE INDEX "ProductUOM_uomId_idx" ON "ProductUOM"("uomId");

-- 2. Alter Product table ------------------------------------------------------
ALTER TABLE "Product" ADD COLUMN "defaultSalesUomId" TEXT;
ALTER TABLE "Product" ADD COLUMN "defaultPurchaseUomId" TEXT;

-- 3. Alter ProductBarcode table -----------------------------------------------
ALTER TABLE "ProductBarcode" ADD COLUMN "productUomId" TEXT;
CREATE INDEX "ProductBarcode_productUomId_idx" ON "ProductBarcode"("productUomId");

-- 4. Alter ProductPrice table -------------------------------------------------
ALTER TABLE "ProductPrice" ADD COLUMN "uomId" TEXT;
CREATE INDEX "ProductPrice_uomId_idx" ON "ProductPrice"("uomId");

-- 5. Alter PurchaseInvoiceLine table ------------------------------------------
ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "transactionQuantity" REAL;
ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "conversionFactor" REAL;
ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "baseQuantity" REAL;

-- 6. Alter SalesInvoiceLine table ---------------------------------------------
ALTER TABLE "SalesInvoiceLine" ADD COLUMN "transactionQuantity" REAL;
ALTER TABLE "SalesInvoiceLine" ADD COLUMN "conversionFactor" REAL;
ALTER TABLE "SalesInvoiceLine" ADD COLUMN "baseQuantity" REAL;

-- 7. Alter InventoryAdjustmentLine table --------------------------------------
ALTER TABLE "InventoryAdjustmentLine" ADD COLUMN "transactionQuantity" REAL;
ALTER TABLE "InventoryAdjustmentLine" ADD COLUMN "transactionUomId" TEXT;
ALTER TABLE "InventoryAdjustmentLine" ADD COLUMN "conversionFactor" REAL;

-- 8. Alter InventoryOpeningBalance table --------------------------------------
ALTER TABLE "InventoryOpeningBalance" ADD COLUMN "transactionQuantity" REAL;
ALTER TABLE "InventoryOpeningBalance" ADD COLUMN "transactionUomId" TEXT;
ALTER TABLE "InventoryOpeningBalance" ADD COLUMN "conversionFactor" REAL;
ALTER TABLE "InventoryOpeningBalance" ADD COLUMN "baseQuantity" REAL;

-- 9. Backfill Data ------------------------------------------------------------

-- 9.1 Create Base ProductUOM for all existing products
INSERT INTO "ProductUOM" (id, productId, uomId, conversionFactor, isBaseUOM, purchaseAllowed, salesAllowed, isActive, createdAt, updatedAt)
SELECT 
  'puom-base-' || id,
  id,
  primaryUnitId,
  1.0,
  1,
  1,
  1,
  1,
  datetime('now'),
  datetime('now')
FROM "Product"
WHERE NOT EXISTS (
  SELECT 1 FROM "ProductUOM" WHERE productId = "Product".id AND uomId = "Product".primaryUnitId
);

-- 9.2 Populate default UOMs on existing products
UPDATE "Product"
SET 
  defaultSalesUomId = 'puom-base-' || id,
  defaultPurchaseUomId = 'puom-base-' || id
WHERE defaultSalesUomId IS NULL AND defaultPurchaseUomId IS NULL;

-- 9.3 Populate existing ProductBarcode mappings to point to base UOM
UPDATE "ProductBarcode"
SET productUomId = 'puom-base-' || productId
WHERE productUomId IS NULL;

-- 9.4 Populate existing ProductPrice mappings to point to primaryUnitId
UPDATE "ProductPrice"
SET uomId = (SELECT primaryUnitId FROM Product WHERE Product.id = ProductPrice.productId)
WHERE uomId IS NULL;

-- 9.5 Populate existing PurchaseInvoiceLine columns
UPDATE "PurchaseInvoiceLine"
SET 
  transactionQuantity = quantity,
  conversionFactor = 1.0,
  baseQuantity = quantity
WHERE transactionQuantity IS NULL;

-- 9.6 Populate existing SalesInvoiceLine columns
UPDATE "SalesInvoiceLine"
SET 
  transactionQuantity = quantity,
  conversionFactor = 1.0,
  baseQuantity = quantity
WHERE transactionQuantity IS NULL;

-- 9.7 Populate existing InventoryAdjustmentLine columns
UPDATE "InventoryAdjustmentLine"
SET 
  transactionQuantity = differenceQuantity,
  transactionUomId = (SELECT primaryUnitId FROM Product WHERE Product.id = InventoryAdjustmentLine.productId),
  conversionFactor = 1.0
WHERE transactionQuantity IS NULL;

-- 9.8 Populate existing InventoryOpeningBalance columns
UPDATE "InventoryOpeningBalance"
SET 
  transactionQuantity = quantity,
  transactionUomId = (SELECT primaryUnitId FROM Product WHERE Product.id = InventoryOpeningBalance.productId),
  conversionFactor = 1.0,
  baseQuantity = quantity
WHERE transactionQuantity IS NULL;

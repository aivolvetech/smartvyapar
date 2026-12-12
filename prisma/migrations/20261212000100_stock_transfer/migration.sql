
CREATE TABLE StockTransfer (
 id TEXT PRIMARY KEY, shopId TEXT NOT NULL REFERENCES Shop(id),
 sourceLocationId TEXT NOT NULL REFERENCES StockLocation(id), destinationLocationId TEXT NOT NULL REFERENCES StockLocation(id),
 transferNumber TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('DRAFT','CONFIRMED','DISPATCHED','PARTIALLY_RECEIVED','COMPLETED','CANCELLED','REVERSED')),
 reason TEXT NOT NULL, createdAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
 UNIQUE(shopId,transferNumber), CHECK(sourceLocationId<>destinationLocationId)
);
CREATE TABLE StockTransferLine (
 id TEXT PRIMARY KEY, transferId TEXT NOT NULL REFERENCES StockTransfer(id), productId TEXT NOT NULL REFERENCES Product(id),
 productCode TEXT NOT NULL, productName TEXT NOT NULL, uom TEXT NOT NULL, decimalPlaces INTEGER NOT NULL CHECK(decimalPlaces BETWEEN 0 AND 6),
 quantity REAL NOT NULL CHECK(quantity>0), unitCost REAL CHECK(unitCost>=0),
 dispatchTransactionId TEXT UNIQUE REFERENCES InventoryTransaction(id),
 UNIQUE(transferId,productId)
);
CREATE TABLE StockTransferEvent (
 id TEXT PRIMARY KEY, transferId TEXT NOT NULL REFERENCES StockTransfer(id), action TEXT NOT NULL,
 actorId TEXT NOT NULL, actorName TEXT NOT NULL, occurredAt TEXT NOT NULL, reason TEXT
);
CREATE TABLE StockTransferReceiptLine (
 eventId TEXT NOT NULL REFERENCES StockTransferEvent(id), lineId TEXT NOT NULL REFERENCES StockTransferLine(id),
 quantity REAL NOT NULL CHECK(quantity>0), inventoryTransactionId TEXT NOT NULL UNIQUE REFERENCES InventoryTransaction(id),
 PRIMARY KEY(eventId,lineId)
);
CREATE INDEX idx_transfer_scope ON StockTransfer(shopId,sourceLocationId,destinationLocationId,createdAt);
CREATE INDEX idx_transfer_event ON StockTransferEvent(transferId,occurredAt);
CREATE INDEX idx_transfer_receipt_line ON StockTransferReceiptLine(lineId);
CREATE TRIGGER stock_transfer_location_guard BEFORE INSERT ON StockTransfer
WHEN NOT EXISTS(SELECT 1 FROM StockLocation s JOIN StockLocation d ON d.shopId=s.shopId WHERE s.id=NEW.sourceLocationId AND d.id=NEW.destinationLocationId AND s.shopId=NEW.shopId)
BEGIN SELECT RAISE(ABORT,'Transfer locations must belong to the same company'); END;

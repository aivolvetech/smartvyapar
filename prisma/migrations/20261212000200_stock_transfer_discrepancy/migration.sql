CREATE TABLE StockTransferDiscrepancyDecision (
 reportEventId TEXT PRIMARY KEY REFERENCES StockTransferEvent(id),
 decisionEventId TEXT NOT NULL UNIQUE REFERENCES StockTransferEvent(id),
 decision TEXT NOT NULL CHECK(decision IN ('APPROVED','REJECTED')),
 damageLocationId TEXT REFERENCES StockLocation(id),
 inventoryTransactionId TEXT UNIQUE REFERENCES InventoryTransaction(id),
 CHECK((damageLocationId IS NULL)=(inventoryTransactionId IS NULL)),
 CHECK(decision='APPROVED' OR inventoryTransactionId IS NULL)
);
CREATE TRIGGER transfer_discrepancy_decision_guard BEFORE INSERT ON StockTransferDiscrepancyDecision
WHEN NOT EXISTS(SELECT 1 FROM StockTransferEvent r JOIN StockTransferEvent d ON d.transferId=r.transferId WHERE r.id=NEW.reportEventId AND d.id=NEW.decisionEventId AND r.action='DISCREPANCY' AND d.action='DISCREPANCY_DECISION')
BEGIN SELECT RAISE(ABORT,'Invalid discrepancy decision history'); END;
CREATE TRIGGER transfer_discrepancy_decision_immutable BEFORE UPDATE ON StockTransferDiscrepancyDecision BEGIN SELECT RAISE(ABORT,'Discrepancy decisions are immutable'); END;
CREATE TRIGGER transfer_discrepancy_decision_no_delete BEFORE DELETE ON StockTransferDiscrepancyDecision BEGIN SELECT RAISE(ABORT,'Discrepancy decisions are immutable'); END;

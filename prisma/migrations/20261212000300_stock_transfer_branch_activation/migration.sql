-- Extend the existing branch allowlist without changing historical migrations.
DROP TRIGGER inventory_secondary_branch_manual_only;
CREATE TRIGGER inventory_secondary_branch_manual_only BEFORE INSERT ON InventoryTransaction
WHEN COALESCE(NEW.branchId,(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)) IS NOT (SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId)
 AND NEW.transactionType NOT IN ('OPENING','ADJUSTMENT_IN','ADJUSTMENT_OUT','DAMAGE_OUT','EXPIRY_OUT','LOSS_OUT','REVERSAL','PURCHASE_IN','SALE_OUT','SALE_RETURN_IN','TRANSFER_IN','TRANSFER_OUT')
BEGIN SELECT RAISE(ABORT,'This transaction type is not branch-enabled'); END;

-- Transfer ledger entries must point to a real company transfer, product and eligible endpoint.
-- Applies to all branches; other transaction types retain their existing guards.
CREATE TRIGGER inventory_stock_transfer_reference_guard BEFORE INSERT ON InventoryTransaction
WHEN NEW.transactionType IN ('TRANSFER_IN','TRANSFER_OUT') AND NOT EXISTS (
 SELECT 1 FROM StockTransfer t
 JOIN StockTransferLine l ON l.transferId=t.id AND l.productId=NEW.productId
 JOIN StockLocation sl ON sl.id=NEW.stockLocationId AND sl.shopId=t.shopId AND sl.branchId=NEW.branchId
 JOIN StockLocation dst ON dst.id=t.destinationLocationId AND dst.shopId=t.shopId
 WHERE t.id=NEW.referenceId AND t.shopId=NEW.shopId
 AND NEW.referenceType='STOCK_TRANSFER' AND sl.isActive=1 AND sl.allowStockAdjustment=1
 AND (
  (NEW.transactionType='TRANSFER_OUT' AND NEW.reasonCode='TRANSFER_DISPATCH'
   AND t.status='CONFIRMED' AND sl.id=t.sourceLocationId AND NEW.quantity=-l.quantity
   AND l.dispatchTransactionId IS NULL)
  OR
  (NEW.transactionType='TRANSFER_IN' AND t.status IN ('DISPATCHED','PARTIALLY_RECEIVED')
   AND l.dispatchTransactionId IS NOT NULL AND NEW.quantity>0 AND NEW.unitCost=l.unitCost
   AND ROUND(NEW.quantity,l.decimalPlaces)<=ROUND(l.quantity
     - COALESCE((SELECT SUM(r.quantity) FROM StockTransferReceiptLine r WHERE r.lineId=l.id),0)
     - COALESCE((SELECT SUM(CAST(json_extract(e.reason,'$.quantity') AS REAL))
          FROM StockTransferEvent e JOIN StockTransferDiscrepancyDecision d ON d.reportEventId=e.id
          WHERE e.transferId=t.id AND e.action='DISCREPANCY' AND d.decision='APPROVED'
          AND json_extract(e.reason,'$.lineId')=l.id),0),l.decimalPlaces)
   AND ((NEW.reasonCode='TRANSFER_RECEIPT' AND sl.id=t.destinationLocationId)
      OR (NEW.reasonCode='TRANSFER_DAMAGE_RECEIPT' AND sl.branchId=dst.branchId AND sl.allowSales=0
          AND sl.locationType IN ('DAMAGED','DAMAGED_LOCATION','QUARANTINE_LOCATION')
          AND EXISTS(SELECT 1 FROM StockTransferEvent e LEFT JOIN StockTransferDiscrepancyDecision d ON d.reportEventId=e.id
              WHERE e.transferId=t.id AND e.action='DISCREPANCY' AND d.reportEventId IS NULL
              AND json_extract(e.reason,'$.lineId')=l.id AND json_extract(e.reason,'$.kind')='DAMAGE'
              AND CAST(json_extract(e.reason,'$.quantity') AS REAL)=NEW.quantity))))
 )
)
BEGIN SELECT RAISE(ABORT,'Inventory movement requires a matching transfer line and authorized endpoint'); END;

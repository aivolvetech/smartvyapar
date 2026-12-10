-- Existing records are preserved. Validate new movement postings against their source amounts.
CREATE TRIGGER bank_movement_financial_source BEFORE INSERT ON BankMovement
WHEN NOT EXISTS (
  SELECT 1 FROM BankAccount a JOIN Shop s ON s.id = a.shopId
  JOIN Branch b ON b.shopId = s.id AND b.id = COALESCE(NEW.branchId, s.legacyBranchId)
  WHERE a.id = NEW.accountId AND (a.kind = 'CASH') = (NEW.mode = 'CASH')
    AND (NEW.supplierId IS NULL OR (
      SELECT COUNT(*) FROM SupplierLedgerEntry l
      WHERE l.shopId = s.id AND l.branchId = b.id AND l.supplierId = NEW.supplierId
        AND l.referenceType = 'BANK_MOVEMENT' AND l.referenceId = NEW.id AND l.entryType = 'PAYMENT'
        AND ROUND((l.creditAmount - l.debitAmount) * 100) = NEW.amountPaise AND NEW.amountPaise < 0
    ) = 1)
    AND (NEW.paymentId IS NULL OR EXISTS (
      SELECT 1 FROM SalesPayment p JOIN SalesInvoice i ON i.id = p.salesInvoiceId
      WHERE p.id = NEW.paymentId AND i.shopId = s.id AND i.branchId = b.id
        AND p.status = 'CAPTURED' AND p.paymentMode <> 'CREDIT'
        AND ROUND(p.amount * 100) = NEW.amountPaise AND NEW.amountPaise > 0
    ))
    AND (NEW.salesReturnId IS NULL OR EXISTS (
      SELECT 1 FROM SalesReturn r WHERE r.id = NEW.salesReturnId AND r.shopId = s.id AND r.branchId = b.id
        AND r.status = 'POSTED' AND r.bankAccountId = a.id AND r.refundMode = NEW.mode
        AND -ROUND(r.grandTotal * 100) = NEW.amountPaise AND NEW.amountPaise < 0
    ))
    AND (NEW.customerReceiptId IS NULL OR EXISTS (
      SELECT 1 FROM CustomerLedgerEntry l WHERE l.id = NEW.customerReceiptId AND l.shopId = s.id AND l.branchId = b.id
        AND l.entryType = 'RECEIPT' AND l.referenceType IN ('CUSTOMER_ADVANCE', 'ACCOUNT_PAYMENT')
        AND l.referenceId = NEW.id AND ROUND(l.creditAmount * 100) = NEW.amountPaise AND NEW.amountPaise > 0
    ))
    AND (NEW.reversalOf IS NULL OR NOT EXISTS (
      SELECT 1 FROM BankMovement original WHERE original.id = NEW.reversalOf AND original.supplierId IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM SupplierLedgerEntry l WHERE l.shopId = s.id AND l.branchId = b.id
          AND l.supplierId = original.supplierId AND l.referenceType = 'BANK_MOVEMENT'
          AND l.referenceId = NEW.id AND l.entryType = 'ADJUSTMENT'
          AND ROUND((l.creditAmount - l.debitAmount) * 100) = NEW.amountPaise
      )
    ))
)
BEGIN SELECT RAISE(ABORT,'Bank movement does not match its financial source'); END;

CREATE TRIGGER bank_movement_financial_source_immutable
BEFORE UPDATE OF paymentId, supplierId, salesReturnId, customerReceiptId, reversalOf, mode, amountPaise ON BankMovement
WHEN NEW.paymentId IS NOT OLD.paymentId OR NEW.supplierId IS NOT OLD.supplierId
  OR NEW.salesReturnId IS NOT OLD.salesReturnId OR NEW.customerReceiptId IS NOT OLD.customerReceiptId
  OR NEW.reversalOf IS NOT OLD.reversalOf OR NEW.mode IS NOT OLD.mode OR NEW.amountPaise IS NOT OLD.amountPaise
BEGIN SELECT RAISE(ABORT,'Posted bank movement financial source cannot change'); END;

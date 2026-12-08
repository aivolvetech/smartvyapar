ALTER TABLE BankMovement RENAME TO BankMovement_before_customer_receipts;
CREATE TABLE BankMovement (
  id TEXT PRIMARY KEY,
  accountId TEXT NOT NULL REFERENCES BankAccount(id),
  mode TEXT NOT NULL CHECK (mode IN ('CASH','UPI','NEFT','RTGS','IMPS','CHEQUE','BANK_TRANSFER')),
  amountPaise INTEGER NOT NULL CHECK (amountPaise <> 0),
  transactionDate TEXT NOT NULL,
  reference TEXT,
  paymentId TEXT UNIQUE REFERENCES SalesPayment(id),
  supplierId TEXT REFERENCES Supplier(id),
  reversalOf TEXT UNIQUE REFERENCES BankMovement(id),
  reconciledAt TEXT,
  reconciledBy TEXT,
  recordedBy TEXT NOT NULL,
  reason TEXT,
  salesReturnId TEXT UNIQUE REFERENCES SalesReturn(id),
  customerReceiptId TEXT UNIQUE REFERENCES CustomerLedgerEntry(id),
  CHECK ((paymentId IS NOT NULL) + (supplierId IS NOT NULL) +
    (reversalOf IS NOT NULL) + (salesReturnId IS NOT NULL) + (customerReceiptId IS NOT NULL) = 1)
);
INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reference,
  paymentId, supplierId, reversalOf, reconciledAt, reconciledBy, recordedBy, reason, salesReturnId)
SELECT id, accountId, mode, amountPaise, transactionDate, reference,
  paymentId, supplierId, reversalOf, reconciledAt, reconciledBy, recordedBy, reason, salesReturnId
FROM BankMovement_before_customer_receipts ORDER BY rowid;
DROP TABLE BankMovement_before_customer_receipts;
CREATE UNIQUE INDEX BankMovement_account_ref ON BankMovement(accountId, reference)
  WHERE reference IS NOT NULL AND reversalOf IS NULL;
CREATE INDEX BankMovement_account_date ON BankMovement(accountId, transactionDate);

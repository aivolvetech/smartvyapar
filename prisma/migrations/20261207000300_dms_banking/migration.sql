CREATE TABLE BankAccount (
  id TEXT PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  name TEXT NOT NULL COLLATE NOCASE,
  kind TEXT NOT NULL CHECK (kind IN ('CASH','BANK')),
  UNIQUE (shopId, name)
);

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
  CHECK ((paymentId IS NOT NULL) + (supplierId IS NOT NULL) + (reversalOf IS NOT NULL) = 1)
);

CREATE UNIQUE INDEX BankMovement_account_ref ON BankMovement(accountId, reference)
  WHERE reference IS NOT NULL AND reversalOf IS NULL;
CREATE INDEX BankMovement_account_date ON BankMovement(accountId, transactionDate);

CREATE TABLE SalesReturn (
  id TEXT NOT NULL PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  returnNumber TEXT,
  salesInvoiceId TEXT NOT NULL REFERENCES SalesInvoice(id),
  salesOrderId TEXT REFERENCES SalesOrder(id),
  customerId TEXT NOT NULL REFERENCES Customer(id),
  returnDate TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','POSTED','CANCELLED')),
  reason TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  refundMode TEXT NOT NULL CHECK (refundMode IN ('ADJUST_OUTSTANDING','CASH','UPI','BANK_TRANSFER')),
  refundReference TEXT,
  bankAccountId TEXT REFERENCES BankAccount(id),
  subtotal REAL NOT NULL,
  discountTotal REAL NOT NULL,
  taxableAmount REAL NOT NULL,
  cgstTotal REAL NOT NULL,
  sgstTotal REAL NOT NULL,
  igstTotal REAL NOT NULL,
  cessTotal REAL NOT NULL,
  roundOff REAL NOT NULL,
  grandTotal REAL NOT NULL CHECK (grandTotal >= 0),
  appliedPaise INTEGER NOT NULL DEFAULT 0 CHECK (appliedPaise >= 0),
  postedAt TEXT,
  cancelledAt TEXT,
  cancellationReason TEXT,
  createdBy TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (shopId, returnNumber)
);
CREATE INDEX SalesReturn_shop_status_date ON SalesReturn(shopId, status, returnDate);
CREATE INDEX SalesReturn_invoice_status ON SalesReturn(salesInvoiceId, status);

CREATE TABLE SalesReturnLine (
  id TEXT NOT NULL PRIMARY KEY,
  salesReturnId TEXT NOT NULL REFERENCES SalesReturn(id) ON DELETE CASCADE,
  salesInvoiceLineId TEXT NOT NULL REFERENCES SalesInvoiceLine(id),
  productId TEXT NOT NULL REFERENCES Product(id),
  productNameSnapshot TEXT NOT NULL,
  skuSnapshot TEXT NOT NULL,
  hsnSnapshot TEXT,
  unitSnapshot TEXT,
  invoicedQty REAL NOT NULL,
  returnedQty REAL NOT NULL CHECK (returnedQty > 0 AND returnedQty <= invoicedQty),
  unitPrice REAL NOT NULL,
  taxRate REAL NOT NULL,
  subtotal REAL NOT NULL,
  discountAmount REAL NOT NULL,
  taxableAmount REAL NOT NULL,
  cgstAmount REAL NOT NULL,
  sgstAmount REAL NOT NULL,
  igstAmount REAL NOT NULL,
  cessAmount REAL NOT NULL,
  lineTotal REAL NOT NULL,
  roundOff REAL NOT NULL,
  itemCondition TEXT NOT NULL CHECK (itemCondition IN ('RESALEABLE','DAMAGED')),
  inventoryTransactionId TEXT REFERENCES InventoryTransaction(id),
  UNIQUE (salesReturnId, salesInvoiceLineId)
);
CREATE INDEX SalesReturnLine_invoice_line ON SalesReturnLine(salesInvoiceLineId);

ALTER TABLE BankMovement RENAME TO BankMovement_before_sales_returns;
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
  CHECK ((paymentId IS NOT NULL) + (supplierId IS NOT NULL) +
    (reversalOf IS NOT NULL) + (salesReturnId IS NOT NULL) = 1)
);
INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reference,
  paymentId, supplierId, reversalOf, reconciledAt, reconciledBy, recordedBy, reason)
SELECT id, accountId, mode, amountPaise, transactionDate, reference,
  paymentId, supplierId, reversalOf, reconciledAt, reconciledBy, recordedBy, reason
FROM BankMovement_before_sales_returns ORDER BY rowid;
DROP TABLE BankMovement_before_sales_returns;
CREATE UNIQUE INDEX BankMovement_account_ref ON BankMovement(accountId, reference)
  WHERE reference IS NOT NULL AND reversalOf IS NULL;
CREATE INDEX BankMovement_account_date ON BankMovement(accountId, transactionDate);

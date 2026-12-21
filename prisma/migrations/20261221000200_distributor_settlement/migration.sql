CREATE TABLE RetailerWithholding(
 movementId TEXT PRIMARY KEY REFERENCES BankMovement(id),invoiceId TEXT NOT NULL REFERENCES SalesInvoice(id),
 basePaise INTEGER NOT NULL CHECK(basePaise>0),rate REAL NOT NULL CHECK(rate>0 AND rate<=100),
 amountPaise INTEGER NOT NULL CHECK(amountPaise>0)
);
CREATE TABLE RetailerExcess(
 movementId TEXT PRIMARY KEY REFERENCES BankMovement(id),
 customerId TEXT NOT NULL REFERENCES Customer(id),automatic INTEGER NOT NULL CHECK(automatic IN (0,1))
);
CREATE TABLE AdvanceUse(
 movementId TEXT NOT NULL REFERENCES RetailerExcess(movementId),
 invoiceId TEXT NOT NULL REFERENCES SalesInvoice(id),amountPaise INTEGER NOT NULL CHECK(amountPaise>0),
 appliedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,actor TEXT NOT NULL,
 PRIMARY KEY(movementId,invoiceId)
);
CREATE INDEX AdvanceUse_invoice ON AdvanceUse(invoiceId);
CREATE VIEW OpenRetailerExcess AS
 SELECT e.movementId,e.customerId,e.automatic,m.branchId,m.transactionDate,a.shopId,
 m.amountPaise-COALESCE((SELECT SUM(u.amountPaise) FROM AdvanceUse u JOIN SalesInvoice i ON i.id=u.invoiceId
 WHERE u.movementId=m.id AND i.status='POSTED'),0) available
 FROM RetailerExcess e JOIN BankMovement m ON m.id=e.movementId JOIN BankAccount a ON a.id=m.accountId
 WHERE NOT EXISTS(SELECT 1 FROM BankMovement r WHERE r.reversalOf=m.id);
CREATE TRIGGER block_used_advance BEFORE INSERT ON BankMovement
WHEN NEW.reversalOf IS NOT NULL AND EXISTS(
 SELECT 1 FROM AdvanceUse u JOIN SalesInvoice i ON i.id=u.invoiceId WHERE u.movementId=NEW.reversalOf AND i.status='POSTED')
BEGIN SELECT RAISE(ABORT,'Advance allocated to a posted invoice. Release the allocation first.'); END;
CREATE TABLE CommissionApproval(
 expenseId TEXT PRIMARY KEY,shopId TEXT NOT NULL REFERENCES Shop(id),branchId TEXT NOT NULL REFERENCES Branch(id),
 repId TEXT NOT NULL REFERENCES DmsUser(userId),startDay TEXT NOT NULL,endDay TEXT NOT NULL,
 netPaise INTEGER NOT NULL,rate REAL NOT NULL,amountPaise INTEGER NOT NULL,actor TEXT NOT NULL,
 approvedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX Commission_period ON CommissionApproval(branchId,repId,startDay,endDay);

CREATE TABLE InvoiceRepSnapshot(
 invoiceId TEXT PRIMARY KEY REFERENCES SalesInvoice(id),
 repId TEXT NOT NULL REFERENCES DmsUser(userId)
);
INSERT INTO InvoiceRepSnapshot(invoiceId,repId)
 SELECT i.id,u.userId FROM SalesInvoice i JOIN SalesOrderInvoiceLink l ON l.invoiceId=i.id
 JOIN SalesOrder o ON o.id=l.orderId AND o.shopId=i.shopId AND o.branchId=i.branchId
 JOIN DmsUser u ON u.userId=o.ownerUserId AND u.role='ORDER_CREATION';
CREATE TRIGGER invoice_rep_link AFTER INSERT ON SalesOrderInvoiceLink
BEGIN
 INSERT OR IGNORE INTO InvoiceRepSnapshot(invoiceId,repId)
 SELECT i.id,u.userId FROM SalesInvoice i JOIN SalesOrder o ON o.id=NEW.orderId AND o.shopId=i.shopId AND o.branchId=i.branchId
 JOIN DmsUser u ON u.userId=o.ownerUserId AND u.role='ORDER_CREATION' WHERE i.id=NEW.invoiceId;
END;

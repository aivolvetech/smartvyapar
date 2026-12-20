ALTER TABLE Customer ADD COLUMN tdsRate REAL NOT NULL DEFAULT 0 CHECK(tdsRate BETWEEN 0 AND 100);
CREATE TABLE FinanceRevision (
 shopId TEXT NOT NULL REFERENCES Shop(id), branchId TEXT NOT NULL REFERENCES Branch(id),
 id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 kind TEXT NOT NULL CHECK(kind IN ('EXPENSE','INCOME','BALANCE','OPENING','CATEGORY')),
 day TEXT NOT NULL, category TEXT NOT NULL, amountPaise INTEGER NOT NULL,
 mode TEXT NOT NULL, description TEXT NOT NULL,
 cancelled INTEGER NOT NULL CHECK(cancelled IN (0,1)), reason TEXT NOT NULL,
 actor TEXT NOT NULL, changedAt TEXT NOT NULL,
 PRIMARY KEY(shopId,branchId,id,revision)
);
CREATE INDEX FinanceByPeriod ON FinanceRevision(shopId,branchId,day,kind);

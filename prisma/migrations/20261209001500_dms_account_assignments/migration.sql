CREATE TABLE DmsUserBankAccount (
  userId TEXT NOT NULL REFERENCES DmsUser(userId),
  accountId TEXT NOT NULL REFERENCES BankAccount(id),
  PRIMARY KEY (userId, accountId)
);
CREATE INDEX idx_dms_user_bank_account ON DmsUserBankAccount(accountId);

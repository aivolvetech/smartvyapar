CREATE TABLE DistributorRuleVersion (
  shopId TEXT NOT NULL REFERENCES Shop(id),branchId TEXT NOT NULL REFERENCES Branch(id),
  kind TEXT NOT NULL CHECK(kind IN ('scheme','commission','moq')),version INTEGER NOT NULL,
  payload TEXT NOT NULL,actor TEXT NOT NULL,changedAt TEXT NOT NULL,
  PRIMARY KEY(shopId,branchId,kind,version)
);

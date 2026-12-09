CREATE TABLE DmsFeaturePolicy (
  shopId TEXT PRIMARY KEY REFERENCES Shop(id),
  policy TEXT NOT NULL CHECK (json_valid(policy))
);

CREATE TABLE DmsSecurityEvent (
  id INTEGER PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  actorUserId TEXT NOT NULL REFERENCES DmsUser(userId),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  details TEXT NOT NULL CHECK (json_valid(details)),
  occurredAt TEXT NOT NULL
);

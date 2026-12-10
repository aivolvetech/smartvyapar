CREATE TABLE DocumentTemplateSettings (
  shopId TEXT NOT NULL,
  scopeKey TEXT NOT NULL,
  documentType TEXT NOT NULL CHECK(documentType = 'SALES_ORDER'),
  settingsJson TEXT NOT NULL,
  updatedBy TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (shopId, scopeKey, documentType),
  FOREIGN KEY (shopId) REFERENCES Shop(id)
);
CREATE TABLE DocumentTemplateHistory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shopId TEXT NOT NULL,
  scopeKey TEXT NOT NULL,
  documentType TEXT NOT NULL,
  previousJson TEXT,
  settingsJson TEXT NOT NULL,
  actorUserId TEXT NOT NULL,
  occurredAt TEXT NOT NULL,
  FOREIGN KEY (shopId) REFERENCES Shop(id)
);

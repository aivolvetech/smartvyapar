CREATE TABLE DmsCustomRole (
  id TEXT PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  name TEXT NOT NULL COLLATE NOCASE,
  baseRole TEXT NOT NULL CHECK (baseRole IN ('BANKING', 'ORDER_CREATION')),
  permissions TEXT NOT NULL CHECK (json_valid(permissions)),
  isActive INTEGER NOT NULL DEFAULT 1 CHECK (isActive IN (0, 1)),
  UNIQUE (shopId, name)
);
ALTER TABLE DmsUser ADD COLUMN customRoleId TEXT REFERENCES DmsCustomRole(id);

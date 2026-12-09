-- P0.1 Multi-Branch & Stock Location Foundation (Forward-only, idempotent)
-- Preserves all existing Shop, invoice, stock, customer, and supplier records.

CREATE TABLE IF NOT EXISTS Branch (
  id TEXT PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  code TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL COLLATE NOCASE,
  branchType TEXT NOT NULL DEFAULT 'MAIN' CHECK (branchType IN ('MAIN', 'BRANCH', 'WAREHOUSE', 'DEPOT', 'RETAIL')),
  isActive INTEGER NOT NULL DEFAULT 1,
  isDefault INTEGER NOT NULL DEFAULT 0,
  phone TEXT,
  email TEXT,
  billingAddress TEXT,
  shippingAddress TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  UNIQUE (shopId, code),
  UNIQUE (shopId, name)
);

CREATE INDEX IF NOT EXISTS idx_branch_shop_active ON Branch(shopId, isActive);

CREATE TABLE IF NOT EXISTS StockLocation (
  id TEXT PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  branchId TEXT NOT NULL REFERENCES Branch(id),
  code TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL COLLATE NOCASE,
  locationType TEXT NOT NULL DEFAULT 'GODOWN' CHECK (locationType IN ('GODOWN', 'STORE', 'SHOWROOM', 'DAMAGED', 'TRANSIT')),
  isActive INTEGER NOT NULL DEFAULT 1,
  isDefault INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  UNIQUE (branchId, code),
  UNIQUE (shopId, name)
);

CREATE INDEX IF NOT EXISTS idx_stock_location_branch ON StockLocation(branchId, isActive);

-- Idempotent default Main Branch for every existing Company (Shop) without branches
INSERT INTO Branch (
  id, shopId, code, name, branchType, isActive, isDefault,
  phone, email, billingAddress, shippingAddress, createdAt, updatedAt
)
SELECT
  lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  s.id,
  'MAIN',
  'Main Branch',
  'MAIN',
  1,
  1,
  s.phone,
  NULL,
  COALESCE(s.billingAddress, s.address),
  s.shippingAddress,
  s.createdAt,
  s.updatedAt
FROM Shop s
WHERE NOT EXISTS (
  SELECT 1 FROM Branch b WHERE b.shopId = s.id
);

-- Idempotent default Main Godown StockLocation for every Main Branch without locations
INSERT INTO StockLocation (
  id, shopId, branchId, code, name, locationType, isActive, isDefault, createdAt, updatedAt
)
SELECT
  lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  b.shopId,
  b.id,
  'MAIN-LOC',
  'Main Godown',
  'GODOWN',
  1,
  1,
  b.createdAt,
  b.updatedAt
FROM Branch b
WHERE b.isDefault = 1
  AND NOT EXISTS (
    SELECT 1 FROM StockLocation l WHERE l.branchId = b.id
  );

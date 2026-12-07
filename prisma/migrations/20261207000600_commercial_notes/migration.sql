CREATE TABLE CommercialNote (
  id TEXT PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  customerId TEXT NOT NULL REFERENCES Customer(id),
  kind TEXT NOT NULL CHECK (kind IN ('CREDIT', 'DEBIT')),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  number TEXT,
  amountPaise INTEGER NOT NULL CHECK (amountPaise > 0),
  reason TEXT NOT NULL,
  createdBy TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  postedBy TEXT,
  postedAt TEXT,
  reversedBy TEXT,
  reversedAt TEXT,
  reversalReason TEXT,
  UNIQUE (shopId, number)
);
CREATE INDEX CommercialNote_shop_kind ON CommercialNote(shopId, kind, createdAt);

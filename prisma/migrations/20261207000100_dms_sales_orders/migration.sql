CREATE TABLE SalesOrder (
  id TEXT PRIMARY KEY,
  shopId TEXT NOT NULL REFERENCES Shop(id),
  customerId TEXT NOT NULL REFERENCES Customer(id),
  reference TEXT NOT NULL COLLATE NOCASE,
  orderDate TEXT NOT NULL,
  deliveryDate TEXT,
  salesperson TEXT,
  paymentTerms TEXT,
  notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('DRAFT','CONFIRMED','INVOICED','DISPATCHED','CLOSED','CANCELLED')),
  invoiceId TEXT UNIQUE REFERENCES SalesInvoice(id),
  totalPaise INTEGER NOT NULL CHECK (totalPaise >= 0),
  createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shopId, customerId, reference)
);

CREATE TABLE SalesOrderLine (
  orderId TEXT NOT NULL REFERENCES SalesOrder(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  productId TEXT NOT NULL REFERENCES Product(id),
  unitId TEXT NOT NULL REFERENCES UnitOfMeasure(id),
  quantity REAL NOT NULL CHECK (quantity > 0),
  pricePaise INTEGER NOT NULL CHECK (pricePaise >= 0),
  PRIMARY KEY (orderId, position)
);

CREATE TABLE SalesOrderEvent (
  id INTEGER PRIMARY KEY,
  orderId TEXT NOT NULL REFERENCES SalesOrder(id),
  status TEXT NOT NULL,
  occurredAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

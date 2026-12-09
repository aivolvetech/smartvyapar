ALTER TABLE Product ADD COLUMN weight REAL DEFAULT 0 CHECK (weight IS NULL OR (typeof(weight) IN ('real', 'integer') AND weight >= 0));
ALTER TABLE Product ADD COLUMN weightUnit TEXT DEFAULT 'KG' CHECK (weightUnit IN ('KG', 'G', 'L', 'ML'));

ALTER TABLE SalesOrderLine ADD COLUMN weight REAL CHECK (weight >= 0);
ALTER TABLE SalesOrderLine ADD COLUMN weightUnit TEXT CHECK (weightUnit IN ('KG', 'G', 'L', 'ML'));
ALTER TABLE SalesInvoiceLine ADD COLUMN weight REAL CHECK (weight >= 0);
ALTER TABLE SalesInvoiceLine ADD COLUMN weightUnit TEXT CHECK (weightUnit IN ('KG', 'G', 'L', 'ML'));
ALTER TABLE SalesInvoiceLine ADD COLUMN extraDiscountAmount REAL CHECK (extraDiscountAmount >= 0);

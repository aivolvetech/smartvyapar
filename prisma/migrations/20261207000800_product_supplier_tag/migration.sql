ALTER TABLE Product ADD COLUMN defaultSupplierId TEXT REFERENCES Supplier(id);
CREATE INDEX IF NOT EXISTS idx_product_default_supplier ON Product(defaultSupplierId);

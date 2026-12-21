-- Branch-specific preferred supplier; NULL explicitly unassigns the product.
CREATE TABLE BranchProductSupplier (
  shopId TEXT NOT NULL REFERENCES Shop(id),
  branchId TEXT NOT NULL REFERENCES Branch(id),
  productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE,
  supplierId TEXT REFERENCES Supplier(id),
  PRIMARY KEY (shopId, branchId, productId)
);
CREATE INDEX idx_branch_product_supplier ON BranchProductSupplier(shopId, branchId, supplierId);

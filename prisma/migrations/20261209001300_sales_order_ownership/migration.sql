ALTER TABLE SalesOrder ADD COLUMN createdByUserId TEXT REFERENCES DmsUser(userId);
ALTER TABLE SalesOrder ADD COLUMN ownerUserId TEXT REFERENCES DmsUser(userId);
ALTER TABLE SalesOrder ADD COLUMN modifiedByUserId TEXT REFERENCES DmsUser(userId);
ALTER TABLE SalesOrder ADD COLUMN approvedByUserId TEXT REFERENCES DmsUser(userId);
CREATE INDEX idx_sales_order_owner ON SalesOrder(shopId, ownerUserId, createdAt);

-- Add flat line-level extra discount amount (in INR) on top of percentage discounts
ALTER TABLE SalesOrderLine ADD COLUMN extraDiscountAmount REAL NOT NULL DEFAULT 0;

ALTER TABLE SalesInvoice ADD COLUMN posOwnerUserId TEXT REFERENCES DmsUser(userId);
CREATE INDEX idx_sales_invoice_pos_owner ON SalesInvoice(shopId, posOwnerUserId, status);

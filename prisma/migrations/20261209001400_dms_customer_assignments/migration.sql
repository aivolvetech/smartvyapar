CREATE TABLE DmsUserCustomer (
  userId TEXT NOT NULL REFERENCES DmsUser(userId),
  customerId TEXT NOT NULL REFERENCES Customer(id),
  PRIMARY KEY (userId, customerId)
);
CREATE INDEX idx_dms_user_customer_customer ON DmsUserCustomer(customerId);

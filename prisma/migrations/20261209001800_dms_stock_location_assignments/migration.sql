CREATE TABLE DmsUserStockLocation (
  userId TEXT NOT NULL REFERENCES DmsUser(userId),
  locationId TEXT NOT NULL REFERENCES StockLocation(id),
  PRIMARY KEY (userId, locationId)
);

CREATE INDEX idx_dms_user_stock_location ON DmsUserStockLocation(locationId);

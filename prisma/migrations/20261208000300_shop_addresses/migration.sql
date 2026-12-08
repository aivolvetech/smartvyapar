ALTER TABLE Shop ADD COLUMN billingAddress TEXT;
ALTER TABLE Shop ADD COLUMN shippingAddress TEXT;

UPDATE Shop SET billingAddress = address WHERE address IS NOT NULL;

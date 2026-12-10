ALTER TABLE SalesInvoice ADD COLUMN taxIdentitySnapshot TEXT;

CREATE TRIGGER sales_invoice_tax_identity_immutable
BEFORE UPDATE OF taxIdentitySnapshot, placeOfSupply ON SalesInvoice
WHEN OLD.status IN ('POSTED','CANCELLED')
 AND (NEW.taxIdentitySnapshot IS NOT OLD.taxIdentitySnapshot OR NEW.placeOfSupply IS NOT OLD.placeOfSupply)
BEGIN SELECT RAISE(ABORT,'Posted invoice tax identity cannot change'); END;

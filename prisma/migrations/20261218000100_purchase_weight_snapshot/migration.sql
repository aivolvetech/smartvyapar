-- NULL means legacy or draft. Zero means no weight configured at submission.
ALTER TABLE PurchaseInvoiceLine ADD COLUMN unitWeightSnapshot REAL CHECK (unitWeightSnapshot >= 0);
ALTER TABLE PurchaseInvoiceLine ADD COLUMN weightUnitSnapshot TEXT CHECK (weightUnitSnapshot IN ('KG','G','L','ML'));

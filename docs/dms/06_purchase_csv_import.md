# Purchase CSV import

Open Purchases and select **Import Purchase CSV**. Download the template, then upload a UTF-8 CSV of up to 2 MB and 5,000 records. Map supplier, invoice number, date, product code, UOM, quantity and purchase rate. Optional GST must match the product tax. Discounts must be between 0% and 100%.

The preview groups by normalized supplier code and invoice reference. Date, warehouse and remarks must agree. Resolve all rejected lines, or explicitly skip blocked invoice groups. The error report identifies affected records. Valid groups create atomic, stock-neutral drafts. Open the draft to post it.

Use MAIN or leave warehouse blank for the existing stock pool. Batch and free quantity inputs currently produce validation errors.

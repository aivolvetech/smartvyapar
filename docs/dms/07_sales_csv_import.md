# Sales order CSV import

Open Sales Orders and select **Import Sales CSV**. Download the template and map the external reference, retailer, order date, product code, UOM and quantity. Group identity is the retailer and case-insensitive external reference. Header values must agree across the group. Optional submitted rates must match the configured selling price, and nonzero discount overrides are blocked.

The backend validates stock, multi-UOM, dates, active masters and configured credit limits. Draft import does not reserve or deduct stock. A bank or inventory event occurs only after an authorized administrator posts an invoice. Use MAIN or leave the warehouse blank.

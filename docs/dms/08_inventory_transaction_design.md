# Inventory transaction design

Stock is the sum of signed base quantities in the current inventory ledger. Purchase posting adds inward movements and creates supplier payable entries atomically. Sales invoice posting, shared by POS and sales orders, creates outward entries and customer ledger movements in one transaction. Dispatch updates order status and history only.

Purchase and sale cancellation use reversal entries. A dispatched or closed order requires a return workflow. Existing opening balances, adjustments, damage and expiry remain available. Warehouse-level allocation, stock transfers and dedicated partial-return forms are pending.

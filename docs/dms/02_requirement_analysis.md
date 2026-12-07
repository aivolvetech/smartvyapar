# Requirement analysis

Prioritize contextual purchase and order CSV imports with complete document validation and draft-only writes. Continue using the existing purchase and invoice posting services for inventory and party ledger effects. Track orders separately from invoices. Dispatch is a status transition. Warehouse dimensions must flow through stock checks, posting, reversals, and reporting together.

Banking needs source-linked records, bounded allocations, and reversal entries. Role checks must protect IPC reads and writes, including cost information. Use a separate encrypted data profile for demo data and credentials.

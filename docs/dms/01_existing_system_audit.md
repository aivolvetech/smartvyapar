# Existing system audit

The initial checkout was `main`, with `.sf/` untracked. Work moved to `feature/offline-distributor-dms-demo`.

- `src/App.tsx` routes to the existing purchase, customer, inventory, POS, sales history, and import components. The purchase module already supports editing and posting drafts.
- `electron/preload/preload.ts` exposes named IPC methods. Existing IPC checks identify the sender frame. Business-user authentication and permissions need a trusted gate across legacy and new handlers.
- `PurchaseService` and `SalesService` use SQLite transactions for posting, inventory side effects, and ledger entries. Both revalidate UOM conversion. Purchase calculations currently report subtotal using base quantity multiplied by transaction-unit rate.
- The generic CSV engine parses master data and tracks row-level jobs. Financial imports require separate grouping and whole-document writes.
- Customer and supplier repositories already back outstanding and ledger views. Sales payments and customer ledger receipts exist. Bank account journals, reconciliation, and payment reversal require additional design.
- The migrations include SQLCipher-backed product, inventory, purchase, customer, and POS tables. Inventory uses a single stock pool. There is no distinct order lifecycle or warehouse stock dimension in the starting schema.
- Existing integration scripts run through a mocked Electron path and separate test databases. Packaged smoke scripts exercise real Electron and use dedicated user-data directories.

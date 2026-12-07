# v0.2.0 requirement traceability

Baseline reviewed on feature commit `37d40ce`. The current brief references an attachment screenshot. The attachment directory contained the brief text, and the existing v0.1.2 screenshots provide the available visual baseline.

| Requirement | Module | Existing implementation | Pending work | UI | Backend | Migration | Test coverage | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 01–03 | Scope and audit | Offline Electron and encrypted demo | Full visual and functional acceptance | App, DesktopRoot | Database initializer | Existing | v0.1.2 smoke | Partial |
| 04–08 | Design and navigation | Basic collapsible groups | Responsive shell, shared components, list standards | App, index.css | — | — | Packaged screenshot checks | Partial |
| 09 | Purchases | Manual and contextual CSV posting | Locations, batches, free quantity, charges, returns | PurchaseModule | PurchaseService | Existing | Supplier/purchase suite | Partial |
| 10–12 | Sales and POS | Orders, shared invoice posting, history, split payments | Visual redesign, location stock, settlement in Banking | SalesOrderModule, SalesHistoryModule, BillingModule | SalesService | Existing | POS pricing and sales suites | Partial |
| 13–15 | Inventory | Single-pool movement ledger and manual adjustments | Location migration, stock CSV and transfers | InventoryModule | InventoryService | Pending | Inventory regression | Partial |
| 16–17 | Returns and cancellation | Audited order cancellation and controlled reversals | Return documents and eligibility | SalesHistoryModule, PurchaseView | SalesService, PurchaseService | Pending for returns | Sales and purchase suites | Partial |
| 18 | GST | Existing purchase/sales tax snapshots | State master, shared place-of-supply calculation, verification | TaxRateManager | PurchaseCalculationService, SalesService | Pending | Existing intra/inter-state cases | Partial |
| 19–20 | Accounts and notes | Customer and supplier account workspace; commercial customer credit/debit draft, post and reversal | Statutory and supplier notes, allocations and printing | AccountsModule, CommercialNotesModule | AccountsRepository, CommercialNoteService | 20261207000600_commercial_notes | Sales integration and packaged reconciliation | Partially Implemented |
| 21 | Banking | Manual receipts, supplier payment and reconciliation | Checkout, allocations and advances | BankingModule | DmsBankingService | Pending for allocation expansion | Sales and banking suite | Partial |
| 22 | E-Invoice | Explicit coming-soon page | Online IRP integration | App | — | — | Packaged smoke | Future Scope |
| 23 | Users | Role assignment, passwords and account state | Location assignment and own-order visibility | DmsUsersModule | DmsSessionService | Existing | Packaged role checks | Partial |
| 24–25 | Reports and demo | DB-derived dashboard and isolated seeded fixtures | Complete reports, stock/return/GST examples | DmsDashboard | DmsReportRepository, seed service | Pending | Packaged dashboard checks | Partial |
| 26–30 | Release verification | Existing packaging and smoke automation | Full acceptance, DPI, installation, inventory/financial/GST reconciliation | All modules | All services | Upgrade checks | Release smoke and visual evidence | Partial |

## Acceptance scenarios from section 26

| ID | Scenario | v0.2.0 evidence | Status |
| --- | --- | --- | --- |
| T01 | CSV posting at a selected stock location | Main stock-pool posting tested | Partially Implemented |
| T02 | Manual purchase increases stock | Purchase integration | Implemented and Verified |
| T03 | Draft purchase preserves stock | Purchase integration | Implemented and Verified |
| T04 | CSV sales creates drafts | Sales integration | Implemented and Verified |
| T05 | Draft sales preserves physical stock | Sales integration | Implemented and Verified |
| T06 | Invoice deducts physical stock once | Sales integration | Implemented and Verified |
| T07 | Dispatch adds no additional deduction | Sales integration | Implemented and Verified |
| T08 | Customer return adds stock and credit | No dedicated return module | Pending |
| T09 | Supplier return removes stock and reduces payables | No dedicated return module | Pending |
| T10 | Transfer reconciles source, destination and transit | Current stock pool has no location dimension | Pending |
| T11 | Stock adjustment records a movement | Existing inventory workflow, v0.2.0 runtime UI capture only | Partially Implemented |
| T12 | Same-state CGST and SGST | Existing intra-state sales fixture | Implemented and Verified |
| T13 | Interstate IGST | Existing interstate purchase fixture | Implemented and Verified |
| T14 | Applicable UTGST | Unified GST pending | Pending |
| T15 | Historical GST is preserved | Existing invoice snapshots, no expanded v0.2.0 GST coverage | Partially Implemented |
| T16 | Credit note reduces outstanding | Customer commercial credit tested | Partially Implemented |
| T17 | Debit note increases outstanding | Customer commercial debit tested | Partially Implemented |
| T18 | Financial-only notes preserve stock | Draft, post, reverse and movement count tests | Implemented and Verified |
| T19 | POS payment updates Banking | Invoice paid amount corrected for bank transfer, cash/bank movement pending | Partially Implemented |
| T20 | Partial and advance payments reconcile | Partial Banking allocation and reversal tested; advances pending | Partially Implemented |
| T21 | Invoice cancellation creates reversals | Existing sales cancellation and multi-UOM regression | Implemented and Verified |
| T22 | Duplicate posting prevented | Purchase, sales and commercial notes | Implemented and Verified |
| T23 | Unauthorized actions fail | Packaged IPC smoke for admin, order and banking roles | Partially Implemented |
| T24 | Offline application operation | Packaged application uses local SQLite and assets; network-disconnected OS test not run | Implemented but Not Verified |
| T25 | Encryption, backup and restore | v0.1.1 isolated backup/restore regression; v0.2.0 seed and migration checked separately | Partially Implemented |

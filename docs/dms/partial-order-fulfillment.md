# Partial Order Fulfillment — approved implementation roadmap
Baseline 104cefc, app 0.2.0. Release HOLD.

## Audit
SalesOrder.invoiceId UNIQUE is single invoice; SalesOrderLine has composite orderId/position, draft edit replaces lines. Existing preview rejects insufficient aggregate stock even on order save/confirm and recalculates pricing at conversion. advance creates and posts one invoice atomically, dispatch checks that one invoice. Monthly reporting, PDFs, returns, export and UI must be audited for single-invoice assumptions. Never relax stock checks globally; only order capture may permit backorder after dedicated tests. Posting remains strict.

## Batches and gates
- PF-A: read-only fulfillment summary from actual linked invoice lines, scope-checked; ambiguous legacy allocation marked Review. Shared Order 360 card/table. No posting changes.
- PF-B: additive allocation/header relationship, stable composite line keys, unique invoice/line mapping, validated migration and exception report for legacy mismatches; preserve old invoiceId compatibility. Freeze confirmed price/UOM/discount basis; no guessed historical mappings. Test upgrade/fresh/rollback.
- PF-C: allow backorder capture/confirm without stock reservation; explicit partial invoice preview with cumulative base-UOM validation, per-line remaining quantities, stored confirmed price, deterministic paise discount/freight allocation, tax snapshots, duplicate request protection. Revalidate within immediate transaction; existing posting service performs inventory and ledger movements exactly once. Start with same order warehouse; other warehouses deferred until allocation/authorization verified.
- PF-D: shared UI invoice quantity editor, use available stock, review totals, submit, list status and Pending Fulfillment workspace; existing sidebar/theme/ESC/record details. No fake buttons or fabricated KPIs.
- PF-E: independent dispatch status, cancellation of remaining quantity with reason/audit, invoice cancellation restores eligibility only after reconciled stock/ledger reversal; returns do not automatically create backorder. Role/branch/location/record guards and direct IPC tests.
- PF-F: all invoice consumers including monthly reports, PDF, returns, GST registers, export and dashboards; invoice-level E-Invoice eligibility and IRN/QR lifecycle design (actual portal integration separately verified). Mandatory IRN before issuing/dispatching eligible tax invoices when enabled. No order-level IRN.
- PF-G: end-to-end test including duplicate retries, simultaneous stock usage, overbilling, tax/discount rounding, stock and ledger reconciliation, historical preservation, role denial, installer UAT. No release until gates pass.

Sales user collections separate workflow: assigned retailer collection, pending verification, authorized accountant posting, receipts and reversal audit. Not in PF-A.

## Current batch
PF-A source implemented; Windows typecheck/regression/installed UI not executed. No schema migration, full billing behavior unchanged, partial invoicing not enabled.

## PF-B staged database candidate
PF-A verified on Windows 15/15 RBAC + 24/24 business and typecheck. Added SalesOrderInvoiceLink, SalesOrderInvoiceAllocation and SalesOrderFulfillmentMigrationIssue. Existing valid legacy header links copied; invalid scope/status recorded, no line allocations guessed. Future full conversion mirrors header link. Allocation validation and immutable links are foundations only; legacy orders without complete allocations cannot enter partial posting until reconciled. Confirmed pricing snapshots, aggregate invoice read model, backorder capture, posting and UI remain pending. Native fixture and full upgrade tests required before moving on.

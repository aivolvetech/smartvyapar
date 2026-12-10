# PDF document management — development checkpoint
Base: 0d490bf; application version unchanged (0.2.0).
Scope: Sales Order PDF first, shared document settings and watermark; other document types follow. Stock transfer is excluded.
Governance: read engineering memory; use existing order ownership and inventory scope; no arbitrary renderer HTML; no external network or new PDF dependency.
This checkpoint implements pure settings validation and a trusted A4 sales-order template with mandatory draft/cancelled watermark, optional text watermark and existing logo. No database or financial writes.
The existing order repository joins mutable product tax master data and does not persist a complete order calculation snapshot. Do not display recalculated historical GST/discount totals as saved truth. The template deliberately shows saved order total and unit rates only; full premium tax breakdown requires snapshot design and migration review.
Before exposing the renderer: enforce document and source order permissions, explicit location scope (existing order repository currently filters branch/owner/customer but not location), recheck after native dialogs, and obtain company/branch identity safely. Add settings persistence, settings UI, preview/print/export integration, test coverage and Windows verification.
Status: source foundation only; not release ready. Typecheck, regression, UI, packaged app and persistence checks not yet executed.

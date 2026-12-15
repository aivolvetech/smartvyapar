# Item reports and price book batch — 15 Dec 2026
Adds item transaction views, consolidated stock movement by product with signed reversal and residual buckets, and management-only new non-default price books with CSV validation/atomic import. Existing report export and branch/location scope retained. No database schema change; purchase returns remain unavailable. New write grants are explicit after role activation. CSV supports base UOM and non-overlapping new rates only; default book, editing existing rates, automatic billing assignment, dedicated sidebar report routes and full brand/category sales/purchase filtering are not included in this batch. Windows tests and installed UAT pending. Release HOLD.

Added native stock movement summary regression assertions and corrected nullable price input mapping. Tests not executed here.

Windows 6b97dfd: typecheck PASS; RBAC 13/13; business 23/24, stock-location-management failed during database initialization because the added report repository import preceded mock-electron (logger app undefined). Corrected fixture import order only; no production changes. Rerun required; report assertions not yet reached.

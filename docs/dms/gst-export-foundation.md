# GST preparation and centralized export — initial implementation

## Official research baseline (16 December 2026)
- [GSTR-1 official manual](https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm): from August 2024 B2CL interstate unregistered invoice value exceeds INR 100,000; from May 2025 HSN B2B/B2C separation and documents issued requirements. Recheck effective period before implementation.
- [GSTR-2B manual](https://tutorial.gst.gov.in/userguide/returns/Manual_gstr2b.htm) and [IMS manual](https://tutorial.gst.gov.in/userguide/returns/Manual_IMS_Dashboard.htm): portal-generated statement and reconciliation, not a local purchase total.
- [GSTR-3B manual](https://tutorial.gst.gov.in/userguide/returns/Create_and_Submit_GSTR3B.htm): reconcile system-generated figures, tax-head-wise utilization, ITC eligibility, RCM and reversals. No automatic eligibility assumption.

## Existing data gaps
SalesInvoice.taxIdentitySnapshot stores seller/customer GSTIN and place of supply; older invoices may lack it. Purchase reporting uses current supplier master, no verified historical registration/POS snapshot. CommercialNote lacks tax breakup. Sales returns refer to original invoices. Keep historical records immutable. No retroactive invented tax identity.

## Batch 1
Settings > Data Export Center: selected module XLSX/JSON, all-company scope only; source permissions checked at backend. Not a backup, not a migration loader. Settings > GST Return Preparation: month, review, download one draft CA working workbook with registers and review checklist. No statutory GSTR-1/2B/3B/HSN computation yet. No secrets, no DB changes. No customer data uploaded.

## Remaining gates
Complete explicit field projections, per-module permission granularity and branch/location scope (including legacy export), preview/count/date filters, CSV ZIP, history, large data handling, secure migration package. GST historical snapshots and registration mapping, period-effective classification, statutory working calculations, 2B import/matching, HSN/UQC, document series, review/lock, PDF/ZIP and official JSON utility validation. Native test fixtures, cross-company and denied-role IPC tests, actual workbook review, Windows build and CA acceptance. Release HOLD until tested.

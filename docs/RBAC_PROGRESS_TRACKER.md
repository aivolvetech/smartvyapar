# Smart Vyapar — RBAC Progress Tracker

Updated: 13 December 2026. Branch: feature/five-role-access-replacement. Starting baseline e5a408b. See the latest Windows evidence below. App version 0.2.0. Release HOLD.

## Windows implementation run on 13 December 2026

Version 0.2.0 remains on feature/five-role-access-replacement. No customer database was selected for activation. No release or merge.

| Batch | Local commit | Evidence |
|---|---|---|
| 4C and 5 | 27a3dab | Added company policy revision, Owner review, explicit mappings, audit, rollback, grant checks, session invalidation and the matrix. npm run test:rbac passed 11/11 and npm run typecheck exited 0. |
| 6 | 1fe8671 | Standard user form, shared workspace and route changes. Electron test-custom-workspace exited 0. RBAC passed 11/11 and typecheck exited 0. |
| 7 | a16a12f | Scoped dashboard IPC and five dashboard presentations. test-live-access exited 0 with positive and negative projection checks across five logins. RBAC passed 11/11 and typecheck exited 0. |

The native fixture runs the real SQLCipher migrations in a temporary directory and invokes registered handlers using mock Electron events. It covers rejected assignments and transaction rollback, stale review rejection, an existing custom user, stable identifiers and password login after reopen, five roles, restricted sales visibility, assigned branch denial, old configuration denial and session invalidation. A stale review token after saving, missing mock application path and IPC response narrowing failed in development and were corrected before the passing run.

### Business regression

- The first expanded run failed four scripts. Customer ledger amount checks now use adjustments to isolate the monetary constraints from invoice foreign references. The stock upgrade fixtures enroll the historical user before migration and authenticate after the new field exists. The sales recovery receipt now links to the captured payment checked by banking reversal. Existing financial records were left unchanged.
- The next run passed 23/24. Two shop lookups could select different rows in a multi-shop fixture. Both now select the first row in the same order. The targeted draft check then passed.
- Final PowerShell execution of scripts/run-rbac-business.ps1 exited 0 with 24/24 PASS. This includes customer, product, draft, inventory, supplier, import, POS price, posting, history, lifecycle (51 assertions), UOM, data import/export, order weight, CSV, workspace routes, matrix, DMS foundation, multiple branches, transfer, stock location (39 assertions), branch inventory, purchase ownership and scope, and sales ownership. The phases for posting, history and lifecycle share a disposable fixture in sequence.
- test-primary-integration requires the Electron application lifecycle. The initial Node invocation failed at app.whenReady. With an isolated Electron profile it passed, exit 0, including the expected wrong-key rejection. No customer data was used.
- Final npm run test:rbac passed 11/11, npm run typecheck and npm run build exited 0. Vite reported a large renderer chunk. The isolated fixture logs include expected access denials and Chromium registration warnings.

### Installed Windows verification

- Updated scripts/run-packaged-dms-smoke.js to open the monthly purchase summary, use current submission controls, assert the distributor POS route is hidden, and verify that Banking lacks export. The previous runner incorrectly expected direct purchase rows, a POS route and obsolete button labels.
- The first full smoke exposed an empty branch assignment for newly seeded demo operators. The demo initialization order now creates the shop and main branch before the demo users. No production account is reassigned. After the change npm run test:rbac passed 11/11 and both TypeScript checks exited 0. npm run build:electron and both NSIS packages exited 0 using the previously built unchanged renderer.
- Installer candidate dist-package/five-role-verified/Smart Vyapar Setup 0.2.0.exe is unsigned. SHA-256 5F36F9292CCD679E6D2A0CA0FB788D4279EB7076AF367D03EA4F483C90F11313. Supersedes five-role-candidate. No publishing.
- An isolated current-user NSIS wrapper named SVRBACVerify131226 was used to avoid replacing existing installations. The installer truncated the original path at a space and created E:\Project\Mobile. Its registry entry and complete file manifest were checked before upgrade. Installed app.asar SHA-256 0183BBB2DF9BACC21E3A31C9D4255362DA5792A87BD33E0B88046383FB5F9548 and executable SHA-256 02948A22B3CB8A0C8D0F3F27602C47D921A01AD8D5E51209055BEE2671CB7DE6 matched the candidate payload. The original production installer identity was not executed.
- Installed tests used node --experimental-websocket scripts/run-packaged-dms-smoke.js with the isolated installed EXE. The --seed-only --upgrade-fixture test reopened copied encrypted demo data with the expected 50 retailers and nonzero dashboard values (run-EIoDG1). An older admin-only fixture correctly refused Owner configuration. An Owner-bearing fixture with an explicit admin assignment of the missing branch passed --five-roles --upgrade-fixture (run-x6L1uw).
- Fresh --five-roles passed with no manual assignment of order02 (run-mLzET0). Owner reviewed all accounts. The UI saved and reloaded Create, order02 logged in using existing credentials and created and confirmed an order. Revocation disabled New Order and blocked the same kind of save via IPC. The test exercised create, edit and deactivate through authenticated IPC for all five roles. Owner confirmed and invoiced another draft, invalid transition was denied, Sales read another draft but could not confirm it, Manager submitted a purchase and duplicate import was rejected, Accounting receipt and reversal restored outstanding. Five dashboard projections, password changes, sign-out, restart and four viewport checks passed. Selected screenshots and result lists are in docs/dms/evidence/five-role-131226.

### Release gates

The current implementation retains the legacy reader and enrollment path for unactivated companies. Activation requires an existing Owner, reviewed permissions for all five roles and a full mapping. The compatibility role and profile fields remain in storage. A company lacking a verified Owner requires separate identity reconciliation. No automatic promotion is performed. The financial recovery change applies to new receipts. Historical invoice-linked receipts need separate reconciliation if exact payment identity cannot be established.

## Historical evidence (user Windows terminal)
- npm run test:rbac: 8/8 PASS, 0 failed.
- npm run typecheck: frontend and Electron compiler completed with no reported errors.
- Last verified scripts: test-standard-role-migration, test-role-access-template, test-standard-role-policy (Electron native fixture), test-standard-role-cutover, test-owner-account-authorization, test-standard-role-session-identity, test-standard-role-assignment-migration (Electron native fixture), test-company-policy-session-invalidation.
- These are foundation/unit/fixture tests, not full application E2E.

## Completed / staged
| Item | Evidence | State |
|---|---|---|
| Five-role definitions and migration preflight | a4a4334, 933e8d5 | Verified foundation |
| Editable grants model | 5fc10fb, 1e8bd75 | Verified foundation |
| Draft policy persistence and resolver | 5c15b09 | Native fixture verified |
| Cutover comparison | 65133f8, 5623305, 3af7207 | Comparison only; activation blocked |
| Central test runner | 2374f09, cc4c64b | Windows verified |
| Owner account guard | c28ac08 | Unit verified; integration pending |
| Proposed session identity | 1923656 | Unit verified; not authoritative |
| Staged persistent assignment | 9e945a7 | Native fixture verified; not active |
| Company policy session invalidation | 0b01be3 | Selection unit verified; full IPC/UI integration pending |

## Remaining batches
| Batch | State | Next gate |
|---|---|---|
| 1 Backend security & migration | IN PROGRESS | Live standard authorization, reconcile users, scope/field/IPC tests, remove operational ADMIN bypass safely |
| 2 Permission matrix & module access | NOT STARTED | Editable UI + backend integration tests |
| 3 User management & dynamic sidebar | NOT STARTED | Five-role user flows and permission-driven navigation tests |
| 4 Five role dashboards | NOT STARTED | Actual scoped data and drilldown E2E |
| 5 Legacy cleanup & release | NOT STARTED | Full regression, upgrade, installer and installed app testing |

## Known blockers / cautions
- Legacy runtime remains authoritative; staged standard roles do not yet control access.
- Existing ADMIN bypasses in feature control, IPC and service/query paths require audit and replacement. Financial reports, stock valuation, purchase prices, banking, print/export and stock transfers require explicit scope and sensitive-field checks.
- Custom/ambiguous mappings need explicit reconciliation. New and edited accounts need assignment lifecycle integration; owner recovery must remain available.
- Full database upgrade, actual login/session invalidation, direct IPC and all business E2E tests not yet verified.
- No new code was committed during the latest backend source review. Do not mark Batch 1 complete.

## Update protocol
For each batch record date, scope, files/commits, exact commands, environment, pass/fail/blocked counts, actual exit codes if captured, fixture cleanup, unresolved issues and next gate. Record failures before fixes; do not invent results. Preserve prior evidence.

## Phase 4C follow-up batch
- Implemented staged role assignment synchronization for managed user creation/update and initial owner enrollment, with native in-memory fixture regression. New test and full typecheck not executed in this environment. Last verified baseline remains 0b01be3 (8/8).
- This is not live authorization activation. All ADMIN bypass removal, explicit reconciliation, full fresh/upgrade/E2E and scope enforcement remain pending. Release HOLD.

### Lifecycle regression correction
- Windows user run on f32d9e7: 8/9 PASS; lifecycle test exit 1 before execution, TypeScript parser TS1434/TS1109 (newline before `as`), typecheck failed. Corrected type assertion syntax; no authorization or database logic changed. Re-run full RBAC suite and typecheck; correction remains unverified on Windows. Batch 1 gate remains closed.

## Combined operational authorization preparation
- Windows b3928e2: 9/9 RBAC PASS and typecheck completed without reported errors; lifecycle correction verified.
- Added conservative standard-role operational candidate with persisted identity checks, explicit denies, module disable, location/bank restrictions and record-visibility constraints; integrated into read-only cutover inspection. New pure regression registered. No live authorization changes, schema changes or activation. Windows verification pending. Existing ADMIN bypass and actual query/IPC cutover remain open.

## 15 Dec — inheritance repair candidate
Confirmed reconcile previously converted absence of legacy grants and legacy role-level denies into user denies. Removed synthesis for future authorized cutover; actual user denies remain. Added active-policy dry run, conservative audit classification, owner-selected reconciliation, verified encrypted snapshot gate, transactional before/after audit and guarded rollback, session invalidation, review UI. Existing customer DB untouched. Updated live fixture expectation. Full regression, 43/34 fixture, exact route dependencies, packaged Windows E2E and installer pending; release HOLD. Branch baseline 1af4840, prior a0d4dcd user evidence typecheck and RBAC 13/13, business 23/24; later fixes unverified.

- Windows ad24afb: pull succeeded; typecheck failed TS2322 (readonly roleGrants array assigned to mutable review DTO). RBAC, business and build gates not reached. Copy role grants into DTO; no authorization behavior change. Retest pending.

- Windows c74976d: typecheck, 13/13 RBAC, 24/24 business, npm run build passed in supplied log. NSIS/repair-specific verification not evidenced.
- Premium dashboard restoration candidate: reuse existing rich report only after main-process authorizeFinancialReport succeeds; restricted standard roles get shared tinted cards, quick actions, scoped monthly order chart and recent orders. Existing financial and branch/record gates retained. Date range on restricted overview remains calendar year, full dashboard retains existing filters. Tests extended; Windows verification pending. Release HOLD, reconciliation acceptance still pending.

- Windows 235d050: user log shows typecheck, RBAC 13/13, business 24/24 and production build passed. Customer master blank page reported subsequently. Found redacted outstanding field rendered with unguarded toFixed; guarded restricted balances, financial controls and safe status fields, added direct IPC regression. No finance authorization widened. Windows UI/test verification pending.

- Accounts UI candidate: all six routes use shared premium primitives, scoped balance summaries, search/status/sort/page, distinct ledger and note details, ESC/back, permission-preserving export and existing note draft/post/reverse controls. No accounting/IPC/schema changes. Restricted note write policy remains unchanged. No full ledger export, aging, invoice joins, PDF or payment workflow added because current account DTO does not support them. Windows typecheck/regression/UI pending; customer fix 48e4a6c also pending verification.

- Ledger statement implementation candidate: scoped read-only customer/supplier query, date-range opening and all period transactions, integer-paise debit/credit/running and closing balances, A4 HTML rendered through existing sandboxed Electron PDF/print pipeline. Requires accounts.view, party finance, documents.print, and data.export for PDF download; refuses partial warehouse scope and over 10,000 rows. Existing document logo/signature/watermark settings reused; no bank details or persistent preview added (not supported/verified). Windows typecheck, native test and PDF/print smoke pending; no production data mutation.

- Premium login branding candidate: reusable local SVG SV mark in sign-in and sidebar, navy/white card, CSS grid/gradient backdrop, feature highlights, input icons, responsive layout, footer version and minimal trusted signed-out session diagnostics. No pre-auth business data or diagnostic paths exposed; existing login/setup/password change and shop switch untouched. Existing Windows ICO/installer icon unchanged pending coordinated asset update. Windows UI/typecheck/regression gates pending.

- User screenshot confirms premium login rendered, logo and connected DB/version indicators visible; no test log supplied. Branding follow-up: DMS badge, explicit demo environment indicator retained, updated multi-resolution Windows ICO (16–256 px) matching SVG, packaged resource and BrowserWindow icon, existing installer/executable icon references reused. Actual Windows icon cache/shortcut/installer and regression verification pending; no appId, demo profile, authentication or data changes.

- User-approved credit-limit policy: removed hard credit exposure rejection from shared sales-order calculation; existing amount bounds, permissions and accounting remain unchanged. Existing weight/discount regression fixture now sets a positive ₹1 limit below order amount and exercises preview/save/edit/invoice conversion. Windows verification pending.

- 16 Dec: combined export/GST foundation candidate. Added dedicated Settings routes, allowlisted company-wide XLSX/JSON export (stable IDs, selected modules, no credential columns, audit metadata only), conservative full-company/all-location/admin/source-grant gate, transactional read snapshot and temporary-file output. GST three-step guided draft CA workbook (monthly registers and explicit exception/review checklist, not statutory returns). Legacy workbook behavior retained; prior location-scope gap remains a separate release blocker. Parser test registered; native data/IPC, typecheck and Windows build pending. No release or DB migration.

- Windows e792122: user log typecheck, RBAC 14/14 and business 24/24 PASS; installed UI screenshots show both routes. Export denied: global permission list incorrectly required unregistered stockAdjustments.view. Fix candidate: shared selected-module read permission map, exact missing-right messages, source scope checks retained, single-branch/single-location complete scope permitted, premium shared KPI cards/sections/stepper/tiles/footer. Actual database grants unknown; no permissions automatically added. Expanded parser regression. Windows typecheck, tests and packaged export smoke pending. GST remains draft only.

- Installed a95d324 user report: Excel export reaches workbook generation but fails on sheet name exceeding 31 characters (StockTransferDiscrepancyDecision is 32). Fixed shared writer with sanitized unique case-insensitive aliases, reserved SHEET_INDEX mapping original names and record counts; JSON names unchanged. Added actual XLSX buffer write/read regression including long names, collisions and empty headers. Tests not executed here; Windows regression and installed file export pending. No scope or permissions changes.

- 17 Dec: partial fulfillment approved. Source audit found single unique invoiceId, composite line key orderId/position, order preview/save/confirmation stock hard block, repricing on conversion, single-invoice monthly/dispatch/PDF consumers. Batch PF-A read-only fulfillment facts with exact scope and conservative legacy review, existing Order Detail shared UI, pure regression registered. No schema or posting change, no new permission or IRP integration. Windows validation pending; partial posting disabled.

- Windows 8946568: supplied log confirms typecheck, RBAC 15/15, business 24/24 PASS including Excel serialization. PF-B candidate: additive invoice header links and line allocations, historical invalid-scope issue report, no guessed allocation backfill; existing invoiceId preserved and future full invoices mirrored by trigger. Database guards reject mismatched invoice identity/UOM, overbilling and allocation edits. Native fixture registered; full SQLCipher migration and regression pending. No partial posting or changed order capture yet.

- Windows b04d4d7: typecheck, RBAC 16/16 and business 24/24 PASS; 59 migrations applied/reopened in test database. Combined batch candidate: allow order capture/confirmation without stock reservation while explicit existing full conversion retains cumulative strict stock check; fix legacy fulfillment transaction UOM and additive allocation-trigger correction; shared stock/paise allocation helpers, regression fixtures and existing form notice. Partial posting, pricing snapshots, invoice selection UI and backorder workspace remain pending; no release. Windows verification pending.

- Windows 03719ed: typecheck, RBAC 16/16, 60 migrations and encrypted reopen PASS; business 23/24, stock-location-management FAILED. Source inspection found obsolete expectation that insufficient stock blocks preview. Updated test to require successful capture/confirmation, strict full posting denial, unchanged invoice count, order state and both warehouse balances. No production code or test security guard weakened. Actual failure stderr not supplied; rerun required before proceeding. Release HOLD.

- Windows 67541ba isolated rerun: backorder save failed at scoped read (Godown 1 selected for Godown 2 demand). Fixture now selects Godown 2, then restores Godown 1 and checks cross-location denial. Node syntax check passed. Windows suite pending, release held.

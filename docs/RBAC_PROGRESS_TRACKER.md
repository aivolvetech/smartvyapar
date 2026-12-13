# Smart Vyapar — RBAC Progress Tracker

Updated: 13 December 2026. Branch: feature/five-role-access-replacement. Verified code baseline: b3928e2. App version 0.2.0. Release HOLD.

## Verified evidence (user Windows terminal)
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

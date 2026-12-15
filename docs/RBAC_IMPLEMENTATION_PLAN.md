# Smart Vyapar — Five-Role RBAC Implementation Plan

Status: approved direction, implementation in progress. Baseline: 0b01be3, app 0.2.0, 13 December 2026. Release HOLD.

## Requirements
Replace the legacy role architecture with exactly five standard roles: COMPANY_OWNER (Company Owner), COMPANY_ADMIN (Company Admin), BRANCH_MANAGER_ADMIN (Branch Manager Admin), BRANCH_SALES_USER (Branch Sales User), BRANCH_ACCOUNTING_USER (Branch Accounting User). No custom roles in the final architecture. Only Owner/Admin may configure access. Owner recovery authority is protected; Admin must not modify Owner or Admin role templates or escalate to Owner. Administrative authority is separate from business operation grants.
Provide editable role templates with module access, Read, Create, Edit, Delete, View All, Modify All and supported additional actions (confirm, post, cancel, reverse, import, export, print, sensitive fields, etc.). Render only applicable supported operations; no disabled/N/A placeholder cells. Never invent permissions that lack backend enforcement. View All/Modify All stay within authorized branch/location and lifecycle rules; they do not authorize destructive edits of posted documents.
Keep existing OWN/TEAM/CUSTOMERS/COMPANY record visibility. No new Salesforce-style OWD, public groups, sharing rules or permission sets in this scope. Branch and location scope remain independent of record visibility. Preserve credentials, stable user IDs, assignments, company databases, historical actors and transaction history.

## Execution batches (in order)
### 1 — Backend security and migration (critical)
- Complete persisted standard role assignment and explicit reconciliation for ambiguous/custom roles; do not silently escalate access. Review administrative accounts, owner recovery, existing scope and grants before activation.
- Ensure fresh enrollment and new users get valid assignments. Transactional migration, audit, rollback, upgrade and fresh database tests.
- Replace legacy operational ADMIN bypasses, including IPC, service, query and projection checks. Separate protected management authority from business permissions. Unknown operations deny. Validate company module access, registered action, branch, location, record ownership and sensitive fields. Enforce import/print/export source permissions.
- Integrate policy/session invalidation and live standard authorization with renderer capability contract; never activate incomplete policy or trust renderer identity.
- Verify branch manager and sales/accounting scope, all five role logins, cross-company isolation, restricted field responses and direct IPC denial. Preserve finance and inventory invariants.

### 2 — Role permission matrix and module access panel
- Owner/Admin settings, five editable templates, role-specific capability groups and supported additional actions; separate company feature switches.
- Implement real supported CRUD, View All/Modify All and dependency rules with backend enforcement before exposing controls. Keep protected management rules and audit.
- Test save/reload, stale revision rejection, authorization, module disable, dependency validation, all five roles.

### 3 — User management and dynamic workspace
- Five-role creation/editing, branch/location/customer assignments, manager and existing visibility configuration. Remove custom role creation UI at verified cutover.
- Dynamic sidebar, page routes, quick actions, buttons and direct navigation driven by effective backend grants; preserve approved sidebar and design system.
- Test restricted logins, navigation, direct routes, actions, session changes, zoom/responsive layout and existing business flows.

### 4 — Five role-specific dashboards
- Owner: authorized company consolidated overview; Admin: authorized administration and business overview; Branch Manager: assigned branch KPIs and team operations; Branch Sales: permitted orders/sales/dispatch/customer metrics; Branch Accounting: authorized receivables/payables/banking/financial metrics.
- Only actual database data, no fabricated trends; backend-scoped aggregations, safe drilldowns, permissions on every KPI and quick action.
- Test role/branch/location/record isolation, sensitive fields, empty states and responsive layout.

### 5 — Legacy cleanup, E2E and release
- Remove obsolete roles, custom role dependencies and redundant authorization only after verified cutover; preserve migration history and regression scripts.
- Full upgrade and fresh DB tests, purchase/sales/POS/returns/inventory/transfers/banking/report/import/export/print regression, all five roles and negative security tests.
- Windows installer build and installed app smoke/E2E; verify data preservation, restart, logout, workspace switch, upgrade and rollback strategy. Clean temporary artifacts, retain evidence.
- No main merge, version bump, installer release or completion declaration until required tests pass and release approval is obtained.

## Mandatory batch workflow
Read memory.md and progress tracker, review actual branch/source, define acceptance criteria and impact, implement coherent batch with reusable tests, execute tests and typecheck, fix failures, clean temporary data, record actual commands/results/exit codes and commits. Do not move to next batch while its required gate fails. Distinguish unit/fixture/integration/packaged tests and unexecuted tests. Never claim full replacement on foundation tests. Use npm run test:rbac and npm run typecheck; add native DB tests using Electron runtime. Run relevant existing business regression scripts and E2E too. Do not rebuild native dependencies merely to run tests.

## Approved password reset policy (15 December 2026)
Company Owner and Company Admin can reset any user password in the active company, including management accounts, before and after activation. This explicitly permits credential takeover of Owner by Admin; treat Admin as equally trusted for credential administration. Other owner account changes remain protected. Preserve mandatory password change, audit and company-scoped session invalidation.

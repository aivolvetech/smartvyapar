# Custom role workspace review

13 December 2026 | fix/permission-driven-workspace | base eec9f19

## Pre-development assessment

The requested change affects every custom role, routing, branch and location context, transaction controls, reports, import and export. Risk is high because a shared shell can expose operations beyond the old template surface. The acceptance checks cover mixed modules, empty and read-only roles, admin and legacy entry, invalid routes, live revocation, data isolation, password change and persistence. Existing pricing, inventory, tax, settlement and ledger calculations, backup, encryption, preload boundaries and POS suspension remain in place.

DmsUser, DmsCustomRole, the existing policy store and branch assignments already contain the necessary information. No schema, migration, data conversion, seeding of customer data, or version change is required. The tests use isolated databases. Rollback requires reverting the application change and rebuilding. Review any newly assigned transfer permissions before rolling back.

## Root cause and decision

DesktopRoot used ROLE_TEMPLATES.surface even when the server had returned a wider, explicitly configured custom role. The shared shell also depended on diagnostics and company-profile access. A mandatory branch lookup grant could itself create a Settings entry.

Custom users now enter App with a concrete grant list, including an empty list when unavailable. Standard compact workspaces and administrator bootstrap retain their existing paths. Branch context supplies company identity without granting profile access. The login query joins the custom role name. The current session poll refreshes the grant list and the component key clears state on identity or permission changes. Existing role edits invalidate sessions. The renderer uses workspaceRoutes for menu entries, nested route eligibility and deterministic landing, with Dashboard first. No accessible entry yields No Access Assigned with sign out.

## Authorization review

- featureAccessAllowed checks company feature state, assigned location and bank limits, role and template denials, active user, user denials, custom role membership and its explicit action list. Custom actions with a registered view also require it. The IPC channel map rejects unknown actions. Existing sender, password and record scope checks remain in force.
- OWN/TEAM order visibility cannot safely support customer finance. Banking and customer balance access require company or explicit customer scope. Branch-wide invoices, returns and reports are unavailable under narrower scopes. No user assignment is widened. Purchase reads require purchase price and supplier balance access. Inventory reads require valuation access.
- Transfer rights were previously administrator-only. They are now individually delegatable. No template receives an automatic grant. Users need inventory view and valuation, transfer view and the requested action. Both endpoints must occur in the repository's authorized location set. Non-admin writes require an individual active branch and location. Assigned-location-only users remain restricted and consolidated cross-branch access remains administrator-only.
- A dashboard-only user receives a branch heading and authorized shortcuts. The aggregate needs every source permission in overviewPermissions and financial report scope. This is conservative because the current repository returns a single combined response. Partial KPI projection is outside this implementation.
- Import jobs now check the stored job type on use. Non-admin master import uses a shared allowlist for supported types. Customer bulk import and workbook restore retain administrator restrictions. Quick order CSV checks import plus create/edit. A renderer cannot obtain a backend grant by changing routes.
- The UI uses the existing design system. Narrow headers wrap to keep location and status controls separate.

## Verification plan and evidence

The automated suites cover DMS foundation, multi-branch DMS, stock transfer, stock locations, branch inventory, purchase ownership and scope, sales ownership, permission matrix and custom workspace. The foundation test also checks active role invalidation and role name. The custom workspace test covers route selection, disabled features, empty roles, restricted nested actions, legacy grants and unknown operations. The packaged harness uses --custom-workspace and an isolated demo database. It exercises real login, mandatory password changes, role labels, denied IPC calls and screenshots at 1366x768, 1920x1080, 800x600 and emulated 125% scale.

## Results

The production build including both TypeScript checks passed. All eight requested regression scripts and test-custom-workspace, test-permission-matrix and test-quick-sales-csv exited with code 0. The foundation suite also verified standard Salesperson ownership, delegated transfer create without post, missing view denial, branch denial and session invalidation. No lint script is configured. Node syntax and Git whitespace checks passed. Vite reported the existing CJS API warning and a large bundle.

The Windows unpacked EXE passed the isolated custom workspace smoke and restart run. A second launch verified Billing, the permanent password and denial of user management. The first run exposed a restricted Banking scope and an export button. The final Finance fixture explicitly uses COMPANY visibility and cash balance permission. OWN and TEAM users retain the restrictions. No real company assignment was edited.

| Scenario | Evidence |
| --- | --- |
| Admin | [Business overview](evidence/custom-workspace/01-admin-dashboard-1366x768.png) |
| Billing on Salesperson | [Orders](evidence/custom-workspace/role-0-1366x768.png), [read-only products](evidence/custom-workspace/billing-products-1366x768.png) |
| Warehouse | [Stock transfer](evidence/custom-workspace/role-1-1366x768.png) |
| Finance | [Banking](evidence/custom-workspace/role-2-1366x768.png), [customer outstanding](evidence/custom-workspace/finance-outstanding-1366x768.png) |
| Dashboard only | [Limited dashboard](evidence/custom-workspace/role-3-1366x768.png) |
| Empty role | [No access and logout](evidence/custom-workspace/role-4-1366x768.png) |
| Mixed sales, purchases and masters | [Purchasing](evidence/custom-workspace/role-5-1366x768.png) |

## Release decision

Hold for release verification. Windows unpacked EXE testing did not include installing the NSIS installer. The demo warehouse had one eligible location. Transfer posting was exercised in the service regression suite, without a packaged custom-role posting between two eligible locations. The smoke covers selected IPC denials and routes. It does not certify every indirect action or all export, print and import combinations. A restricted dashboard has no partial financial KPIs. The production customer account was not accessed.

## Files changed

- `electron/ipc/dms-session.ipc.ts`
- `electron/ipc/import.ipc.ts`
- `electron/ipc/inventory.ipc.ts`
- `electron/ipc/security.ts`
- `electron/services/dms-session.service.ts`
- `electron/services/feature-control.service.ts`
- `scripts/run-packaged-dms-smoke.js`
- `scripts/test-custom-workspace.ts`
- `scripts/test-dms-p0-foundation.ts`
- `shared/models/dms-session.ts`
- `shared/models/feature-control.ts`
- `src/App.tsx`
- `src/DesktopRoot.tsx`
- `src/components/customers/CustomerList.tsx`
- `src/components/customers/CustomerView.tsx`
- `src/components/import/BulkImportModule.tsx`
- `src/components/import/TransactionCsvWizard.tsx`
- `src/components/inventory/StockTransferModule.tsx`
- `src/components/products/ProductList.tsx`
- `src/components/products/ProductModule.tsx`
- `src/components/products/ProductView.tsx`
- `src/components/products/masters/MasterList.tsx`
- `src/components/purchases/PurchaseList.tsx`
- `src/components/reports/DmsDashboard.tsx`
- `src/components/reports/ReportLayout.tsx`
- `src/components/sales/SalesHistoryModule.tsx`
- `src/components/sales/SalesOrderModule.tsx`
- `src/components/sales/SalesReturnView.tsx`
- `src/components/suppliers/SupplierList.tsx`
- `src/components/suppliers/SupplierView.tsx`
- `src/navigation/dmsNavigation.ts`
- `src/navigation/workspaceAccess.ts`
- `src/styles/design-system.css`

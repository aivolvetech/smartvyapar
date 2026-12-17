# SMART VYAPAR — MANDATORY ENGINEERING MEMORY

> **Purpose:**  
> This file is the permanent engineering governance source for Smart Vyapar.
>
> **MANDATORY RULE:**  
> Before implementing, modifying, fixing, refactoring, testing, migrating, packaging, or releasing ANY code, this file MUST be read completely.
>
> No development execution may begin before the rules and execution gates below are evaluated.

---

# 0. ABSOLUTE PRIORITY

The following priorities apply in this exact order:

1. Customer business data safety
2. Existing working functionality
3. Financial and inventory correctness
4. Security
5. Backward compatibility
6. Auditability
7. Stability
8. Performance
9. User experience
10. New features

**A new feature must never compromise a higher-priority item.**

---

# 1. MANDATORY EXECUTION ORDER

Every development request MUST follow this sequence:

```text
1. READ memory.md
2. Understand requested change
3. Identify affected modules
4. Run Pre-Development Gate
5. Perform Impact Analysis
6. Evaluate Database Change Gate
7. Define business rules
8. Define technical design
9. Define acceptance criteria
10. Define test scenarios
11. Check security impact
12. Implement smallest safe change
13. Run typecheck/build
14. Run targeted tests
15. Run full regression
16. Perform live UI verification where applicable
17. Build/package application
18. Test packaged application
19. Restart and persistence verification
20. Migration/upgrade verification where applicable
21. Run Release Gate
22. Document final result
23. Declare RELEASE READY only if every required gate passes
```

The sequence must not be skipped simply because a change appears small.

---

# 2. PRE-DEVELOPMENT GATE

Before writing code, answer:

## Requirement

- What exactly is being requested?
- What is the business objective?
- What is explicitly in scope?
- What is explicitly out of scope?
- What existing behaviour must remain unchanged?

## Existing System

Identify:

- existing module
- existing service
- existing repository
- existing IPC
- existing DB tables
- existing calculation engine
- existing shared types
- existing tests

Do not create duplicate functionality if an existing component can safely be extended.

## Impact Analysis

Identify impact on:

- Product Master
- Inventory
- POS
- Purchases
- Customers
- Suppliers
- Payments
- Outstanding settlement
- Schemes
- Pricing
- Tax
- Reports
- Backup/Restore
- Import/Export
- Database migrations
- Security
- Packaging
- Existing regression tests

If impact is unclear, investigate before implementation.

---

# 3. ARCHITECTURE RULE

Smart Vyapar architecture must remain:

```text
React UI
   ↓
Preload API
   ↓
IPC
   ↓
Service Layer
   ↓
Repository Layer
   ↓
SQLite / SQLCipher
```

Forbidden shortcuts:

```text
UI → Database
UI → raw SQL
React → SQLite
IPC → complex business logic
Repository → UI decisions
Duplicated business logic across screens
```

Business logic belongs primarily in service/domain/calculation layers.

---

# 4. SINGLE SOURCE OF TRUTH RULE

Each business concept must have one authoritative source.

Examples:

```text
Stock
→ InventoryTransaction ledger

Product
→ Product Master

Price
→ ProductPrice + PriceBook mapping

Scheme
→ Scheme Engine

Customer outstanding
→ Customer transaction/payment settlement source

Supplier outstanding
→ Supplier settlement source

Tax calculation
→ Central Tax Engine
```

Do not create parallel balance or calculation systems unless explicitly architecturally justified.

---

# 5. DATABASE CHANGE GATE

Any schema change requires explicit evaluation.

Before DB modification check:

- Is schema modification actually required?
- Can existing structure support the requirement?
- Is migration required?
- Does old customer data remain valid?
- Are new fields nullable or safely defaulted?
- Are indexes required?
- Are UNIQUE constraints required?
- Are foreign keys required?
- Can migration be rerun safely?
- What happens if migration fails?
- Can backup restore after migration?
- Can an older application database upgrade correctly?

Never manually alter a production customer database.

---

# 6. DATABASE MIGRATION RULE

For destructive or structural migrations:

```text
Backup
   ↓
Begin migration
   ↓
Transform data
   ↓
Validate result
   ↓
Commit
```

Failure:

```text
ROLLBACK / RESTORE
```

Data loss is unacceptable.

---

# 7. TRANSACTION ATOMICITY RULE

Critical business transactions must be atomic.

Example:

```text
Purchase Header
Purchase Lines
Tax
Inventory Ledger
Supplier Outstanding
```

must behave as:

```text
ALL SUCCESS
or
ALL ROLLBACK
```

Never leave partial financial or inventory transactions.

---

# 8. IMMUTABLE BUSINESS HISTORY

Posted financial/inventory transactions should not be silently edited or deleted.

Preferred pattern:

```text
Original transaction
        ↓
Reversal
        ↓
Corrected transaction
```

Examples include:

- Sale
- Purchase
- Payment
- Receipt
- Inventory adjustment
- Opening stock
- Settlement

Historical truth must remain auditable.

---

# 9. MASTER VS TRANSACTION DATA

Master data changes must not rewrite historical transactions.

Example:

```text
Product GST today = 18%
GST later changed = 12%
```

Old invoice must remain 18%.

Transactions should preserve required snapshots such as:

- product name
- product code
- HSN
- unit
- tax rate
- unit price
- discount
- scheme
- customer/supplier information where required

---

# 10. DUPLICATE PROTECTION RULE

Critical operations must be duplicate-safe.

Protect:

- Sales
- Purchases
- Payments
- Receipts
- Imports
- Stock adjustments
- Opening balance
- Scheme application
- Settlement operations

Repeated click/request must not create unintended duplicate business effects.

Use appropriate:

- unique references
- idempotency
- constraints
- service checks
- transaction guards

---

# 11. MONEY & CALCULATION RULE

Financial calculations must never be independently reimplemented across modules.

Centralize:

- quantity precision
- price precision
- taxable amount
- discount calculation
- scheme discount
- CGST
- SGST
- IGST
- round-off
- final invoice amount

Preferred engines:

```text
Pricing Engine
Scheme Engine
Tax Engine
Invoice Calculation Engine
Inventory Engine
Settlement Engine
```

Reports, invoices and UI must rely on the same business truth.

---

# 12. BUSINESS LOGIC RULE

Business logic must not be hardcoded into UI components.

Bad:

```text
if quantity >= 10
    discount = 5%
```

inside POS UI.

Correct:

```text
SchemeEngine.calculate(...)
```

UI responsibilities:

- input
- display
- interaction
- validation feedback

Domain/service responsibilities:

- rules
- calculations
- transaction decisions

---

# 13. VALIDATION RULE

Important validation should exist at multiple layers.

## UI Layer

Immediate user feedback.

## Service Layer

Business rule enforcement.

## Database Layer

Final integrity protection.

Example:

Duplicate barcode:

```text
UI check
+
Service validation
+
DB UNIQUE constraint
```

---

# 14. INVALID STATE PREVENTION

System must prevent impossible business states.

Examples:

- invalid negative quantity
- invalid payment
- over-settlement unless explicitly allowed
- duplicate transaction number
- invalid GST percentage
- adjustment without reason
- invalid product reference
- expired scheme application
- illegal stock movement
- invalid price

Do not allow invalid records and attempt to repair them later.

---

# 15. CODING STANDARDS

## TypeScript

Avoid:

```text
any
```

Prefer:

- strongly typed models
- shared enums
- typed DTOs
- typed IPC requests
- typed IPC responses
- explicit DB row mappers

Existing `IPCResponse<T>` conventions must be followed.

## SQL

Avoid:

```sql
SELECT *
```

Use explicit columns.

Queries must be:

- parameterized
- predictable
- indexed where appropriate
- bounded/paginated for large results

## Reuse

Before creating a new utility/service/helper, search for an existing equivalent.

Avoid code duplication.

---

# 16. NAMING RULE

Names must describe business intent.

Prefer:

```text
calculateSupplierOutstanding()
createInventoryReversal()
resolveProductPrice()
applyEligibleScheme()
```

Avoid vague names:

```text
handleData()
processThing()
doAction()
updateStuff()
```

---

# 17. SECURITY GATE

Before completing implementation check:

- SQLCipher remains enabled
- Encryption key is never exposed
- DPAPI protection remains intact
- Recovery secrets remain protected
- IPC sender validation remains active
- preload exposes only required APIs
- no Node access leaks into renderer
- no sensitive values logged
- raw SQL is parameterized
- no secret stored in source
- no unsafe file access introduced

Security controls must never be disabled simply to make development easier.

---

# 18. OFFLINE-FIRST RULE

Core Smart Vyapar functionality must work without internet.

Core functions must not depend on:

- cloud API
- remote authentication
- web server
- remote licensing server
- Node installation on customer machine

Future online features must degrade safely if internet is unavailable.

Billing must remain operational offline.

---

# 19. ERROR HANDLING STANDARD

Do not expose raw technical errors to users.

Bad:

```text
SQLITE_CONSTRAINT_FOREIGNKEY
```

Good:

```text
This product cannot be deleted because transactions already exist for it.
```

Internally log enough information for diagnosis without exposing sensitive information.

---

# 20. LOGGING RULE

Allowed logging:

- app startup
- migration
- database health
- backup
- restore
- import/export
- critical operation failure
- unexpected exception

Never log:

- passwords
- DB encryption keys
- recovery keys
- authentication secrets
- unnecessary personally identifiable business data

---

# 21. PERFORMANCE RULE

Database should perform database work.

Use:

- SQL WHERE clauses
- indexes
- pagination
- aggregation
- bounded queries
- lazy loading

Avoid loading thousands of records into React merely to:

- filter
- sort
- aggregate
- search

Performance should be considered during design, not only after problems appear.

---

# 22. INDEXING RULE

Add indexes based on real query patterns.

Typical candidates:

- Product Code
- Barcode
- Invoice Number
- Transaction Date
- Product ID
- Customer ID
- Supplier ID
- Reference Number

Avoid unnecessary indexes because they also increase write cost.

---

# 23. UI CONSISTENCY RULE

New screens should follow existing Smart Vyapar patterns for:

- Page headers
- Buttons
- Forms
- Dialogs
- Tables
- Filters
- Search
- Pagination
- Empty states
- Loading states
- Error messages
- Confirmation dialogs
- Success feedback

Do not invent a different UX system for each module.

---

# 24. DANGEROUS ACTION RULE

Operations with significant business impact require explicit confirmation.

Examples:

- Reverse invoice
- Cancel transaction
- Delete unused master
- Restore backup
- Bulk import
- Stock adjustment
- Payment reversal
- Data reset

The confirmation should explain the business impact.

---

# 25. MASTER DELETION RULE

If a master record is already referenced by transactions, prefer:

```text
Active
Inactive
```

instead of hard delete.

Applicable to:

- Products
- Customers
- Suppliers
- Price Books
- Tax Rates
- Schemes
- Categories
- Brands

Historical references must remain valid.

---

# 26. CONFIGURATION OVER HARDCODING

Business configuration should not unnecessarily be compiled into code.

Examples:

- negative stock policy
- invoice prefix
- rounding policy
- low-stock threshold
- default pricebook
- backup location
- default tax behaviour
- scheme priority

Use configuration where the behaviour is legitimately business-configurable.

---

# 27. FUTURE COMPATIBILITY RULE

Before finalizing architecture, ask:

```text
Would this design prevent reasonable future expansion?
```

Possible future directions:

- multi-store
- multi-user
- CA/accounting modules
- richer GST reports
- offline AI
- mobile companion
- optional synchronization
- advanced analytics

Do not implement these future features now unless required.

Rule:

> Design for extension. Implement the current requirement only.

---

# 28. NO PREMATURE COMPLEXITY

Do not introduce architecture simply because it may someday be useful.

Avoid unnecessary:

- services
- abstraction layers
- tables
- configuration
- APIs
- metadata systems
- microservices

Complexity requires current business justification.

---

# 29. ACCEPTANCE CRITERIA GATE

Before implementation define measurable acceptance criteria.

Example:

```text
Supplier Payment Settlement

✓ Full payment supported
✓ Partial payment supported
✓ Cannot exceed outstanding
✓ Allocation stored correctly
✓ Outstanding recalculated correctly
✓ Restart preserves settlement
✓ Reports reflect settlement
✓ Existing purchase flow remains unchanged
```

A feature cannot be declared complete without acceptance criteria.

---

# 30. TEST DESIGN BEFORE IMPLEMENTATION

Define expected tests before coding.

Consider:

- happy path
- boundary values
- invalid inputs
- duplicate operation
- zero values
- large values
- partial transaction
- DB failure
- restart
- migration
- rollback
- historical data
- corrupted input
- bulk input

Do not test only the expected happy path.

---

# 31. TEST GATE

Depending on feature scope, execute:

```text
Typecheck
Unit tests
Business logic tests
Repository tests
Database tests
IPC tests
Integration tests
UI tests
Regression tests
Packaged application tests
Restart persistence tests
Upgrade/migration tests
```

Required test scope must match implementation risk.

---

# 32. REGRESSION RULE

Existing regression must remain green.

Example:

Before change:

```text
67 / 67 PASS
```

After adding new tests:

```text
72 / 72 PASS
```

Not acceptable:

```text
70 / 72 PASS
```

A new feature does not justify breaking an old one.

---

# 33. BUG FIX RULE

Every reproducible bug should result in:

```text
Reproduction
↓
Regression test
↓
Fix
↓
Test passes
↓
Full regression
```

This prevents the same defect from returning later.

---

# 34. OLD DATABASE UPGRADE TEST

Fresh database success is not sufficient.

For migrations or schema-affecting changes test:

```text
Old released Smart Vyapar DB
        ↓
Install new version
        ↓
Automatic migration
        ↓
Existing records remain valid
        ↓
New feature works
        ↓
Restart
        ↓
Data remains valid
```

This represents the real customer upgrade scenario.

---

# 35. BACKUP / RESTORE GATE

After significant DB changes verify:

- current-version backup
- restore
- encrypted DB reopening
- restart
- reports
- transaction history
- new schema compatibility

Backup functionality must evolve safely with schema changes.

---

# 36. PACKAGED APP RULE

Development mode is not the final product.

Passing:

```text
npm run dev
```

does not mean release ready.

Final verification must include packaged application:

```text
Build
↓
Package
↓
Install
↓
Launch EXE
↓
Run critical feature
↓
Close
↓
Restart
↓
Verify persistence
```

---

# 37. RELEASE GATE

A release candidate must pass:

- Requirement complete
- Acceptance criteria complete
- No known blocking bug
- Typecheck PASS
- Build PASS
- Automated test PASS
- Full regression PASS
- Required UI verification PASS
- Packaged EXE PASS
- Restart persistence PASS
- Migration test PASS where applicable
- Backup/restore PASS where applicable
- Security review PASS
- Documentation updated

Only then may the build be marked:

```text
RELEASE READY
```

---

# 38. DEFINITION OF DONE

A feature is DONE only when:

```text
Requirement          ✅
Impact analysis      ✅
Technical design     ✅
Database review      ✅
Implementation       ✅
Security review      ✅
Acceptance criteria  ✅
Tests                ✅
Full regression      ✅
Build                ✅
Package              ✅
Live UI verification ✅
Persistence test     ✅
Migration test       ✅ where applicable
Documentation        ✅
Known blockers       NONE
```

Code completion alone is not feature completion.

---

# 39. VERSIONING RULE

Every official release should record:

- Version
- Phase
- Features included
- Database migrations
- Regression count
- Build status
- Package status
- Installer filename
- Installer size
- SHA-256 checksum
- Release date
- Known issues

Example:

```text
Version: 0.1.12
Status: RELEASE READY
Regression: PASS
Installer: Smart Vyapar Setup 0.1.12.exe
SHA-256: ...
```

---

# 40. VERIFIED CODE PROTECTION RULE

Previously tested and release-verified logic is protected.

Do not modify stable logic casually during unrelated implementation.

If modification is genuinely required:

```text
Impact Analysis
↓
Reason documented
↓
Tests added/updated
↓
Full regression
↓
Packaged verification
```

Never refactor verified financial logic merely for cosmetic code cleanup during unrelated feature work.

---

# 41. SCOPE DISCIPLINE RULE

Avoid mixing unrelated work into one phase.

Bad:

```text
Add Vendor Return
+
Rewrite Product Master
+
Refactor Inventory Engine
+
Redesign DB
```

Prefer controlled isolated changes.

Smaller scope provides:

- easier debugging
- safer rollback
- clearer regression
- easier review
- easier release verification

---

# 42. FAILURE BEHAVIOUR MUST BE DESIGNED

Every major feature should define:

```text
Success behaviour
Validation behaviour
Failure behaviour
Rollback behaviour
Recovery behaviour
```

Example import should account for:

- valid file
- invalid file
- duplicate data
- partially invalid rows
- huge file
- DB failure
- retry

---

# 43. AUDITABILITY RULE

For important transactions the system should be capable of determining:

```text
What happened?
When did it happen?
What transaction caused it?
What was the original value?
What changed?
Why did it change?
```

For future multi-user scenarios also preserve the ability to support:

```text
Who performed it?
```

---

# 44. REPORTING RULE

Reports must consume official business truth.

Examples:

```text
Inventory Report
→ Inventory Ledger

Outstanding Report
→ Settlement source

Sales Report
→ Official invoice transaction totals

Scheme Report
→ Applied scheme transaction data
```

Do not rebuild financial calculations independently inside reports.

Desired result:

```text
Invoice
=
Dashboard
=
Report
=
Ledger
```

---

# 45. AI GOVERNANCE RULE

Future AI features may:

- analyze
- summarize
- explain
- detect anomalies
- generate insights
- generate reports
- recommend actions

AI must not directly and silently:

- change inventory
- alter invoices
- delete transactions
- alter settlement balances
- modify financial history

Any business-changing AI action must pass normal business validation and explicit controlled execution.

---

# 46. STOP CONDITIONS

Implementation MUST STOP if any of the following is discovered:

- potential customer data loss
- unexplained financial mismatch
- stock inconsistency
- migration corruption
- regression failure
- security regression
- backup incompatibility
- unknown destructive impact
- packaged application failure

Do not work around these failures merely to complete a feature.

Investigate and resolve root cause.

---

# 47. MANDATORY PRE-CODE RESPONSE

Before modifying code, the implementation agent should internally establish:

```text
Feature:
Scope:
Affected Modules:
Database Impact:
Financial Impact:
Inventory Impact:
Security Impact:
Migration Required:
Existing Logic Reused:
Acceptance Criteria:
Test Plan:
Risk Level:
```

For significant changes, this should also be summarized in the development record.

---

# 48. MANDATORY POST-IMPLEMENTATION RESULT

Every completed development task should report:

```text
Implemented:
Files/Modules Changed:
Database Changes:
Migration:
Security Impact:
Tests Added:
Targeted Tests:
Regression:
Build:
Package:
UI Verification:
Restart Persistence:
Upgrade Verification:
Known Issues:
Release Status:
```

Never simply report:

```text
Done.
```

---

# 49. TEN NON-NEGOTIABLE COMMANDMENTS

1. No coding before understanding and impact analysis.
2. Never bypass established architecture.
3. Maintain one source of truth for business data.
4. Preserve immutable and auditable financial/inventory history.
5. Critical transactions must be atomic and duplicate-safe.
6. Customer data safety takes priority over feature delivery.
7. Centralize calculations and business rules.
8. Existing regression must remain green.
9. Packaged application verification is mandatory.
10. Design for future extension but implement only current requirements.

---

# 50. RULE #0

> **CUSTOMER BUSINESS DATA AND EXISTING WORKING FUNCTIONALITY ARE MORE IMPORTANT THAN ANY NEW FEATURE.**

Whenever two engineering decisions conflict, prefer the decision that protects:

```text
Data integrity
Financial correctness
Inventory correctness
Backward compatibility
Security
Audit history
```

---

# FINAL EXECUTION DIRECTIVE

Whenever any prompt asks to:

- develop
- implement
- modify
- fix
- refactor
- migrate
- add a feature
- change database
- change calculation
- change UI behaviour
- package
- release
- optimize
- integrate

the execution agent MUST:

```text
READ THIS FILE FIRST
        ↓
FOLLOW THE MANDATORY EXECUTION ORDER
        ↓
PASS EACH APPLICABLE GATE
        ↓
IMPLEMENT
        ↓
VERIFY
        ↓
REPORT
```

If a requested change conflicts with this document, the conflict must be identified before implementation.

**No feature is considered complete merely because code has been written.**


---

# 51. MANDATORY GLOBAL UI DESIGN GOVERNANCE

All existing and future Smart Vyapar UI development MUST obey these permanent standards:

1. **Protected Sidebar:**
   - The approved sidebar (`--sv-sidebar-bg: #14243B`, theme, icon styling, navigation hierarchy, spacing, and collapse behavior) is locked. Do not redesign or replace it, and do not add duplicate page-level navigation tabs.
2. **Single Centralized Design System & Shared Layout Primitives:**
   - All styling must extend `src/styles/design-system.css` and shared components in `src/components/ui/`:
     - Shell & Headers: `AppShell`, `TopHeader`, `PageHeader`, `PageLayout`, `PageSection`
     - Summaries & Tables: `SummaryGrid`, `SummaryCard`, `FilterToolbar`, `FilterBar`, `DataTable`, `Pagination`, `StatusBadge`
     - Forms & Records: `FormGrid`, `FormSection`, `FormField`, `FormActionFooter`, `RecordHeader`, `RecordDetailsCard`, `TransactionLayout`, `FinancialSummary`, `Input`, `Select`, `Textarea`, `Button`
     - Overlays & States: `Modal`, `Drawer`, `ConfirmationDialog`, `EmptyState`, `LoadingState`, `ErrorState`
   - All pages must follow one of the four approved page templates: **List Page**, **Create/Edit Page**, **Transaction Page** (left form/lines + sticky right `FinancialSummary`), or **Record Detail Page** (`RecordHeader` + `RecordDetailsCard` + line table + `FinancialSummary`).
   - Before creating any new UI component, check `src/components/ui/` for an existing reusable equivalent. Do not introduce a second competing styling framework or page-specific CSS overrides unless functionally necessary.
   - Format monetary amounts consistently in INR (`formatINR`) and dates in human-readable format (`formatDateDisplay`), right-align numeric/monetary table columns (`.sv-num`), and verify usability at `1366×768`, `1920×1080`, and smaller desktop window sizes.
3. **Standardized Surfaces, Colors & Offline Typography:**
   - Page background: `#F4F6FA` (`--sv-bg`); card/form surfaces: `#FFFFFF` (`--sv-surface`); borders: `#E2E8F0` (`--sv-border`); primary brand color: `#2563EB` (`--sv-primary`).
   - Offline-safe font stack: `Inter, "Segoe UI", Arial, sans-serif` (zero external font CDN requests).
   - Scale: Page heading `24px` semibold, Section heading `18px` semibold, Card heading `16px`, Body `14px`, Form labels/table content `13–14px`, Supporting text `12px`, KPI values `24–28px` semibold.
4. **Layout, Forms, Tables & Responsiveness:**
   - Consistent page padding (`20–24px`), adaptive CSS Grid/Flexbox layouts, no clipped headings beneath `TopHeader`, scroll reset on route/branch changes, and contained horizontal scrolling inside `.sv-table-wrap` without horizontal page overflow.
   - All master and transaction list pages follow: Page heading & description -> Primary action -> Summary cards (where meaningful) -> Search & filters -> Data table -> Pagination & record count.
   - Use Lucide icons, confirm dangerous actions, and guard against duplicate submissions.


---

# 51. MANDATORY GLOBAL UI DESIGN GOVERNANCE

All existing and future Smart Vyapar UI development MUST obey these permanent standards:

1. **Protected Sidebar:**
   - The approved sidebar (`--sv-sidebar-bg: #14243B`, theme, icon styling, navigation hierarchy, spacing, and collapse behavior) is locked. Do not redesign or replace it, and do not add duplicate page-level navigation tabs.
2. **Single Centralized Design System & Shared Layout Primitives:**
   - All styling must extend `src/styles/design-system.css` and shared components in `src/components/ui/`:
     - Shell & Headers: `AppShell`, `TopHeader`, `PageHeader`, `PageLayout`, `PageSection`
     - Summaries & Tables: `SummaryGrid`, `SummaryCard`, `FilterToolbar`, `FilterBar`, `DataTable`, `Pagination`, `StatusBadge`
     - Forms & Records: `FormGrid`, `FormSection`, `FormField`, `FormActionFooter`, `RecordHeader`, `RecordDetailsCard`, `TransactionLayout`, `FinancialSummary`, `Input`, `Select`, `Textarea`, `Button`
     - Overlays & States: `Modal`, `Drawer`, `ConfirmationDialog`, `EmptyState`, `LoadingState`, `ErrorState`
   - All pages must follow one of the four approved page templates: **List Page**, **Create/Edit Page**, **Transaction Page** (left form/lines + sticky right `FinancialSummary`), or **Record Detail Page** (`RecordHeader` + `RecordDetailsCard` + line table + `FinancialSummary`).
   - Before creating any new UI component, check `src/components/ui/` for an existing reusable equivalent. Do not introduce a second competing styling framework or page-specific CSS overrides unless functionally necessary.
   - Format monetary amounts consistently in INR (`formatINR`) and dates in human-readable format (`formatDateDisplay`), right-align numeric/monetary table columns (`.sv-num`), and verify usability at `1366×768`, `1920×1080`, and smaller desktop window sizes.
3. **Standardized Surfaces, Colors & Offline Typography:**
   - Page background: `#F4F6FA` (`--sv-bg`); card/form surfaces: `#FFFFFF` (`--sv-surface`); borders: `#E2E8F0` (`--sv-border`); primary brand color: `#2563EB` (`--sv-primary`).
   - Offline-safe font stack: `Inter, "Segoe UI", Arial, sans-serif` (zero external font CDN requests).
   - Scale: Page heading `24px` semibold, Section heading `18px` semibold, Card heading `16px`, Body `14px`, Form labels/table content `13–14px`, Supporting text `12px`, KPI values `24–28px` semibold.
4. **Layout, Forms, Tables & Responsiveness:**
   - Consistent page padding (`20–24px`), adaptive CSS Grid/Flexbox layouts, no clipped headings beneath `TopHeader`, scroll reset on route/branch changes, and contained horizontal scrolling inside `.sv-table-wrap` without horizontal page overflow.
   - All master and transaction list pages follow: Page heading & description -> Primary action -> Summary cards (where meaningful) -> Search & filters -> Data table -> Pagination & record count.
   - Use Lucide icons, confirm dangerous actions, and guard against duplicate submissions.
5. **Portal Modals & Form Controls:**
   - Because `Modal` and `Drawer` render via `createPortal(..., document.body)`, all global form control styles in `src/styles/design-system.css` MUST target `.sv-shell`, `.sv-modal`, and `.sv-drawer` equally.
6. **Centralized Date & UTC-to-Local Timezone Formatting (`src/utils/formatters.ts`):**
   - Store timestamps in UTC; display timestamps in the user's OS local timezone (with optional `timeZone` parameter for future company timezone configuration).
   - Never shift date-only business fields (`YYYY-MM-DD`) across timezones. Parse SQLite UTC strings (`YYYY-MM-DD HH:MM:SS`) as UTC without double conversion.
   - Standard formats: Date = `DD MMM YYYY`, Date & Time = `DD MMM YYYY, hh:mm:ss A`.
7. **Complete Record Details & Activity Timeline:**
   - Every record detail screen must use `RecordHeader`, `RecordDetailsCard` (grouped logically, showing `—` for unavailable fields without fabricating data), line-item tables with saved historical values, `FinancialSummary`, `ActivityTimeline`, and clickable related-record links where authorized.
8. **Centralized ESC Keyboard Navigation (`src/utils/escapeNavigation.ts`):**
   - All ESC shortcuts must register through `useEscapeLayer(kind, active, handler)` with priority: `1. dropdown/popover` -> `2. topmost modal/drawer` -> `3. active edit (with unsaved confirmation)` -> `4. record detail -> originating list (preserving filters/scroll)` -> `5. list page (no-op)`.
   - Display `<kbd className="sv-esc-hint">ESC</kbd>` via `BackToListButton` on record detail screens and preserve existing POS keyboard shortcuts (`F2`, `F6`, `F8`).

---

# 52. COMPANY, BRANCH, AND ACCESS GOVERNANCE

- Keep one encrypted SQLCipher database and one DPAPI-protected key per company workspace. Preserve the registry format, workspace UUIDs, database paths, identities, and transaction references on upgrade. Switching companies starts a fresh authenticated session for the selected database.
- Store company branches and shared masters in that company database. Pin unscoped historical records to the legacy branch independently of the configurable default branch. Legacy reads and writes require authorization for that branch. A consolidated or secondary-branch context cannot read or mutate legacy transactions.
- Derive identity from the authenticated backend session and branch assignments from the company database. A renderer's route, role, owner, company, or branch identifier grants no authority. Evaluate the registered operation, company feature, action permission, branch scope, record visibility, and sensitive data requirements before exposing data or mutating state. Unknown operations and unavailable authorization fail closed.
- Configure features at company level separately from role authorization. Explicit restrictions override inherited or custom permissions. During the legacy transition, limit custom roles to operations their base role may delegate; the approved final five-role architecture removes custom roles after verified cutover. Finance, export, and print permissions require the same data scope as their source operations.
- Preserve stable user IDs and existing historical actor labels. Keep credentials out of renderer payloads and logs. Ordinary workspaces require administrator enrollment or company sign-in. Demo credentials belong to the isolated demo profile. Credential, role, and branch-assignment changes invalidate affected sessions.
- Add visibility filters at the query boundary before filtering, counting, pagination, reporting, or export. When a historical workflow cannot enforce the requested scope, refuse the operation. Project sensitive fields in backend responses before sending data to the renderer.
- Validate stock location assignments against company and branch membership. Restrict assigned-location users to their authorized location directory and shared master lookups until the transaction services can enforce location scope.
- Keep posted documents and financial and stock history immutable. Feature and access changes preserve historical data. Audit administrator and authorization changes with stable actor and entity IDs, UTC timestamps, and details that exclude passwords, hashes, and encryption secrets.
- Apply the shared UI, record detail, date formatting, and ESC rules in section 51 to all new settings and role-dependent routes. Derive visible navigation from available capabilities while preserving the approved sidebar.


---

# 53. MANDATORY FIVE-ROLE RBAC CONTINUITY

- Before any RBAC development, read this file, docs/RBAC_IMPLEMENTATION_PLAN.md and docs/RBAC_PROGRESS_TRACKER.md. Resume the first incomplete batch after verifying the current branch and source.
- The approved final architecture has exactly five standard roles and no custom roles. Section 52's legacy custom role restrictions apply only during the safe transition; all other security and data preservation requirements remain mandatory.
- Combine related development and tests in coherent batches. Execute regression scripts and typecheck, resolve failures, clean temporary artifacts, retain reusable tests and evidence, update the progress tracker with actual results and commit references. No next batch if required gates fail; no false completion or release claims.
- Never activate a draft role policy or remove old authorization until migration, operation enforcement, branch/location/record visibility, sensitive fields and recovery paths are verified. Preserve current behavior during staged changes. No release or version bump without completed release gates.

- Approved password reset exception (15 December 2026): Company Owner and Company Admin may reset any account password in their active company, including the Owner. This is a credential administration exception only; role/status protection remains unchanged. Require authenticated administrative authority, audit, mandatory password change and company-scoped session invalidation.


---

# 54. NEXT DEVELOPMENT ROADMAP — COMMERCIAL LICENSING

Recorded 16 December 2026 at the user's request. This is the planned next development sequence, not an implementation or release declaration.

| Phase | Development |
| --- | --- |
| Phase 1 | License Engine |
| Phase 2 | License Generation Console |
| Phase 3 | Device & Company Binding |
| Phase 4 | Plan-wise Feature Entitlements |
| Phase 5 | User, Branch & Company Limits |
| Phase 6 | Activation & Renewal UI |
| Phase 7 | Expiry & Grace Period |
| Phase 8 | Anti-Tampering & Security Testing |
| Phase 9 | Commercial Installer |
| Phase 10 | Customer Onboarding & Support |

All ten phases are planned, pending implementation and verification. Read this roadmap and existing project guidelines before starting licensing development. Follow the existing development, security, testing and release gates; resolve outstanding release blockers before commercial release. No licensing implementation, pricing approval, database changes or version bump is authorized by recording this roadmap alone.


---

# 55. RETAILER CREDIT LIMIT POLICY

User-approved 16 December 2026: retailer credit limit is informational only and must not block sales order creation, editing, preview or invoicing. Preserve existing credit limit data, outstanding balances, ledgers, payment tracking, authorization and transaction integrity. No destructive schema migration.


---

# 56. APPROVED CENTRALIZED EXPORT AND GST PREPARATION

Approved 16 December 2026. Preserve existing UI/theme, company isolation, source permissions and immutable transactions. Separate business export, migration and encrypted recovery backup. Business export must exclude credentials, encryption secrets and unsafe configuration. Guided GST preparation must produce CA working files, not automatically file. Research effective-date rules using official GST Portal and CBIC; historical tax identity, GSTIN isolation, GSTR-1/HSN/documents issued, GSTR-2B/IMS reconciliation, eligible ITC/GSTR-3B, exception review, export history and official utility/CA acceptance are required before claiming statutory compatibility. Initial implementation is draft working evidence only; no portal JSON or automatic filing. Follow existing release gates.


# 57. PARTIAL ORDER FULFILLMENT — APPROVED 17 DEC 2026

Extend existing Sales Order and Invoice modules, preserve UI and historic records. One order may eventually have multiple invoices; each actual eligible invoice has its own IRN/QR registration, never the order. Original ordered quantities immutable after confirmation; pending, invoiced, cancelled and dispatch tracked independently by line/UOM. No automatic posting, no duplicate discounts or stock/ledger effects. Use staged roadmap docs/dms/partial-order-fulfillment.md. Start read-only facts; enable partial posting only after transactional allocation, pricing, security and regression gates. Sales collection separate financial workflow. No automatic regulatory filing or IRP claims.

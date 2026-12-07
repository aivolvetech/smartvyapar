# SmartVyapar DMS — UI Root Cause Analysis

## Scope of Investigation
Inspected the Electron main process, renderer entry point, CSS cascade, Vite production build, and DMS React modules on branch `feature/offline-distributor-dms-demo`.

## Findings

### 1. Electron BrowserWindow & Zoom Configuration
- **File:** [electron/main/main.ts](file:///e:/Project/Mobile%20Smart%20Vyapar/electron/main/main.ts#L162-L176)
- `BrowserWindow` defaulted to `width: 1000, height: 750` in normal launch (only `1366x768` when `SMART_VYAPAR_ELECTRON_SMOKE === 'true'`). At 1000px wide with a 240px sidebar, the main content area was only ~760px wide, causing cramped forms, wrapping toolbars, and horizontal overflow in multi-column tables.
- `zoomFactor` was not explicitly locked to `1.0` on `did-finish-load`, leaving it dependent on persisted Chromium zoom state if ever changed.
- **Resolution:** Set default `BrowserWindow` dimensions to `1366 x 768` (bounded safely to display workArea) and explicitly reset `webContents.setZoomFactor(1)` on load.

### 2. Root Font Size & Global CSS Cascade
- **File:** [src/index.css](file:///e:/Project/Mobile%20Smart%20Vyapar/src/index.css#L65-L77)
- `html, body` set `font-size: 14px` instead of `16px`. All `rem`-based spacing, headings, and controls throughout `index.css` were scaled down by 12.5% (`1rem = 14px` instead of `16px`).
- `src/index.css` defined legacy retail-era tokens (`--color-primary: #4f46e5`, `--bg-sidebar: #ffffff`, `--border-color: rgba(0, 0, 0, 0.08)`), while [src/workspace.css](file:///e:/Project/Mobile%20Smart%20Vyapar/src/workspace.css) only overrode a subset under `.dms-workspace`.
- Unlayered `<input>`, `<select>`, `<textarea>`, and `<button>` elements had **no global base styling** and relied entirely on opt-in `.form-input` and `.app-btn` classes.

### 3. Unstyled Native Controls in Business Modules
- **Sales Orders & New Sales Order ([SalesOrderModule.tsx](file:///e:/Project/Mobile%20Smart%20Vyapar/src/components/sales/SalesOrderModule.tsx)):**
  - Every `<input>`, `<select>`, `<textarea>`, and `<button>` lacked `.form-input` / `.app-btn` classes, rendering native Windows/Chromium 11–13px browser controls.
  - Line items table rendered raw `<input>` elements without widths, borders, or lookup controls, forcing users to type raw `retailerCode`, `productCode`, and `uom` strings manually.
- **CSV Import Wizard ([TransactionCsvWizard.tsx](file:///e:/Project/Mobile%20Smart%20Vyapar/src/components/import/TransactionCsvWizard.tsx)):**
  - Used raw `<input type="file">` and `<details>` without a step-based wizard UI or drag-and-drop zone.
- **Sales Invoices ([SalesHistoryModule.tsx](file:///e:/Project/Mobile%20Smart%20Vyapar/src/components/sales/SalesHistoryModule.tsx)):**
  - Action buttons expanded inline inside table cells/rows, changing row height and cluttering the table.
  - Summary cards, filter bar, and payment/document status filters needed consistent separation and styling.
- **Other DMS Modules (`BankingModule`, `AccountsModule`, `CommercialNotesModule`, `DmsUsersModule`, `PurchaseList`, `PurchaseForm`):**
  - Mixed legacy inline styles, raw `<button>`/`<input>`/`<select>` tags, and inconsistent spacing/padding.

### 4. Incomplete Sidebar Navigation
- **File:** [src/App.tsx](file:///e:/Project/Mobile%20Smart%20Vyapar/src/App.tsx#L1392-L1410)
- Used native `<details className="dms-nav-group">` with `display: list-item` (raw browser disclosure triangles), no Lucide icons on parent groups, no fixed user/sign-out footer, and only ~20 submenu items instead of the full 7-group / 49-item DMS navigation tree.

### 5. Development vs. Packaged Build Parity
- Both `vite dev` and `dist/index.html` load the same `src/main.tsx` CSS bundle (`index.css` + `workspace.css`). There was no missing stylesheet in the Vite build; the visual defects in the packaged app were caused by the unstyled JSX elements, `14px` root font-size, and `1000x750` default window size described above.

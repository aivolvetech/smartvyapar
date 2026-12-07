# SmartVyapar DMS — Global UI Design System

## Architecture
- **Tokens & Base Primitives:** [src/styles/design-system.css](file:///e:/Project/Mobile%20Smart%20Vyapar/src/styles/design-system.css)
- **Workspace Extensions & Login Shell:** [src/workspace.css](file:///e:/Project/Mobile%20Smart%20Vyapar/src/workspace.css)
- **Shared Component Library:** [src/components/ui/index.ts](file:///e:/Project/Mobile%20Smart%20Vyapar/src/components/ui/index.ts)
- **Icons:** Locally bundled `lucide-react` (zero external CDN dependencies).

## Design Tokens

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--sv-primary` | `#2563EB` | Primary actions, active navigation item, focus rings |
| `--sv-sidebar-bg` | `#14243B` | Fixed left navigation sidebar |
| `--sv-bg` | `#F1F5F9` | Application workspace canvas |
| `--sv-surface` | `#FFFFFF` | Cards, tables, top header, modals |
| `--sv-text` | `#0F172A` | Primary headings, labels, table text |
| `--sv-text-secondary` | `#64748B` | Subtitles, breadcrumbs, metadata |
| `--sv-border` | `#E2E8F0` | Card, table, and header borders |
| `--sv-success` | `#16A34A` | Posted, paid, active, offline-ready badges |
| `--sv-warning` | `#D97706` | Draft, partial, pending badges |
| `--sv-danger` | `#DC2626` | Cancelled, overdue, destructive actions |

## Typography & Layout Dimensions
- **Root Font Size:** `16px` (`html { font-size: 16px; }`)
- **Body Text:** `14px`
- **Sidebar Text:** `14px` (parent) / `13.5px` (child)
- **Table Text:** `13.5px`, standard row min-height `46px`
- **Input / Button Height:** `min-height: 38px`, `font-size: 14px`
- **Page Title:** `26px`, **Section Heading:** `18px`, **KPI Value:** `26px`
- **Sidebar Width:** `248px` expanded / `70px` collapsed
- **Top Header Height:** `62px`
- **Main Content Padding:** `24px`
- **Card Radius:** `10px`, **Card Padding:** `20px`

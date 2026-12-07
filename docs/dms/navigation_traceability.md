# SmartVyapar DMS — Navigation Traceability Matrix

Source of truth: [src/navigation/dmsNavigation.ts](file:///e:/Project/Mobile%20Smart%20Vyapar/src/navigation/dmsNavigation.ts) and [src/App.tsx](file:///e:/Project/Mobile%20Smart%20Vyapar/src/App.tsx).

| Group | Submenu Item | Route ID | Target Component / Behavior | Status |
| :--- | :--- | :--- | :--- | :--- |
| Overview | Dashboard | `dashboard` | `DmsDashboard` | Functional |
| Purchase | All Purchases | `purchases-all` | `PurchaseModule` (`initialStatus=""`) | Functional |
| Purchase | Draft Purchases | `purchases-draft` | `PurchaseModule` (`initialStatus="DRAFT"`) | Functional |
| Purchase | Posted Purchases | `purchases-posted` | `PurchaseModule` (`initialStatus="POSTED"`) | Functional |
| Purchase | Purchase Returns | `purchases-returns` | `PendingModuleView` | Pending |
| Purchase | Cancelled Purchases | `purchases-cancelled` | `PurchaseModule` (`initialStatus="CANCELLED"`) | Functional |
| Sales | All Orders | `sales-orders-all` | `SalesOrderModule` (`initialStatus=""`) | Functional |
| Sales | Draft Orders | `sales-orders-draft` | `SalesOrderModule` (`initialStatus="DRAFT"`) | Functional |
| Sales | Confirmed Orders | `sales-orders-confirmed` | `SalesOrderModule` (`initialStatus="CONFIRMED"`) | Functional |
| Sales | Invoiced Orders | `sales-orders-invoiced` | `SalesOrderModule` (`initialStatus="INVOICED"`) | Functional |
| Sales | Sales Invoices | `sales-invoices` | `SalesHistoryModule` (`initialStatus="POSTED"`) | Functional |
| Sales | POS Billing | `pos-billing` | `BillingModule` | Functional |
| Sales | Sales Returns | `sales-returns` | `PendingModuleView` | Pending |
| Sales | Cancelled Orders | `sales-orders-cancelled` | `SalesOrderModule` (`initialStatus="CANCELLED"`) | Functional |
| Sales | Cancelled Invoices | `sales-invoices-cancelled` | `SalesHistoryModule` (`initialStatus="CANCELLED"`) | Functional |
| Sales | E-Invoice | `e-invoice` | `PendingModuleView` (`isSoon=true`) | Coming Soon |
| Inventory | Stock Summary | `inventory-summary` | `InventoryModule` (`OVERVIEW`) | Functional |
| Inventory | Add Stock | `inventory-add` | `InventoryModule` (`STOCK_LIST`) | Functional |
| Inventory | Stock Transactions | `inventory-transactions` | `InventoryModule` (`MOVEMENTS`) | Functional |
| Inventory | Stock Adjustment | `inventory-adjustment` | `InventoryModule` (`ADJUSTMENT`) | Functional |
| Inventory | Stock Transfer | `inventory-transfer` | `PendingModuleView` | Pending |
| Inventory | Stock Locations | `inventory-locations` | `PendingModuleView` | Pending |
| Banking | Bank Accounts | `banking-accounts` | `BankingModule` (`tab="accounts"`) | Functional |
| Banking | Cash Account | `banking-cash` | `BankingModule` (`tab="accounts"`) | Functional |
| Banking | Receive Payment | `banking-receive` | `BankingModule` (`tab="collections"`, `party="retailer"`) | Functional |
| Banking | Make Payment | `banking-make` | `BankingModule` (`tab="collections"`, `party="supplier"`) | Functional |
| Banking | Bank Transactions | `banking-transactions` | `BankingModule` (`tab="ledger"`) | Functional |
| Banking | Reconciliation | `banking-reconciliation` | `BankingModule` (`tab="ledger"`) | Functional |
| Accounts | Customer Ledger | `accounts-customer-ledger` | `AccountsModule` (`initialParty="customer"`) | Functional |
| Accounts | Supplier Ledger | `accounts-supplier-ledger` | `AccountsModule` (`initialParty="supplier"`) | Functional |
| Accounts | Credit Notes | `accounts-credit-notes` | `CommercialNotesModule` (`kind="CREDIT"`) | Functional |
| Accounts | Debit Notes | `accounts-debit-notes` | `CommercialNotesModule` (`kind="DEBIT"`) | Functional |
| Accounts | Customer Outstanding | `accounts-customer-outstanding` | `AccountsModule` (`initialParty="customer"`) | Functional |
| Accounts | Supplier Outstanding | `accounts-supplier-outstanding` | `AccountsModule` (`initialParty="supplier"`) | Functional |
| Masters | Customers | `masters-customers` | `CustomerModule` | Functional |
| Masters | Suppliers | `masters-suppliers` | `SupplierModule` | Functional |
| Masters | Products | `masters-products` | `ProductModule` (`LIST`) | Functional |
| Masters | Price Books | `masters-price-books` | `ProductModule` (`LIST`) | Functional |
| Masters | Brands | `masters-brands` | `ProductModule` (`MASTERS` / `brands`) | Functional |
| Masters | Categories | `masters-categories` | `ProductModule` (`MASTERS` / `categories`) | Functional |
| Masters | Units | `masters-units` | `ProductModule` (`MASTERS` / `units`) | Functional |
| Masters | GST & Tax | `masters-tax` | `ProductModule` (`MASTERS` / `taxRates`) | Functional |
| Masters | States | `masters-states` | `PendingModuleView` | Pending |
| Reports | Sales Report | `reports-sales` | `DmsDashboard` (`reports`) | Functional |
| Reports | Purchase Report | `reports-purchase` | `DmsDashboard` (`reports`) | Functional |
| Reports | Stock Report | `reports-stock` | `DmsDashboard` (`reports`) | Functional |
| Reports | Stock Transfer Report | `reports-stock-transfer` | `PendingModuleView` | Pending |
| Reports | Stock Adjustment Report | `reports-stock-adjustment` | `PendingModuleView` | Pending |
| Reports | GST Report | `reports-gst` | `PendingModuleView` | Pending |
| Reports | Return Report | `reports-return` | `PendingModuleView` | Pending |
| Reports | Outstanding Report | `reports-outstanding` | `DmsDashboard` (`reports`) | Functional |
| Reports | Collection Report | `reports-collection` | `DmsDashboard` (`reports`) | Functional |
| Reports | Credit and Debit Note Report | `reports-notes` | `DmsDashboard` (`reports`) | Functional |
| Settings | Company Profile | `settings-company` | Distributor profile form in `App.tsx` | Functional |
| Settings | Users & Permissions | `settings-users` | `DmsUsersModule` | Functional |
| Settings | Invoice Settings | `settings-invoice` | `PendingModuleView` | Pending |
| Settings | Number Series | `settings-number-series` | `PendingModuleView` | Pending |
| Settings | Import Master Data | `settings-import` | `BulkImportModule` | Functional |
| Settings | Backup & Restore | `settings-backup` | `DataManagementModule` | Functional |

import { allowedMasterImport, masterImportPermissions } from '../../shared/models/feature-control';
import type { BranchContextState } from "../../shared/models/branch";
import type { Capability, FeatureId } from '../../shared/models/feature-control';
export type DmsRouteId =
  | 'dashboard'
  | 'purchases-all'
  | 'purchases-draft'
  | 'purchases-posted'
  | 'purchases-returns'
  | 'purchases-cancelled'
  | 'sales-orders-all'
  | 'sales-orders-draft'
  | 'sales-orders-confirmed'
  | 'sales-orders-invoiced'
  | 'sales-invoices'
  | 'pos-billing'
  | 'sales-returns'
  | 'sales-orders-cancelled'
  | 'sales-invoices-cancelled'
  | 'e-invoice'
  | 'inventory-summary'
  | 'inventory-add'
  | 'inventory-transactions'
  | 'inventory-adjustment'
  | 'inventory-transfer'
  | 'inventory-locations'
  | 'banking-accounts'
  | 'banking-cash'
  | 'banking-receive'
  | 'banking-make'
  | 'banking-transactions'
  | 'banking-reconciliation'
  | 'reports-finance-overview'
  | 'reports-finance-profit'
  | 'reports-finance-balance'
  | 'reports-finance-expenses'
  | 'accounts-customer-ledger'
  | 'accounts-supplier-ledger'
  | 'accounts-credit-notes'
  | 'accounts-debit-notes'
  | 'accounts-customer-outstanding'
  | 'accounts-supplier-outstanding'
  | 'masters-customers'
  | 'masters-suppliers'
  | 'masters-products'
  | 'masters-price-books'
  | 'masters-schemes'
  | 'masters-brands'
  | 'masters-categories'
  | 'masters-units'
  | 'masters-tax'
  | 'masters-states'
  | 'masters-stock-locations'
  | 'reports-item-sales'
  | 'reports-item-purchase'
  | 'reports-item-movement'
  | 'reports-sales'
  | 'reports-purchase'
  | 'reports-stock'
  | 'reports-stock-transfer'
  | 'reports-stock-adjustment'
  | 'reports-gst'
  | 'reports-return'
  | 'reports-outstanding'
  | 'reports-collection'
  | 'reports-notes'
  | 'settings-company-workspaces'
  | 'settings-company'
  | 'settings-branches'
  | 'settings-users'
  | 'settings-pdf'
  | 'settings-invoice'
  | 'settings-number-series'
  | 'settings-import'
  | 'settings-export-center'
  | 'settings-gst-preparation'
  | 'settings-backup'
  | 'settings-transaction-reset';

export interface DmsNavEntry {
  id: DmsRouteId;
  label: string;
  group: string;
  description: string;
  statusTag?: 'Pending' | 'Soon';
}

export interface DmsNavGroup {
  key: string;
  label: string;
  entries: DmsNavEntry[];
}

export const DMS_NAV_GROUPS: DmsNavGroup[] = [
  {
    key: 'Purchase',
    label: 'Purchase',
    entries: [
      { id: 'purchases-all', label: 'All Purchases', group: 'Purchase', description: 'Create, review, and submit supplier purchase bills.' },
      { id: 'purchases-draft', label: 'Draft Purchases', group: 'Purchase', description: 'Draft purchase bills awaiting verification and submission.' },
      { id: 'purchases-posted', label: 'Submitted Purchases', group: 'Purchase', description: 'Submitted supplier purchase bills reflected in stock and ledger.' },
      { id: 'purchases-returns', label: 'Purchase Returns', group: 'Purchase', description: 'Debit-side supplier purchase returns workflow.', statusTag: 'Pending' },
      { id: 'purchases-cancelled', label: 'Cancelled Purchases', group: 'Purchase', description: 'Cancelled purchase bills with audit trail.' },
    ],
  },
  {
    key: 'Sales',
    label: 'Sales',
    entries: [
      { id: 'sales-orders-all', label: 'All Orders', group: 'Sales', description: 'Manage distributor sales orders, confirmations, and dispatch.' },
      { id: 'sales-orders-draft', label: 'Draft Orders', group: 'Sales', description: 'Sales orders saved as draft before confirmation.' },
      { id: 'sales-orders-confirmed', label: 'Confirmed Orders', group: 'Sales', description: 'Confirmed orders ready to be invoiced.' },
      { id: 'sales-orders-invoiced', label: 'Invoiced Orders', group: 'Sales', description: 'Orders converted to credit sales invoices.' },
      { id: 'sales-invoices', label: 'Sales Invoices', group: 'Sales', description: 'Submitted sales invoices, collections, and receipt printing.' },
      { id: 'pos-billing', label: 'POS Billing', group: 'Sales', description: 'Fast counter billing, barcode scan, and UPI checkout.' },
      { id: 'sales-returns', label: 'Sales Returns', group: 'Sales', description: 'Customer sales return and restock workflow.' },
      { id: 'sales-orders-cancelled', label: 'Cancelled Orders', group: 'Sales', description: 'Cancelled sales orders with cancellation reasons.' },
      { id: 'sales-invoices-cancelled', label: 'Cancelled Invoices', group: 'Sales', description: 'Cancelled sales invoices and reversed stock entries.' },
      { id: 'e-invoice', label: 'E-Invoice', group: 'Sales', description: 'GST e-Invoice IRN and QR generation.', statusTag: 'Soon' },
    ],
  },
  {
    key: 'Inventory',
    label: 'Inventory',
    entries: [
      { id: 'inventory-summary', label: 'Stock Summary', group: 'Inventory', description: 'Current stock on hand, valuation, and smart reorder alerts.' },
      { id: 'inventory-add', label: 'Add Stock', group: 'Inventory', description: 'Record opening stock and stock additions.' },
      { id: 'inventory-transactions', label: 'Stock Transactions', group: 'Inventory', description: 'Complete inventory movement and ledger history.' },
      { id: 'inventory-adjustment', label: 'Stock Adjustment', group: 'Inventory', description: 'Adjust stock for damage, expiry, loss, or count variance.' },
      { id: 'inventory-transfer', label: 'Stock Transfer', group: 'Inventory', description: 'Inter-warehouse stock transfer vouchers.' },
      { id: 'inventory-locations', label: 'Stock Locations', group: 'Inventory', description: 'Godown and warehouse location master.', statusTag: 'Pending' },
    ],
  },
  {
    key: 'Banking',
    label: 'Banking',
    entries: [
      { id: 'banking-accounts', label: 'Bank Accounts', group: 'Banking', description: 'Manage bank books and opening balances.' },
      { id: 'banking-cash', label: 'Cash Account', group: 'Banking', description: 'Review cash-in-hand books and cash movements.' },
      { id: 'banking-receive', label: 'Receive Payment', group: 'Banking', description: 'Record retailer/customer invoice collections.' },
      { id: 'banking-make', label: 'Make Payment', group: 'Banking', description: 'Record supplier outstanding payments.' },
      { id: 'banking-transactions', label: 'Bank Transactions', group: 'Banking', description: 'Review cash and bank ledger entries.' },
      { id: 'banking-reconciliation', label: 'Reconciliation', group: 'Banking', description: 'Mark bank entries reconciled and verify book balances.' },
    ],
  },
  {
    key: 'Accounts',
    label: 'Accounts',
    entries: [
      { id: 'reports-finance-overview', label: 'Financial Overview', group: 'Accounts', description: 'Branch and consolidated management reports.' },
      { id: 'reports-finance-profit', label: 'Profit & Loss', group: 'Accounts', description: 'Branch and consolidated management reports.' },
      { id: 'reports-finance-balance', label: 'Balance Sheet', group: 'Accounts', description: 'Branch and consolidated management reports.' },
      { id: 'reports-finance-expenses', label: 'Expenses', group: 'Accounts', description: 'Period expenses and other income worksheet.' },
      { id: 'accounts-customer-ledger', label: 'Customer Ledger', group: 'Accounts', description: 'Customer transaction ledger with running balance.' },
      { id: 'accounts-supplier-ledger', label: 'Supplier Ledger', group: 'Accounts', description: 'Supplier transaction ledger with running balance.' },
      { id: 'accounts-credit-notes', label: 'Credit Notes', group: 'Accounts', description: 'Commercial credit notes for customer adjustments.' },
      { id: 'accounts-debit-notes', label: 'Debit Notes', group: 'Accounts', description: 'Commercial debit notes for customer adjustments.' },
      { id: 'accounts-customer-outstanding', label: 'Customer Outstanding', group: 'Accounts', description: 'Receivables aging and customer due balances.' },
      { id: 'accounts-supplier-outstanding', label: 'Supplier Outstanding', group: 'Accounts', description: 'Payables and supplier due balances.' },
    ],
  },
  {
    key: 'Masters',
    label: 'Masters',
    entries: [
      { id: 'masters-customers', label: 'Customers', group: 'Masters', description: 'Retailer & customer directory, credit limits, and payments.' },
      { id: 'masters-suppliers', label: 'Suppliers', group: 'Masters', description: 'Vendor & supplier directory and GST details.' },
      { id: 'masters-products', label: 'Products', group: 'Masters', description: 'Product catalog, barcodes, HSN, and pricing.' },
      { id: 'masters-price-books', label: 'Price Books', group: 'Masters', description: 'Browse selling prices, wholesale rates, and MRP by price book.' },
      { id: 'masters-schemes', label: 'Schemes', group: 'Masters', description: 'Distributor offers and quantity-based promotions.', statusTag: 'Pending' },
      { id: 'masters-brands', label: 'Brands', group: 'Masters', description: 'Manage product brands.' },
      { id: 'masters-categories', label: 'Categories', group: 'Masters', description: 'Manage product categories and display order.' },
      { id: 'masters-units', label: 'Units', group: 'Masters', description: 'Units of measure and decimal precision.' },
      { id: 'masters-tax', label: 'GST & Tax', group: 'Masters', description: 'View configured GST slabs and seeded tax rates.' },
      { id: 'masters-states', label: 'States', group: 'Masters', description: 'GST state codes and place-of-supply master.', statusTag: 'Pending' },
      { id: 'masters-stock-locations', label: 'Stock Locations', group: 'Masters', description: 'Manage godowns, warehouses, retail outlets, return and damaged stock locations.' },
    ],
  },
  {
    key: 'Reports',
    label: 'Reports',
    entries: [
      { id: 'reports-sales', label: 'Sales Report', group: 'Reports', description: 'Submitted invoices and return credits by product, customer, salesperson, mapped supplier, or brand.' },
      { id: 'reports-purchase', label: 'Purchase Report', group: 'Reports', description: 'Submitted purchases by invoice, supplier, or product.' },
      { id: 'reports-stock', label: 'Stock Report', group: 'Reports', description: 'Stock balances, movements, and recorded inventory value.' },
      { id: 'reports-item-sales', label: 'Item-wise Sales', group: 'Reports', description: 'Product-level sales summary and transactions.' },
      { id: 'reports-item-purchase', label: 'Item-wise Purchase', group: 'Reports', description: 'Product-level purchase summary and transactions.' },
      { id: 'reports-item-movement', label: 'Item-wise Stock Movement', group: 'Reports', description: 'One row per item, opening, movement categories and closing balance.' },
      { id: 'reports-stock-transfer', label: 'Stock Transfer Report', group: 'Reports', description: 'Inter-location stock transfer summary.' },
      { id: 'reports-stock-adjustment', label: 'Stock Adjustment Report', group: 'Reports', description: 'Recorded increases, damage, expiry, losses, and other stock adjustments.' },
      { id: 'reports-gst', label: 'GST Report', group: 'Reports', description: 'Recorded GST by document and HSN/SAC.' },
      { id: 'reports-return', label: 'Return Report', group: 'Reports', description: 'Submitted and cancelled sales returns, with product and reason summaries.' },
      { id: 'reports-outstanding', label: 'Outstanding Report', group: 'Reports', description: 'Invoice aging and customer/supplier dues.' },
      { id: 'reports-collection', label: 'Collection Report', group: 'Reports', description: 'Non-credit receipts, invoice allocations, and account-level collections.' },
      { id: 'reports-notes', label: 'Credit and Debit Note Report', group: 'Reports', description: 'Sales return credits and commercial credit and debit notes.' },
    ],
  },
  {
    key: 'Settings',
    label: 'Settings',
    entries: [
      { id: 'settings-company', label: 'Company Profile', group: 'Settings', description: 'Manage company identity, tax registration, and addresses.' },
      { id: 'settings-company-workspaces', label: 'Company Workspaces', group: 'Settings', description: 'Create and switch isolated encrypted company workspaces.' },
      { id: 'settings-branches', label: 'Branch Management', group: 'Settings', description: 'Create and manage branches, stock locations, and branch addresses within this company.' },
      { id: 'settings-users', label: 'Users & Permissions', group: 'Settings', description: 'Manage local DMS operators, roles, and passwords.' },
      { id: 'settings-pdf', label: 'PDF & Print Settings', group: 'Settings', description: 'Customize Sales Order document branding and watermarks.' },
      { id: 'settings-invoice', label: 'Invoice Settings', group: 'Settings', description: 'Configure freight tax treatment, SAC, UOM, and invoice preferences.' },
      { id: 'settings-number-series', label: 'Number Series', group: 'Settings', description: 'Configure invoice prefix, financial year code, and sequence length (e.g. INPA/2526/00001).' },
      { id: 'settings-import', label: 'Import Master Data', group: 'Settings', description: 'Bulk import products, customers, and suppliers from CSV/Excel.' },
      { id: 'settings-export-center', label: 'Data Export Center', group: 'Settings', description: 'Export selected company business data.' },
      { id: 'settings-gst-preparation', label: 'GST Return Preparation', group: 'Settings', description: 'Prepare monthly draft working files for your CA.' },
      { id: 'settings-transaction-reset', label: 'Transaction Data Reset', group: 'Settings', description: 'Company Owner only: preview and reset transaction data with a verified encrypted backup.' },
      { id: 'settings-backup', label: 'Backup & Restore', group: 'Settings', description: 'Full data export, re-import, and encrypted backup management.' },
    ],
  },
];

export const DMS_ROUTE_META: Record<DmsRouteId, DmsNavEntry> = {
  dashboard: { id: 'dashboard', label: 'Dashboard', group: 'Overview', description: 'Real-time distributor sales, orders, inventory, receivables, and cash/bank summary.' },
  ...Object.fromEntries(DMS_NAV_GROUPS.flatMap((g) => g.entries.map((e) => [e.id, e]))) as Record<Exclude<DmsRouteId, 'dashboard'>, DmsNavEntry>,
};

export function routeFeature(route: DmsRouteId): FeatureId {
  if (route === 'dashboard') return 'dashboard';
  if (route === 'pos-billing') return 'pos';
  if (route === 'sales-returns') return 'salesReturns';
  if (route === 'purchases-returns') return 'purchaseReturns';
  if (route.startsWith('sales-orders-')) return 'salesOrders';
  if (route.startsWith('sales-') || route === 'e-invoice') return 'salesInvoices';
  if (route.startsWith('purchases-')) return 'purchase';
  if (route === 'inventory-adjustment') return 'stockAdjustments';
  if (route === 'inventory-transfer') return 'stockTransfers';
  if (route.startsWith('inventory-')) return 'inventory';
  if (route.startsWith('banking-')) return 'banking';
  if (route === 'accounts-credit-notes') return 'creditNotes';
  if (route === 'accounts-debit-notes') return 'debitNotes';
  if (route.startsWith('accounts-')) return 'accounts';
  if (route.startsWith('reports-')) return 'reports';
  if (route === 'masters-customers') return 'customers';
  if (route === 'masters-suppliers') return 'suppliers';
  if (route === 'masters-schemes') return 'schemes';
  if (route === 'masters-price-books') return 'priceBooks';
  if (route === 'masters-stock-locations') return 'stockLocations';
  if (route.startsWith('masters-')) return 'products';
  if (route === 'settings-company') return 'companyProfile';
  if (route === 'settings-company-workspaces') return 'companyWorkspace';
  if (route === 'settings-branches') return 'branches';
  if (route === 'settings-users') return 'users';
  if (route === 'settings-import') return 'import';
  if (['settings-backup','settings-export-center','settings-gst-preparation','settings-transaction-reset'].includes(route)) return 'data';
  return 'documents';
}

/** Inputs are the server-filtered session grants. Only the legacy unrestricted shell omits them. */
export function workspaceRoutes(grants: readonly Capability[] | undefined, branch: BranchContextState | null,
  disabled: readonly FeatureId[] = []) {
  const has = (right: Capability) => !grants || grants.includes(right);
  function allowed(route: DmsRouteId) {
    if (!Object.hasOwn(DMS_ROUTE_META, route) || route === 'pos-billing') return false;
    const feature = routeFeature(route);
    if (disabled.includes(feature) || (route === 'inventory-transfer' && disabled.includes('inventory'))) return false;
    if (!grants) return true;
    if (route === 'settings-users') return has('users.manageSettings');
    if (route === 'settings-branches') return has('users.manageSettings') && has('branches.view');
    if (route === 'settings-company') return has('companyProfile.view') && has('companyProfile.create');
    if (route === 'settings-company-workspaces') return has('companyWorkspace.create');
    if (['settings-pdf','settings-invoice','settings-number-series'].includes(route)) return has('documents.manageSettings');
    if (!branch || DMS_ROUTE_META[route].statusTag) return false;
    if (route === 'settings-export-center' || route === 'settings-gst-preparation' || route === 'settings-transaction-reset') return has('data.export') && has('users.manageSettings');
    if (branch.supportsLegacyOperations === false && !(
      route === 'dashboard' || route.startsWith('reports-') || route.startsWith('purchases-') ||
      route.startsWith('inventory-') || route.startsWith('banking-') || route.startsWith('accounts-') ||
      route.startsWith('sales-') || ['masters-products','masters-customers','masters-stock-locations'].includes(route)
    )) return false;
    if (route.startsWith('settings-')) return route === 'settings-import' && Object.keys(masterImportPermissions).some(type => allowedMasterImport(type, has));
    if (route.startsWith('banking-')) return has('banking.view') &&
      (!['banking-receive','banking-make'].includes(route) || has('banking.post'));
    if (route.startsWith('accounts-')) {
      if (feature !== 'accounts') return has(`${feature}.view`) && has('outstanding.customerBalance');
      return has('accounts.view') && has(route.startsWith('accounts-customer') ? 'outstanding.customerBalance' : 'outstanding.supplierBalance');
    }
    if (route.startsWith('inventory-')) {
      if (!has('inventory.view') || !has('inventory.viewValuation')) return false;
      if (route === 'inventory-transfer') return has('stockTransfers.view');
      if (route === 'inventory-add') return has('inventory.post');
      if (route === 'inventory-adjustment') return has('stockAdjustments.post');
    }
    if (feature === 'reports' && !(has('reports.viewFinancialReports') && has('reports.viewProfitMargin') && has('reports.viewStockValuation'))) return false;
    if (feature === 'purchase' && !(has('products.viewPurchasePrice') && has('outstanding.supplierBalance'))) return false;
    if (feature === 'suppliers' && !has('outstanding.supplierBalance')) return false;
    if (feature === 'salesInvoices' && !has('outstanding.customerBalance')) return false;
    return has(`${feature}.view`);
  }
  const first = allowed('dashboard') ? 'dashboard' :
    DMS_NAV_GROUPS.flatMap(group => group.entries).find(entry => !entry.statusTag && allowed(entry.id))?.id;
  return { allowed, first };
}

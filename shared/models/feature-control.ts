export const FEATURE_REGISTRY = {
  dashboard: 'Dashboard', purchase: 'Purchases', salesOrders: 'Sales Orders', salesInvoices: 'Sales Invoices',
  pos: 'POS Billing', salesReturns: 'Sales Returns', purchaseReturns: 'Purchase Returns', inventory: 'Inventory',
  stockAdjustments: 'Stock Adjustments', stockTransfers: 'Stock Transfers', creditNotes: 'Credit Notes',
  debitNotes: 'Debit Notes', outstanding: 'Outstanding', banking: 'Banking', accounts: 'Accounts',
  products: 'Products', customers: 'Customers', suppliers: 'Suppliers', priceBooks: 'Price Books', schemes: 'Schemes',
  reports: 'Reports', data: 'Data Management', import: 'Import Master Data', companyWorkspace: 'Company Workspaces',
  companyProfile: 'Company Profile', branches: 'Branch Management', users: 'User Management',
  documents: 'Document and Print Settings', backup: 'Backup and Restore', application: 'Application Settings',
} as const;

export type FeatureId = keyof typeof FEATURE_REGISTRY;
export type Capability = `${FeatureId}.${string}`;
export type RestrictedRole = 'BANKING' | 'ORDER_CREATION';

export interface FeatureControlState {
  implemented: FeatureId[];
  disabled: FeatureId[];
  roleDefaults: Record<RestrictedRole, Capability[]>;
  templateDenied: Partial<Record<RoleTemplateId, Capability[]>>;
  roleDenied: Record<RestrictedRole, Capability[]>;
}

export type FeatureControlRequest = { action: 'get' }
  | { action: 'save'; disabled: FeatureId[]; roleDenied: Record<RestrictedRole, Capability[]>; templateDenied?: Partial<Record<RoleTemplateId, Capability[]>> };

export interface CustomDmsRole {
  id: string;
  name: string;
  baseRole: RestrictedRole;
  templateId?: RoleTemplateId;
  permissions: Capability[];
  isActive: boolean;
  assignedUsers: string[];
}

export type CustomRoleRequest = { action: 'list' }
  | { action: 'save'; id?: string; name: string; baseRole: RestrictedRole; templateId?: RoleTemplateId; permissions: Capability[]; isActive: boolean };

export const ROLE_DEFAULTS: FeatureControlState['roleDefaults'] = {
  BANKING: ['accounts.view', 'companyProfile.view', 'salesInvoices.view', 'customers.view', 'suppliers.view',
    'banking.view', 'banking.manageSettings', 'banking.post', 'banking.editDraft', 'banking.reverse',
    'banking.viewCashBalance', 'banking.viewBankBalance', 'outstanding.customerBalance', 'outstanding.supplierBalance', 'branches.view'],
  ORDER_CREATION: ['branches.view', 'customers.view', 'products.view', 'companyProfile.view',
    'salesOrders.view', 'salesOrders.create', 'salesOrders.editDraft', 'salesOrders.confirm', 'salesOrders.import'],
};

export const ROLE_TEMPLATES = {
  COMPANY_OWNER: { label: 'Company Owner', baseRole: 'ADMIN', surface: 'ADMIN' },
  COMPANY_ADMIN: { label: 'Company Admin', baseRole: 'ADMIN', surface: 'ADMIN' },
  BRANCH_ADMIN: { label: 'Branch Admin', baseRole: 'ORDER_CREATION', surface: 'WORKSPACE' },
  SALES_MANAGER: { label: 'Sales Manager', baseRole: 'ORDER_CREATION', surface: 'ORDERS' },
  SALESPERSON: { label: 'Salesperson', baseRole: 'ORDER_CREATION', surface: 'ORDERS' },
  ORDER_CREATION: { label: 'Order Creation User', baseRole: 'ORDER_CREATION', surface: 'ORDERS' },
  POS_CASHIER: { label: 'POS Cashier', baseRole: 'ORDER_CREATION', surface: 'WORKSPACE' },
  BANKING: { label: 'Banking User', baseRole: 'BANKING', surface: 'BANKING' },
  ACCOUNTANT: { label: 'Accountant', baseRole: 'BANKING', surface: 'WORKSPACE' },
  PURCHASE: { label: 'Purchase User', baseRole: 'ORDER_CREATION', surface: 'WORKSPACE' },
  INVENTORY: { label: 'Inventory User', baseRole: 'ORDER_CREATION', surface: 'WORKSPACE' },
  READ_ONLY: { label: 'Read Only User', baseRole: 'ORDER_CREATION', surface: 'WORKSPACE' },
} as const;
export type RoleTemplateId = keyof typeof ROLE_TEMPLATES;

const workspaceBasics: Capability[] = ['application.view', 'companyProfile.view', 'branches.view'];
const templateActions: Partial<Record<RoleTemplateId, Capability[]>> = {
  BRANCH_ADMIN: [...workspaceBasics, 'products.view'],
  POS_CASHIER: [...workspaceBasics, 'customers.view', 'pos.view', 'pos.create', 'pos.editDraft', 'pos.deleteDraft', 'pos.post', 'documents.print'],
  ACCOUNTANT: [...workspaceBasics, 'accounts.view', 'outstanding.customerBalance', 'outstanding.supplierBalance',
    'banking.view', 'banking.viewCashBalance', 'banking.viewBankBalance', 'reports.view', 'reports.export',
    'reports.viewFinancialReports', 'reports.viewProfitMargin', 'reports.viewStockValuation',
    'salesInvoices.view', 'purchase.view', 'products.viewPurchasePrice', 'suppliers.view', 'customers.view'],
  PURCHASE: [...workspaceBasics, 'purchase.view', 'purchase.create', 'purchase.editDraft', 'purchase.deleteDraft',
    'purchase.post', 'purchase.cancel', 'purchase.import', 'products.view', 'products.viewPurchasePrice', 'suppliers.view',
    'inventory.view', 'inventory.viewValuation', 'documents.print'],
  INVENTORY: [...workspaceBasics, 'products.view', 'inventory.view', 'inventory.viewValuation', 'inventory.post', 'inventory.editDraft',
    'stockAdjustments.post', 'stockAdjustments.reverse'],
  READ_ONLY: [...workspaceBasics, 'products.view'],
};

export function templateCapabilities(template: RoleTemplateId): Capability[] {
  const definition = ROLE_TEMPLATES[template];
  if (definition.baseRole === 'ADMIN') return [];
  return templateActions[template] ?? ROLE_DEFAULTS[definition.baseRole];
}

export const MATRIX_ACTION_KEYS = [
  'view',
  'create',
  'editDraft',
  'deleteDraft',
  'confirm',
  'post',
  'cancel',
  'reverse',
  'activate',
  'import',
  'export',
  'print',
  'manageSettings',
] as const;

export type MatrixActionKey = typeof MATRIX_ACTION_KEYS[number];

export const ACTION_LABELS: Record<string, string> = {
  view: 'View',
  create: 'Create',
  editDraft: 'Edit Draft',
  deleteDraft: 'Delete Draft',
  confirm: 'Confirm',
  post: 'Post',
  cancel: 'Cancel',
  reverse: 'Reverse',
  activate: 'Activate / Deactivate',
  import: 'Import CSV',
  export: 'Export',
  print: 'Print',
  manageSettings: 'Manage Settings',
  viewPurchasePrice: 'View Purchase Price',
  viewValuation: 'View Stock Valuation',
  viewCashBalance: 'View Cash Balance',
  viewBankBalance: 'View Bank Balance',
  customerBalance: 'Customer Balance',
  supplierBalance: 'Supplier Balance',
  viewFinancialReports: 'Financial Reports',
  viewProfitMargin: 'Profit Margin',
  viewStockValuation: 'Stock Valuation Report',
};

/**
 * Authoritative list of supported delegatable capabilities per feature
 * that have backend IPC and service enforcement. Admin-only system controls
 * (users, companyWorkspace, backup, branch configuration) are intentionally excluded.
 */
export const FEATURE_CAPABILITIES: Partial<Record<FeatureId, Capability[]>> = {
  dashboard: ['dashboard.view'],
  purchase: ['purchase.view', 'purchase.create', 'purchase.editDraft', 'purchase.deleteDraft', 'purchase.post', 'purchase.cancel', 'purchase.import'],
  salesOrders: ['salesOrders.view', 'salesOrders.create', 'salesOrders.editDraft', 'salesOrders.confirm', 'salesOrders.post', 'salesOrders.cancel', 'salesOrders.import'],
  salesInvoices: ['salesInvoices.view', 'salesInvoices.create', 'salesInvoices.editDraft', 'salesInvoices.deleteDraft'],
  pos: ['pos.view', 'pos.create', 'pos.editDraft', 'pos.deleteDraft', 'pos.post', 'pos.cancel'],
  salesReturns: ['salesReturns.view', 'salesReturns.create', 'salesReturns.editDraft', 'salesReturns.deleteDraft', 'salesReturns.post', 'salesReturns.cancel'],
  inventory: ['inventory.view', 'inventory.editDraft', 'inventory.post', 'inventory.viewValuation'],
  stockAdjustments: ['stockAdjustments.post', 'stockAdjustments.reverse'],
  creditNotes: ['creditNotes.view'],
  debitNotes: ['debitNotes.view'],
  outstanding: ['outstanding.customerBalance', 'outstanding.supplierBalance'],
  banking: ['banking.view', 'banking.editDraft', 'banking.post', 'banking.reverse', 'banking.manageSettings', 'banking.viewCashBalance', 'banking.viewBankBalance'],
  accounts: ['accounts.view'],
  products: ['products.view', 'products.create', 'products.editDraft', 'products.activate', 'products.viewPurchasePrice'],
  customers: ['customers.view', 'customers.create', 'customers.editDraft', 'customers.post', 'customers.activate'],
  suppliers: ['suppliers.view', 'suppliers.create', 'suppliers.editDraft', 'suppliers.activate'],
  priceBooks: ['priceBooks.view'],
  reports: ['reports.view', 'reports.export', 'reports.viewFinancialReports', 'reports.viewProfitMargin', 'reports.viewStockValuation'],
  data: ['data.import', 'data.export'],
  import: ['import.import', 'import.cancel'],
  documents: ['documents.view', 'documents.print', 'documents.manageSettings'],
  companyProfile: ['companyProfile.view'],
  branches: ['branches.view'],
  application: ['application.view'],
};

export const DELEGATABLE_CAPABILITIES: Capability[] = Array.from(
  new Set(Object.values(FEATURE_CAPABILITIES).flat() as Capability[]),
);

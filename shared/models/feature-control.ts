export const FEATURE_REGISTRY = {
  dashboard: 'Dashboard', purchase: 'Purchases', salesOrders: 'Sales Orders', salesInvoices: 'Sales Invoices',
  pos: 'POS Billing', salesReturns: 'Sales Returns', purchaseReturns: 'Purchase Returns', inventory: 'Inventory',
  stockAdjustments: 'Stock Adjustments', stockTransfers: 'Stock Transfers', creditNotes: 'Credit Notes',
  debitNotes: 'Debit Notes', outstanding: 'Outstanding', banking: 'Banking', accounts: 'Accounts',
  products: 'Products', customers: 'Customers', suppliers: 'Suppliers', priceBooks: 'Price Books', schemes: 'Schemes',
  stockLocations: 'Stock Locations',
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
  BRANCH_ADMIN: [...workspaceBasics, 'products.view', 'stockLocations.view', 'stockLocations.viewStock'],
  POS_CASHIER: [...workspaceBasics, 'customers.view', 'pos.view', 'pos.create', 'pos.editDraft', 'pos.deleteDraft', 'pos.post', 'documents.print'],
  ACCOUNTANT: [...workspaceBasics, 'accounts.view', 'outstanding.customerBalance', 'outstanding.supplierBalance',
    'banking.view', 'banking.viewCashBalance', 'banking.viewBankBalance', 'reports.view', 'reports.export',
    'reports.viewFinancialReports', 'reports.viewProfitMargin', 'reports.viewStockValuation',
    'salesInvoices.view', 'purchase.view', 'products.viewPurchasePrice', 'suppliers.view', 'customers.view'],
  PURCHASE: [...workspaceBasics, 'purchase.view', 'purchase.create', 'purchase.editDraft', 'purchase.deleteDraft',
    'purchase.post', 'purchase.cancel', 'purchase.import', 'products.view', 'products.viewPurchasePrice', 'suppliers.view',
    'inventory.view', 'inventory.viewValuation', 'stockLocations.view', 'documents.print'],
  INVENTORY: [...workspaceBasics, 'products.view', 'inventory.view', 'inventory.viewValuation', 'inventory.post', 'inventory.editDraft',
    'stockAdjustments.post', 'stockAdjustments.reverse', 'stockLocations.view', 'stockLocations.viewStock'],
  READ_ONLY: [...workspaceBasics, 'products.view', 'stockLocations.view'],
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
  edit: 'Edit',
  deleteDraft: 'Delete Draft',
  confirm: 'Confirm',
  post: 'Post',
  cancel: 'Cancel',
  reverse: 'Reverse',
  activate: 'Activate',
  deactivate: 'Deactivate',
  setDefault: 'Set Default',
  assignUsers: 'Assign Users',
  viewStock: 'View Stock',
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
  stockTransfers: ['stockTransfers.view', 'stockTransfers.create', 'stockTransfers.editDraft', 'stockTransfers.import', 'stockTransfers.confirm', 'stockTransfers.post', 'stockTransfers.cancel', 'stockTransfers.reverse', 'stockTransfers.discrepancy'],
  creditNotes: ['creditNotes.view'],
  debitNotes: ['debitNotes.view'],
  outstanding: ['outstanding.customerBalance', 'outstanding.supplierBalance'],
  banking: ['banking.view', 'banking.editDraft', 'banking.post', 'banking.reverse', 'banking.manageSettings', 'banking.viewCashBalance', 'banking.viewBankBalance'],
  accounts: ['accounts.view'],
  products: ['products.view', 'products.create', 'products.editDraft', 'products.activate', 'products.viewPurchasePrice'],
  customers: ['customers.view', 'customers.create', 'customers.editDraft', 'customers.post', 'customers.activate'],
  suppliers: ['suppliers.view', 'suppliers.create', 'suppliers.editDraft', 'suppliers.activate'],
  priceBooks: ['priceBooks.view','priceBooks.create','priceBooks.import','priceBooks.editDraft','priceBooks.export'],
  stockLocations: [
    'stockLocations.view',
    'stockLocations.create',
    'stockLocations.edit',
    'stockLocations.activate',
    'stockLocations.deactivate',
    'stockLocations.setDefault',
    'stockLocations.assignUsers',
    'stockLocations.viewStock',
    'stockLocations.viewValuation',
    'stockLocations.export',
  ],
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

// Display-only registry for protected operations that are not delegatable.
// This registry is never used to grant permissions or authorize IPC.
export const ADMIN_MATRIX_CAPABILITIES: Capability[] = [
  'branches.create', 'branches.editDraft', 'branches.activate',
  'companyWorkspace.create', 'companyProfile.create', 'users.manageSettings',
  'creditNotes.create', 'creditNotes.post', 'creditNotes.reverse',
  'debitNotes.create', 'debitNotes.post', 'debitNotes.reverse',
];

export const MATRIX_CAPABILITIES: Capability[] = [
  ...new Set([...DELEGATABLE_CAPABILITIES, ...ADMIN_MATRIX_CAPABILITIES]),
];

export type PermissionMatrixCell = {
  state: 'NOT_APPLICABLE' | 'UNAVAILABLE' | 'COMPANY_DISABLED' | 'PROTECTED' |
    'NOT_GRANTED' | 'INHERITED_DENY' | 'EXPLICIT_DENY' | 'ALLOWED';
  checked: boolean;
  editable: boolean;
  reason: string;
};

/** Preview template policy only; user assignments and record/field scopes apply separately. */
export function permissionMatrixCell(
  role: RoleTemplateId,
  capability: Capability,
  policy: Pick<FeatureControlState, 'implemented' | 'disabled' | 'roleDenied' | 'templateDenied'>,
): PermissionMatrixCell {
  const cell = (state: PermissionMatrixCell['state'], checked: boolean, editable: boolean, reason: string): PermissionMatrixCell =>
    ({ state, checked, editable, reason });
  const feature = capability.split('.')[0] as FeatureId;
  const base = ROLE_TEMPLATES[role].baseRole;
  if (!policy.implemented.includes(feature)) return cell('UNAVAILABLE', false, false, 'Module unavailable');
  if (!MATRIX_CAPABILITIES.includes(capability)) return cell('NOT_APPLICABLE', false, false, 'Action is not registered in this matrix');
  if (policy.disabled.includes(feature)) {
    // Match the existing backend's historical read exceptions for administrators.
    const historicalRead = base === 'ADMIN' && ['salesInvoices.view', 'salesReturns.view', 'purchase.view'].includes(capability);
    return cell('COMPANY_DISABLED', historicalRead, false, historicalRead ? 'Administrator historical read retained' : 'Disabled at company level');
  }
  if (base === 'ADMIN') return cell('PROTECTED', true, false, 'Existing administrator access; read-only preview');
  if (ADMIN_MATRIX_CAPABILITIES.includes(capability)) return cell('PROTECTED', false, false, 'Administrator-only action');
  if (role !== base && policy.roleDenied[base]?.includes(capability)) return cell('INHERITED_DENY', false, false, 'Blocked by base role');
  const denied = role === 'BANKING' || role === 'ORDER_CREATION' ? policy.roleDenied[role] : policy.templateDenied[role];
  if (denied?.includes(capability)) return cell('EXPLICIT_DENY', false, true, 'Explicitly denied');
  if (!templateCapabilities(role).includes(capability)) return cell('NOT_GRANTED', false, false, 'Not granted by this template; use a custom role for supported additional actions');
  if (capability === 'branches.view') return cell('PROTECTED', true, false, 'Required workspace capability');
  return cell('ALLOWED', true, true, 'Allowed by template policy');
}

/** The overview is a single financial projection. Only release it with all source grants. */
export const overviewPermissions: readonly Capability[] = [
  'stockTransfers.view', 'stockLocations.view', 'stockLocations.viewValuation',
  'dashboard.view', 'reports.view', 'reports.viewFinancialReports', 'reports.viewProfitMargin',
  'reports.viewStockValuation', 'salesOrders.view', 'salesInvoices.view', 'salesReturns.view',
  'purchase.view', 'products.viewPurchasePrice', 'inventory.view', 'inventory.viewValuation',
  'customers.view', 'suppliers.view', 'outstanding.customerBalance', 'outstanding.supplierBalance',
  'banking.view', 'banking.viewCashBalance', 'banking.viewBankBalance',
];

/** Bulk jobs can update existing records. Types without a scoped writer remain protected. */
export const masterImportPermissions = {
  PRODUCT: ['products.view', 'products.create', 'products.editDraft', 'products.activate', 'products.viewPurchasePrice'],
  PRODUCT_BARCODE: ['products.view', 'products.editDraft'],
  UNIT: ['products.view', 'products.create', 'products.editDraft'],
  SUPPLIER: ['suppliers.view', 'suppliers.create', 'suppliers.editDraft', 'suppliers.activate', 'outstanding.supplierBalance'],
  OPENING_STOCK: ['inventory.view', 'inventory.post', 'inventory.viewValuation', 'products.view'],
} as const satisfies Partial<Record<import('../types/import').ImportType, readonly Capability[]>>;

export function allowedMasterImport(type: unknown, has: (right: Capability) => boolean) {
  return typeof type === 'string' && Object.hasOwn(masterImportPermissions, type) &&
    has('import.import') && masterImportPermissions[type as keyof typeof masterImportPermissions].every(has);
}

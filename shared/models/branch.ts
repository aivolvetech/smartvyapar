export type BranchType = 'MAIN' | 'BRANCH' | 'WAREHOUSE' | 'DEPOT' | 'RETAIL';

export type StockLocationType =
  | 'GODOWN'
  | 'WAREHOUSE'
  | 'RETAIL_OUTLET'
  | 'RETURN_LOCATION'
  | 'DAMAGED_LOCATION'
  | 'QUARANTINE_LOCATION'
  | 'OTHER'
  | 'STORE'
  | 'SHOWROOM'
  | 'DAMAGED'
  | 'TRANSIT';

export const STOCK_LOCATION_TYPES: readonly {
  value: StockLocationType;
  label: string;
  sellable: boolean;
  defaultCapabilities: {
    allowSales: boolean;
    allowPurchaseReceipt: boolean;
    allowSalesReturn: boolean;
    allowStockAdjustment: boolean;
  };
}[] = [
  {
    value: 'GODOWN',
    label: 'Godown',
    sellable: true,
    defaultCapabilities: { allowSales: true, allowPurchaseReceipt: true, allowSalesReturn: true, allowStockAdjustment: true },
  },
  {
    value: 'WAREHOUSE',
    label: 'Warehouse',
    sellable: true,
    defaultCapabilities: { allowSales: true, allowPurchaseReceipt: true, allowSalesReturn: true, allowStockAdjustment: true },
  },
  {
    value: 'RETAIL_OUTLET',
    label: 'Retail Outlet',
    sellable: true,
    defaultCapabilities: { allowSales: true, allowPurchaseReceipt: false, allowSalesReturn: true, allowStockAdjustment: true },
  },
  {
    value: 'RETURN_LOCATION',
    label: 'Return Stock Location',
    sellable: true,
    defaultCapabilities: { allowSales: false, allowPurchaseReceipt: false, allowSalesReturn: true, allowStockAdjustment: true },
  },
  {
    value: 'DAMAGED_LOCATION',
    label: 'Damaged Stock Location',
    sellable: false,
    defaultCapabilities: { allowSales: false, allowPurchaseReceipt: false, allowSalesReturn: false, allowStockAdjustment: true },
  },
  {
    value: 'QUARANTINE_LOCATION',
    label: 'Quarantine Stock Location',
    sellable: false,
    defaultCapabilities: { allowSales: false, allowPurchaseReceipt: false, allowSalesReturn: false, allowStockAdjustment: true },
  },
  {
    value: 'OTHER',
    label: 'Other',
    sellable: true,
    defaultCapabilities: { allowSales: true, allowPurchaseReceipt: true, allowSalesReturn: true, allowStockAdjustment: true },
  },
];

export const NON_SELLABLE_LOCATION_TYPES: ReadonlySet<StockLocationType> = new Set([
  'DAMAGED_LOCATION',
  'QUARANTINE_LOCATION',
  'DAMAGED',
  'TRANSIT',
]);

export function isSellableLocationType(locationType: StockLocationType): boolean {
  return !NON_SELLABLE_LOCATION_TYPES.has(locationType);
}

export interface BranchProfile {
  manager?: string;
  gstNumber?: string;
  stateCode?: string;
  pinCode?: string;
  country?: string;
}

export interface Branch {
  profile?: BranchProfile;
  id: string;
  shopId: string;
  code: string;
  name: string;
  branchType: BranchType;
  isActive: boolean;
  isDefault: boolean;
  phone: string | null;
  email: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  locationCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StockLocation {
  id: string;
  shopId: string;
  branchId: string;
  branchName?: string;
  branchCode?: string;
  code: string;
  name: string;
  locationType: StockLocationType;
  description: string | null;
  address: string | null;
  contactPerson: string | null;
  contactNumber: string | null;
  isDefault: boolean;
  allowSales: boolean;
  allowPurchaseReceipt: boolean;
  allowSalesReturn: boolean;
  allowStockAdjustment: boolean;
  isActive: boolean;
  stockQuantity?: number;
  stockValue?: number;
  productCount?: number;
  assignedUserCount?: number;
  createdBy: string | null;
  createdAt: string;
  modifiedBy: string | null;
  updatedAt: string;
  version: number;
}

export interface StockLocationFilter {
  branchId?: string | 'ALL';
  locationType?: StockLocationType | 'ALL';
  status?: 'ALL' | 'ACTIVE' | 'INACTIVE';
  search?: string;
}

export interface StockLocationCreateInput {
  branchId: string;
  code: string;
  name: string;
  locationType?: StockLocationType;
  description?: string | null;
  address?: string | null;
  contactPerson?: string | null;
  contactNumber?: string | null;
  isDefault?: boolean;
  allowSales?: boolean;
  allowPurchaseReceipt?: boolean;
  allowSalesReturn?: boolean;
  allowStockAdjustment?: boolean;
}

export interface StockLocationUpdateInput {
  code?: string;
  name?: string;
  locationType?: StockLocationType;
  description?: string | null;
  address?: string | null;
  contactPerson?: string | null;
  contactNumber?: string | null;
  isDefault?: boolean;
  allowSales?: boolean;
  allowPurchaseReceipt?: boolean;
  allowSalesReturn?: boolean;
  allowStockAdjustment?: boolean;
  version?: number;
}

export interface StockLocationAssignedUser {
  userId: string;
  username: string;
  fullName: string | null;
  role: string;
  isActive: boolean;
}

export interface StockLocationInventoryItem {
  productId: string;
  productCode: string;
  productName: string;
  unitShortName: string;
  onHandQuantity: number;
  stockValue: number;
  lastMovementAt: string | null;
}

export interface StockLocationDetail {
  location: StockLocation;
  assignedUsers: StockLocationAssignedUser[];
  inventorySummary: StockLocationInventoryItem[];
  auditEvents: { id: number; action: string; actor: string | null; occurredAt: string; details: string | null }[];
}

export interface BranchFilter {
  search?: string;
  status?: 'ALL' | 'ACTIVE' | 'INACTIVE';
  branchType?: BranchType | 'ALL';
}

export interface BranchCreateInput {
  profile?: BranchProfile;
  code: string;
  name: string;
  branchType?: BranchType;
  isDefault?: boolean;
  phone?: string | null;
  email?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
}

export interface BranchUpdateInput {
  profile?: BranchProfile;
  code?: string;
  name?: string;
  branchType?: BranchType;
  isDefault?: boolean;
  phone?: string | null;
  email?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
}

export interface BranchContextState {
  shopId: string;
  companyName: string;
  activeBranchId: string;
  isAllBranches: boolean;
  activeBranch: Branch | null;
  operationalBranchId: string | null;
  activeLocationId: string;
  isAllLocations: boolean;
  activeLocation: StockLocation | null;
  canSelectAllLocations: boolean;
  branches: Branch[];
  locations: StockLocation[];
  canSelectAllBranches: boolean;
  supportsLegacyOperations?: boolean;
}

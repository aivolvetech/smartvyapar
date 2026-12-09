export type BranchType = 'MAIN' | 'BRANCH' | 'WAREHOUSE' | 'DEPOT' | 'RETAIL';

export type StockLocationType = 'GODOWN' | 'STORE' | 'SHOWROOM' | 'DAMAGED' | 'TRANSIT';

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
  code: string;
  name: string;
  locationType: StockLocationType;
  isActive: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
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
  branches: Branch[];
  locations: StockLocation[];
  canSelectAllBranches: boolean;
  supportsLegacyOperations?: boolean;
}

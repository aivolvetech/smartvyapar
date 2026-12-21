import type { StandardRoleId } from './standard-role-migration';
import type { Capability, RoleTemplateId } from './feature-control';

export type DmsRole = 'ADMIN' | 'BANKING' | 'ORDER_CREATION';

export const USER_PROFILE_FIELDS = {
  fullName: 'Full name', employeeCode: 'Employee code', email: 'Email', mobile: 'Mobile number',
} as const;
export type DmsUserProfileField = keyof typeof USER_PROFILE_FIELDS;
export const SALES_ORDER_VISIBILITY = ['COMPANY', 'OWN', 'CUSTOMERS', 'TEAM'] as const;
export type SalesOrderVisibility = typeof SALES_ORDER_VISIBILITY[number];
export type DmsUserProfile = Partial<Record<DmsUserProfileField, string>> & {
  ownSalesOrdersOnly?: boolean;
  salesOrderVisibility?: SalesOrderVisibility;
  assignedBankAccountsOnly?: boolean;
  assignedStockLocationsOnly?: boolean;
  roleTemplate?: RoleTemplateId;
};

export interface DmsUserActivity {
  id: number;
  action: 'CREATED' | 'UPDATED' | 'PASSWORD_RESET';
  actor: string;
  occurredAt: string;
}

export interface DmsUserSummary {
  activity?: DmsUserActivity[];
  userId: string;
  customRoleId: string | null;
  managerId: string | null;
  deniedPermissions: Capability[];
  createdAt: string | null;
  updatedAt: string | null;
  profile: DmsUserProfile;
  branchIds: string[];
  assignedRetailers?: {id:string;customerCode:string;name:string;city:string|null}[];
  customerCodes: string[];
  bankAccountIds: string[];
  stockLocationIds: string[];
  defaultBranchId: string | null;
  username: string;
  role: DmsRole;
  isActive: boolean;
}

export type DmsUserRequest = { action: 'list'; activityFor?: string }
  | { action: 'mapRetailers'; userIds: string[]; customerIds: string[]; operation: 'add' | 'remove' }
  | { action: 'create'; username: string; role: DmsRole; password: string; isActive?: boolean; profile?: DmsUserProfile; branchIds?: string[]; defaultBranchId?: string | null; customRoleId?: string | null; managerId?: string | null; deniedPermissions?: Capability[]; customerCodes?: string[]; bankAccountIds?: string[]; stockLocationIds?: string[] }
  | { action: 'update'; username: string; role: DmsRole; isActive: boolean; profile?: DmsUserProfile; branchIds?: string[]; defaultBranchId?: string | null; customRoleId?: string | null; managerId?: string | null; deniedPermissions?: Capability[]; customerCodes?: string[]; bankAccountIds?: string[]; stockLocationIds?: string[] }
  | { action: 'reset'; username: string; password: string };

export interface DmsSession {
  enabled: boolean;
  needsAdministrator?: boolean;
  demo?: boolean;
  loginDiagnostics?: {databaseState: import('../database/database-status').DatabaseStatus; version: string};
  effectiveCapabilities?: Capability[];
  user: { standardRole?: StandardRoleId; policyRevision?: number; proposedStandardRole?: StandardRoleId | null; stagedStandardRole?: StandardRoleId | null; userId: string; roleTemplate: RoleTemplateId; customRoleId: string | null; customRoleName?: string; salesOrderVisibility?: SalesOrderVisibility; assignedBankAccountsOnly?: boolean; assignedStockLocationsOnly?: boolean; username: string; role: DmsRole; mustChangePassword: boolean } | null;
}

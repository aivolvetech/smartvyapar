import { DELEGATABLE_CAPABILITIES, type Capability, type FeatureId, type RoleTemplateId } from './feature-control';
import type { StandardRoleId } from './standard-role-migration';
import type { StandardRolePolicyDraft } from './standard-role-policy';

export const storageTemplate: Record<StandardRoleId, RoleTemplateId> = {
  COMPANY_OWNER: 'COMPANY_OWNER', COMPANY_ADMIN: 'COMPANY_ADMIN', BRANCH_MANAGER_ADMIN: 'BRANCH_ADMIN',
  BRANCH_SALES_USER: 'SALESPERSON', BRANCH_ACCOUNTING_USER: 'ACCOUNTANT',
};
export const isManagement = (role?: StandardRoleId | null) => role === 'COMPANY_OWNER' || role === 'COMPANY_ADMIN';
export const accessRights: Capability[] = [
  ...DELEGATABLE_CAPABILITIES.filter(right => !['application.view','branches.view','stockLocations.assignUsers'].includes(right)),
  'salesOrders.viewAll', 'salesOrders.modifyAll', 'branches.create', 'branches.editDraft', 'branches.activate',
  'companyProfile.create', 'companyWorkspace.create', 'creditNotes.create', 'creditNotes.post', 'creditNotes.reverse',
  'debitNotes.create', 'debitNotes.post', 'debitNotes.reverse',
];
export type AccessRequest = { action: 'review' } | {action:'enrollOwner'; password:string} | {action:'recoverDemoOwner'; username:string; administratorPassword:string; password:string} | {
  action: 'activate'; expectedRevision: number; review: string; assignments: Record<string, StandardRoleId>;
} | {action:'save'; target:StandardRoleId; permissions:Capability[]; expectedRevision:number}
  | {action:'repairRestrictions';expectedRevision:number;review:string;selections:Record<string,Capability[]>}
  | {action:'rollbackRestrictions';expectedRevision:number;review:string;eventId:number}
  | {action:'modules'; disabled:FeatureId[]; expectedRevision:number};
export interface AccessReview {
  active: boolean;
  ownerEnrollmentAvailable?: boolean;
  ownerUsername?: string;
  demoOwnerRecoveryAvailable?: boolean;
  reviewed: StandardRoleId[];
  policy: StandardRolePolicyDraft;
  disabled: FeatureId[];
  review: string;
  restrictions?: RestrictionReview;
  accounts: {userId:string; username:string; role:StandardRoleId|null; previous:string; administrative:boolean}[];
}

export function supportedFor(role: StandardRoleId) {
  return accessRights.filter(right => isManagement(role) || (right !== 'priceBooks.create' && right !== 'priceBooks.import' && right !== 'priceBooks.editDraft' &&
    !['branches','companyWorkspace','companyProfile','data'].includes(right.split('.')[0]) ||
    right === 'companyProfile.view' || right === 'data.export'));
}

export interface DashboardFacts {
  year:number;
  fullOverview?:boolean;
  draft?:number;
  cancelled?:number;
  orderMonths?:{month:number;total:number;draft:number;confirmed:number;invoiced:number;cancelled:number}[];
  recentOrders?:{id:string;reference:string;retailerName:string;orderDate:string;status:string;totalPaise:number}[];

  activeUsers?:number;
  orders?:number;
  confirmed?:number;
  invoiced?:number;
  lowStock?:number;
  outOfStock?:number;
  receivable?:number;
  payable?:number;
  cash?:number;
  bank?:number;
}

/** Existing administrators retain their exact administrative identity at cutover. */
export function migrationRoleOptions(account: AccessReview['accounts'][number]): StandardRoleId[] {
  if (account.administrative) return account.previous === 'COMPANY_OWNER' ? ['COMPANY_OWNER'] : account.previous === 'COMPANY_ADMIN' ? ['COMPANY_ADMIN'] : [];
  return ['BRANCH_MANAGER_ADMIN','BRANCH_SALES_USER','BRANCH_ACCOUNTING_USER'];
}

export interface RestrictionReview {
  users:{userId:string;username:string;role:StandardRoleId|null;active:boolean;branchIds:string[];locationIds:string[];visibility?:string;roleGrants:Capability[];denied:Capability[];explicit:Capability[];ambiguous:Capability[];effective:Capability[];afterApproved:Capability[]}[];
  rollbackEvents:{id:number;occurredAt:string}[];
}

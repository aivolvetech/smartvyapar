import type { RoleTemplateId, Capability } from './feature-control';

/**
 * Target role identities for the replacement authorization system.
 * Migration planning only: this module does not grant access or mutate a user.
 * The legacy runtime must be removed at the verified cutover, not bypassed here.
 */
export const STANDARD_ROLES = {
  COMPANY_OWNER: 'Company Owner',
  COMPANY_ADMIN: 'Company Admin',
  BRANCH_MANAGER_ADMIN: 'Branch Manager Admin',
  BRANCH_SALES_USER: 'Branch Sales User',
  BRANCH_ACCOUNTING_USER: 'Branch Accounting User',
} as const;

export type StandardRoleId = keyof typeof STANDARD_ROLES;

const proposedRoleByLegacyTemplate: Partial<Record<RoleTemplateId, StandardRoleId>> = {
  COMPANY_OWNER: 'COMPANY_OWNER',
  COMPANY_ADMIN: 'COMPANY_ADMIN',
  BRANCH_ADMIN: 'BRANCH_MANAGER_ADMIN',
  SALESPERSON: 'BRANCH_SALES_USER',
  ORDER_CREATION: 'BRANCH_SALES_USER',
  BANKING: 'BRANCH_ACCOUNTING_USER',
  ACCOUNTANT: 'BRANCH_ACCOUNTING_USER',
};

/** Proposed identity only; never authorizes a live operation. */
export function proposedStandardRole(template: RoleTemplateId, customRoleId: string | null): StandardRoleId | null {
  if (customRoleId !== null || !Object.hasOwn(proposedRoleByLegacyTemplate, template)) return null;
  return proposedRoleByLegacyTemplate[template] ?? null;
}

export interface LegacyRoleSnapshot {
  userId: string;
  template: RoleTemplateId;
  customRoleId: string | null;
  effectiveCapabilities: readonly Capability[];
  /** Existing ADMIN sessions are unrestricted, not equivalent to an empty grant list. */
  unrestrictedAdministrator: boolean;
}

export type RoleMigrationAssessment =
  | { status: 'REVIEW_REQUIRED'; userId: string; proposedRole?: StandardRoleId; reason: string }
  | { status: 'NO_ADDITIONAL_GRANTS'; userId: string; proposedRole: StandardRoleId };

/**
 * Pure preflight. Scope equivalence (branch, location, sharing, sensitive fields),
 * action dependencies and owner enrollment must also be verified before cutover.
 */
export function assessRoleMigration(
  user: LegacyRoleSnapshot,
  targetGrants: Readonly<Partial<Record<StandardRoleId, readonly Capability[]>>>,
): RoleMigrationAssessment {
  const proposedRole = Object.hasOwn(proposedRoleByLegacyTemplate, user.template) ? proposedRoleByLegacyTemplate[user.template] : undefined;
  const review = (reason: string): RoleMigrationAssessment => ({
    status: 'REVIEW_REQUIRED', userId: user.userId, proposedRole, reason,
  });
  if (!proposedRole) return review('Legacy template requires explicit role mapping.');
  if (user.unrestrictedAdministrator) return review('Administrative authority requires explicit review.');
  if (user.customRoleId !== null) return review('Custom role requires explicit permission reconciliation.');
  const grants = targetGrants[proposedRole];
  if (!grants) return review('Target template has not been configured.');
  const previous = new Set(user.effectiveCapabilities);
  if (grants.some(grant => !previous.has(grant))) {
    return review('Target template would introduce additional grants.');
  }
  return { status: 'NO_ADDITIONAL_GRANTS', userId: user.userId, proposedRole };
}

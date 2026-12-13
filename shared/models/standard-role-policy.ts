import type { Capability, FeatureId } from './feature-control';
import { STANDARD_ROLES, type StandardRoleId } from './standard-role-migration';
import { validateStandardRoleUpdate, type StandardRoleGrants } from './standard-role-permissions';

export const STANDARD_ROLE_DRAFT_KEY = 'standardRolePolicyDraft';
export interface StandardRolePolicyDraft {
  version: 1;
  revision: number;
  grants: StandardRoleGrants;
}

export function emptyStandardRoleDraft(): StandardRolePolicyDraft {
  return { version: 1, revision: 0, grants: {
    COMPANY_OWNER: [], COMPANY_ADMIN: [], BRANCH_MANAGER_ADMIN: [],
    BRANCH_SALES_USER: [], BRANCH_ACCOUNTING_USER: [],
  } };
}

export function decodeStandardRoleDraft(value: unknown, supported: readonly Capability[]): StandardRolePolicyDraft {
  if (value === undefined) return emptyStandardRoleDraft();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid role policy.');
  const draft = value as StandardRolePolicyDraft;
  if (draft.version !== 1 || !Number.isSafeInteger(draft.revision) || draft.revision < 0 ||
      !draft.grants || typeof draft.grants !== 'object' || Array.isArray(draft.grants) ||
      Object.keys(draft.grants).length !== Object.keys(STANDARD_ROLES).length) {
    throw new Error('Invalid role policy.');
  }
  const grants = {} as Record<StandardRoleId, Capability[]>;
  for (const role of Object.keys(STANDARD_ROLES) as StandardRoleId[]) {
    if (!Object.hasOwn(draft.grants, role)) throw new Error('Missing role configuration.');
    grants[role] = validateStandardRoleUpdate('COMPANY_OWNER', role, draft.grants[role], supported);
  }
  return { version: 1, revision: draft.revision, grants };
}

export interface StandardPermissionContext {
  role: StandardRoleId;
  active: boolean;
  mustChangePassword: boolean;
  disabledFeatures: readonly FeatureId[];
  deniedCapabilities: readonly Capability[];
}

/** Operational grants only. Never replaces branch, record, field or transaction authorization.
 * Not connected to live authorization until migration and cutover are verified.
 */
export function resolveStandardModuleCapabilities(
  draft: StandardRolePolicyDraft, context: StandardPermissionContext,
  supported: readonly Capability[],
): Capability[] {
  if (!context.active || context.mustChangePassword || !Object.hasOwn(STANDARD_ROLES, context.role)) return [];
  const selected = new Set(draft.grants[context.role] ?? []);
  const registry = new Set(supported);
  const disabled = new Set(context.disabledFeatures);
  const denied = new Set(context.deniedCapabilities);
  const basic = (right: Capability) => registry.has(right) && selected.has(right) &&
    !denied.has(right) && !disabled.has(right.split('.')[0] as FeatureId);
  return [...registry].filter(right => {
    if (!basic(right)) return false;
    const feature = right.split('.')[0];
    const view = `${feature}.view` as Capability;
    if (right !== view && registry.has(view) && !basic(view)) return false;
    if (right.endsWith('.modifyAll') && !basic(`${feature}.viewAll` as Capability)) return false;
    return true;
  }).sort();
}

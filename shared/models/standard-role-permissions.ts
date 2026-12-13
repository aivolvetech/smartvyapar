import { STANDARD_ROLES, type StandardRoleId } from './standard-role-migration';
import type { Capability, FeatureId } from './feature-control';

/** Draft policy model. Not an IPC authorization decision until backend integration. */
export type StandardRoleGrants = Readonly<Record<StandardRoleId, readonly Capability[]>>;
export type StandardPermissionColumn = 'read' | 'create' | 'edit' | 'delete' | 'viewAll' | 'modifyAll' | 'additional';
export interface StandardPermissionCell {
  capability: Capability;
  column: StandardPermissionColumn;
  checked: boolean;
}
const columns: Readonly<Record<string, StandardPermissionColumn>> = {
  view: 'read', create: 'create', edit: 'edit', editDraft: 'edit',
  delete: 'delete', deleteDraft: 'delete', viewAll: 'viewAll', modifyAll: 'modifyAll',
};

export function standardPermissionRows(
  supported: readonly Capability[], grants: readonly Capability[],
): { feature: FeatureId; cells: StandardPermissionCell[] }[] {
  const grouped = new Map<FeatureId, StandardPermissionCell[]>();
  const selected = new Set(grants);
  for (const capability of new Set(supported)) {
    const [feature, action] = capability.split('.') as [FeatureId, string];
    const cells = grouped.get(feature) ?? [];
    cells.push({ capability, column: Object.hasOwn(columns, action) ? columns[action] : 'additional', checked: selected.has(capability) });
    grouped.set(feature, cells);
  }
  return Array.from(grouped, ([feature, cells]) => ({ feature, cells }));
}

/** Only the authenticated backend may supply actor and supported registry.
 * Admin cannot edit its own role or Owner permissions. Owner recovery authority
 * is separate from editable operational permissions.
 */
export function validateStandardRoleUpdate(
  actor: StandardRoleId, target: StandardRoleId, requested: readonly Capability[],
  supported: readonly Capability[],
): Capability[] {
  if (!Object.hasOwn(STANDARD_ROLES, actor) || !Object.hasOwn(STANDARD_ROLES, target)) {
    throw new Error('Unknown standard role.');
  }
  if (actor !== 'COMPANY_OWNER' && (actor !== 'COMPANY_ADMIN' ||
      target === 'COMPANY_OWNER' || target === 'COMPANY_ADMIN')) {
    throw new Error('Role configuration is not authorized.');
  }
  const registry = new Set(supported);
  if (!Array.isArray(requested) || requested.some(capability => !registry.has(capability))) {
    throw new Error('Unsupported permission.');
  }
  const selected = new Set(requested);
  for (const capability of selected) {
    const feature = capability.split('.')[0];
    const view = `${feature}.view` as Capability;
    if (capability !== view && registry.has(view) && !selected.has(view)) {
      throw new Error('Grant the module read permission before granting its actions.');
    }
    if (capability.endsWith('.modifyAll')) {
      const viewAll = `${feature}.viewAll` as Capability;
      if (!registry.has(viewAll) || !selected.has(viewAll)) {
        throw new Error('Modify All requires View All.');
      }
    }
  }
  return [...selected].sort();
}

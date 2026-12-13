import type { Capability } from './feature-control';
import type { StandardRoleId } from './standard-role-migration';

export interface RuntimeGrantComparison {
  proposedRole: StandardRoleId;
  added: Capability[];
  removed: Capability[];
  retained: Capability[];
  requiresReview: boolean;
}

/** Capability comparison only: equality does not certify record or field scope. */
export function compareRuntimeGrants(
  proposedRole: StandardRoleId,
  legacy: readonly Capability[],
  target: readonly Capability[],
  requiresManualReview = false,
): RuntimeGrantComparison {
  const before = new Set(legacy);
  const after = new Set(target);
  const added = [...after].filter(right => !before.has(right)).sort();
  const removed = [...before].filter(right => !after.has(right)).sort();
  const retained = [...after].filter(right => before.has(right)).sort();
  return { proposedRole, added, removed, retained,
    requiresReview: requiresManualReview || added.length > 0 || removed.length > 0 };
}

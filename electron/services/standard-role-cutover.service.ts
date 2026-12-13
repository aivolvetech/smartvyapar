import { inspectStandardOperationalGrants } from './standard-operational-authorization.service';
import { getDmsSession } from './dms-session.service';
import { featureAccessAllowed, readFeaturePolicy } from './feature-control.service';
import { manageStandardRoleDraft } from './standard-role-policy.service';
import { DELEGATABLE_CAPABILITIES, type Capability, type RoleTemplateId } from '../../shared/models/feature-control';
import { getDatabaseConnection } from '../database/database-connection';
import { STANDARD_ROLES, type StandardRoleId } from '../../shared/models/standard-role-migration';
import { resolveStandardModuleCapabilities } from '../../shared/models/standard-role-policy';
import { compareRuntimeGrants } from '../../shared/models/standard-role-cutover';

/**
 * Backend-only assessment of the authenticated caller. Does not change permissions,
 * roles, sessions, or data. No IPC handler exposes this until the settings UI is ready.
 * The existing IPC, field and record-scope gates remain authoritative.
 */
export function inspectOwnStandardRoleCutover(senderId: number, proposedRole: StandardRoleId) {
  const user = getDmsSession(senderId).user;
  if (!user || user.mustChangePassword || !Object.hasOwn(STANDARD_ROLES, proposedRole)) {
    throw new Error('Authorized company administrator required.');
  }
  // Revalidates the authenticated administrator against the current database.
  const draft = manageStandardRoleDraft(senderId, { action: 'get' });
  const db = getDatabaseConnection();
  const row = db.prepare('SELECT deniedPermissions FROM DmsUser WHERE userId = ? AND isActive = 1')
    .get(user.userId) as { deniedPermissions: string | null } | undefined;
  if (!row) throw new Error('Account is unavailable.');
  const denied: unknown = row.deniedPermissions ? JSON.parse(row.deniedPermissions) : [];
  if (!Array.isArray(denied) || denied.some(right => typeof right !== 'string' || !DELEGATABLE_CAPABILITIES.includes(right as Capability))) {
    throw new Error('Account permissions are invalid.');
  }
  const supported = DELEGATABLE_CAPABILITIES;
  const legacy = supported.filter(right => featureAccessAllowed(user, right));
  const target = resolveStandardModuleCapabilities(draft, {
    role: proposedRole, active: true, mustChangePassword: user.mustChangePassword,
    disabledFeatures: readFeaturePolicy().disabled, deniedCapabilities: denied as Capability[],
  }, supported);
  const scopedCandidate = proposedRole === user.stagedStandardRole ? inspectStandardOperationalGrants(senderId) : [];
  const currentTemplate: RoleTemplateId = user.roleTemplate;
  return { userId: user.userId, currentTemplate, revision: draft.revision,
    ...compareRuntimeGrants(proposedRole, legacy, target, true),
    scopedCandidate, scopeVerified: false as const, activationAllowed: false as const };
}

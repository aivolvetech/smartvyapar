import { getDatabaseConnection } from '../database/database-connection';
import { StandardRolePolicyRepository } from '../database/repositories/standard-role-policy.repository';
import { DELEGATABLE_CAPABILITIES, type Capability } from '../../shared/models/feature-control';
import type { StandardRoleId } from '../../shared/models/standard-role-migration';
import { getDmsSession, invalidateCompanyPolicySessions } from './dms-session.service';

export type StandardRoleDraftRequest = { action: 'get' } | {
  action: 'save'; target: StandardRoleId; permissions: Capability[]; expectedRevision: number;
};

/** Backend-only draft administration. No IPC or live authorization activation in this phase. */
export function manageStandardRoleDraft(senderId: number, request: StandardRoleDraftRequest) {
  const user = getDmsSession(senderId).user;
  if (!user || user.role !== 'ADMIN' || user.mustChangePassword ||
      (user.roleTemplate !== 'COMPANY_OWNER' && user.roleTemplate !== 'COMPANY_ADMIN')) {
    throw new Error('Company administrator access required.');
  }
  const db = getDatabaseConnection();
  const row = db.prepare('SELECT role, profile, isActive, mustChangePassword FROM DmsUser WHERE userId = ?')
    .get(user.userId) as { role: string; profile: string | null; isActive: number; mustChangePassword: number } | undefined;
  const role = row?.profile ? JSON.parse(row.profile).roleTemplate ?? 'COMPANY_ADMIN' : 'COMPANY_ADMIN';
  if (!row || row.role !== 'ADMIN' || !row.isActive || row.mustChangePassword || role !== user.roleTemplate) {
    throw new Error('Company administrator access required.');
  }
  const shop = db.prepare('SELECT id FROM Shop LIMIT 1').get() as { id: string } | undefined;
  if (!shop) throw new Error('Save the company profile first.');
  const repository = new StandardRolePolicyRepository(db, DELEGATABLE_CAPABILITIES);
  if (request?.action === 'get') return repository.readDraft(shop.id);
  if (request?.action !== 'save') throw new Error('Unknown role policy action.');
  const result = repository.saveDraft(shop.id, { userId: user.userId, role: user.roleTemplate },
    request.target, request.permissions, request.expectedRevision);
  invalidateCompanyPolicySessions();
  return result;
}

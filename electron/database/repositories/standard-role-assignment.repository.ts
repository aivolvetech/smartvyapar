import { ROLE_TEMPLATES, type RoleTemplateId } from '../../../shared/models/feature-control';
import { proposedStandardRole } from '../../../shared/models/standard-role-migration';
import type Database from 'better-sqlite3-multiple-ciphers';

/** Stage identity only; this must never grant operational access. */
export function stageUserStandardRole(db: Database.Database, userId: string): void {
  const row = db.prepare('SELECT role, profile, customRoleId FROM DmsUser WHERE userId = ?').get(userId) as
    { role: string; profile: string | null; customRoleId: string | null } | undefined;
  if (!row) throw new Error('User account unavailable.');
  const profile = row.profile ? JSON.parse(row.profile) : {};
  const template = (profile?.roleTemplate ?? (row.role === 'ADMIN' ? 'COMPANY_ADMIN' : row.role)) as RoleTemplateId;
  const proposed = Object.hasOwn(ROLE_TEMPLATES, template) && ROLE_TEMPLATES[template].baseRole === row.role
    ? proposedStandardRole(template, row.customRoleId) : null;
  db.prepare('UPDATE DmsUser SET standardRoleId = ? WHERE userId = ?').run(proposed,userId);
}

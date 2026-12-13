import { getDatabaseConnection } from '../database/database-connection';
import { StandardRolePolicyRepository } from '../database/repositories/standard-role-policy.repository';
import { DELEGATABLE_CAPABILITIES, type Capability } from '../../shared/models/feature-control';
import { STANDARD_ROLES, type StandardRoleId } from '../../shared/models/standard-role-migration';
import { standardOperationalGrants } from '../../shared/models/standard-operational-authorization';
import { getDmsSession } from './dms-session.service';
import { readFeaturePolicy } from './feature-control.service';

/** Read-only shadow authorization. No renderer-supplied identity and no live cutover. */
export function inspectStandardOperationalGrants(senderId:number): Capability[] {
  const user = getDmsSession(senderId).user;
  if (!user || user.mustChangePassword) return [];
  const db = getDatabaseConnection();
  const row = db.prepare('SELECT standardRoleId,isActive,mustChangePassword,deniedPermissions,customRoleId FROM DmsUser WHERE userId=?').get(user.userId) as
    {standardRoleId:StandardRoleId|null;isActive:number;mustChangePassword:number;deniedPermissions:string|null;customRoleId:string|null} | undefined;
  if (!row || !row.isActive || row.mustChangePassword || row.customRoleId !== null || !row.standardRoleId ||
      row.standardRoleId !== user.stagedStandardRole || !Object.hasOwn(STANDARD_ROLES,row.standardRoleId)) return [];
  const shop = db.prepare('SELECT id FROM Shop LIMIT 1').get() as {id:string}|undefined;
  if (!shop) return [];
  const denied:unknown = row.deniedPermissions ? JSON.parse(row.deniedPermissions) : [];
  if (!Array.isArray(denied) || denied.some(right=>typeof right !== 'string' || !DELEGATABLE_CAPABILITIES.includes(right as Capability))) return [];
  const policy = readFeaturePolicy();
  const draft = new StandardRolePolicyRepository(db,DELEGATABLE_CAPABILITIES).readDraft(shop.id);
  return standardOperationalGrants(draft,{role:row.standardRoleId,active:true,mustChangePassword:false,
    assignedStockLocationsOnly:Boolean(user.assignedStockLocationsOnly),assignedBankAccountsOnly:Boolean(user.assignedBankAccountsOnly),
    visibility:user.salesOrderVisibility},policy.disabled,[...denied as Capability[],...(user.role === 'ADMIN' ? [] : policy.roleDenied[user.role] ?? []),...(policy.templateDenied[user.roleTemplate] ?? [])],DELEGATABLE_CAPABILITIES);
}

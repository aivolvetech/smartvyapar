import { demoOwnerRecoveryAvailable } from './demo-owner-recovery.service';
﻿import { createHash } from 'node:crypto';
import { restrictionReview, reconcileRestrictions, rollbackRestrictions, type VerifiedRestrictionBackup } from './restriction-reconciliation.service';
import { getDatabaseConnection } from '../database/database-connection';
import { resolveSalesOrderScope } from './sales-order-scope.service';
import { getDmsSession, invalidateCompanyPolicySessions, loginCompany } from './dms-session.service';
import { accessRights, supportedFor, isManagement, storageTemplate, type AccessRequest, type AccessReview } from '../../shared/models/live-access';
import { STANDARD_ROLES, type StandardRoleId } from '../../shared/models/standard-role-migration';
import { decodeStandardRoleDraft, emptyStandardRoleDraft, type StandardRolePolicyDraft } from '../../shared/models/standard-role-policy';
import { standardOperationalGrants } from '../../shared/models/standard-operational-authorization';
import { validateStandardRoleUpdate } from '../../shared/models/standard-role-permissions';
import { ROLE_TEMPLATES, type Capability, type FeatureId, type RoleTemplateId } from '../../shared/models/feature-control';
import type { DmsSession, DmsUserProfile } from '../../shared/models/dms-session';

type User = NonNullable<DmsSession['user']>;
type Account = {userId:string; username:string; role:User['role']; profile:string|null; standardRoleId:StandardRoleId|null;
  customRoleId:string|null; customName:string|null; permissions:string|null; customActive:number|null;
  isActive:number; deniedPermissions:string|null; mustChangePassword:number};
type Document = {reviewedRoles?:StandardRoleId[]; disabled?:FeatureId[]; liveAccess?: StandardRolePolicyDraft; reviewedAccess?:StandardRolePolicyDraft;
  roleDenied?: Record<string,Capability[]>; templateDenied?: Record<string,Capability[]>};

function company() {
  const row = getDatabaseConnection().prepare('SELECT s.id, p.policy FROM Shop s LEFT JOIN DmsFeaturePolicy p ON p.shopId=s.id ORDER BY s.rowid LIMIT 1')
    .get() as {id:string;policy:string|null}|undefined;
  const doc: Document = JSON.parse(row?.policy ?? '{}');
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('Invalid company policy.');
  return {id:row?.id, doc};
}

export function activePolicy(doc = company().doc) {
  return Object.hasOwn(doc,'liveAccess') ? decodeStandardRoleDraft(doc.liveAccess,accessRights) : undefined;
}

function accounts() {
  return getDatabaseConnection().prepare(`SELECT u.userId,u.username,u.role,u.profile,u.standardRoleId,u.customRoleId,
    r.name customName,r.permissions,r.isActive customActive,u.isActive,u.deniedPermissions,u.mustChangePassword
    FROM DmsUser u LEFT JOIN DmsCustomRole r ON r.id=u.customRoleId AND r.shopId=(SELECT id FROM Shop LIMIT 1)
    ORDER BY u.userId`).all() as Account[];
}
function previousTemplate(row:Account):RoleTemplateId {
  const profile:DmsUserProfile = JSON.parse(row.profile ?? '{}');
  return profile.roleTemplate ?? (row.role === 'ADMIN' ? 'COMPANY_ADMIN' : row.role);
}

/** Undefined selects the pre-cutover runtime. An active policy always returns a list, even on identity mismatch. */
export function liveRights(user:User): Capability[] | undefined {
  const {doc} = company();
  const policy = activePolicy(doc);
  if (!policy) return user.standardRole ? [] : undefined;
  const role = user.standardRole;
  if (!role || user.mustChangePassword || user.customRoleId || user.policyRevision !== policy.revision ||
      storageTemplate[role] !== user.roleTemplate || ROLE_TEMPLATES[user.roleTemplate].baseRole !== user.role) return [];
  const row = getDatabaseConnection().prepare(`SELECT deniedPermissions FROM DmsUser WHERE userId=? AND standardRoleId=?
    AND role=? AND customRoleId IS NULL AND isActive=1 AND mustChangePassword=0`).get(user.userId,role,user.role) as
    {deniedPermissions:string|null}|undefined;
  if (!row) return [];
  const denied:Capability[] = JSON.parse(row.deniedPermissions ?? '[]');
  if (!Array.isArray(denied)) return [];
  const disabled = doc.disabled ?? [];
  const rights = standardOperationalGrants(policy, {role,active:true,mustChangePassword:false,
    assignedStockLocationsOnly:!!user.assignedStockLocationsOnly,assignedBankAccountsOnly:!!user.assignedBankAccountsOnly,
    visibility:user.salesOrderVisibility},disabled,denied,accessRights);
  // A verified company admin maintains the company location directory even when
  // transaction locations are restricted. No valuation, export or inventory grants.
  if (role==='COMPANY_ADMIN' && !disabled.includes('stockLocations') && !denied.includes('stockLocations.view')) {
    const management:Capability[]=['stockLocations.view','stockLocations.edit','stockLocations.create',
      'stockLocations.activate','stockLocations.deactivate','stockLocations.setDefault'];
    for (const right of management) if (!denied.includes(right) && !rights.includes(right)) rights.push(right);
  }
  // Dashboard entry is safe without financial aggregates. Individual queries enforce their own audience.
  if (policy.grants[role].includes('dashboard.view') && !disabled.includes('dashboard') && !denied.includes('dashboard.view')
      && !user.assignedStockLocationsOnly && !user.assignedBankAccountsOnly && !rights.includes('dashboard.view')) rights.push('dashboard.view');
  if (!isManagement(role)) {
    for (const right of [...rights]) {
      if (['branches','companyWorkspace','companyProfile','data'].includes(right.split('.')[0]) &&
          right !== 'companyProfile.view' && right !== 'data.export') rights.splice(rights.indexOf(right),1);
    }
  }
  rights.push('branches.view','application.view');
  if (isManagement(role)) rights.push('users.manageSettings');
  return rights;
}

function reconcile(row:Account, role:StandardRoleId, _policy:StandardRolePolicyDraft, _doc:Document) {
  const old = previousTemplate(row);
  if (!Object.hasOwn(STANDARD_ROLES,role) || !Object.hasOwn(ROLE_TEMPLATES,old) ||
      ROLE_TEMPLATES[old].baseRole !== row.role || (row.role === 'ADMIN') !== isManagement(role) ||
      (isManagement(role) && old !== role)) throw new Error('Administrative identity cannot change during migration.');
  const profile:DmsUserProfile = JSON.parse(row.profile ?? '{}');
  const roleTemplate = storageTemplate[role];
  const visibility = row.role === 'ADMIN' ? 'COMPANY' : profile.salesOrderVisibility ??
    (profile.ownSalesOrdersOnly || old === 'SALESPERSON' || (row.role === 'BANKING' && row.customRoleId) ? 'OWN' :
      old === 'SALES_MANAGER' ? 'TEAM' : 'COMPANY');
  // A missing legacy grant is not a user restriction. Reviewed role grants are authoritative.
  // Preserve actual per-user denies; legacy role/template rules belong to the retired role configuration.
  const denied = new Set<Capability>(JSON.parse(row.deniedPermissions ?? '[]'));
  if (row.customRoleId && !row.permissions) throw new Error('Resolve the missing role before migration.');
  if (row.customRoleId && !Array.isArray(JSON.parse(row.permissions!))) throw new Error('Invalid legacy permissions.');
  getDatabaseConnection().prepare(`UPDATE DmsUser SET role=?,profile=?,customRoleId=NULL,deniedPermissions=?,isActive=? WHERE userId=?`)
    .run(ROLE_TEMPLATES[roleTemplate].baseRole,JSON.stringify({...profile,roleTemplate,salesOrderVisibility:visibility}),
      JSON.stringify([...denied]),row.customRoleId && !row.customActive ? 0 : row.isActive,row.userId);
  // Legacy identity trigger clears the staging field. Persist the reviewed assignment last.
  getDatabaseConnection().prepare('UPDATE DmsUser SET standardRoleId=? WHERE userId=?').run(role,row.userId);
}

export function manageAccess(senderId:number, request:AccessRequest, backup?:VerifiedRestrictionBackup):AccessReview {
  const db = getDatabaseConnection();
  const result = db.transaction(() => {
    const actor = getDmsSession(senderId).user;
    const {id,doc} = company();
    if (!id || !actor || actor.role !== 'ADMIN' || actor.mustChangePassword) throw new Error('Company administrator required.');
    const rows = accounts();
    const self = rows.find(r=>r.userId===actor.userId);
    const live = activePolicy(doc);
    if (!self?.isActive || self.mustChangePassword || self.role !== 'ADMIN' || previousTemplate(self)!==actor.roleTemplate ||
        (live && !liveRights(actor)?.includes('users.manageSettings'))) throw new Error('Administrator session unavailable.');
    const authority = actor.roleTemplate;
    if (authority !== 'COMPANY_OWNER' && authority !== 'COMPANY_ADMIN') throw new Error('Access denied.');
    const policy = live ?? decodeStandardRoleDraft(doc.reviewedAccess ?? emptyStandardRoleDraft(),accessRights);
    const review = createHash('sha256').update(JSON.stringify([id,doc,rows])).digest('hex');
    const state:AccessReview = {demoOwnerRecoveryAvailable:demoOwnerRecoveryAvailable(actor),ownerUsername:rows.find(r=>r.isActive && previousTemplate(r)==='COMPANY_OWNER')?.username,ownerEnrollmentAvailable: !live && authority === 'COMPANY_ADMIN' && !rows.some(r=>previousTemplate(r)==='COMPANY_OWNER'),reviewed:doc.reviewedRoles ?? [],active:!!live,policy,review,disabled:doc.disabled ?? [],accounts:rows.map(r=>({
      userId:r.userId,username:r.username,role:r.standardRoleId,previous:r.customName ?? previousTemplate(r),administrative:r.role==='ADMIN'}))};
    if (live) state.restrictions=restrictionReview(db,id,policy,doc.disabled??[],rows);
    if (request?.action==='review') return state;
    if (request?.action==='enrollOwner' || request?.action==='recoverDemoOwner') throw new Error('Use the locally confirmed owner enrollment flow.');
    if (!request || request.expectedRevision!==policy.revision || policy.revision>=Number.MAX_SAFE_INTEGER) throw new Error('Reload the changed policy.');
    const next = {...policy,revision:policy.revision+1};
    if (request.action==='repairRestrictions' || request.action==='rollbackRestrictions') {
      if (!live || authority!=='COMPANY_OWNER' || request.review!==review || !backup) throw new Error('Owner review and verified backup required.');
      if(request.action==='repairRestrictions') reconcileRestrictions(db,id,actor.userId,state.restrictions!,request.selections,backup);
      else rollbackRestrictions(db,id,actor.userId,request.eventId,backup);
    } else if (request.action==='save') {
      const grants = validateStandardRoleUpdate(authority,request.target,request.permissions,supportedFor(request.target));
      if (!live) doc.reviewedRoles = [...new Set([...state.reviewed,request.target])];
      next.grants = {...policy.grants,[request.target]:grants};
    } else if (request.action==='activate') {
      if (live || authority!=='COMPANY_OWNER' || request.review!==review || !request.assignments ||
          Object.keys(request.assignments).length!==rows.length || !policy.revision) throw new Error('Owner review required.');
      if (!Object.keys(STANDARD_ROLES).every(r=>state.reviewed.includes(r as StandardRoleId))) throw new Error('Review all five roles first.');
      for (const row of rows) reconcile(row,request.assignments[row.userId],policy,doc);
      delete doc.reviewedAccess;
      doc.liveAccess=next;
    } else if (request.action==='modules') {
      if (!live || !Array.isArray(request.disabled) || request.disabled.some(f=>!accessRights.some(c=>c.split('.')[0]===f)
          || ['branches','companyProfile','companyWorkspace'].includes(f))) throw new Error('Invalid module selection.');
      doc.disabled=[...new Set(request.disabled)];
    } else throw new Error('Unknown access request.');
    if (doc.liveAccess) doc.liveAccess=next;
    else doc.reviewedAccess=next;
    db.prepare('INSERT INTO DmsFeaturePolicy(shopId,policy) VALUES(?,?) ON CONFLICT(shopId) DO UPDATE SET policy=excluded.policy')
      .run(id,JSON.stringify(doc));
    db.prepare('INSERT INTO DmsSecurityEvent(shopId,actorUserId,action,entity,details,occurredAt) VALUES(?,?,?,?,?,?)')
      .run(id,actor.userId,'STANDARD_ACCESS_'+request.action.toUpperCase(),'COMPANY',
        JSON.stringify({previous:policy,current:next,disabled:doc.disabled,assignments:request.action==='activate'?request.assignments:undefined}),new Date().toISOString());
    return {...state,review:createHash('sha256').update(JSON.stringify([id,doc,rows])).digest('hex'),reviewed:doc.reviewedRoles ?? [],active:!!doc.liveAccess,disabled:doc.disabled??[],policy:next};
  }).immediate();
  if (request.action==='activate' || (result.active && request.action!=='review')) invalidateCompanyPolicySessions();
  return result;
}

/** View/Modify All can only reach the user's existing record scope. */
export function orderAccessScope(user: User, write = false) {
  const existing = resolveSalesOrderScope(user);
  if (!user.standardRole || liveRights(user)?.includes(write ? 'salesOrders.modifyAll' : 'salesOrders.viewAll')) return existing;
  return {...existing, ownerUserIds:[user.userId]};
}

/** Legacy ownerless companies only. Called after a native local confirmation; re-authenticates the current administrator.
 * Existing owner accounts (including inactive owners) prevent enrollment. No automatic promotion on login or migration.
 */
export function enrollLegacyCompanyOwner(senderId:number,password:unknown): void {
  const user=getDmsSession(senderId).user;
  if (!user || user.role!=='ADMIN' || user.roleTemplate!=='COMPANY_ADMIN' || user.mustChangePassword || user.customRoleId) throw new Error('Existing company administrator required.');
  if (activePolicy() || accounts().some(r=>previousTemplate(r)==='COMPANY_OWNER')) throw new Error('An owner already exists or the policy is active.');
  const verified=loginCompany(senderId,user.username,password).user;
  if (!verified || verified.userId!==user.userId || verified.roleTemplate!=='COMPANY_ADMIN' || verified.mustChangePassword || verified.customRoleId) throw new Error('Administrator verification failed.');
  const db=getDatabaseConnection();
  db.transaction(()=>{
    const {id,doc}=company();
    const rows=accounts();
    const row=rows.find(r=>r.userId===user.userId);
    if (!id || activePolicy(doc) || rows.some(r=>previousTemplate(r)==='COMPANY_OWNER') || !row?.isActive || row.mustChangePassword || row.role!=='ADMIN' || row.customRoleId || previousTemplate(row)!=='COMPANY_ADMIN') throw new Error('Owner enrollment is unavailable.');
    db.prepare('UPDATE DmsUser SET profile=? WHERE userId=?').run(JSON.stringify({...JSON.parse(row.profile??'{}'),roleTemplate:'COMPANY_OWNER'}),row.userId);
    db.prepare("UPDATE DmsUser SET standardRoleId='COMPANY_OWNER' WHERE userId=?").run(row.userId);
    db.prepare('INSERT INTO DmsSecurityEvent(shopId,actorUserId,action,entity,details,occurredAt) VALUES(?,?,?,?,?,?)').run(id,row.userId,'LEGACY_OWNER_ENROLLED',row.userId,JSON.stringify({previous:'COMPANY_ADMIN',current:'COMPANY_OWNER'}),new Date().toISOString());
  }).immediate();
  invalidateCompanyPolicySessions();
}

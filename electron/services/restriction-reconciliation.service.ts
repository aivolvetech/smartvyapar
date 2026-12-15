import type Database from 'better-sqlite3-multiple-ciphers';
import type { Capability, FeatureId } from '../../shared/models/feature-control';
import type { StandardRoleId } from '../../shared/models/standard-role-migration';
import type { StandardRolePolicyDraft } from '../../shared/models/standard-role-policy';
import type { RestrictionReview } from '../../shared/models/live-access';
import { accessRights } from '../../shared/models/live-access';
import { standardOperationalGrants } from '../../shared/models/standard-operational-authorization';
import type { DmsUserProfile } from '../../shared/models/dms-session';
export interface VerifiedRestrictionBackup {path:string;checksum:string}
type Account={userId:string;username:string;standardRoleId:StandardRoleId|null;profile:string|null;isActive:number;mustChangePassword:number;deniedPermissions:string|null};
type Change={userId:string;before:Capability[];after:Capability[]};
function decode(value:unknown):Capability[]{
  const parsed=typeof value==='string'?JSON.parse(value):value??[];
  if(!Array.isArray(parsed)||parsed.some(x=>typeof x!=='string'))throw new Error('Invalid persisted restrictions.');
  return [...new Set(parsed)] as Capability[];
}
function same(a:Capability[],b:Capability[]){return JSON.stringify([...a].sort())===JSON.stringify([...b].sort());}
export function restrictionReview(db:Database.Database,shop:string,policy:StandardRolePolicyDraft,disabled:FeatureId[],rows:Account[]):RestrictionReview{
  const activation=db.prepare("SELECT id FROM DmsSecurityEvent WHERE shopId=? AND action='STANDARD_ACCESS_ACTIVATE' ORDER BY id DESC LIMIT 1").get(shop) as {id:number}|undefined;
  const events=db.prepare("SELECT id,action,details FROM DmsSecurityEvent WHERE shopId=? AND entity=? AND action IN ('USER_CREATE','USER_UPDATE') ORDER BY id");
  const branches=db.prepare('SELECT branchId FROM DmsUserBranch WHERE userId=? ORDER BY branchId');
  const locations=db.prepare('SELECT locationId FROM DmsUserStockLocation WHERE userId=? ORDER BY locationId');
  return {users:rows.map(row=>{
    const denied=decode(row.deniedPermissions),proven=new Set<Capability>();
    let previous:Capability[]|undefined;
    for(const event of events.all(shop,row.userId) as {id:number;action:string;details:string}[]){
      const details=JSON.parse(event.details);
      if(!Object.hasOwn(details,'deniedPermissions'))continue;
      const next=decode(details.deniedPermissions);
      // Before activation, actual user restrictions are explicit. After activation,
      // a newly created account is explicit; an update alone cannot prove a migrated deny.
      if(event.action==='USER_CREATE'||(activation&&event.id<activation.id)){
        proven.clear();next.forEach(x=>proven.add(x));
      }else{
        for(const x of proven)if(!next.includes(x))proven.delete(x);
        // Only a post-activation change between two post-activation snapshots proves a newly added deny.
      }
      previous=next;
    }
    void previous;
    const explicit=denied.filter(x=>proven.has(x)||!accessRights.includes(x));
    const ambiguous=denied.filter(x=>!explicit.includes(x));
    const profile:DmsUserProfile=JSON.parse(row.profile??'{}'),role=row.standardRoleId;
    const resolve=(restrictions:Capability[])=>role?standardOperationalGrants(policy,{role,active:!!row.isActive,mustChangePassword:!!row.mustChangePassword,assignedStockLocationsOnly:!!profile.assignedStockLocationsOnly,assignedBankAccountsOnly:!!profile.assignedBankAccountsOnly,visibility:profile.salesOrderVisibility},disabled,restrictions,accessRights):[];
    return {userId:row.userId,username:row.username,role,active:!!row.isActive,visibility:profile.salesOrderVisibility,branchIds:(branches.all(row.userId) as {branchId:string}[]).map(x=>x.branchId),locationIds:(locations.all(row.userId) as {locationId:string}[]).map(x=>x.locationId),roleGrants:role?[...policy.grants[role]]:[],denied,explicit,ambiguous,effective:resolve(denied),afterApproved:resolve(explicit)};
  }),rollbackEvents:db.prepare("SELECT id,occurredAt FROM DmsSecurityEvent WHERE shopId=? AND action='RESTRICTIONS_RECONCILED' ORDER BY id DESC LIMIT 20").all(shop) as RestrictionReview['rollbackEvents']};
}
function apply(db:Database.Database,shop:string,actor:string,changes:Change[],action:string,backup:VerifiedRestrictionBackup,source?:number){
  if(!changes.length)throw new Error('No restriction changes selected.');
  for(const c of changes){
    const row=db.prepare('SELECT deniedPermissions FROM DmsUser WHERE userId=?').get(c.userId) as {deniedPermissions:string|null}|undefined;
    if(!row||!same(decode(row.deniedPermissions),c.before))throw new Error('Restrictions changed. Reload the review.');
    db.prepare('UPDATE DmsUser SET deniedPermissions=? WHERE userId=?').run(JSON.stringify(c.after),c.userId);
  }
  db.prepare('INSERT INTO DmsSecurityEvent(shopId,actorUserId,action,entity,details,occurredAt) VALUES(?,?,?,?,?,?)').run(shop,actor,action,'COMPANY',JSON.stringify({changes,backup,source}),new Date().toISOString());
}
export function reconcileRestrictions(db:Database.Database,shop:string,actor:string,review:RestrictionReview,selections:Record<string,Capability[]>,backup:VerifiedRestrictionBackup){
  if(!selections||typeof selections!=='object'||Array.isArray(selections))throw new Error('Select restrictions to reconcile.');
  const changes:Change[]=[];
  for(const [userId,remove] of Object.entries(selections)){
    const user=review.users.find(x=>x.userId===userId);
    if(!user||!Array.isArray(remove)||remove.some(x=>!user.ambiguous.includes(x)))throw new Error('Only reviewed ambiguous restrictions may be removed.');
    const after=user.denied.filter(x=>!remove.includes(x));
    if(!same(after,user.denied))changes.push({userId,before:user.denied,after});
  }
  apply(db,shop,actor,changes,'RESTRICTIONS_RECONCILED',backup);
}
export function rollbackRestrictions(db:Database.Database,shop:string,actor:string,eventId:number,backup:VerifiedRestrictionBackup){
  if(!Number.isSafeInteger(eventId))throw new Error('Invalid reconciliation event.');
  const row=db.prepare("SELECT details FROM DmsSecurityEvent WHERE shopId=? AND id=? AND action='RESTRICTIONS_RECONCILED'").get(shop,eventId) as {details:string}|undefined;
  if(!row)throw new Error('Reconciliation not found.');
  const changes=(JSON.parse(row.details).changes as Change[]).map(c=>({userId:c.userId,before:decode(c.after),after:decode(c.before)}));
  apply(db,shop,actor,changes,'RESTRICTIONS_ROLLED_BACK',backup,eventId);
}

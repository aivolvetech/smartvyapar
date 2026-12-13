import { app } from 'electron';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import { getDatabaseConnection } from '../database/database-connection';
import { getDmsSession, isDmsDemo, loginCompany, invalidateCompanyPolicySessions } from './dms-session.service';
import { activePolicy } from './live-access.service';
import type { DmsSession } from '../../shared/models/dms-session';
import { canRecoverDemoOwner } from '../../shared/models/demo-owner-recovery';

type User=NonNullable<DmsSession['user']>;
export function demoOwnerRecoveryAvailable(user:User):boolean {
  try {
    const root=realpathSync(path.join(app.getPath('appData'),'Smart Vyapar Distributor Demo'));
    const current=realpathSync(app.getPath('userData'));
    const relative=path.relative(root,current);
    return canRecoverDemoOwner({packaged:app.isPackaged,demoMarker:typeof process.resourcesPath==='string' && existsSync(path.join(process.resourcesPath,'dms-demo.profile')),
      isolated:relative==='' || (!relative.startsWith('..') && !path.isAbsolute(relative)),demo:isDmsDemo,activePolicy:!!activePolicy(),
      actorRole:user.roleTemplate,temporaryPassword:user.mustChangePassword,customRole:!!user.customRoleId});
  } catch { return false; }
}

/** Only the dedicated demo installer may recover a legacy owner; production is never eligible. */
export function recoverDemoOwner(senderId:number,username:unknown,administratorPassword:unknown,password:unknown):void {
  const actor=getDmsSession(senderId).user;
  if (!actor || !demoOwnerRecoveryAvailable(actor)) throw Error('Demo owner recovery is unavailable.');
  if (typeof username!=='string' || typeof password!=='string' || password.length<12 || password.length>200 ||
      password===administratorPassword || ['VyaparDemoAdmin!','VyaparDemoBank!','VyaparDemoOrder!'].includes(password)) throw Error('Choose a unique temporary password of 12 to 200 characters.');
  const verified=loginCompany(senderId,actor.username,administratorPassword).user;
  if (!verified || verified.userId!==actor.userId || !demoOwnerRecoveryAvailable(verified)) throw Error('Administrator verification failed.');
  const db=getDatabaseConnection();
  const salt=randomBytes(16);
  const hash=scryptSync(password,salt,64).toString('hex');
  db.transaction(()=>{
    if (!demoOwnerRecoveryAvailable(verified)) throw Error('Demo owner recovery is unavailable.');
    const target=db.prepare("SELECT userId,username FROM DmsUser WHERE username=? AND role='ADMIN' AND isActive=1 AND customRoleId IS NULL AND json_extract(profile,'$.roleTemplate')='COMPANY_OWNER'").get(username.trim().toLowerCase()) as {userId:string;username:string}|undefined;
    const shop=db.prepare('SELECT id FROM Shop LIMIT 1').get() as {id:string}|undefined;
    if (!target || !shop) throw Error('Active demo owner account not found.');
    db.prepare('UPDATE DmsUser SET salt=?,passwordHash=?,mustChangePassword=1 WHERE userId=?').run(salt.toString('hex'),hash,target.userId);
    db.prepare("INSERT INTO DmsUserEvent(username,actor,action) VALUES(?,?,'PASSWORD_RESET')").run(target.username,actor.username);
    db.prepare('INSERT INTO DmsSecurityEvent(shopId,actorUserId,action,entity,details,occurredAt) VALUES(?,?,?,?,?,?)').run(shop.id,actor.userId,'DEMO_OWNER_PASSWORD_RECOVERY',target.userId,JSON.stringify({temporaryPasswordRequired:true}),new Date().toISOString());
  }).immediate();
  invalidateCompanyPolicySessions();
}

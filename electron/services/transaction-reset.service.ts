import path from 'node:path';
import {scryptSync,timingSafeEqual} from 'node:crypto';
import type Database from 'better-sqlite3-multiple-ciphers';
import {runResetWorker,ResetWorkerInterrupted} from './transaction-reset-worker-client';
import {beginResetMaintenance} from '../ipc/reset-maintenance-gate';
import {getDatabaseConnection} from '../database/database-connection';
import {getDatabasePath,getBackupPath} from '../database/database-paths';
import {WindowsDpapiKeyProvider} from '../security/windows-dpapi-key-provider';
import {getDmsSession,invalidateCompanyPolicySessions} from './dms-session.service';
import {branchContextService} from './branch-context.service';
import {featureAccessAllowed} from './feature-control.service';
import type {ResetRequest,ResetProgress} from '../../shared/models/transaction-reset';

function owner(sender:number){
  const user=getDmsSession(sender).user;
  if(!user||user.mustChangePassword||(user.standardRole??user.roleTemplate)!=='COMPANY_OWNER'||
    user.assignedBankAccountsOnly||user.assignedStockLocationsOnly||!featureAccessAllowed(user,'data.export'))throw Error('Company Owner access is required.');
  const db=getDatabaseConnection(),shop=db.prepare('SELECT id FROM Shop LIMIT 1').get() as {id:string}|undefined;
  if(!shop)throw Error('Company profile required.');
  const scope=branchContextService.requireInventoryScope(sender);
  const branches=db.prepare('SELECT id FROM Branch WHERE shopId=?').all(shop.id) as {id:string}[];
  const locations=db.prepare('SELECT id FROM StockLocation WHERE shopId=?').all(shop.id) as {id:string}[];
  if(branches.some(b=>!scope.branchIds.includes(b.id))||locations.some(l=>!scope.locationIds?.includes(l.id)))throw Error('Select All Branches for a company-wide reset.');
  return {user,shop,db};
}
function verifyPassword(db:Database.Database,userId:string,password:string){
  if(typeof password!=='string'||!password.length||password.length>200)throw Error('Enter the owner password.');
  const row=db.prepare('SELECT salt,passwordHash FROM DmsUser WHERE userId=? AND isActive=1').get(userId) as {salt:string;passwordHash:string}|undefined;
  if(!row||!/^[a-f0-9]{128}$/i.test(row.passwordHash)||!timingSafeEqual(scryptSync(password,Buffer.from(row.salt,'hex'),64),Buffer.from(row.passwordHash,'hex')))throw Error('Incorrect owner password.');
}
export async function transactionReset(sender:number,request:ResetRequest,progress:(stage:ResetProgress)=>void=()=>{}){
  const initial=owner(sender);
  if(request?.action==='availability')return true;
  if(request?.action==='history'){
    const rows=initial.db.prepare("SELECT e.occurredAt,u.username,e.details FROM DmsSecurityEvent e JOIN DmsUser u ON u.userId=e.actorUserId WHERE e.shopId=? AND e.action='TRANSACTION_RESET' ORDER BY e.id DESC LIMIT 50").all(initial.shop.id) as {occurredAt:string;username:string;details:string}[];
    return rows.map(row=>{const d=JSON.parse(row.details);return {completedAt:row.occurredAt,actor:row.username,deleted:d.deleted,backupPath:d.backupPath,checksum:d.checksum,mode:d.options.mode};});
  }
  if(request?.action!=='preview'&&request?.action!=='execute')throw Error('Invalid transaction reset operation.');
  if(request.action==='execute'&&request.confirmation!=='RESET TRANSACTIONS')throw Error('Type RESET TRANSACTIONS to confirm.');
  const release=request.action==='execute'?beginResetMaintenance():()=>{};
  try{
    if(request.action==='execute')verifyPassword(initial.db,initial.user.userId,request.password);
    const databasePath=getDatabasePath(),backupDir=path.join(path.dirname(getBackupPath()),'transaction-reset');
    if(path.resolve(initial.db.name)!==path.resolve(databasePath))throw Error('Active database location changed.');
    const key=await new WindowsDpapiKeyProvider().getKey();
    const current=owner(sender);
    if(current.db!==initial.db||current.user!==initial.user||current.shop.id!==initial.shop.id||getDatabasePath()!==databasePath||!/^[a-f0-9]{64}$/i.test(key))throw Error('Company or authorization changed.');
    if(request.action==='execute')verifyPassword(current.db,current.user.userId,request.password);
    const result=await runResetWorker({operation:request.action,databasePath,key,shopId:current.shop.id,options:request.options,
      ...(request.action==='execute'?{actor:current.user.userId,fingerprint:request.fingerprint,backupDir}: {})},progress);
    if(request.action==='execute'){
      invalidateCompanyPolicySessions();
    }else{
      const after=owner(sender);
      if(after.db!==initial.db||after.user!==initial.user||after.shop.id!==initial.shop.id)throw Error('Company or authorization changed. Preview again.');
    }
    return result;
  }catch(error){
    if(request.action==='execute'&&error instanceof ResetWorkerInterrupted)invalidateCompanyPolicySessions();
    throw error;
  }finally{release();}
}

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID,createHash } from 'node:crypto';
import Database from 'better-sqlite3-multiple-ciphers';
import { getDatabaseConnection } from '../database/database-connection';
import { getBackupPath } from '../database/database-paths';
import { WindowsDpapiKeyProvider } from '../security/windows-dpapi-key-provider';
import type { VerifiedRestrictionBackup } from './restriction-reconciliation.service';
export async function verifiedRestrictionBackup():Promise<VerifiedRestrictionBackup>{
  const db=getDatabaseConnection(),key=await new WindowsDpapiKeyProvider().getKey();
  if(getDatabaseConnection()!==db)throw new Error('Company changed.');
  if(!/^[a-f0-9]{64}$/i.test(key))throw new Error('Invalid encryption key.');
  const dir=path.join(path.dirname(getBackupPath()),'restriction-repair');
  fs.mkdirSync(dir,{recursive:true});
  const dest=path.join(dir,randomUUID()+'.db.bak');
  let conn:Database.Database|undefined;
  try{
    db.prepare('VACUUM INTO ?').run(dest);
    conn=new Database(dest,{readonly:true,fileMustExist:true});
    let plain=false;try{conn.prepare('SELECT count(*) FROM sqlite_master').get();plain=true;}catch{}
    if(plain)throw new Error('Backup encryption verification failed.');
    conn.close();conn=new Database(dest,{readonly:true,fileMustExist:true});
    conn.pragma(`key = '${key}'`);
    if(conn.pragma('integrity_check',{simple:true})!=='ok')throw new Error('Backup integrity verification failed.');
    const source=db.prepare('SELECT userId,deniedPermissions FROM DmsUser ORDER BY userId').all();
    const copied=conn.prepare('SELECT userId,deniedPermissions FROM DmsUser ORDER BY userId').all();
    if(JSON.stringify(source)!==JSON.stringify(copied))throw new Error('Backup snapshot verification failed.');
    conn.close();conn=undefined;
    const checksum=createHash('sha256').update(fs.readFileSync(dest)).digest('hex');
    fs.writeFileSync(dest+'.json',JSON.stringify({checksum,createdAt:new Date().toISOString(),encrypted:true},null,2));
    return {path:dest,checksum};
  }catch(e){conn?.close();fs.rmSync(dest,{force:true});throw e;}
}

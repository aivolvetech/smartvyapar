import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import Database from 'better-sqlite3-multiple-ciphers';
import type {ResetOptions} from '../../../shared/models/transaction-reset';
import {resetPreview} from '../repositories/transaction-reset.repository';

export function createVerifiedResetBackup(db:Database.Database,key:string,shopId:string,options:ResetOptions,fingerprint:string,dir:string,onVerification?:()=>void){
  if(!/^[a-f0-9]{64}$/i.test(key))throw Error('Invalid encryption key.');
  fs.mkdirSync(dir,{recursive:true});
  const dest=path.join(dir,randomUUID()+'.db.bak');
  let conn:Database.Database|undefined;
  try{
    db.prepare('VACUUM INTO ?').run(dest);
    onVerification?.();
    conn=new Database(dest,{readonly:true,fileMustExist:true});
    let plain=false;try{conn.prepare('SELECT count(*) FROM sqlite_master').get();plain=true;}catch{}
    if(plain)throw Error('Backup is not encrypted.');
    conn.close();conn=new Database(dest,{readonly:true,fileMustExist:true});
    conn.pragma(`key = '${key}'`);conn.pragma('foreign_keys = ON');
    if(conn.pragma('integrity_check',{simple:true})!=='ok'||resetPreview(conn,shopId,options).fingerprint!==fingerprint)throw Error('Backup verification failed.');
    conn.close();conn=undefined;
    const hash=createHash('sha256'),fd=fs.openSync(dest,'r'),chunk=Buffer.alloc(1024*1024);
    try{let length:number;while((length=fs.readSync(fd,chunk,0,chunk.length,null))>0)hash.update(chunk.subarray(0,length));}finally{fs.closeSync(fd);}
    const checksum=hash.digest('hex');
    fs.writeFileSync(dest+'.json',JSON.stringify({checksum,createdAt:new Date().toISOString(),encrypted:true,shopId:shopId},null,2),{flag:'wx'});
    return {path:dest,checksum};
  }catch(e){conn?.close();conn=undefined;fs.rmSync(dest,{force:true});fs.rmSync(dest+'.json',{force:true});throw e;}finally{conn?.close();}
}

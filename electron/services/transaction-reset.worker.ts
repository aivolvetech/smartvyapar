import {parentPort,workerData} from 'node:worker_threads';
import Database from 'better-sqlite3-multiple-ciphers';
import {resetPreview,executeTransactionReset} from '../database/repositories/transaction-reset.repository';
import {createVerifiedResetBackup} from '../database/backup/transaction-reset-backup';
import type {ResetOptions,ResetProgress} from '../../shared/models/transaction-reset';

export type ResetWorkerInput={operation:'preview'|'execute';databasePath:string;key:string;shopId:string;options:ResetOptions;actor?:string;fingerprint?:string;backupDir?:string};
const input=workerData as ResetWorkerInput;
const progress=(stage:ResetProgress)=>parentPort?.postMessage({progress:stage});
let db:Database.Database|undefined;
try{
  if(!/^[a-f0-9]{64}$/i.test(input.key))throw Error('Invalid encryption key.');
  db=new Database(input.databasePath,{fileMustExist:true,readonly:input.operation==='preview'});
  db.pragma(`key = '${input.key}'`);
  db.pragma('foreign_keys = ON');db.pragma('busy_timeout = 5000');
  progress('CHECKING');
  const conn=db;
  if(input.operation==='preview'){
    const result=conn.transaction(()=>resetPreview(conn,input.shopId,input.options)).deferred();
    parentPort?.postMessage({result});
  }else{
    if(!input.actor||!input.fingerprint||!input.backupDir)throw Error('Reset authorization is missing.');
    if(conn.transaction(()=>resetPreview(conn,input.shopId,input.options)).deferred().fingerprint!==input.fingerprint)throw Error('Data changed. Preview again.');
    progress('BACKUP');
    const backup=createVerifiedResetBackup(conn,input.key,input.shopId,input.options,input.fingerprint,input.backupDir,()=>progress('VERIFYING_BACKUP'));
    progress('RESETTING');
    const result=executeTransactionReset(conn,input.shopId,input.actor,input.options,input.fingerprint,backup,()=>progress('VERIFYING_RESET'));
    parentPort?.postMessage({result});
  }
}catch(e){parentPort?.postMessage({error:e instanceof Error?e.message:'Transaction reset failed.'});}
finally{db?.close();}

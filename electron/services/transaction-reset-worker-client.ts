import path from 'node:path';
import {Worker} from 'node:worker_threads';
import type {ResetWorkerInput} from './transaction-reset.worker';
import type {ResetPreview,ResetResult,ResetProgress} from '../../shared/models/transaction-reset';
export class ResetWorkerInterrupted extends Error {}
export function runResetWorker(input:ResetWorkerInput,progress:(stage:ResetProgress)=>void,workerPath=path.join(__dirname,'transaction-reset.worker.js')):Promise<ResetPreview|ResetResult>{
  return new Promise((resolve,reject)=>{
    let outcome:ResetPreview|ResetResult|undefined,error:string|undefined,interrupted=false;
    const worker=new Worker(workerPath,{workerData:input});
    worker.on('message',(m:{progress?:ResetProgress;result?:ResetPreview|ResetResult;error?:string})=>{
      if(m.progress){try{progress(m.progress);}catch{/* Renderer closed; worker still finishes safely. */}}
      if(m.result)outcome=m.result;
      if(m.error)error=m.error;
    });
    worker.on('error',()=>{interrupted=true;error='Background database operation failed. Check reset history before retrying.';});
    // Wait until SQLite is closed before releasing the maintenance gate.
    worker.on('exit',code=>{if(code===0&&outcome&&!error)resolve(outcome);else if(interrupted||code!==0||(!outcome&&!error))reject(new ResetWorkerInterrupted(error||'Background database operation stopped. Check reset history before retrying.'));else reject(Error(error||'Background database operation failed.'));});
  });
}

// A reset must never overlap a database operation, workspace switch or sign-in.
let active=0;
let exclusive=false;
export function isResetMaintenanceActive(){return exclusive;}
export function beginResetMaintenance(){
  // The reset IPC itself is the sole active operation.
  if(exclusive||active!==1)throw Error('Another operation is running. Close other dialogs and retry.');
  exclusive=true;
  return ()=>{exclusive=false;};
}
export async function guardedOperation<T>(operation:()=>T|Promise<T>):Promise<T|{success:false;error:string}>{
  if(exclusive)return {success:false,error:'Transaction reset is running. Wait until it completes.'};
  active++;
  try{return await operation();}finally{active--;}
}

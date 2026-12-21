const {spawnSync}=require('node:child_process');
const path=require('node:path');
const fallback=process.argv.includes('--sqlite-fallback');
const env={...process.env,TS_NODE_COMPILER_OPTIONS:JSON.stringify({module:'CommonJS',moduleResolution:'Node',esModuleInterop:true})};
const register=require.resolve('ts-node/register/transpile-only');
if(!fallback)require('esbuild').buildSync({entryPoints:['electron/services/transaction-reset.worker.ts'],bundle:true,platform:'node',target:'node20',format:'cjs',external:['better-sqlite3-multiple-ciphers'],outfile:'dist-electron/transaction-reset.worker.js'});
for(const name of ['test-moq-reorder','test-transaction-reset']){
 const native=name==='test-transaction-reset'&&!fallback;
 const exe=native?require('electron'):process.execPath;
 const result=spawnSync(exe,['-r',register,path.join(__dirname,name+'.ts'),...(fallback?['--sqlite-fallback']:[])],{stdio:'inherit',env:{...env,...(native?{ELECTRON_RUN_AS_NODE:'1'}:{})}});
 if(result.status!==0){process.exitCode=1;break;}
}

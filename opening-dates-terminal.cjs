// Run through Correct-OpeningDates.ps1. Keep authorization in the normal app IPC.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const dir = process.env.SV_DATE_JOB;
const root = __dirname;
const {oldDay,newDay} = JSON.parse(fs.readFileSync(path.join(dir,'job.json'),'utf8').replace(/^\uFEFF/,''));
const expected = pathToFileURL(path.join(root,'dist','index.html')).href;
if (!process.argv.includes('--dms-demo')) app.setPath('userData',path.join(app.getPath('appData'),'smart-vyapar'));
require('./dist-electron/main.js');
let preview, owner, running=false;
async function request(action) {
  const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().split('#')[0]===expected);
  if (!win || (owner && owner!==win)) throw Error('Open the local Smart Vyapar window and log in first.');
  owner=win;
  async function invoke(method,input) {
    if(win.webContents.getURL().split('#')[0]!==expected) throw Error('Window changed.');
    const r=await win.webContents.executeJavaScript('window.smartVyapar.'+method+'('+JSON.stringify(input)+')');
    if(!r?.success || !r.data) throw Error(r?.error||'Sign in and select a warehouse.');
    return r.data;
  }
  const ctx=await invoke('getBranchContext',undefined);
  const scope=[ctx.shopId,ctx.activeBranch?.id,ctx.activeLocation?.id];
  if(!scope.every(Boolean)) throw Error('Choose one branch and warehouse.');
  const list=async()=> (await invoke('openingDates',{action:'list'})).filter(r=>r.occurredAt.slice(0,10)===oldDay);
  const rows=await list();
  const snapshot=JSON.stringify({scope,rows});
  if(action==='preview'){
    preview=snapshot;
    return {company:ctx.companyName,branch:ctx.activeBranch.name,warehouse:ctx.activeLocation.name,rows};
  }
  if(action!=='update'||preview!==snapshot||!rows.length) throw Error('Preview changed. Run again.');
  preview=null;
  let updated=0;
  try {
    for(let i=0;i<rows.length;i+=500){
      const entries=rows.slice(i,i+500).map(({id,occurredAt})=>({id,occurredAt}));
      const current=await invoke('getBranchContext',undefined);
      if(current.shopId!==scope[0] || current.activeBranch?.id!==scope[1] || current.activeLocation?.id!==scope[2])throw Error('Warehouse changed.');
      await invoke('openingDates',{action:'correct',day:newDay,reason:'Opening import date correction from '+oldDay,entries});
      updated+=entries.length;
    }
    return {updated,remaining:(await list()).length};
  } catch(e){throw Error(updated+' rows confirmed before error. Check stock before retrying. '+e.message)}
}
const signal=path.join(dir,'request');
const timer=setInterval(async()=>{
  if(running||!fs.existsSync(signal))return;
  running=true;
  try {
    const action=fs.readFileSync(signal,'utf8').trim();
    fs.unlinkSync(signal);
    const result=await request(action).catch(e=>({error:e.message}));
    fs.writeFileSync(path.join(dir,'tmp'),JSON.stringify(result));
    fs.renameSync(path.join(dir,'tmp'),path.join(dir,'result'));
  } finally {running=false}
},300);
app.on('before-quit',()=>clearInterval(timer));

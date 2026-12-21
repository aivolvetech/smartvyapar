import {getDatabaseConnection} from '../database-connection';
import {assets,liabilities,modes,expenseNames,type FinanceCommand} from '../../../shared/models/finance-entry';

export function saveFinanceEntry(shop:string,branch:string,actor:string,input:FinanceCommand) {
  if(!input || input.branchId!==branch) throw Error('Select the active branch before saving.');
  const {id,revision,kind,day,amountPaise,mode}=input;
  const category=String(input.category??'').trim(),description=String(input.description??'').trim();
  const reason=String(input.reason??'').trim();
  const snapshot=kind==='OPENING'||kind==='BALANCE';
  if(typeof id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(id)||!Number.isSafeInteger(revision)||revision<0)
    throw Error('Invalid entry identity.');
  if(!['EXPENSE','INCOME','OPENING','BALANCE','CATEGORY'].includes(kind)||!category||category.length>60||description.length>300||reason.length>300)
    throw Error('Check category, description and entry type.');
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)
    throw Error('Enter a valid date.');
  if(!Number.isSafeInteger(amountPaise)||Math.abs(amountPaise)>99999999999999 ||
    (amountPaise<0&&!(snapshot&&['Retained earnings','Owner capital'].includes(category))))throw Error('Invalid amount.');
  if(snapshot && ![...assets,...liabilities].includes(category))throw Error('Unknown balance category.');
  if(!snapshot&&kind!=='CATEGORY'&&(!modes.includes(mode)||!description))throw Error('Enter a description and payment mode.');
  if(kind==='CATEGORY'&&(revision!==0||amountPaise!==0||[...expenseNames,'Other income'].includes(category)))throw Error('Invalid category.');
  if(kind==='INCOME'&&category!=='Other income')throw Error('Invalid income category.');
  if(input.cancel&&(!revision||!reason))throw Error('Enter a cancellation reason.');
  const db=getDatabaseConnection();
  return db.transaction(()=>{
    const previous=db.prepare('SELECT * FROM FinanceRevision WHERE shopId=? AND branchId=? AND id=? ORDER BY revision DESC LIMIT 1')
      .get(shop,branch,id) as (FinanceCommand & {cancelled:number})|undefined;
    if(previous&&!input.cancel&&db.prepare('SELECT 1 FROM CommissionApproval WHERE expenseId=? AND shopId=? AND branchId=?').get(id,shop,branch))
      throw Error('Cancel the approved commission before recalculating it.');
    if((previous?.revision??0)!==revision||previous?.cancelled||(previous&&previous.kind!==kind))throw Error('Entry changed. Refresh and try again.');
    if(!db.prepare('SELECT 1 FROM Branch WHERE shopId=? AND id=? AND isActive=1').get(shop,branch))throw Error('Branch is inactive.');
    if(kind==='EXPENSE'||kind==='CATEGORY'){
      const exists=db.prepare("SELECT 1 FROM FinanceRevision WHERE shopId=? AND branchId=? AND kind='CATEGORY' AND category=? COLLATE NOCASE").get(shop,branch,category);
      if(kind==='CATEGORY'&&exists)throw Error('Category already exists.');
      if(kind==='EXPENSE'&&!expenseNames.includes(category)&&!exists)throw Error('Create this expense category first.');
    }
    if(snapshot && db.prepare(`SELECT 1 FROM FinanceRevision f WHERE shopId=? AND branchId=? AND kind=? AND day=? AND category=? AND id<>?
      AND cancelled=0 AND NOT EXISTS(SELECT 1 FROM FinanceRevision n WHERE n.shopId=f.shopId AND n.branchId=f.branchId AND n.id=f.id AND n.revision>f.revision)`).get(shop,branch,kind,day,category,id))
      throw Error('A balance already exists. Edit it instead.');
    const v=input.cancel&&previous?previous:{category,description,amountPaise,day,mode:snapshot||kind==='CATEGORY'?'':mode};
    db.prepare(`INSERT INTO FinanceRevision(shopId,branchId,id,revision,kind,day,category,amountPaise,mode,description,cancelled,reason,actor,changedAt)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(shop,branch,id,revision+1,kind,v.day,v.category,v.amountPaise,v.mode,v.description,input.cancel?1:0,reason,actor,new Date().toISOString());
    return revision+1;
  }).immediate();
}

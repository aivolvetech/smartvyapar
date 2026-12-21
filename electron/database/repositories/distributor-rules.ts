import {randomUUID} from 'node:crypto';
import {readFinancialSummary} from './financial-summary';
import type {InventoryBranchScope} from './inventory-branch-scope';
import {tier} from '../../../shared/models/distributor';
import {getDatabaseConnection} from '../database-connection';
import {validateRules,type RuleRequest,type RuleSet} from '../../../shared/models/distributor';
export function distributorRules(shop:string,branch:string,actor:string,editable:boolean,input:RuleRequest,scope?:InventoryBranchScope):RuleSet{
  const db=getDatabaseConnection();
  return db.transaction(()=>{
    const row=db.prepare('SELECT payload,version FROM DistributorRuleVersion WHERE shopId=? AND branchId=? AND kind=? ORDER BY version DESC LIMIT 1')
      .get(shop,branch,input.kind) as {version:number;payload:string}|undefined;
    const version=row?.version??0;
    if(input.approve){
      if(!scope||scope.writeBranchId!==branch||!editable||input.kind!=='commission'||input.branch!==branch||version!==input.version||!row)throw Error('Reload the branch and commission settings.');
      const {start,end,repId,paise}=input.approve;
      if(!start||!end||!repId||!(paise>0)||!Number.isSafeInteger(paise))throw Error('Invalid commission approval.');
      const data=readFinancialSummary(shop,scope,start,end).rows.find(r=>r.values.bid===branch&&r.values.repId===repId);
      if(!data)throw Error('No eligible sales.');
      const net=Number(data.values.netSales);
      const rules=JSON.parse(row.payload);
      const rule=tier(rules,'user:'+repId,net);
      if(!rule||Math.round(net*rule.rate)!==paise)throw Error('Sales or slab changed. Refresh before approval.');
      if(db.prepare(`SELECT 1 FROM CommissionApproval a WHERE a.shopId=? AND a.branchId=? AND a.repId=? AND a.startDay<=? AND a.endDay>=?
        AND NOT EXISTS (SELECT 1 FROM FinanceRevision f WHERE f.shopId=a.shopId AND f.branchId=a.branchId AND f.id=a.expenseId AND f.cancelled=1)`)
        .get(shop,branch,repId,end,start))throw Error('An approved expense overlaps this period. Cancel it before reapproving.');
      const id=randomUUID();
      db.prepare(`INSERT INTO CommissionApproval(expenseId,shopId,branchId,repId,startDay,endDay,netPaise,rate,amountPaise,actor)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id,shop,branch,repId,start,end,Math.round(net*100),rule.rate,paise,actor);
      db.prepare(`INSERT INTO FinanceRevision(shopId,branchId,id,revision,kind,day,category,amountPaise,mode,description,cancelled,reason,actor,changedAt)
        VALUES(?,?,?,1,'EXPENSE',?,'DSR commission',?,'Other',?,0,'',?,?)`)
        .run(shop,branch,id,end,paise,'Approved · '+data.values.rep+' · '+start+' – '+end+' · '+rule.rate+'%',actor,new Date().toISOString());
      return {branch,editable,version,rules};
    }
    if(input.rules===undefined)return {branch,editable,version,rules:row?JSON.parse(row.payload):[]};
    if(!editable||input.version!==version||input.branch!==branch)throw Error('Permission or branch changed. Refresh the rules.');
    validateRules(input.kind,input.rules);
    db.prepare('INSERT INTO DistributorRuleVersion VALUES (?,?,?,?,?,?,?)').run(shop,branch,input.kind,version+1,JSON.stringify(input.rules),actor,new Date().toISOString());
    return {branch,editable,version:version+1,rules:input.rules};
  }).immediate();
}

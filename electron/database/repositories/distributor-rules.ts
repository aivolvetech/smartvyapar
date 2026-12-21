import {getDatabaseConnection} from '../database-connection';
import {validateRules,type RuleRequest,type RuleSet} from '../../../shared/models/distributor';
export function distributorRules(shop:string,branch:string,actor:string,editable:boolean,input:RuleRequest):RuleSet{
  const db=getDatabaseConnection();
  return db.transaction(()=>{
    const row=db.prepare('SELECT payload,version FROM DistributorRuleVersion WHERE shopId=? AND branchId=? AND kind=? ORDER BY version DESC LIMIT 1')
      .get(shop,branch,input.kind) as {version:number;payload:string}|undefined;
    const version=row?.version??0;
    if(input.rules===undefined)return {branch,editable,version,rules:row?JSON.parse(row.payload):[]};
    if(!editable||input.version!==version||input.branch!==branch)throw Error('Permission or branch changed. Refresh the rules.');
    validateRules(input.kind,input.rules);
    db.prepare('INSERT INTO DistributorRuleVersion VALUES (?,?,?,?,?,?,?)').run(shop,branch,input.kind,version+1,JSON.stringify(input.rules),actor,new Date().toISOString());
    return {branch,editable,version:version+1,rules:input.rules};
  }).immediate();
}

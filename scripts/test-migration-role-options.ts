import assert from 'node:assert/strict';
import { migrationRoleOptions } from '../shared/models/live-access';
const account={userId:'fixture',username:'fixture',role:null,previous:'COMPANY_ADMIN',administrative:true};
assert.deepEqual(migrationRoleOptions(account),['COMPANY_ADMIN']);
assert.deepEqual(migrationRoleOptions({...account,previous:'COMPANY_OWNER'}),['COMPANY_OWNER']);
assert.deepEqual(migrationRoleOptions({...account,previous:'Unknown'}),[]);
assert.deepEqual(migrationRoleOptions({...account,administrative:false,previous:'Legacy custom role'}),['BRANCH_MANAGER_ADMIN','BRANCH_SALES_USER','BRANCH_ACCOUNTING_USER']);
console.log('PASS: migration choices preserve administrative identities and offer only standard branch roles.');

import assert from 'node:assert/strict';
import { canRecoverDemoOwner } from '../shared/models/demo-owner-recovery';
const valid={packaged:true,demoMarker:true,isolated:true,demo:true,activePolicy:false,actorRole:'COMPANY_ADMIN',temporaryPassword:false,customRole:false};
assert(canRecoverDemoOwner(valid));
for (const key of ['packaged','demoMarker','isolated','demo'] as const) assert(!canRecoverDemoOwner({...valid,[key]:false}));
for (const key of ['activePolicy','temporaryPassword','customRole'] as const) assert(!canRecoverDemoOwner({...valid,[key]:true}));
assert(!canRecoverDemoOwner({...valid,actorRole:'BRANCH_SALES_USER'}));
console.log('PASS: demo recovery eligibility denies production, non-demo workspace, active policy and unauthorized roles.');

import assert from 'node:assert/strict';
import {parseCenterScope,EXPORT_GROUPS} from '../shared/models/export-center';
assert.deepEqual(parseCenterScope('CENTER:XLSX:SALES,FINANCE'),{kind:'center',format:'XLSX',groups:['SALES','FINANCE']});
assert.equal(parseCenterScope('CENTER:JSON:'+EXPORT_GROUPS.map(x=>x[0]).join(','))?.kind,'center');
assert.deepEqual(parseCenterScope('GST:2026-11'),{kind:'gst',format:'XLSX',month:'2026-11'});
for(const value of ['CENTER:XLSX:DmsUser','CENTER:XLSX:','CENTER:XLSX:SALES,SALES','CENTER:CSV:SALES','GST:2026-13','GST:2026-00','GST:2026-01;DROP TABLE'])assert.throws(()=>parseCenterScope(value));
assert.equal(parseCenterScope('FULL'),null);
console.log('PASS: export request allowlist and GST period validation.');

import {requiredExportRights,missingExportRights,EXPORT_GROUP_RIGHTS} from '../shared/models/export-center';
import {accessRights} from '../shared/models/live-access';
const sales=parseCenterScope('CENTER:XLSX:SALES')!;
assert(!requiredExportRights(sales).includes('banking.view'));
assert(!EXPORT_GROUP_RIGHTS.INVENTORY.includes('stockAdjustments.view'));
for(const rights of Object.values(EXPORT_GROUP_RIGHTS))for(const right of rights)assert(right==='users.manageSettings'||right==='branches.view'||accessRights.includes(right), 'Unregistered export permission: '+right);
assert.deepEqual(missingExportRights(sales,right=>right!=='salesOrders.viewAll'),['salesOrders.viewAll']);
assert.equal(missingExportRights(parseCenterScope('CENTER:XLSX:ORGANIZATION')!,right=>EXPORT_GROUP_RIGHTS.ORGANIZATION.includes(right)).length,0);
console.log('PASS: selected module grants, registered rights and explicit denial reporting.');

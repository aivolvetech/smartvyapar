import assert from 'node:assert/strict';
import {moqQuantity, matchingMoq, type MoqProduct} from '../shared/models/moq-reorder';
import {buildMoqWorkbook} from '../electron/services/moq-export.service';
assert.deepEqual(moqQuantity(5,20,25),{below:true,shortage:15,orderQty:25});
assert.deepEqual(moqQuantity(12,40,20),{below:true,shortage:28,orderQty:28});
assert.deepEqual(moqQuantity(10,10,20),{below:false,shortage:0,orderQty:0});
assert.equal(moqQuantity(0,null,null).below,false);
const product=(id:string,supplierId:string|null,stock:number):MoqProduct=>({
  productId:id,productCode:id,productName:'Product '+id,unit:'PCS',supplierId,supplierName:supplierId?'Supplier '+supplierId:null,supplierCode:supplierId,
  stock,minimum:20,moq:25,...moqQuantity(stock,20,25)
});
const products=[product('a','1',0),product('b','2',5),product('c',null,15),product('d','1',20)];
assert.equal(matchingMoq(products,null,'').length,3);
assert.deepEqual(matchingMoq(products,'1','').map(p=>p.productId),['a']);
const report={branchId:'b1',branchName:'Branch One',products};
assert.equal(buildMoqWorkbook(report,null,'').SheetNames.length,3);
assert.deepEqual(buildMoqWorkbook(report,'1','').SheetNames,['Supplier 1']);
assert.deepEqual(buildMoqWorkbook(report,'','').SheetNames,['Unassigned Supplier']);
assert.throws(()=>buildMoqWorkbook(report,'unknown',''));
console.log('PASS MOQ boundary, supplier isolation, unassigned mapping and workbook grouping');

import {workspaceRoutes} from '../src/navigation/dmsNavigation';
import type {BranchContextState} from '../shared/models/branch';
const branch={supportsLegacyOperations:false} as BranchContextState;
assert(workspaceRoutes(['data.export','users.manageSettings'],branch).allowed('settings-transaction-reset'));
assert(!workspaceRoutes(['data.export'],branch).allowed('settings-transaction-reset'));
assert(!workspaceRoutes(['users.manageSettings'],branch).allowed('settings-transaction-reset'));
assert(!workspaceRoutes(['data.export','users.manageSettings'],branch,['data']).allowed('settings-transaction-reset'));
console.log('PASS transaction reset navigation grants and feature denial');

import assert from 'node:assert/strict';
import { compareRuntimeGrants } from '../shared/models/standard-role-cutover';
const role = 'BRANCH_SALES_USER';
assert.deepEqual(compareRuntimeGrants(role, ['salesOrders.view'], ['salesOrders.view', 'salesOrders.create']), {
  proposedRole: role, added: ['salesOrders.create'], removed: [], retained: ['salesOrders.view'], requiresReview: true,
});
assert.deepEqual(compareRuntimeGrants(role, ['salesOrders.view', 'salesOrders.create'], ['salesOrders.view']).removed, ['salesOrders.create']);
assert.equal(compareRuntimeGrants(role, [], []).requiresReview, false);
assert.equal(compareRuntimeGrants(role, [], [], true).requiresReview, true);
assert.equal(compareRuntimeGrants(role, ['dashboard.view', 'dashboard.view'], ['dashboard.view']).retained.length, 1);
assert.equal(compareRuntimeGrants(role, ['dashboard.view'], ['dashboard.view']).requiresReview, false);
console.log('PASS: runtime grant comparison; scope and activation remain outside this test.');

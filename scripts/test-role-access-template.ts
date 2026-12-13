import assert from 'node:assert/strict';
import { standardPermissionRows, validateStandardRoleUpdate } from '../shared/models/standard-role-permissions';
import { DELEGATABLE_CAPABILITIES, type Capability } from '../shared/models/feature-control';

const supported = DELEGATABLE_CAPABILITIES;
const rows = standardPermissionRows(supported, ['salesOrders.view']);
assert.equal(rows.flatMap(row => row.cells).length, new Set(supported).size);
const sales = rows.find(row => row.feature === 'salesOrders');
assert(sales);
assert.equal(sales.cells.find(cell => cell.capability === 'salesOrders.view')?.checked, true);
assert.equal(sales.cells.find(cell => cell.capability === 'salesOrders.create')?.column, 'create');
assert.equal(sales.cells.find(cell => cell.capability === 'salesOrders.editDraft')?.column, 'edit');
assert.equal(sales.cells.find(cell => cell.capability === 'salesOrders.post')?.column, 'additional');
assert(!rows.flatMap(row => row.cells).some(cell => cell.capability === 'dashboard.deleteDraft'));
const valid: Capability[] = ['salesOrders.view', 'salesOrders.create'];
assert.deepEqual(validateStandardRoleUpdate('COMPANY_ADMIN', 'BRANCH_SALES_USER', valid, supported), [...valid].sort());
assert.deepEqual(validateStandardRoleUpdate('COMPANY_OWNER', 'COMPANY_ADMIN', [], supported), []);
assert.throws(() => validateStandardRoleUpdate('COMPANY_ADMIN', 'COMPANY_ADMIN', valid, supported));
assert.throws(() => validateStandardRoleUpdate('COMPANY_ADMIN', 'COMPANY_OWNER', valid, supported));
for (const actor of ['BRANCH_MANAGER_ADMIN', 'BRANCH_SALES_USER', 'BRANCH_ACCOUNTING_USER'] as const) {
  assert.throws(() => validateStandardRoleUpdate(actor, 'BRANCH_SALES_USER', valid, supported));
}
assert.throws(() => validateStandardRoleUpdate('COMPANY_OWNER', 'BRANCH_SALES_USER', ['salesOrders.post'], supported));
assert.throws(() => validateStandardRoleUpdate('COMPANY_OWNER', 'BRANCH_SALES_USER', ['salesOrders.viewAll'], supported));
assert.throws(() => validateStandardRoleUpdate('COMPANY_OWNER', 'BRANCH_SALES_USER', ['users.manageSettings'], supported));
const frozen = Object.freeze([...valid, 'salesOrders.view' as const]);
assert.deepEqual(validateStandardRoleUpdate('COMPANY_OWNER', 'BRANCH_SALES_USER', frozen, supported), [...valid].sort());
assert.equal(frozen.length, 3);
// Synthetic registry tests future record-scope dependencies; not runtime grants.
const scopeRegistry: Capability[] = ['salesOrders.view', 'salesOrders.viewAll', 'salesOrders.modifyAll'];
assert.throws(() => validateStandardRoleUpdate('COMPANY_OWNER', 'BRANCH_SALES_USER', ['salesOrders.view', 'salesOrders.modifyAll'], scopeRegistry));
assert.equal(validateStandardRoleUpdate('COMPANY_OWNER', 'BRANCH_SALES_USER', scopeRegistry, scopeRegistry).length, 3);
console.log('PASS: role template cells, editable grants, administrative boundaries, unsupported actions and scope dependencies.');

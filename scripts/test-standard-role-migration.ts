import assert from 'node:assert/strict';
import { STANDARD_ROLES, assessRoleMigration, type LegacyRoleSnapshot } from '../shared/models/standard-role-migration';

const base: LegacyRoleSnapshot = {
  userId: 'fixture-user',
  template: 'SALESPERSON',
  customRoleId: null,
  effectiveCapabilities: ['salesOrders.view', 'salesOrders.create'],
  unrestrictedAdministrator: false,
};
const grants = { BRANCH_SALES_USER: ['salesOrders.view'] as const };
assert.equal(Object.keys(STANDARD_ROLES).length, 5);
assert.deepEqual(Object.keys(STANDARD_ROLES).sort(), [
  'BRANCH_ACCOUNTING_USER', 'BRANCH_MANAGER_ADMIN', 'BRANCH_SALES_USER',
  'COMPANY_ADMIN', 'COMPANY_OWNER',
]);
assert.deepEqual(assessRoleMigration(base, grants), {
  status: 'NO_ADDITIONAL_GRANTS', userId: base.userId, proposedRole: 'BRANCH_SALES_USER',
});
assert.equal(assessRoleMigration(base, { BRANCH_SALES_USER: [] }).status, 'NO_ADDITIONAL_GRANTS');
assert.equal(assessRoleMigration(base, {}).status, 'REVIEW_REQUIRED');
assert.equal(assessRoleMigration(base, { BRANCH_SALES_USER: ['salesOrders.view', 'salesOrders.post'] }).status, 'REVIEW_REQUIRED');
assert.equal(assessRoleMigration({ ...base, effectiveCapabilities: [] }, grants).status, 'REVIEW_REQUIRED');
assert.equal(assessRoleMigration({ ...base, customRoleId: 'custom-billing' }, grants).status, 'REVIEW_REQUIRED');
for (const template of ['COMPANY_ADMIN', 'COMPANY_OWNER'] as const) {
  assert.equal(assessRoleMigration({ ...base, template, unrestrictedAdministrator: true }, {
    COMPANY_ADMIN: [], COMPANY_OWNER: [],
  }).status, 'REVIEW_REQUIRED');
}
for (const template of ['SALES_MANAGER', 'POS_CASHIER', 'PURCHASE', 'INVENTORY', 'READ_ONLY'] as const) {
  assert.equal(assessRoleMigration({ ...base, template }, grants).status, 'REVIEW_REQUIRED');
}
assert.deepEqual(assessRoleMigration({ ...base, template: 'BRANCH_ADMIN' }, { BRANCH_MANAGER_ADMIN: [] }), {
  status: 'NO_ADDITIONAL_GRANTS', userId: base.userId, proposedRole: 'BRANCH_MANAGER_ADMIN',
});
for (const template of ['BANKING', 'ACCOUNTANT'] as const) {
  assert.equal(assessRoleMigration({ ...base, template }, { BRANCH_ACCOUNTING_USER: [] }).proposedRole, 'BRANCH_ACCOUNTING_USER');
}
assert.equal(assessRoleMigration({ ...base, template: 'ORDER_CREATION' }, grants).proposedRole, 'BRANCH_SALES_USER');
const frozen = Object.freeze({ ...base, effectiveCapabilities: Object.freeze([...base.effectiveCapabilities]) });
assert.deepEqual(assessRoleMigration(frozen, grants), assessRoleMigration(frozen, grants));
assert.deepEqual(frozen.effectiveCapabilities, ['salesOrders.view', 'salesOrders.create']);
console.log('PASS: five-role migration preflight, privilege escalation protection and legacy mapping. No database mutated.');

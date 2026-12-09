import assert from 'node:assert/strict';
import {
  FEATURE_REGISTRY, ROLE_TEMPLATES, MATRIX_CAPABILITIES, DELEGATABLE_CAPABILITIES,
  permissionMatrixCell, type FeatureControlState, type FeatureId,
} from '../shared/models/feature-control';

const policy: FeatureControlState = {
  implemented: ['branches', 'dashboard', 'purchase', 'salesOrders', 'users'],
  disabled: [],
  roleDefaults: { BANKING: [], ORDER_CREATION: [] },
  roleDenied: { BANKING: [], ORDER_CREATION: [] },
  templateDenied: {},
};

const cell = (role: keyof typeof ROLE_TEMPLATES, action: Parameters<typeof permissionMatrixCell>[1]) =>
  permissionMatrixCell(role, action, policy);

assert.equal(Object.keys(ROLE_TEMPLATES).length, 12);
assert.equal(cell('COMPANY_OWNER', 'purchase.view').checked, true);
assert.equal(cell('COMPANY_ADMIN', 'purchase.view').editable, false);
assert.equal(cell('COMPANY_OWNER', 'users.manageSettings').checked, true);
assert.equal(cell('SALESPERSON', 'purchase.view').state, 'NOT_GRANTED');
assert.equal(cell('SALESPERSON', 'purchase.view').editable, false);
assert.equal(cell('SALESPERSON', 'dashboard.create').state, 'NOT_APPLICABLE');
assert.equal(cell('SALESPERSON', 'stockTransfers.view').state, 'UNAVAILABLE');
assert.equal(cell('SALESPERSON', 'users.manageSettings').state, 'PROTECTED');
assert.equal(cell('SALESPERSON', 'users.manageSettings').checked, false);
assert.equal(cell('SALESPERSON', 'salesOrders.view').state, 'ALLOWED');
assert.equal(cell('SALESPERSON', 'branches.view').editable, false);
policy.templateDenied.SALESPERSON = ['salesOrders.view'];
assert.equal(cell('SALESPERSON', 'salesOrders.view').state, 'EXPLICIT_DENY');
assert.equal(cell('SALESPERSON', 'salesOrders.view').editable, true);
policy.roleDenied.ORDER_CREATION = ['salesOrders.view'];
assert.equal(cell('SALESPERSON', 'salesOrders.view').state, 'INHERITED_DENY');
assert.equal(cell('SALESPERSON', 'salesOrders.view').editable, false);
policy.disabled = ['purchase'];
assert.equal(cell('PURCHASE', 'purchase.view').state, 'COMPANY_DISABLED');
assert.equal(cell('PURCHASE', 'purchase.view').checked, false);
assert.equal(cell('COMPANY_ADMIN', 'purchase.view').checked, true);
assert.equal(cell('COMPANY_ADMIN', 'purchase.create').checked, false);
assert.ok(MATRIX_CAPABILITIES.includes('users.manageSettings'));
assert.ok(!DELEGATABLE_CAPABILITIES.includes('users.manageSettings'));
assert.ok(MATRIX_CAPABILITIES.every(cap => cap.split('.')[0] in FEATURE_REGISTRY));
assert.ok((policy.implemented as FeatureId[]).every(feature => feature in FEATURE_REGISTRY));
console.log('PASS: permission matrix states, protected admin preview, deny precedence, historical access, registry isolation.');

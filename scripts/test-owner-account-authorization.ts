import assert from 'node:assert/strict';
import { assertOwnerAccountAdministration as check, assertPasswordResetAuthority } from '../shared/models/owner-account-authorization';
assert.throws(() => check('COMPANY_ADMIN', undefined, 'COMPANY_OWNER'));
assert.throws(() => check('COMPANY_ADMIN', 'COMPANY_OWNER', 'COMPANY_ADMIN'));
assert.throws(() => check('COMPANY_ADMIN', 'COMPANY_OWNER', undefined));
assert.throws(() => check('COMPANY_ADMIN', 'COMPANY_OWNER', 'COMPANY_OWNER'));
assert.doesNotThrow(() => check('COMPANY_OWNER', undefined, 'COMPANY_OWNER'));
assert.doesNotThrow(() => check('COMPANY_ADMIN', 'SALESPERSON', 'SALESPERSON'));
assert.doesNotThrow(() => check('COMPANY_ADMIN', undefined, 'BANKING'));
assert.throws(() => check('BRANCH_ADMIN', undefined, 'SALESPERSON'));
console.log('PASS: owner account administration guard.');

assert.doesNotThrow(()=>assertPasswordResetAuthority('COMPANY_OWNER'));
assert.doesNotThrow(()=>assertPasswordResetAuthority('COMPANY_ADMIN'));
for(const role of ['BRANCH_ADMIN','SALESPERSON','ACCOUNTANT'] as const) assert.throws(()=>assertPasswordResetAuthority(role));

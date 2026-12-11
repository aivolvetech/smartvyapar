import assert from 'node:assert/strict';
import {parseCustomerStatus} from '../shared/models/customer-status';
for(const value of ['Active',' ACTIVE ','TRUE',true,1,'YES'])assert.equal(parseCustomerStatus(value),true);
for(const value of ['Inactive','FALSE',false,0,'NO'])assert.equal(parseCustomerStatus(value),false);
for(const value of ['', ' ',null,undefined])assert.equal(parseCustomerStatus(value),undefined);
for(const value of ['unknown','2',2])assert.throws(()=>parseCustomerStatus(value));
console.log('Customer status parser assertions passed');

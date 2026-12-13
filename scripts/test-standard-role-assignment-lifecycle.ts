import assert from 'node:assert/strict';
import Database from 'better-sqlite3-multiple-ciphers';
import { stageUserStandardRole } from '../electron/database/repositories/standard-role-assignment.repository';
const db = new Database(':memory:');
try {
  db.exec('CREATE TABLE DmsUser(userId TEXT PRIMARY KEY, role TEXT, profile TEXT, customRoleId TEXT, standardRoleId TEXT)');
  const insert = db.prepare('INSERT INTO DmsUser VALUES (?,?,?,?,NULL)');
  insert.run('owner','ADMIN',JSON.stringify({roleTemplate:'COMPANY_OWNER'}),null);
  insert.run('sales','ORDER_CREATION',null,null);
  insert.run('custom','ORDER_CREATION',null,'custom');
  insert.run('bad','BANKING',JSON.stringify({roleTemplate:'COMPANY_OWNER'}),null);
  const get = (id:string) => (db.prepare('SELECT standardRoleId FROM DmsUser WHERE userId=?').get(id) as {standardRoleId:string|null}).standardRoleId;
  for(const id of ['owner','sales','custom','bad']) stageUserStandardRole(db,id);
  assert.equal(get('owner'),'COMPANY_OWNER');
  assert.equal(get('sales'),'BRANCH_SALES_USER');
  assert.equal(get('custom'),null);
  assert.equal(get('bad'),null);
  db.prepare('UPDATE DmsUser SET profile=? WHERE userId=?').run(JSON.stringify({roleTemplate:'READ_ONLY'}),'sales');
  stageUserStandardRole(db,'sales');
  assert.equal(get('sales'),null);
  assert.throws(()=>stageUserStandardRole(db,'missing'));
  assert.throws(()=>db.transaction(()=>{db.prepare("UPDATE DmsUser SET role='BANKING',profile=NULL WHERE userId='owner'").run();stageUserStandardRole(db,'owner');throw new Error('rollback');})());
  assert.equal(get('owner'),'COMPANY_OWNER');
  console.log('PASS: staged role assignment lifecycle and transaction rollback.');
} finally {db.close();}

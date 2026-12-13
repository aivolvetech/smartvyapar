import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-standard-role-'));
let db: Database.Database | undefined;
try {
  const file = path.join(tmp, 'fixture.db');
  db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.exec(`CREATE TABLE DmsUser (userId TEXT PRIMARY KEY, username TEXT, role TEXT, profile TEXT, customRoleId TEXT, salt TEXT, passwordHash TEXT);
    CREATE TABLE DmsUserBranch (userId TEXT REFERENCES DmsUser(userId), branchId TEXT);
    INSERT INTO DmsUserBranch VALUES (NULL, 'branch');
  `);
  const insert = db.prepare('INSERT INTO DmsUser VALUES (?, ?, ?, ?, ?, ?, ?)');
  const fixtures = [
    ['owner','ADMIN','COMPANY_OWNER',null,'COMPANY_OWNER'],
    ['admin','ADMIN',null,null,'COMPANY_ADMIN'],
    ['manager','ORDER_CREATION','BRANCH_ADMIN',null,'BRANCH_MANAGER_ADMIN'],
    ['sales','ORDER_CREATION','SALESPERSON',null,'BRANCH_SALES_USER'],
    ['bank','BANKING','ACCOUNTANT',null,'BRANCH_ACCOUNTING_USER'],
    ['custom','ORDER_CREATION','SALESPERSON','custom-id',null],
    ['cashier','ORDER_CREATION','POS_CASHIER',null,null],
    ['invalid','BANKING','COMPANY_OWNER',null,null],
  ] as const;
  for (const [id, role, template, custom] of fixtures) {
    insert.run(id,id,role,template ? JSON.stringify({roleTemplate:template}) : null,custom,'fixture-salt','fixture-hash');
  }
  db.prepare('INSERT INTO DmsUserBranch VALUES (?, ?)').run('sales','branch-a');
  const before = db.prepare('SELECT userId, username, role, profile, customRoleId, salt, passwordHash FROM DmsUser ORDER BY userId').all();
  const branches = db.prepare('SELECT * FROM DmsUserBranch').all();
  const sql = fs.readFileSync(path.resolve(__dirname,'../prisma/migrations/20261213000100_standard_role_assignment/migration.sql'),'utf8');
  db.transaction(() => db!.exec(sql))();
  for (const [id,,,,expected] of fixtures) {
    assert.equal((db.prepare('SELECT standardRoleId FROM DmsUser WHERE userId = ?').get(id) as {standardRoleId:string|null}).standardRoleId,expected);
  }
  assert.deepEqual(db.prepare('SELECT userId, username, role, profile, customRoleId, salt, passwordHash FROM DmsUser ORDER BY userId').all(),before);
  assert.deepEqual(db.prepare('SELECT * FROM DmsUserBranch').all(),branches);
  assert.throws(() => db!.prepare("UPDATE DmsUser SET standardRoleId='INVALID' WHERE userId='sales'").run());
  db.prepare("UPDATE DmsUser SET profile=? WHERE userId='sales'").run(JSON.stringify({roleTemplate:'READ_ONLY'}));
  assert.equal((db.prepare("SELECT standardRoleId FROM DmsUser WHERE userId='sales'").get() as {standardRoleId:null}).standardRoleId,null);
  db.close();
  db = new Database(file);
  assert.equal((db.prepare("SELECT standardRoleId FROM DmsUser WHERE userId='owner'").get() as {standardRoleId:string}).standardRoleId,'COMPANY_OWNER');
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  console.log('PASS: staged role migration, invalid mappings, credentials and branch preservation, stale assignment invalidation and reopen.');
} finally {
  if (db?.open) db.close();
  fs.rmSync(tmp,{recursive:true,force:true});
}

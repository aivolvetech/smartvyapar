import {mockHandlers} from './mock-electron';
import { CustomerService } from '../electron/services/customer.service';
import { registerCustomerIpc } from '../electron/ipc/customer.ipc';
import { registerBranchIpc } from '../electron/ipc/branch.ipc';
import { registerDmsSessionIpc } from '../electron/ipc/dms-session.ipc';
import { IPC_CHANNELS as channels } from '../shared/types/ipc';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { initializeDatabase } from '../electron/database/database-initializer';
import { closeDatabaseConnection, getDatabaseConnection } from '../electron/database/database-connection';
import { ShopService } from '../electron/services/shop.service';
import { BranchRepository } from '../electron/database/repositories/branch.repository';
import { branchContextService } from '../electron/services/branch-context.service';
import { changeCompanyPassword, getDmsSession, loginCompany, manageDmsUsers, setupCompanyAdministrator } from '../electron/services/dms-session.service';
import { featureAccessAllowed, manageCustomRoles } from '../electron/services/feature-control.service';
import { activePolicy, liveRights, manageAccess, orderAccessScope } from '../electron/services/live-access.service';
import { STANDARD_ROLES, type StandardRoleId } from '../shared/models/standard-role-migration';
import { ROLE_TEMPLATES, type Capability } from '../shared/models/feature-control';
import { storageTemplate } from '../shared/models/live-access';

async function verify() {
  const root=process.cwd(), dir=fs.mkdtempSync(path.join(os.tmpdir(),'sv-live-'));
  try {
    fs.cpSync(path.join(root,'prisma/migrations'), path.join(dir,'prisma/migrations'),{recursive:true});
    process.chdir(dir);
    assert(await initializeDatabase());
    const shop=await new ShopService().createOrUpdateShop({name:'Live access fixture'});
    const owner=setupCompanyAdministrator(1,'owner','FixtureOwner-Password!').user!;
    const branches=new BranchRepository(), main=branches.ensureMainBranchForShop(shop.id);
    const other=branches.create(shop.id,{code:'OTHER',name:'Other'});
    const custom=manageCustomRoles(owner,{action:'save',name:'Legacy',baseRole:'ORDER_CREATION',permissions:['salesOrders.view'],isActive:true})[0];
    manageDmsUsers(1,{action:'create',username:'legacy',password:'Legacy-Fixture-Initial!',role:'ORDER_CREATION',customRoleId:custom.id,
      branchIds:[main.id],profile:{salesOrderVisibility:'OWN'}});
    let state=manageAccess(1,{action:'review'});
    const roles=Object.keys(STANDARD_ROLES) as StandardRoleId[];
    const grants:Record<StandardRoleId,Capability[]>={
      COMPANY_OWNER:['dashboard.view','products.view'],COMPANY_ADMIN:['dashboard.view'],
      BRANCH_MANAGER_ADMIN:['dashboard.view','inventory.view','inventory.viewValuation','stockTransfers.view'],
      BRANCH_SALES_USER:['dashboard.view','salesOrders.view','salesOrders.create','salesOrders.viewAll','customers.view'],
      BRANCH_ACCOUNTING_USER:['dashboard.view','accounts.view','outstanding.customerBalance'],
    };
    for (const target of roles) {
      state=manageAccess(1,{action:'save',target,permissions:grants[target],expectedRevision:state.policy.revision});
      assert.equal(activePolicy(),undefined);
    }
    assert.throws(()=>manageAccess(1,{action:'save',target:'COMPANY_ADMIN',permissions:[],expectedRevision:0}),/Reload/);
    const db=getDatabaseConnection();
    const before=()=>db.prepare('SELECT userId,role,profile,customRoleId,standardRoleId FROM DmsUser ORDER BY userId').all();
    const snapshot=before();
    const assignments:Record<string,StandardRoleId>=Object.fromEntries(state.accounts.map(a=>[a.userId,a.role ?? 'BRANCH_SALES_USER']));
    const activation={action:'activate' as const,expectedRevision:state.policy.revision,review:state.review,assignments};
    assert.throws(()=>manageAccess(1,{...activation,assignments:{...assignments,[state.accounts[1].userId]:'COMPANY_ADMIN'}}));
    assert.deepEqual(before(),snapshot);
    assert.equal(activePolicy(),undefined);
    manageAccess(1,activation);
    assert.equal(getDmsSession(1).user,null);
    registerBranchIpc();
    registerCustomerIpc();
    const customer=new CustomerService().createCustomer({name:'RBAC Customer Fixture',customerType:'RETAIL',customerCode:'RBAC-CUSTOMER'});
    registerDmsSessionIpc();
    async function invoke(id:number,channel:string,...args:unknown[]) {
      const frame={url:'http://localhost:5173/'};
      const event={senderFrame:frame,sender:{id,mainFrame:frame}};
      return await mockHandlers.get(channel)!(event,...args) as {success:boolean;data?:unknown;error?:string};
    }
    const current=loginCompany(1,'owner','FixtureOwner-Password!').user!;
    assert.equal(current.userId,owner.userId);
    assert(featureAccessAllowed(current,'users.manageSettings'));
    assert(!featureAccessAllowed(current,'purchase.post'));
    assert(!featureAccessAllowed(current,'inventory.viewValuation'));
    assert(!featureAccessAllowed(current,'products.unknown'));
    loginCompany(2,'legacy','Legacy-Fixture-Initial!');
    const legacy=changeCompanyPassword(2,'Legacy-Fixture-Initial!','Legacy-Fixture-Permanent!').user!;
    assert.equal(legacy.customRoleId,null);
    assert(featureAccessAllowed(legacy,'salesOrders.view'));
    assert(featureAccessAllowed(legacy,'salesOrders.create'));
    assert.deepEqual(orderAccessScope(legacy).ownerUserIds,[legacy.userId]);
    const users=[current];
    for (const [i,target] of roles.slice(1).entries()) {
      const roleTemplate=storageTemplate[target],role=ROLE_TEMPLATES[roleTemplate].baseRole;
      const username='member'+i, sender=10+i;
      manageDmsUsers(1,{action:'create',username,password:'Fixture-Temporary!',role,branchIds:[main.id],
        profile:{roleTemplate,salesOrderVisibility:'COMPANY'}});
      const pending=loginCompany(sender,username,'Fixture-Temporary!').user!;
      assert.deepEqual(liveRights(pending),[]);
      const user=changeCompanyPassword(sender,'Fixture-Temporary!','Fixture-Permanent!').user!;
      users.push(user);
      assert.equal(user.standardRole,target);
      assert(featureAccessAllowed(user,'dashboard.view'));
      if (i>0) {
        assert.throws(()=>branchContextService.selectBranch(sender,other.id),/assigned/);
        assert.throws(()=>manageAccess(sender,{action:'review'}));
      }
    }
    for(const id of [1,10,11,12,13]){
      const dashboard=await invoke(id,channels.STANDARD_DASHBOARD);
      assert(dashboard.success, dashboard.error);
      assert(dashboard.data && typeof dashboard.data==='object');
      assert.equal('activeUsers' in dashboard.data,id===1 || id===10);
      assert.equal('orders' in dashboard.data,id===12);
      assert.equal('lowStock' in dashboard.data,id===11);
      assert.equal('receivable' in dashboard.data,id===13);
      assert(!('payable' in dashboard.data || 'bank' in dashboard.data));
      assert.equal((dashboard.data as {fullOverview?:boolean}).fullOverview,false);
      assert.equal('orderMonths' in dashboard.data,id===12);
      assert.equal('recentOrders' in dashboard.data,id===12);
    }
    const customerList=await invoke(12,channels.CUSTOMER_LIST,{search:'RBAC-CUSTOMER',page:1,pageSize:15});
    assert(customerList.success,customerList.error);
    const customerRow=(customerList.data as {items:Record<string,unknown>[]}).items.find(r=>r.id===customer.id);
    assert(customerRow);
    assert.equal(customerRow.customerType,'RETAIL');
    assert.equal(customerRow.isActive,true);
    assert.equal(customerRow.isWalkIn,false);
    assert(!Object.hasOwn(customerRow,'outstanding'));
    assert(!(await invoke(12,channels.CUSTOMER_GET_BY_ID,customer.id)).success);
    assert((await invoke(1,channels.DMS_ACCESS,{action:'review'})).success);
    assert(!(await invoke(12,channels.DMS_ACCESS,{action:'review'})).success);
    assert(!(await invoke(12,channels.DMS_USERS,{action:'list'})).success);
    assert(!(await invoke(1,channels.DMS_CUSTOM_ROLES,{action:'list'})).success);
    assert(!(await invoke(1,channels.DMS_REPORT)).success);
    assert(!(await invoke(11,channels.BRANCH_CONTEXT_SELECT,other.id)).success);
    const list=await invoke(11,channels.STOCK_LOCATION_LIST,{branchId:main.id});
    assert(list.success && Array.isArray(list.data) && list.data.length);
    assert(list.data.every(loc=>loc.branchId===main.id && !('stockValue' in loc)));
    assert.deepEqual(orderAccessScope(users[3]),{});
    assert.deepEqual(orderAccessScope(users[3],true).ownerUserIds,[users[3].userId]);
    assert.throws(()=>manageAccess(10,{action:'save',target:'COMPANY_ADMIN',permissions:[],expectedRevision:activePolicy()!.revision}));
    const ownerBefore=before();
    assert(!(await invoke(12,channels.DMS_USERS,{action:'reset',username:'owner',password:'Unauthorized-Reset!'})).success);
    assert((await invoke(10,channels.DMS_USERS,{action:'reset',username:'owner',password:'Fixture-Owner-Reset!'})).success);
    assert.equal(getDmsSession(1).user,null);
    assert.deepEqual(before(),ownerBefore);
    assert.throws(()=>loginCompany(1,'owner','FixtureOwner-Password!'));
    const resetOwner=loginCompany(1,'owner','Fixture-Owner-Reset!').user!;
    assert.equal(resetOwner.userId,owner.userId);
    assert.equal(resetOwner.mustChangePassword,true);
    changeCompanyPassword(1,'Fixture-Owner-Reset!','FixtureOwner-Password!');
    assert((await invoke(1,channels.DMS_USERS,{action:'reset',username:'member0',password:'Fixture-Admin-Reset!'})).success);
    assert.equal(getDmsSession(10).user,null);
    assert.equal(loginCompany(10,'member0','Fixture-Admin-Reset!').user?.mustChangePassword,true);
    changeCompanyPassword(10,'Fixture-Admin-Reset!','Fixture-Permanent!');
    assert.deepEqual(before(),ownerBefore);
    state=manageAccess(1,{action:'modules',disabled:['salesOrders'],expectedRevision:activePolicy()!.revision});
    assert.equal(getDmsSession(12).user,null);
    assert(!(await invoke(12,channels.BRANCH_CONTEXT_GET)).success);
    assert.deepEqual(liveRights(users[3]),[]);
    assert(!featureAccessAllowed(loginCompany(12,'member2','Fixture-Permanent!').user!,'salesOrders.view'));
    await closeDatabaseConnection();
    assert(await initializeDatabase());
    assert.equal(activePolicy()?.revision,state.policy.revision);
    assert.equal(loginCompany(1,'owner','FixtureOwner-Password!').user?.userId,owner.userId);
    assert.equal(loginCompany(2,'legacy','Legacy-Fixture-Permanent!').user?.userId,legacy.userId);
    console.log('PASS: encrypted upgrade, atomic rollback, five logins, denials, branch, revocation and reopen');
  } finally {
    await closeDatabaseConnection();
    process.chdir(root);
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
void verify().catch(error=>{ console.error(error); process.exitCode=1; });

import { guardedOperation } from './reset-maintenance-gate';
import { SalesOrderRepository } from '../database/repositories/sales-order.repository';
import { verifiedRestrictionBackup } from '../services/restriction-backup.service';
import { recoverDemoOwner } from '../services/demo-owner-recovery.service';
import { SalesOrderService } from '../services/sales-order.service';
import { InventoryService } from '../services/inventory.service';
import { getDatabaseConnection } from '../database/database-connection';
import { liveRights, orderAccessScope, manageAccess, enrollLegacyCompanyOwner } from '../services/live-access.service';
import { branchContextService } from '../services/branch-context.service';
import { implementedFeatures } from './business-capabilities';
import { manageFeaturePolicy, manageCustomRoles, featureAccessAllowed, resolveBankingScope } from '../services/feature-control.service';
import { DELEGATABLE_CAPABILITIES, templateCapabilities, type FeatureControlRequest, type CustomRoleRequest } from '../../shared/models/feature-control';
import {getDatabaseStatus} from '../database/database-initializer';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
const guardedHandle:typeof ipcMain.handle=(channel,listener)=>ipcMain.handle(channel,(event,...args)=>guardedOperation(()=>listener(event,...args)));
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { getDmsSession, loginCompany, logoutCompany, manageDmsUsers, needsCompanyAdministrator, setupCompanyAdministrator, changeCompanyPassword } from '../services/dms-session.service';
import { DmsSession, DmsUserRequest } from '../../shared/models/dms-session';
import { authorizeFinancialReport, handleBusinessIpc, isTrustedSender } from './security';
import { BankingRequest } from '../../shared/models/dms-banking';
import { DmsBankingService } from '../services/dms-banking.service';
import { DmsReportRepository } from '../database/repositories/dms-report.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { AccountsRepository } from '../database/repositories/accounts.repository';
import type { AccountsRequest } from '../../shared/models/accounts';
import type { CommercialNoteRequest } from '../../shared/models/commercial-note';
import { CommercialNoteService } from '../services/commercial-note.service';
import { resolveCustomerFinanceScope } from '../services/sales-order-scope.service';



function sessionResponse(session: DmsSession): DmsSession {
  const user = session.user;
  if (!user) return {...session,loginDiagnostics:{databaseState:getDatabaseStatus(),version:app.getVersion()}};
  if (user?.standardRole) return {...session,effectiveCapabilities:liveRights(user) ?? []};
  if (!user || user.role === 'ADMIN' || user.mustChangePassword) return session;
  const candidateCapabilities = user.customRoleId
    ? DELEGATABLE_CAPABILITIES
    : templateCapabilities(user.roleTemplate);
  const effectiveCapabilities = candidateCapabilities.filter(action => featureAccessAllowed(user, action));
  return { ...session, effectiveCapabilities };
}

export function registerDmsSessionIpc() {
  handleBusinessIpc(IPC_CHANNELS.STANDARD_DASHBOARD, event => {
    try {
      const user = getDmsSession(event.sender.id).user;
      const shop = new ShopRepository().getShop();
      if (!user?.standardRole || !shop) throw Error('Dashboard unavailable.');
      const rights = liveRights(user) ?? [];
      if (!rights.includes('dashboard.view')) throw Error('Dashboard access required.');
      const scope = branchContextService.requireInventoryScope(event.sender.id);
      const data:import('../../shared/models/live-access').DashboardFacts = {year:new Date().getFullYear()};
      try { authorizeFinancialReport(event.sender.id,'dashboard.view'); data.fullOverview=true; } catch { data.fullOverview=false; }
      if (rights.includes('users.manageSettings')) {
        data.activeUsers=(getDatabaseConnection().prepare('SELECT count(*) AS total FROM DmsUser WHERE isActive=1').get() as {total:number}).total;
      }
      if (rights.includes('salesOrders.view')) {
        const months = new SalesOrderService().monthly(data.year,{...orderAccessScope(user),branchScope:scope});
        data.orderMonths=months.map(m=>({month:m.month,total:m.total,draft:m.draft,confirmed:m.confirmed,invoiced:m.invoiced,cancelled:m.cancelled}));
        data.draft=months.reduce((sum,m)=>sum+m.draft,0);
        data.cancelled=months.reduce((sum,m)=>sum+m.cancelled,0);
        data.recentOrders=new SalesOrderRepository().list(shop.id,'',1,'',{...orderAccessScope(user),branchScope:scope}).slice(0,8).map(o=>({id:o.id,reference:o.reference,retailerName:o.retailerName,orderDate:o.orderDate,status:o.status,totalPaise:o.totalPaise}));
        data.orders=months.reduce((sum,m)=>sum+m.total,0);
        data.confirmed=months.reduce((sum,m)=>sum+m.confirmed,0);
        data.invoiced=months.reduce((sum,m)=>sum+m.invoiced,0);
      }
      if (rights.includes('inventory.view') && rights.includes('inventory.viewValuation')) {
        const stock=new InventoryService(scope).getInventoryDashboardSummary();
        data.lowStock=stock.lowStockProducts;
        data.outOfStock=stock.outOfStockProducts;
      }
      if (rights.includes('accounts.view')) {
        const accounts=new AccountsRepository(scope);
        if (rights.includes('outstanding.customerBalance')) data.receivable=accounts.read(shop.id,{party:'customer'},resolveCustomerFinanceScope(user)).balances.reduce((sum,row)=>sum+Math.max(0,row.balance),0);
        if (rights.includes('outstanding.supplierBalance')) data.payable=accounts.read(shop.id,{party:'supplier'}).balances.reduce((sum,row)=>sum+Math.max(0,row.balance),0);
      }
      if (rights.includes('banking.view') && (rights.includes('banking.viewCashBalance') || rights.includes('banking.viewBankBalance'))) {
        const {accounts}=new DmsBankingService(scope).run({action:'list'},user.username,resolveBankingScope(user));
        if (rights.includes('banking.viewCashBalance')) data.cash=accounts.reduce((s,a)=>s+(a.kind==='CASH'?a.balancePaise:0),0)/100;
        if (rights.includes('banking.viewBankBalance')) data.bank=accounts.reduce((s,a)=>s+(a.kind==='BANK'?a.balancePaise:0),0)/100;
      }
      return {success:true,data};
    } catch(error) {
      return {success:false,error:error instanceof Error ? error.message : 'Dashboard unavailable.'};
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_ACCESS, async (event, request: import('../../shared/models/live-access').AccessRequest) => {
    try {
      if (request?.action==='recoverDemoOwner') {
        const review=manageAccess(event.sender.id,{action:'review'});
        if (!review.demoOwnerRecoveryAvailable || review.ownerUsername!==request.username) throw Error('Demo owner recovery is unavailable.');
        const user=getDmsSession(event.sender.id).user;
        const db=getDatabaseConnection();
        const window=BrowserWindow.fromWebContents(event.sender);
        if (!window || !user) throw Error('Open the demo company settings window.');
        const confirmation=await dialog.showMessageBox(window,{type:'warning',title:'Recover demo owner',message:'Reset the existing demo owner password?',detail:'This is only for the isolated Distributor Demo. All company sessions will end. The owner must change the temporary password.',buttons:['Cancel','Recover demo owner'],defaultId:0,cancelId:0});
        if (confirmation.response!==1 || event.sender.isDestroyed() || !isTrustedSender(event) || getDatabaseConnection()!==db || getDmsSession(event.sender.id).user!==user) throw Error('Recovery cancelled.');
        recoverDemoOwner(event.sender.id,request.username,request.administratorPassword,request.password);
        return {success:true,data:review};
      }
      if (request?.action==='enrollOwner') {
        const review=manageAccess(event.sender.id,{action:'review'});
        if (!review.ownerEnrollmentAvailable) throw Error('Owner enrollment is unavailable.');
        const user=getDmsSession(event.sender.id).user;
        const db=getDatabaseConnection();
        const window=BrowserWindow.fromWebContents(event.sender);
        if (!window || !user) throw Error('Open the company settings window.');
        const confirmation=await dialog.showMessageBox(window,{type:'warning',title:'Enroll company owner',message:'Register your existing administrator account as the first company owner?',detail:'Only confirm if you are authorized to administer this company. All users will be signed out. Existing owner accounts cannot be replaced.',buttons:['Cancel','Enroll owner'],defaultId:0,cancelId:0});
        if (confirmation.response!==1 || event.sender.isDestroyed() || !isTrustedSender(event) || getDatabaseConnection()!==db || getDmsSession(event.sender.id).user?.userId!==user.userId) throw Error('Owner enrollment cancelled.');
        enrollLegacyCompanyOwner(event.sender.id,request.password);
        return {success:true,data:review};
      }
      if(request?.action==='repairRestrictions'||request?.action==='rollbackRestrictions'){
        const actor=getDmsSession(event.sender.id).user,db=getDatabaseConnection();
        const review=manageAccess(event.sender.id,{action:'review'});
        if(actor?.roleTemplate!=='COMPANY_OWNER'||!review.active||review.review!==request.review||review.policy.revision!==request.expectedRevision)throw Error('Owner approval and current review required.');
        const window=BrowserWindow.fromWebContents(event.sender);
        if(!window)throw Error('Open company settings.');
        const answer=await dialog.showMessageBox(window,{type:'warning',title:'Confirm restriction reconciliation',message:'Apply the reviewed authorization changes?',detail:'An encrypted backup will be created and verified first. All sessions will end. Existing transactions and credentials are not changed.',buttons:['Cancel','Approve'],defaultId:0,cancelId:0});
        if(answer.response!==1||event.sender.isDestroyed()||!isTrustedSender(event)||getDatabaseConnection()!==db||getDmsSession(event.sender.id).user!==actor)throw Error('Cancelled or session changed.');
        const backup=await verifiedRestrictionBackup();
        if(getDatabaseConnection()!==db||getDmsSession(event.sender.id).user!==actor)throw Error('Company or session changed.');
        return {success:true,data:manageAccess(event.sender.id,request,backup)};
      }
      return {success:true, data:manageAccess(event.sender.id,request)};
    }
    catch (error) { return {success:false,error:error instanceof Error ? error.message : 'Access policy unavailable.'}; }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_CUSTOM_ROLES, (event, request: CustomRoleRequest) => {
    try {
      const user = getDmsSession(event.sender.id).user;
      if (!user) throw new Error('Sign in to continue.');
      return { success: true, data: manageCustomRoles(user, request) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not manage roles.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_FEATURE_CONTROL, (event, request: FeatureControlRequest) => {
    try {
      const user = getDmsSession(event.sender.id).user;
      if (!user) throw new Error('Sign in to continue.');
      return { success: true, data: manageFeaturePolicy(user, request, implementedFeatures) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not manage feature access.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_COMMERCIAL_NOTES, (event, request: CommercialNoteRequest) => {
    try {
      const session = getDmsSession(event.sender.id);
      if (!session.user) throw new Error('Sign in to continue.');
      const shop = new ShopRepository().getShop();
      if (!shop) throw new Error('Set up your company profile first.');
      const customerIds = resolveCustomerFinanceScope(session.user);
      return { success: true, data: new CommercialNoteService(branchContextService.requireInventoryScope(event.sender.id, request.action !== 'list')).run(shop.id, session.user.username, request, customerIds) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not save the note.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_ACCOUNTS, (_event, request: AccountsRequest) => {
    try {
      const shop = new ShopRepository().getShop();
      if (!shop) return { success: false, error: 'Set up your company profile first.' };
      const user = getDmsSession(_event.sender.id).user;
      if (!user) throw new Error('Sign in to continue.');
      const customerIds = request.party === 'customer' ? resolveCustomerFinanceScope(user) : undefined;
      return { success: true, data: new AccountsRepository(branchContextService.requireInventoryScope(_event.sender.id)).read(shop.id, request, customerIds) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not load accounts.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_USERS, (event, request: DmsUserRequest) => {
    try {
      return { success: true, data: manageDmsUsers(event.sender.id, request) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Could not manage users.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.DMS_REPORT, (_event, filter?: import('../../shared/models/dms-report').DmsReportFilter) => {
    try {
      const shop = new ShopRepository().getShop();
      if (!shop) return { success: false, error: 'Distributor profile is required.' };
      const today = new Date().toISOString().slice(0, 10);
      return { success: true, data: new DmsReportRepository(branchContextService.requireInventoryScope(_event.sender.id)).overview(shop.id, today, filter) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Distributor report failed.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.BANKING_WORKSPACE, (event, request: BankingRequest) => {
    try {
      const user = getDmsSession(event.sender.id).user;
      if (!user) throw new Error('Sign in to continue.');
      return { success: true, data: new DmsBankingService(branchContextService.requireInventoryScope(event.sender.id, request.action !== 'list')).run(request, user.username, resolveBankingScope(user)) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Banking action failed.' };
    }
  });
  guardedHandle(IPC_CHANNELS.DMS_SESSION, event => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    return { success: true, data: sessionResponse(getDmsSession(event.sender.id)) };
  });
  guardedHandle(IPC_CHANNELS.DMS_LOGIN, (event, request) => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const id = event.sender.id;
      const previous = getDmsSession(id).user;
      const data = loginCompany(id, request?.username, request?.password);
      if (!previous) event.sender.once('destroyed', () => logoutCompany(id));
      return { success: true, data: sessionResponse(data) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Login failed.' };
    }
  });
  guardedHandle(IPC_CHANNELS.DMS_SETUP_ADMIN, async (event, request) => {
    if (!isTrustedSender(event) || !needsCompanyAdministrator()) return { success: false, error: 'Access denied.' };
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window) throw new Error('Open the company setup window first.');
      const confirmation = await dialog.showMessageBox(window, {
        type: 'question',
        title: 'Set up company administrator',
        message: 'Create the first administrator for this encrypted company?',
        detail: 'Confirm only if you are authorized to administer the company on this Windows account.',
        buttons: ['Cancel', 'Create administrator'],
        defaultId: 0,
        cancelId: 0,
      });
      if (confirmation.response !== 1 || event.sender.isDestroyed()) {
        return { success: false, error: 'Administrator setup cancelled.' };
      }
      const id = event.sender.id;
      const data = setupCompanyAdministrator(id, request?.username, request?.password);
      event.sender.once('destroyed', () => logoutCompany(id));
      return { success: true, data: sessionResponse(data) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Administrator setup failed.' };
    }
  });
  guardedHandle(IPC_CHANNELS.DMS_CHANGE_PASSWORD, (event, request) => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      return { success: true, data: sessionResponse(changeCompanyPassword(event.sender.id, request?.password, request?.newPassword)) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Password change failed.' };
    }
  });
  guardedHandle(IPC_CHANNELS.DMS_LOGOUT, event => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    logoutCompany(event.sender.id);
    return { success: true };
  });
}

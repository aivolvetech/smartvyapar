import './mock-electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initializeDatabase } from '../electron/database/database-initializer';
import { closeDatabaseConnection, getDatabaseConnection } from '../electron/database/database-connection';
import { BranchRepository } from '../electron/database/repositories/branch.repository';
import { branchContextService } from '../electron/services/branch-context.service';
import {
  changeCompanyPassword, createLocalShopAdministrator, getDmsSession, loginCompany, manageDmsUsers, setupCompanyAdministrator,
} from '../electron/services/dms-session.service';
import { DmsBankingService } from '../electron/services/dms-banking.service';
import { featureAccessAllowed, manageCustomRoles, manageFeaturePolicy, resolveBankingScope } from '../electron/services/feature-control.service';
import { capabilityFor, implementedFeatures } from '../electron/ipc/business-capabilities';
import { ProductService } from '../electron/services/product.service';
import { SupplierService } from '../electron/services/supplier.service';
import { resolveSalesOrderScope } from '../electron/services/sales-order-scope.service';
import { SalesCsvService } from '../electron/services/import/sales-csv.service';
import { SalesOrderService } from '../electron/services/sales-order.service';
import { CustomerService } from '../electron/services/customer.service';
import { UnitOfMeasureRepository } from '../electron/database/repositories/unit-of-measure.repository';
import { ShopService } from '../electron/services/shop.service';
import { NumberSeriesRepository } from '../electron/database/repositories/number-series.repository';
import { IPC_CHANNELS } from '../shared/types/ipc';

async function verifyUpgrade(workspace: string) {
  const source = path.resolve(__dirname, '../prisma/migrations');
  const upgradeWorkspace = path.join(workspace, 'upgrade');
  const destination = path.join(upgradeWorkspace, 'prisma', 'migrations');
  const preP0 = '20261209000500';
  fs.cpSync(source, destination, { recursive: true, filter: file => {
    const version = /^\d{14}/.exec(path.basename(file))?.[0];
    return !version || version <= preP0;
  } });
  const weightMigration = path.join(destination, `${preP0}_product_and_sales_line_weight`, 'migration.sql');
  const weightSql = fs.readFileSync(weightMigration, 'utf8').replace(/\r\n/g, '\n');
  fs.writeFileSync(weightMigration, weightSql.replace(/\n/g, '\r\n'));
  process.chdir(upgradeWorkspace);
  assert(await initializeDatabase());
  const db = getDatabaseConnection();
  db.prepare("INSERT INTO Shop (id, name, updatedAt) VALUES ('existing-company', 'Existing company', CURRENT_TIMESTAMP)").run();
  db.prepare(`
    INSERT INTO Branch (id, shopId, code, name, branchType, isDefault, createdAt, updatedAt)
    VALUES ('existing-main', 'existing-company', 'MAIN', 'Main Branch', 'MAIN', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run();
  createLocalShopAdministrator(db, { username: 'existing', password: 'Existing-Owner-Password!' });
  await closeDatabaseConnection();
  fs.cpSync(source, destination, { recursive: true, force: false });
  fs.writeFileSync(weightMigration, weightSql);
  assert(await initializeDatabase());
  const upgraded = loginCompany(4, 'existing', 'Existing-Owner-Password!').user!;
  assert.ok(upgraded.userId);
  assert.equal(branchContextService.getContext(4)?.activeBranchId, 'existing-main');
  assert.equal(branchContextService.supportsLegacyOperations(4), true);
  assert.equal((await new ShopService().getShop())?.id, 'existing-company');
  assert.deepEqual(getDatabaseConnection().pragma('foreign_key_check'), []);
  await closeDatabaseConnection();
  fs.writeFileSync(weightMigration, weightSql + '\n-- Unexpected migration edit\n');
  assert.equal(await initializeDatabase(), false);
}

async function main() {
  const original = process.cwd();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-p0-'));
  const migrations = path.join(workspace, 'prisma', 'migrations');
  const originalTestFlag = process.env.SMART_VYAPAR_TEST;
  try {
    fs.cpSync(path.resolve(__dirname, '../prisma/migrations'), migrations, { recursive: true });
    process.chdir(workspace);
    process.env.SMART_VYAPAR_TEST = 'true';
    assert(await initializeDatabase());
    const shop = await new ShopService().createOrUpdateShop({
      name: 'P0 Fixture', companyProfile: { tradeName: 'Fixture Traders', financialYearStartMonth: 7 },
    });
    assert.equal((await new ShopService().getShop())?.companyProfile?.tradeName, 'Fixture Traders');
    assert.equal(new NumberSeriesRepository().nextFormattedNumber(shop.id, 'SALES_INVOICE', '2026-06-01'), 'INPA/2526/00001');
    assert.equal(getDmsSession(1).user, null);
    assert.equal(getDmsSession(1).needsAdministrator, true);
    assert.throws(() => setupCompanyAdministrator(1, 'owner', 'VyaparDemoAdmin!'), /unique company password/);
    const admin = setupCompanyAdministrator(1, 'owner', 'Local-Owner-Password!').user!;
    assert.ok(admin.userId);
    assert.throws(() => setupCompanyAdministrator(2, 'another', 'Another-Password!'), /unavailable/);
    const repository = new BranchRepository();
    const mainBranch = repository.ensureMainBranchForShop(shop.id);
    const remote = repository.create(shop.id, {
      code: 'REMOTE', name: 'Remote Branch', isDefault: true, profile: { stateCode: '27', pinCode: '411001' },
    });
    assert.equal(repository.findById(shop.id, remote.id)?.profile?.stateCode, '27');
    assert.equal(branchContextService.getContext(1)?.supportsLegacyOperations, false);
    assert.equal(branchContextService.selectBranch(1, mainBranch.id).supportsLegacyOperations, true);
    assert.throws(() => repository.setActiveStatus(shop.id, mainBranch.id, false), /existing transactions/);
    manageDmsUsers(1, { action: 'create', username: 'entry', role: 'ORDER_CREATION', password: 'Temporary-Password!' });
    assert.throws(() => loginCompany(3, '@entry', 'Wrong-Password!'), /Invalid login/);
    const entry = loginCompany(3, ' @Entry ', 'Temporary-Password!').user!;
    assert.equal(entry.username, 'entry');
    assert.equal(entry.mustChangePassword, true);
    const changed = changeCompanyPassword(3, 'Temporary-Password!', 'Permanent-Password!').user!;
    assert.equal(changed.mustChangePassword, false);
    assert.equal(changed.userId, entry.userId);
    assert.throws(() => branchContextService.selectBranch(3, remote.id), /not assigned/);
    const [custom] = manageCustomRoles(admin, {
      action: 'save', name: 'Order review', baseRole: 'ORDER_CREATION',
      permissions: ['salesOrders.view', 'salesOrders.editDraft'], isActive: true,
    });
    assert.throws(() => manageCustomRoles(admin, {
      action: 'save', name: 'Escalation', baseRole: 'ORDER_CREATION', permissions: ['users.manageSettings'], isActive: true,
    }), /supported delegatable actions/);
    manageDmsUsers(1, { action: 'update', username: 'entry', role: 'ORDER_CREATION', isActive: true,
      customRoleId: custom.id, branchIds: [remote.id], defaultBranchId: remote.id,
      managerId: admin.userId, deniedPermissions: ['salesOrders.editDraft'], profile: { ownSalesOrdersOnly: true } });
    assert.equal(getDmsSession(3).user, null);
    const restricted = loginCompany(3, 'entry', 'Permanent-Password!').user!;
    assert.equal(restricted.customRoleName, 'Order review');
    assert.equal(featureAccessAllowed(restricted, 'salesOrders.view'), true);
    assert.equal(featureAccessAllowed(restricted, 'salesOrders.confirm'), false);
    assert.equal(featureAccessAllowed(restricted, 'salesOrders.editDraft'), false);
    assert.equal(branchContextService.getContext(3)?.activeBranchId, remote.id);
    assert.equal(branchContextService.supportsLegacyOperations(3), false);
    assert.throws(() => branchContextService.selectBranch(3, mainBranch.id), /not assigned/);
    assert.equal(restricted.salesOrderVisibility, 'OWN');
    const customer = new CustomerService().createCustomer({
      name: 'Retail Fixture', customerCode: 'P0-RETAIL', customerType: 'RETAIL', phone: '9812345678',
    });
    const unit = new UnitOfMeasureRepository().findByNormalizedShortName('pcs')!;
    const product = await new ProductService().createProduct({
      product: { productCode: 'P0-GOODS', name: 'Scope Fixture', primaryUnitId: unit.id, trackInventory: false },
      defaultPrice: { purchasePrice: 25, sellingPrice: 50, mrp: 60 }, barcodes: [],
    });
    const orders = new SalesOrderService();
    const orderInput = {
      retailerCode: customer.customerCode, reference: 'P0-OWNED', orderDate: new Date().toISOString().slice(0, 10),
      lines: [{ productCode: product.productCode, uom: unit.shortName, quantity: 1 }],
    };
    const owned = orders.save(orderInput, undefined, entry.userId, entry.username);
    const historical = orders.save({ ...orderInput, reference: 'P0-HISTORICAL' });
    const ownScope = resolveSalesOrderScope(restricted);
    assert.deepEqual(orders.list('', 1, '', ownScope).map(order => order.id), [owned.id]);
    assert.throws(() => orders.get(historical.id, ownScope), /not found/);
    assert.equal(orders.get(owned.id, ownScope).branchName, mainBranch.name);
    assert.equal(orders.get(owned.id, ownScope).history[0].actor, entry.username);
    assert.ok(!Object.hasOwn(orders.get(owned.id, ownScope), 'ownerUserId'));
    const activity = manageDmsUsers(1, { action: 'list', activityFor: entry.userId }).find(user => user.userId === entry.userId);
    assert.ok(activity?.activity?.some(event => event.action === 'UPDATED'));
    manageDmsUsers(1, { action: 'create', username: 'manager', role: 'ORDER_CREATION', password: 'Manager-Password!' });
    const manager = manageDmsUsers(1, { action: 'list' }).find(user => user.username === 'manager')!;
    manageDmsUsers(1, { action: 'update', username: 'entry', role: 'ORDER_CREATION', isActive: true,
      managerId: manager.userId, profile: { salesOrderVisibility: 'TEAM' } });
    assert.throws(() => manageDmsUsers(1, { action: 'update', username: 'manager', role: 'ORDER_CREATION',
      isActive: true, managerId: entry.userId }), /cycle/);
    manageDmsUsers(1, { action: 'update', username: 'manager', role: 'ORDER_CREATION', isActive: true,
      profile: { salesOrderVisibility: 'TEAM' } });
    const team = loginCompany(5, 'manager', 'Manager-Password!').user!;
    assert.deepEqual(orders.list('', 1, '', resolveSalesOrderScope(team)).map(order => order.id), [owned.id]);
    manageDmsUsers(1, { action: 'update', username: 'entry', role: 'ORDER_CREATION', isActive: true,
      customerCodes: [customer.customerCode], profile: { salesOrderVisibility: 'CUSTOMERS' } });
    const customerScoped = loginCompany(3, 'entry', 'Permanent-Password!').user!;
    const scope = resolveSalesOrderScope(customerScoped);
    assert.equal(new CustomerService().listCustomers({ page: 1, pageSize: 1 }, scope.customerIds).pagination.totalItems, 1);
    assert.equal(new CustomerService().listCustomers({ page: 1, pageSize: 10 }, []).items.length, 0);
    const other = new CustomerService().createCustomer({
      name: 'Other Retailer', customerCode: 'P0-OTHER', customerType: 'RETAIL', phone: '9823456789',
    });
    assert.throws(() => orders.get(historical.id, { customerIds: [other.id] }), /not found/);
    assert.throws(() => orders.preview({ ...orderInput, retailerCode: other.customerCode }, undefined, orderInput.orderDate, scope), /available active retailer/);
    const csv = 'ExternalOrderReference,RetailerCode,OrderDate,ProductCode,UOM,Quantity\n' +
      `P0-CSV-GOOD,${customer.customerCode},${orderInput.orderDate},${product.productCode},${unit.shortName},1\n` +
      `P0-CSV-BLOCKED,${other.customerCode},${orderInput.orderDate},${product.productCode},${unit.shortName},1`;
    const importer = new SalesCsvService();
    const mapping = Object.fromEntries(importer.run({ csv }).headers.map(header => [header, header]));
    const [accepted, rejected] = importer.run({ csv, mapping, importDrafts: true, skipBlocked: true },
      entry.userId, entry.username, scope).groups;
    assert.ok(accepted.draftId);
    assert.match(rejected.error ?? '', /available active retailer/);
    assert.equal(rejected.draftId, undefined);
    const banking = new DmsBankingService();
    const cash = banking.run({ action: 'account', kind: 'CASH', name: 'Assigned Cash' }, admin.username)
      .accounts.find(account => account.name === 'Assigned Cash')!;
    const bank = banking.run({ action: 'account', kind: 'BANK', name: 'Unassigned Bank' }, admin.username)
      .accounts.find(account => account.name === 'Unassigned Bank')!;
    const supplier = new SupplierService().createSupplier({ supplierCode: 'P0-SUPPLIER', name: 'P0 Supplier' });
    const addMovement = getDatabaseConnection().prepare(`
      INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, recordedBy, supplierId)
      VALUES (?, ?, ?, -10000, ?, ?, ?)
    `);
    const addSupplierLedger = getDatabaseConnection().prepare(`INSERT INTO SupplierLedgerEntry
      (id, shopId, branchId, supplierId, entryType, referenceType, referenceId, debitAmount, creditAmount, occurredAt, createdAt)
      VALUES (?, ?, ?, ?, 'PAYMENT', 'BANK_MOVEMENT', ?, 100, 0, ?, ?)`);
    for (const id of ['P0-CASH-MOVEMENT', 'P0-BANK-MOVEMENT']) {
      addSupplierLedger.run(id + '-ledger', shop.id, mainBranch.id, supplier.id, id, orderInput.orderDate, orderInput.orderDate);
    }
    addMovement.run('P0-CASH-MOVEMENT', cash.id, 'CASH', orderInput.orderDate, admin.username, supplier.id);
    addMovement.run('P0-BANK-MOVEMENT', bank.id, 'NEFT', orderInput.orderDate, admin.username, supplier.id);
    manageDmsUsers(1, { action: 'create', username: 'cashier', role: 'BANKING', password: 'Cashier-Password!' });
    manageDmsUsers(1, { action: 'update', username: 'cashier', role: 'BANKING', isActive: true,
      profile: { assignedBankAccountsOnly: true }, bankAccountIds: [cash.id] });
    const cashier = loginCompany(6, 'cashier', 'Cashier-Password!').user!;
    const cashScope = resolveBankingScope(cashier);
    const cashWorkspace = banking.run({ action: 'list' }, cashier.username, cashScope);
    assert.deepEqual(cashWorkspace.accounts.map(account => account.id), [cash.id]);
    assert.deepEqual(cashWorkspace.movements.map(movement => movement.id), ['P0-CASH-MOVEMENT']);
    assert.deepEqual(cashWorkspace.invoices, []);
    assert.deepEqual(cashWorkspace.suppliers, []);
    assert.throws(() => banking.run({ action: 'reconcile', id: 'P0-BANK-MOVEMENT' }, cashier.username, cashScope), /unavailable/);
    assert.ok(banking.run({ action: 'reconcile', id: 'P0-CASH-MOVEMENT' }, cashier.username, cashScope).movements[0].reconciledAt);
    const crossBankRole = manageCustomRoles(admin, {
      action: 'save', name: 'Cross-module assigned banking', baseRole: 'ORDER_CREATION',
      permissions: ['banking.view', 'banking.viewCashBalance', 'banking.viewBankBalance'],
      isActive: true,
    }).find(role => role.name === 'Cross-module assigned banking')!;
    manageDmsUsers(1, { action: 'create', username: 'crossbank', role: 'ORDER_CREATION',
      password: 'Crossbank-Password!', customRoleId: crossBankRole.id, branchIds: [mainBranch.id],
      profile: { assignedBankAccountsOnly: true }, bankAccountIds: [cash.id] });
    const crossBankUser = loginCompany(8, 'crossbank', 'Crossbank-Password!').user!;
    assert.equal(crossBankUser.assignedBankAccountsOnly, true);
    assert.deepEqual(resolveBankingScope(crossBankUser).accountIds, [cash.id]);
    assert.equal(featureAccessAllowed(crossBankUser, 'banking.post'), false);
    assert.deepEqual(banking.run({ action: 'list' }, crossBankUser.username, resolveBankingScope(crossBankUser))
      .accounts.map(account => account.id), [cash.id]);

    manageCustomRoles(admin, {action:'save', id:crossBankRole.id, name:crossBankRole.name,
      baseRole:'ORDER_CREATION', permissions:['banking.post'], isActive:true});
    assert.equal(getDmsSession(8).user, null);
    assert.equal(featureAccessAllowed(crossBankUser, 'banking.view'), false);
    const crossSalesRole = manageCustomRoles(admin, {
      action: 'save', name: 'Cross-module scoped sales', baseRole: 'BANKING',
      permissions: ['salesOrders.view'], isActive: true,
    }).find(role => role.name === 'Cross-module scoped sales')!;
    manageDmsUsers(1, { action: 'create', username: 'crosssales', role: 'BANKING',
      password: 'Crosssales-Password!', customRoleId: crossSalesRole.id, branchIds: [mainBranch.id],
      profile: { salesOrderVisibility: 'CUSTOMERS' }, customerCodes: [customer.customerCode] });
    const crossSalesUser = loginCompany(9, 'crosssales', 'Crosssales-Password!').user!;
    assert.equal(crossSalesUser.salesOrderVisibility, 'CUSTOMERS');
    assert.deepEqual(resolveSalesOrderScope(crossSalesUser).customerIds, [customer.id]);
    const outsideCustomerOrder = orders.save({ ...orderInput, retailerCode: other.customerCode, reference: 'P0-CROSS-SCOPE-OTHER' });
    assert.equal(orders.get(historical.id, resolveSalesOrderScope(crossSalesUser)).id, historical.id);
    assert.throws(() => orders.get(outsideCustomerOrder.id, resolveSalesOrderScope(crossSalesUser)), /not found/);
    manageDmsUsers(1, { action: 'update', username: 'crosssales', role: 'BANKING', isActive: true,
      profile: {} });
    assert.equal(getDmsSession(9).user, null);
    const defaultCrossSales = loginCompany(9, 'crosssales', 'Crosssales-Password!').user!;
    assert.equal(defaultCrossSales.salesOrderVisibility, 'OWN');
    assert.deepEqual(resolveSalesOrderScope(defaultCrossSales).ownerUserIds, [defaultCrossSales.userId]);

    manageDmsUsers(1, { action:'create', username:'standard-sales', role:'ORDER_CREATION',
      profile:{roleTemplate:'SALESPERSON'}, branchIds:[mainBranch.id], password:'Sales-Test-Password!' });
    const standard = loginCompany(81, 'standard-sales', 'Sales-Test-Password!').user!;
    assert.equal(standard.salesOrderVisibility, 'OWN');
    assert.equal(standard.customRoleId, null);
    assert(featureAccessAllowed(standard, 'salesOrders.view'));
    assert(!featureAccessAllowed(standard, 'purchase.view'));

    const transferRole = manageCustomRoles(admin, {action:'save', name:'Transfer fixture', templateId:'INVENTORY',
      baseRole:'ORDER_CREATION', permissions:['inventory.view','inventory.viewValuation','stockTransfers.view',
        'stockTransfers.create','salesOrders.confirm'], isActive:true}).find(r => r.name === 'Transfer fixture')!;
    manageDmsUsers(1, {action:'create', username:'transfer-staff', role:'ORDER_CREATION', customRoleId:transferRole.id,
      profile:{roleTemplate:'INVENTORY'}, branchIds:[mainBranch.id], password:'Transfer-Staff-Password!'});
    loginCompany(82,'transfer-staff','Transfer-Staff-Password!');
    const staff = changeCompanyPassword(82,'Transfer-Staff-Password!', 'Transfer-Changed-Password!').user!;
    assert(featureAccessAllowed(staff,'stockTransfers.view'));
    assert(featureAccessAllowed(staff,'stockTransfers.create'));
    assert(!featureAccessAllowed(staff,'stockTransfers.post'));
    assert(!featureAccessAllowed(staff,'salesOrders.confirm'));
    assert.throws(() => branchContextService.selectBranch(82,remote.id), /not assigned/);
    const mainLocation = repository.listLocationsByBranch(shop.id, mainBranch.id)[0];
    assert.ok(mainLocation);
    manageDmsUsers(1, { action: 'create', username: 'warehouse', role: 'ORDER_CREATION', password: 'Warehouse-Password!',
      profile: { roleTemplate: 'INVENTORY' }, branchIds: [mainBranch.id] });
    const warehouse = loginCompany(7, 'warehouse', 'Warehouse-Password!').user!;
    assert.equal(featureAccessAllowed(warehouse, 'inventory.view'), true);
    assert.equal(featureAccessAllowed(warehouse, 'purchase.view'), false);
    manageDmsUsers(1, { action: 'update', username: 'warehouse', role: 'ORDER_CREATION', isActive: true,
      profile: { roleTemplate: 'INVENTORY', assignedStockLocationsOnly: true }, stockLocationIds: [mainLocation.id] });
    const scopedWarehouse = loginCompany(7, 'warehouse', 'Warehouse-Password!').user!;
    assert.deepEqual(branchContextService.getContext(7)?.locations.map(location => location.id), [mainLocation.id]);
    assert.equal(featureAccessAllowed(scopedWarehouse, 'inventory.view'), false);
    assert.equal(featureAccessAllowed(scopedWarehouse, 'branches.view'), true);
    assert.throws(() => manageDmsUsers(1, { action: 'update', username: 'warehouse', role: 'ORDER_CREATION', isActive: true,
      branchIds: [remote.id], stockLocationIds: [mainLocation.id] }), /assigned branches/);
    manageFeaturePolicy(admin, {
      action: 'save', disabled: ['salesOrders'], roleDenied: { BANKING: [], ORDER_CREATION: [] },
    }, implementedFeatures);
    assert.equal(featureAccessAllowed(restricted, 'salesOrders.view'), false);
    assert.equal(capabilityFor(IPC_CHANNELS.SALES_ORDER, { action: 'advance', status: 'INVOICED' }), 'salesOrders.post');
    assert.equal(capabilityFor(IPC_CHANNELS.SALES_ORDER, { action: 'save' }), 'salesOrders.create');
    assert.equal(capabilityFor(IPC_CHANNELS.SALES_ORDER, { action: 'save', id: owned.id }), 'salesOrders.editDraft');
    assert.equal(capabilityFor(IPC_CHANNELS.SALES_ORDER, { action: 'toString' }), undefined);
    assert.equal(capabilityFor('unknown:channel', {}), undefined);
    assert.ok(getDatabaseConnection().prepare("SELECT 1 FROM DmsSecurityEvent WHERE action = 'FEATURE_POLICY_UPDATED'").get());
    const lookupService = new CustomerService();
    for (let index = 1; index <= 205; index++) {
      const sequence = String(index).padStart(3, '0');
      lookupService.createCustomer({
        customerCode: `P0-LOOKUP-${sequence}`, name: `P0 Lookup ${sequence}`,
        city: 'Lookup City', customerType: 'RETAIL',
      });
    }
    const lookupFilter = { search: 'Lookup City', excludeWalkIn: true, isActive: true,
      page: 6, pageSize: 40, sortBy: 'customerCode' as const, sortDirection: 'ASC' as const };
    const lastPage = lookupService.listCustomers(lookupFilter);
    assert.equal(lastPage.pagination.totalItems, 205);
    assert.equal(lastPage.items.length, 5);
    assert.equal(lastPage.items[4].customerCode, 'P0-LOOKUP-205');
    assert.equal(lookupService.listCustomers({ ...lookupFilter, search: 'LOOKUP-205', page: 1 }).items[0].customerCode, 'P0-LOOKUP-205');
    await closeDatabaseConnection();
    assert(await initializeDatabase());
    assert.equal(getDmsSession(3).user, null);
    assert.equal(loginCompany(3, 'entry', 'Permanent-Password!').user?.userId, entry.userId);
    await closeDatabaseConnection();
    await verifyUpgrade(workspace);
    console.log('P0 company authentication, user lifecycle, branch scope, feature policy and encrypted upgrade checks passed.');
  } finally {
    await closeDatabaseConnection();
    process.chdir(original);
    if (originalTestFlag === undefined) delete process.env.SMART_VYAPAR_TEST;
    else process.env.SMART_VYAPAR_TEST = originalTestFlag;
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

void main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

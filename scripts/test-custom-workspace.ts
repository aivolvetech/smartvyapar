import assert from 'node:assert/strict';
import type { BranchContextState } from '../shared/models/branch';
import { templateCapabilities, type Capability } from '../shared/models/feature-control';
import { workspaceRoutes, type DmsRouteId } from '../src/navigation/dmsNavigation';
import { capabilityFor } from '../electron/ipc/business-capabilities';
import { IPC_CHANNELS } from '../shared/types/ipc';

const branch: BranchContextState = {
  shopId: 'fixture', companyName: 'Test', activeBranchId: 'main', isAllBranches: false,
  activeBranch: null, operationalBranchId: 'main', activeLocationId: 'store', isAllLocations: false,
  activeLocation: null, canSelectAllLocations: false, branches: [], locations: [], canSelectAllBranches: false,
  supportsLegacyOperations: true,
};
const routes = (...grants: Capability[]) => workspaceRoutes(['branches.view', ...grants], branch);
const billing = routes('salesOrders.view','customers.view','products.view');
assert.equal(billing.first, 'sales-orders-all');
assert(billing.allowed('masters-products') && billing.allowed('masters-customers'));
assert(!billing.allowed('sales-invoices') && !billing.allowed('settings-users'));
assert(!billing.allowed('unknown' as DmsRouteId));
const purchase: Capability[] = ['purchase.view','outstanding.supplierBalance','products.viewPurchasePrice','suppliers.view','products.view'];
const mixed = routes(...purchase, 'salesOrders.view');
assert.equal(mixed.first, 'purchases-all');
assert(mixed.allowed('purchases-draft') && mixed.allowed('sales-orders-confirmed'));
assert(mixed.allowed('masters-suppliers') && mixed.allowed('masters-products'));
assert(!routes('purchase.view').allowed('purchases-all'));
assert(routes('stockTransfers.view','inventory.view','inventory.viewValuation').allowed('inventory-transfer'));
assert(!routes('inventory.view','inventory.viewValuation').allowed('inventory-transfer'));
const banking = routes('banking.view','accounts.view','outstanding.customerBalance');
assert(banking.allowed('accounts-customer-ledger') && !banking.allowed('accounts-supplier-ledger'));
assert(!banking.allowed('banking-make'));
assert.equal(routes('dashboard.view', ...purchase).first, 'dashboard');
assert.equal(routes('dashboard.view').first, 'dashboard');
assert.equal(routes().first, undefined);
assert(!routes('import.import').allowed('settings-import'));
assert(routes('import.import','products.view','products.editDraft','products.create').allowed('settings-import'));
assert(!routes('salesOrders.confirm').allowed('sales-orders-all'));
assert(!routes('stockTransfers.view','inventory.view').allowed('inventory-transfer'));
assert.equal(workspaceRoutes(['purchase.view','outstanding.supplierBalance','products.viewPurchasePrice','salesOrders.view'],
  branch, ['purchase']).first, 'sales-orders-all');
assert.equal(workspaceRoutes(['dashboard.view'], null).first, undefined);
assert.equal(workspaceRoutes(['dashboard.view','products.view'], branch, ['dashboard']).first, 'masters-products');
assert(!routes('products.view').allowed('settings-branches'));
assert(!routes('products.view').allowed('settings-pdf'));
assert(workspaceRoutes(undefined, branch).allowed('settings-users'));
assert(routes(...templateCapabilities('SALESPERSON')).allowed('sales-orders-all'));
assert(!routes(...templateCapabilities('READ_ONLY')).allowed('inventory-add'));
assert.equal(capabilityFor(IPC_CHANNELS.STOCK_TRANSFER, {action:'dispatch'}), 'stockTransfers.post');
assert.equal(capabilityFor(IPC_CHANNELS.STOCK_TRANSFER, {action:'unknown'}), undefined);
assert.equal(capabilityFor(IPC_CHANNELS.SALES_ORDER, {action:'advance',status:'CONFIRMED'}), 'salesOrders.confirm');
console.log('PASS: permission-driven workspace, landing order, nested routes, action mapping and deny defaults.');

assert(routes('users.manageSettings').allowed('settings-users'));
assert(!routes('dashboard.view').allowed('settings-users'));
assert(!routes('dashboard.view').allowed('sales-orders-all'));
assert.equal(routes('dashboard.view','users.manageSettings').first,'dashboard');

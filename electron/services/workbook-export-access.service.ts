import { parseCenterScope } from '../../shared/models/export-center';
import { getDatabaseConnection } from '../database/database-connection';
import type { Capability } from '../../shared/models/feature-control';
import { branchContextService } from './branch-context.service';
import { getDmsSession } from './dms-session.service';
import { featureAccessAllowed } from './feature-control.service';
import { orderAccessScope } from './live-access.service';

const permissions = {
  PRODUCTS: ['products.view', 'products.viewPurchasePrice', 'priceBooks.view', 'inventory.view', 'inventory.viewValuation'],
  CUSTOMERS: ['customers.view', 'outstanding.customerBalance'],
  SUPPLIERS: ['suppliers.view', 'outstanding.supplierBalance'],
  INVENTORY: ['inventory.view', 'inventory.viewValuation'],
  PURCHASES: ['purchase.view', 'products.viewPurchasePrice', 'outstanding.supplierBalance'],
  SALES: ['salesInvoices.view', 'outstanding.customerBalance'],
} satisfies Record<string, Capability[]>;

export function authorizeWorkbookExport(senderId: number, requestedScope: unknown) {
  const user = getDmsSession(senderId).user;
  if (!user || user.mustChangePassword || !featureAccessAllowed(user, 'data.export')) {
    throw new Error('Workbook export access is required.');
  }
  const scope = typeof requestedScope === 'string' ? requestedScope.trim().toUpperCase() : '';
  const center = parseCenterScope(scope);
  if(center){
    if(user.role!=='ADMIN'||user.assignedBankAccountsOnly||user.assignedStockLocationsOnly)throw Error('Company administrator with unrestricted data scope required.');
    const visibility=orderAccessScope(user);
    if(visibility.customerIds!==undefined||visibility.ownerUserIds!==undefined)throw Error('Company-wide record access required.');
    const required:Capability[]=center.kind==='gst'
      ? ['salesInvoices.view','salesReturns.view','purchase.view','products.viewPurchasePrice','outstanding.customerBalance','outstanding.supplierBalance','reports.view','reports.viewFinancialReports','creditNotes.view','debitNotes.view']
      : [...Object.values(permissions).flat(),'salesOrders.view','salesReturns.view','stockTransfers.view','stockAdjustments.view','banking.view','banking.viewCashBalance','banking.viewBankBalance','accounts.view','creditNotes.view','debitNotes.view','companyProfile.view','branches.view','stockLocations.view','users.manageSettings'];
    if(!required.every(right=>featureAccessAllowed(user,right)))throw Error('All source-module and sensitive-field permissions are required for this export.');
    const branchScope=branchContextService.requireInventoryScope(senderId);
    const db=getDatabaseConnection();
    const shop=db.prepare('SELECT id FROM Shop LIMIT 1').get() as {id:string}|undefined;
    if(!shop)throw Error('Company profile is required.');
    const branches=db.prepare('SELECT id FROM Branch WHERE shopId=?').all(shop.id) as {id:string}[];
    const locations=db.prepare('SELECT id FROM StockLocation WHERE shopId=?').all(shop.id) as {id:string}[];
    if(branchScope.writeBranchId||branchScope.writeLocationId||branches.some(b=>!branchScope.branchIds.includes(b.id))||locations.some(l=>!branchScope.locationIds?.includes(l.id)))throw Error('Select All Branches and all warehouses for a complete company export.');
    return {user,scope,branchScope};
  }
  const full = ['FULL', 'ALL', 'COMPLETE'].includes(scope);
  if (!full && !Object.hasOwn(permissions, scope)) throw new Error('Choose a supported workbook export scope.');
  if (full && user.role !== 'ADMIN') throw new Error('Full workbook export requires administrator access.');
  const visibility = orderAccessScope(user);
  const required = full ? Object.values(permissions).flat() : permissions[scope as keyof typeof permissions];
  if (visibility.customerIds !== undefined || visibility.ownerUserIds !== undefined ||
      !required.every(right => featureAccessAllowed(user, right))) {
    throw new Error('Workbook export requires access to all records and financial fields in the selected sheets.');
  }
  return { user, scope: full ? 'FULL' : scope, branchScope: branchContextService.requireInventoryScope(senderId) };
}

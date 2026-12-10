import type { Capability } from '../../shared/models/feature-control';
import { branchContextService } from './branch-context.service';
import { getDmsSession } from './dms-session.service';
import { featureAccessAllowed } from './feature-control.service';
import { resolveSalesOrderScope } from './sales-order-scope.service';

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
  const full = ['FULL', 'ALL', 'COMPLETE'].includes(scope);
  if (!full && !Object.hasOwn(permissions, scope)) throw new Error('Choose a supported workbook export scope.');
  if (full && user.role !== 'ADMIN') throw new Error('Full workbook export requires administrator access.');
  const visibility = resolveSalesOrderScope(user);
  const required = full ? Object.values(permissions).flat() : permissions[scope as keyof typeof permissions];
  if (visibility.customerIds !== undefined || visibility.ownerUserIds !== undefined ||
      !required.every(right => featureAccessAllowed(user, right))) {
    throw new Error('Workbook export requires access to all records and financial fields in the selected sheets.');
  }
  return { user, scope: full ? 'FULL' : scope, branchScope: branchContextService.requireInventoryScope(senderId) };
}

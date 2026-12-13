import type { DmsSession } from '../../shared/models/dms-session';
import type { SalesOrderScope } from '../../shared/models/sales-order';
import { getDatabaseConnection } from '../database/database-connection';

export function resolveSalesOrderScope(user: NonNullable<DmsSession['user']>): SalesOrderScope {
  if (!user.standardRole && user.role === 'ADMIN') return {};
  if (user.salesOrderVisibility === undefined && user.customRoleId && user.role === 'BANKING') {
    return { ownerUserIds: [user.userId] };
  }
  if (user.salesOrderVisibility === 'OWN') return { ownerUserIds: [user.userId] };
  const db = getDatabaseConnection();
  if (user.salesOrderVisibility === 'CUSTOMERS') {
    const rows = db.prepare(`
      SELECT a.customerId FROM DmsUserCustomer a JOIN Customer c ON c.id = a.customerId
      WHERE a.userId = ? AND c.shopId = (SELECT id FROM Shop LIMIT 1)
    `).all(user.userId) as { customerId: string }[];
    return { customerIds: rows.map(row => row.customerId) };
  }
  if (user.salesOrderVisibility === 'TEAM') {
    const rows = db.prepare(`
      WITH RECURSIVE team(userId) AS (
        SELECT ?
        UNION
        SELECT u.userId FROM DmsUser u JOIN team t ON u.managerId = t.userId WHERE u.isActive = 1
      )
      SELECT userId FROM team
    `).all(user.userId) as { userId: string }[];
    return { ownerUserIds: rows.map(row => row.userId) };
  }
  if (user.salesOrderVisibility !== undefined && user.salesOrderVisibility !== 'COMPANY') {
    throw new Error('Sales order visibility is unavailable for this account.');
  }
  return {};
}

export function resolveCustomerFinanceScope(user: NonNullable<DmsSession['user']>): string[] | undefined {
  const visibility = resolveSalesOrderScope(user);
  if (visibility.ownerUserIds !== undefined) {
    throw new Error('Customer finance requires company or assigned-customer visibility.');
  }
  return visibility.customerIds;
}

export function assertCustomerVisible(customerIds: readonly string[] | undefined, id: unknown): void {
  if (customerIds !== undefined && (typeof id !== 'string' || !customerIds.includes(id))) {
    throw new Error('This customer is outside your access.');
  }
}

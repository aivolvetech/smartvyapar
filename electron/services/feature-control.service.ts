import { upsertLegacyFeaturePolicy } from '../database/repositories/standard-role-policy.repository';
import { liveRights } from './live-access.service';
import type { BankingScope } from './dms-banking.service';
import { resolveCustomerFinanceScope } from './sales-order-scope.service';
import { randomUUID } from 'node:crypto';
import { invalidateCustomRoleSessions, invalidateCompanyPolicySessions } from './dms-session.service';
import type { CustomDmsRole, CustomRoleRequest } from '../../shared/models/feature-control';
import { getDatabaseConnection } from '../database/database-connection';
import { DELEGATABLE_CAPABILITIES, FEATURE_REGISTRY, ROLE_DEFAULTS, ROLE_TEMPLATES, templateCapabilities, type RoleTemplateId, type Capability, type FeatureControlRequest, type FeatureControlState, type FeatureId } from '../../shared/models/feature-control';
import type { DmsSession } from '../../shared/models/dms-session';


const mandatory = new Set<FeatureId>(['users', 'companyWorkspace', 'companyProfile', 'branches', 'application']);
const locationScopedCapabilities = new Set<Capability>(['application.view', 'companyProfile.view', 'branches.view',
  'products.view', 'customers.view', 'suppliers.view', 'stockLocations.view', 'stockLocations.viewStock']);
const dependencies: Partial<Record<FeatureId, FeatureId[]>> = {
  salesOrders: ['customers', 'products'], purchase: ['suppliers', 'products'], pos: ['products', 'customers'],
};
type Policy = Pick<FeatureControlState, 'disabled' | 'roleDenied' | 'templateDenied'>;
const defaults: Policy = { disabled: [], roleDenied: { BANKING: [], ORDER_CREATION: [] }, templateDenied: {} };

export function readFeaturePolicy(): Policy {
  const row = getDatabaseConnection().prepare(
    'SELECT policy FROM DmsFeaturePolicy WHERE shopId = (SELECT id FROM Shop LIMIT 1)',
  ).get() as { policy: string } | undefined;
  if (!row) return defaults;
  const { disabled, roleDenied, templateDenied } = { ...defaults, ...JSON.parse(row.policy) as Policy };
  return { disabled, roleDenied, templateDenied };
}

export function featureAccessAllowed(user: NonNullable<DmsSession['user']>, capability: Capability): boolean {
  const standard = liveRights(user);
  if (standard) return standard.includes(capability);
  const policy = readFeaturePolicy();
  const feature = capability.split('.')[0] as FeatureId;
  if (policy.disabled.includes(feature)) {
    return user.role === 'ADMIN' && ['salesInvoices.view', 'salesReturns.view', 'purchase.view'].includes(capability);
  }
  if (user.role === 'ADMIN') return true;
  if (user.assignedStockLocationsOnly && !locationScopedCapabilities.has(capability)) return false;
  if (user.assignedBankAccountsOnly && (
    ['banking.post', 'banking.manageSettings'].includes(capability) ||
    (!capability.startsWith('banking.') && !['application.view', 'companyProfile.view', 'branches.view'].includes(capability))
  )) return false;
  if (policy.roleDenied[user.role]?.includes(capability) ||
      policy.templateDenied[user.roleTemplate]?.includes(capability)) return false;
  const row = getDatabaseConnection().prepare('SELECT deniedPermissions FROM DmsUser WHERE userId = ? AND isActive = 1')
    .get(user.userId) as { deniedPermissions: string | null } | undefined;
  if (!row || (row.deniedPermissions && (JSON.parse(row.deniedPermissions) as Capability[]).includes(capability))) return false;
  if (!user.customRoleId) {
    return templateCapabilities(user.roleTemplate).includes(capability);
  }
  // Cross-module grants still require the source view and the record scope supported by its queries.
  if (!DELEGATABLE_CAPABILITIES.includes(capability)) return false;
  const view: Capability = `${feature}.view`;
  if (capability !== view && DELEGATABLE_CAPABILITIES.includes(view) && !featureAccessAllowed(user, view)) return false;
  const ownerScoped = user.salesOrderVisibility === 'OWN' || user.salesOrderVisibility === 'TEAM' ||
    (user.role === 'BANKING' && user.salesOrderVisibility === undefined);
  if (ownerScoped && (feature === 'banking' || capability === 'outstanding.customerBalance')) return false;
  if ((ownerScoped || user.salesOrderVisibility === 'CUSTOMERS') &&
      (feature === 'reports' || feature === 'salesInvoices' || feature === 'salesReturns')) return false;
  const custom = getDatabaseConnection().prepare(`
    SELECT permissions FROM DmsCustomRole WHERE id = ? AND baseRole = ? AND COALESCE(templateId, baseRole) = ?
      AND shopId = (SELECT id FROM Shop LIMIT 1) AND isActive = 1
  `).get(user.customRoleId, user.role, user.roleTemplate) as { permissions: string } | undefined;
  return Boolean(
    custom &&
    (JSON.parse(custom.permissions) as Capability[]).includes(capability),
  );
}

export function resolveBankingScope(user: NonNullable<DmsSession['user']>): BankingScope {
  if (!user.standardRole && user.role === 'ADMIN') return {};
  if (!featureAccessAllowed(user, 'banking.view')) throw new Error('Banking access is unavailable for this role.');
  const accountKinds: NonNullable<BankingScope['accountKinds']> = [];
  if (featureAccessAllowed(user, 'banking.viewCashBalance')) accountKinds.push('CASH');
  if (featureAccessAllowed(user, 'banking.viewBankBalance')) accountKinds.push('BANK');
  const scope: BankingScope = {
    customerIds: resolveCustomerFinanceScope(user),
    accountKinds,
    customerBalances: featureAccessAllowed(user, 'outstanding.customerBalance'),
    supplierBalances: featureAccessAllowed(user, 'outstanding.supplierBalance'),
  };
  if (user.assignedBankAccountsOnly) {
    const rows = getDatabaseConnection().prepare('SELECT accountId FROM DmsUserBankAccount WHERE userId = ?')
      .all(user.userId) as { accountId: string }[];
    scope.accountIds = rows.map(row => row.accountId);
  }
  return scope;
}

export function manageFeaturePolicy(user: NonNullable<DmsSession['user']>, request: FeatureControlRequest, implemented: FeatureId[]): FeatureControlState {
  if (user.standardRole || user.role !== 'ADMIN' || user.mustChangePassword) throw new Error('Administrator access required.');
  if (request?.action === 'get') return { ...readFeaturePolicy(), implemented, roleDefaults: ROLE_DEFAULTS };
  if (request?.action !== 'save' || !Array.isArray(request.disabled) ||
      request.disabled.some(feature => !implemented.includes(feature) || mandatory.has(feature))) {
    throw new Error('Choose configurable features supported by this application.');
  }
  const disabled = [...new Set(request.disabled)];
  for (const [feature, required] of Object.entries(dependencies)) {
    if (!disabled.includes(feature as FeatureId) && required.some(dependency => disabled.includes(dependency))) {
      throw new Error(`Disable ${FEATURE_REGISTRY[feature as FeatureId]} before disabling one of its required features.`);
    }
  }
  const roleDenied = { BANKING: [] as Capability[], ORDER_CREATION: [] as Capability[] };
  for (const role of Object.keys(roleDenied) as (keyof typeof roleDenied)[]) {
    const denied = request.roleDenied?.[role];
    if (!Array.isArray(denied) || denied.some(capability => !ROLE_DEFAULTS[role].includes(capability) || capability === 'branches.view')) {
      throw new Error('Choose configurable actions from the role defaults.');
    }
    roleDenied[role] = [...new Set(denied)];
  }
  const templateDenied: FeatureControlState['templateDenied'] = {};
  for (const [template, denied] of Object.entries(request.templateDenied ?? readFeaturePolicy().templateDenied)) {
    const key = template as RoleTemplateId;
    if (!Object.hasOwn(ROLE_TEMPLATES, key) || ROLE_TEMPLATES[key].baseRole === 'ADMIN' ||
        !Array.isArray(denied) || denied.some(action => !templateCapabilities(key).includes(action) || action === 'branches.view')) {
      throw new Error('Choose configurable actions for the selected role template.');
    }
    templateDenied[key] = [...new Set(denied)];
  }
  const db = getDatabaseConnection();
  const shop = db.prepare('SELECT id FROM Shop LIMIT 1').get() as { id: string } | undefined;
  if (!shop) throw new Error('Save the company profile before changing feature access.');
  const policy = { disabled, roleDenied, templateDenied };
  db.transaction(() => {
    const previous = readFeaturePolicy();
    upsertLegacyFeaturePolicy(db, shop.id, policy);
    db.prepare(`
      INSERT INTO DmsSecurityEvent (shopId, actorUserId, action, entity, details, occurredAt)
      VALUES (?, ?, 'FEATURE_POLICY_UPDATED', 'COMPANY', ?, ?)
    `).run(shop.id, user.userId, JSON.stringify({ previous, current: policy }), new Date().toISOString());
  }).immediate();
  invalidateCompanyPolicySessions();
  return { ...policy, implemented, roleDefaults: ROLE_DEFAULTS };
}

export function manageCustomRoles(user: NonNullable<DmsSession['user']>, request: CustomRoleRequest): CustomDmsRole[] {
  if (user.standardRole || user.role !== 'ADMIN' || user.mustChangePassword) throw new Error('Administrator access required.');
  const db = getDatabaseConnection();
  const shop = db.prepare('SELECT id FROM Shop LIMIT 1').get() as { id: string } | undefined;
  if (!shop) throw new Error('Save the company profile before managing roles.');
  if (request?.action === 'save') {
    const { baseRole } = request;
    const templateId = request.templateId ?? baseRole;
    const name = typeof request.name === 'string' ? request.name.trim() : '';
    if (!name || name.length > 80 || (baseRole !== 'BANKING' && baseRole !== 'ORDER_CREATION') ||
        !Object.hasOwn(ROLE_TEMPLATES, templateId) || ROLE_TEMPLATES[templateId].baseRole !== baseRole ||
        !Array.isArray(request.permissions) || request.permissions.some(action => !DELEGATABLE_CAPABILITIES.includes(action)) ||
        typeof request.isActive !== 'boolean') throw new Error('Enter a role name and choose supported delegatable actions.');
    const permissions = [...new Set([...request.permissions, 'branches.view'])];
    const id = request.id ?? randomUUID();
    db.transaction(() => {
      if (request.id) {
        const existing = db.prepare('SELECT baseRole, COALESCE(templateId, baseRole) AS templateId FROM DmsCustomRole WHERE id = ? AND shopId = ?')
          .get(id, shop.id) as { baseRole: string; templateId: string } | undefined;
        if (!existing || existing.baseRole !== baseRole || existing.templateId !== templateId) throw new Error('Clone the role to use a different base role.');
      }
      if (db.prepare('SELECT 1 FROM DmsCustomRole WHERE shopId = ? AND name = ? AND id != ?').get(shop.id, name, id)) {
        throw new Error('A custom role with that name already exists.');
      }
      db.prepare(`
        INSERT INTO DmsCustomRole (id, shopId, name, baseRole, permissions, isActive, templateId) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, permissions = excluded.permissions, isActive = excluded.isActive
      `).run(id, shop.id, name, baseRole, JSON.stringify(permissions), Number(request.isActive), templateId);
      db.prepare(`
        INSERT INTO DmsSecurityEvent (shopId, actorUserId, action, entity, details, occurredAt)
        VALUES (?, ?, 'ROLE_SAVED', ?, ?, ?)
      `).run(shop.id, user.userId, id, JSON.stringify({ name, baseRole, templateId, permissions, isActive: request.isActive }), new Date().toISOString());
    }).immediate();
    invalidateCustomRoleSessions(id);
  } else if (request?.action !== 'list') {
    throw new Error('Unknown role action.');
  }
  const rows = db.prepare(`
    SELECT id, name, baseRole, COALESCE(templateId, baseRole) AS templateId, permissions, isActive FROM DmsCustomRole WHERE shopId = ? ORDER BY name
  `).all(shop.id) as (Pick<CustomDmsRole, 'id' | 'name' | 'baseRole' | 'templateId'> & { permissions: string; isActive: number })[];
  const users = db.prepare('SELECT username FROM DmsUser WHERE customRoleId = ? ORDER BY username');
  return rows.map(row => ({
    ...row, permissions: JSON.parse(row.permissions) as Capability[], isActive: Boolean(row.isActive),
    assignedUsers: (users.all(row.id) as { username: string }[]).map(user => user.username),
  }));
}

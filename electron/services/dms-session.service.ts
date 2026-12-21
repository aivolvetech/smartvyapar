import { activePolicy, liveRights } from './live-access.service';
import { accessRights, storageTemplate } from '../../shared/models/live-access';
import { stageUserStandardRole } from '../database/repositories/standard-role-assignment.repository';
import { invalidateMatchingSessions } from '../../shared/models/session-invalidation';
import { proposedStandardRole, STANDARD_ROLES, type StandardRoleId } from '../../shared/models/standard-role-migration';
import { assertOwnerAccountAdministration, assertPasswordResetAuthority } from '../../shared/models/owner-account-authorization';
import { DELEGATABLE_CAPABILITIES, ROLE_TEMPLATES, templateCapabilities, type Capability } from '../../shared/models/feature-control';
import type Database from 'better-sqlite3-multiple-ciphers';
import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { existsSync } from 'fs';
import path from 'path';
import { getDatabaseConnection, isConnected } from '../database/database-connection';
import { DmsRole, DmsSession, DmsUserRequest, DmsUserSummary, DmsUserProfile, DmsUserProfileField, DmsUserActivity, SALES_ORDER_VISIBILITY, USER_PROFILE_FIELDS } from '../../shared/models/dms-session';

const hasDemoResource = typeof process.resourcesPath === 'string' &&
  existsSync(path.join(process.resourcesPath, 'dms-demo.profile'));
export const isDmsDemo = process.env.SMART_VYAPAR_TEST !== 'true' &&
  (hasDemoResource || process.argv.includes('--dms-demo'));
const sessions = new Map<number, { user: NonNullable<DmsSession['user']>; database: Database.Database }>();
const attempts = new Map<number, { count: number; unlockAt: number }>();

interface UserRow {
  standardRoleId: StandardRoleId | null;
  userId: string;
  customRoleId: string | null;
  mustChangePassword: number;
  profile: string | null;
  username: string;
  role: DmsRole;
  salt: string;
  customRoleName: string | null;
  passwordHash: string;
  isActive: number;
}

const demoPasswords = new Set(['VyaparDemoAdmin!', 'VyaparDemoBank!', 'VyaparDemoOrder!']);

export function requiresCompanyAuthentication(): boolean {
  return true;
}

export function needsCompanyAdministrator(): boolean {
  return requiresCompanyAuthentication() && !isDmsDemo && isConnected() &&
    !getDatabaseConnection().prepare('SELECT 1 FROM DmsUser LIMIT 1').get();
}

function credentials(password: string): [string, string] {
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) {
    throw new Error('Use a password between 12 and 200 characters.');
  }
  if (!isDmsDemo && demoPasswords.has(password)) throw new Error('Choose a unique company password.');
  const salt = randomBytes(16);
  return [salt.toString('hex'), scryptSync(password, salt, 64).toString('hex')];
}

export function createLocalShopAdministrator(db: Database.Database, input: { username: string; password: string }): void {
  const username = typeof input?.username === 'string' ? input.username.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9_.-]{1,39}$/.test(username)) {
    throw new Error('Enter an administrator username with 2 to 40 letters, digits, dots, hyphens or underscores.');
  }
  db.prepare("INSERT INTO DmsUser (username, role, salt, passwordHash) VALUES (?, 'ADMIN', ?, ?)")
    .run(username, ...credentials(input.password));
}

export function seedDemoUsers(): void {
  if (!isDmsDemo) throw new Error('Demo accounts require the dedicated DMS profile.');
  const db = getDatabaseConnection();
  if (activePolicy()) return;
  const exists = db.prepare('SELECT 1 FROM DmsUser WHERE username = ?');
  const insert = db.prepare('INSERT INTO DmsUser (username, role, salt, passwordHash) VALUES (?, ?, ?, ?)');
  const users: [string, DmsRole, string][] = [
    ...Array.from({ length: 3 }, (_, i): [string, DmsRole, string] => [`admin${i + 1}`, 'ADMIN', 'VyaparDemoAdmin!']),
    ['banking', 'BANKING', 'VyaparDemoBank!'],
    ...Array.from({ length: 25 }, (_, i): [string, DmsRole, string] =>
      [`order${String(i + 1).padStart(2, '0')}`, 'ORDER_CREATION', 'VyaparDemoOrder!']),
  ];
  db.transaction(() => {
    const shop = db.prepare('SELECT legacyBranchId FROM Shop LIMIT 1').get() as { legacyBranchId: string | null } | undefined;
    const assignBranch = shop?.legacyBranchId
      ? db.prepare('INSERT OR IGNORE INTO DmsUserBranch (userId, branchId) VALUES (?, ?)')
      : null;
    for (const [name, role, password] of users) {
      if (exists.get(name)) continue;
      insert.run(name, role, ...credentials(password));
      if (name === 'admin1') {
        db.prepare('UPDATE DmsUser SET profile=? WHERE username=?').run(JSON.stringify({roleTemplate:'COMPANY_OWNER'}),name);
        const owner=db.prepare('SELECT userId FROM DmsUser WHERE username=?').get(name) as {userId:string};
        stageUserStandardRole(db,owner.userId);
      }
      if (role !== 'ADMIN' && assignBranch && shop?.legacyBranchId) {
        const created = db.prepare('SELECT userId FROM DmsUser WHERE username = ?').get(name) as { userId: string } | undefined;
        if (created) assignBranch.run(created.userId, shop.legacyBranchId);
      }
    }
  })();
}

export function getDmsSession(senderId: number): DmsSession {
  const session = sessions.get(senderId);
  const user = session && isConnected() && session.database === getDatabaseConnection() ? session.user : null;
  return {
    enabled: requiresCompanyAuthentication(),
    needsAdministrator: needsCompanyAdministrator(),
    demo: isDmsDemo,
    user,
  };
}

export function loginCompany(senderId: number, username: unknown, password: unknown): DmsSession {
  if (!requiresCompanyAuthentication() || typeof username !== 'string' || username.length > 100 ||
      typeof password !== 'string' || password.length > 200) throw new Error('Invalid login.');
  const now = Date.now();
  const previous = attempts.get(senderId);
  if (previous && now < previous.unlockAt && previous.count >= 5) throw new Error('Too many attempts. Try again in one minute.');
  const row = getDatabaseConnection().prepare(`
    SELECT u.standardRoleId, u.username, u.role, u.salt, u.passwordHash, u.userId, u.mustChangePassword, u.customRoleId, r.name AS customRoleName, u.profile,
           CASE WHEN u.isActive = 1 AND (u.customRoleId IS NULL OR r.isActive = 1) THEN 1 ELSE 0 END AS isActive
    FROM DmsUser u LEFT JOIN DmsCustomRole r ON r.id = u.customRoleId WHERE u.username = ?
  `).get(username.trim().replace(/^@/, '').toLowerCase()) as UserRow | undefined;
  const hash = scryptSync(password, row ? Buffer.from(row.salt, 'hex') : Buffer.alloc(16), 64);
  if (!row || !timingSafeEqual(hash, Buffer.from(row.passwordHash, 'hex')) || !row.isActive || (!isDmsDemo && demoPasswords.has(password))) {
    const count = previous && previous.unlockAt > now ? previous.count + 1 : 1;
    attempts.set(senderId, { count, unlockAt: now + 60_000 });
    throw new Error('Invalid login.');
  }
  const profile = row.profile ? JSON.parse(row.profile) as DmsUserProfile : {};
  const roleTemplate = profile.roleTemplate ?? (row.role === 'ADMIN' ? 'COMPANY_ADMIN' : row.role);
  if (!Object.hasOwn(ROLE_TEMPLATES, roleTemplate) || ROLE_TEMPLATES[roleTemplate].baseRole !== row.role) {
    throw new Error('The account role is unavailable. Contact your company administrator.');
  }
  const live = activePolicy();
  const standardRole = live ? row.standardRoleId ?? undefined : undefined;
  if (live && (!standardRole || !Object.hasOwn(storageTemplate,standardRole) ||
      storageTemplate[standardRole] !== roleTemplate || row.customRoleId)) throw new Error('Account assignment requires owner review.');
  const defaultVisibility = roleTemplate === 'SALESPERSON' ? 'OWN' : roleTemplate === 'SALES_MANAGER' ? 'TEAM' : 'COMPANY';
  sessions.set(senderId, { database: getDatabaseConnection(), user: {
    standardRole, policyRevision: live?.revision, username: row.username, userId: row.userId, roleTemplate, proposedStandardRole: proposedStandardRole(roleTemplate, row.customRoleId), stagedStandardRole: row.standardRoleId && Object.hasOwn(STANDARD_ROLES, row.standardRoleId) ? row.standardRoleId : null, customRoleId: row.customRoleId, customRoleName: row.customRoleName ?? undefined, role: row.role,
    assignedBankAccountsOnly: row.role !== 'ADMIN' && profile.assignedBankAccountsOnly === true,
    assignedStockLocationsOnly: row.role !== 'ADMIN' && profile.assignedStockLocationsOnly === true,
    salesOrderVisibility: live ? (profile.salesOrderVisibility ?? (row.role === 'ADMIN' ? 'COMPANY' : 'OWN')) : row.role === 'ORDER_CREATION' || (row.role === 'BANKING' && row.customRoleId)
      ? profile.salesOrderVisibility ?? (profile.ownSalesOrdersOnly || row.role === 'BANKING' ? 'OWN' : defaultVisibility) : undefined, mustChangePassword: Boolean(row.mustChangePassword),
  } });
  attempts.delete(senderId);
  return getDmsSession(senderId);
}

export function manageDmsUsers(senderId: number, request: DmsUserRequest): DmsUserSummary[] {
  const session = getDmsSession(senderId);
  if (!session.enabled || session.user?.role !== 'ADMIN' || session.user.mustChangePassword) throw new Error('Administrator access required.');
  const live = activePolicy();
  if (live && !liveRights(session.user)?.includes('users.manageSettings')) throw new Error('Access denied.');
  const actor = session.user.username;
  const db = getDatabaseConnection();
  if (request.action === 'mapRetailers') {
    if (!['COMPANY_OWNER','COMPANY_ADMIN'].includes(session.user.roleTemplate ?? '')) throw new Error('Company administrator required.');
    const { userIds, customerIds, operation } = request;
    if (!['add','remove'].includes(operation) || [userIds,customerIds].some(ids =>
      !Array.isArray(ids) || !ids.length || ids.length > 250 || ids.some(id => typeof id !== 'string' || !id)))
      throw new Error('Select up to 250 retailers and 250 DSRs.');
    const changed = new Set<string>();
    db.transaction(() => {
      const shop = db.prepare('SELECT id FROM Shop LIMIT 1').get() as {id:string};
      const retailer = db.prepare('SELECT 1 FROM Customer WHERE shopId=? AND id=? AND isWalkIn=0 AND isActive=1');
      const selected = [...new Set(customerIds)];
      for (const id of selected) if (!retailer.get(shop.id,id)) throw new Error('Refresh the retailer list and try again.');
      const find = db.prepare(`SELECT username,profile FROM DmsUser u WHERE u.userId=? AND u.role='ORDER_CREATION'
        AND u.customRoleId IS NULL AND u.isActive=1 AND EXISTS
        (SELECT 1 FROM DmsUserBranch ub JOIN Branch b ON b.id=ub.branchId WHERE ub.userId=u.userId AND b.shopId=? AND b.isActive=1)`);
      const links = db.prepare('SELECT customerId FROM DmsUserCustomer WHERE userId=?');
      const write = db.prepare(operation==='add' ? 'INSERT INTO DmsUserCustomer(userId,customerId) VALUES (?,?)'
        : 'DELETE FROM DmsUserCustomer WHERE userId=? AND customerId=?');
      for (const id of new Set(userIds)) {
        const user = find.get(id,shop.id) as {username:string;profile:string|null}|undefined;
        const profile:DmsUserProfile = JSON.parse(user?.profile || '{}') ?? {};
        if (!user || !['ORDER_CREATION','SALESPERSON'].includes(profile.roleTemplate ?? 'ORDER_CREATION'))
          throw new Error('Choose active DSRs with an active branch.');
        const current = new Set((links.all(id) as {customerId:string}[]).map(r=>r.customerId));
        const delta = selected.filter(c=>current.has(c)===(operation==='remove'));
        if (operation==='add' && current.size+delta.length>250) throw new Error(user.username+' exceeds 250 retailers. No changes saved.');
        if (!delta.length && (operation==='remove'||profile.salesOrderVisibility==='CUSTOMERS')) continue;
        for (const c of delta) write.run(id,c);
        if (operation==='add') profile.salesOrderVisibility='CUSTOMERS';
        db.prepare('UPDATE DmsUser SET profile=?, updatedAt=CURRENT_TIMESTAMP WHERE userId=?').run(JSON.stringify(profile),id);
        db.prepare("INSERT INTO DmsUserEvent (username,actor,action) VALUES (?,?,'UPDATED')").run(user.username,actor);
        db.prepare("INSERT INTO DmsSecurityEvent (shopId,actorUserId,action,entity,details,occurredAt) VALUES (?,?,'USER_UPDATE',?,?,?)")
          .run(shop.id,session.user!.userId,id,JSON.stringify({operation,customerIds:delta,visibility:profile.salesOrderVisibility}),new Date().toISOString());
        changed.add(user.username.toLowerCase());
      }
    }).immediate();
    for (const [id,entry] of sessions) if (entry.database===db && changed.has(entry.user.username.toLowerCase())) logoutCompany(id);
  } else if (request.action !== 'list') {
    if (typeof request.username !== 'string' || !/^[a-z0-9][a-z0-9_.-]{1,39}$/i.test(request.username.trim())) {
      throw new Error('Enter a username with 2 to 40 letters, digits, dots, hyphens or underscores.');
    }
    const username = request.username.trim().toLowerCase();
    const action = request.action;
    db.transaction(() => {
      if (action === 'create' || action === 'update') {
        if (!['ADMIN', 'BANKING', 'ORDER_CREATION'].includes(request.role)) throw new Error('Choose a valid role.');
      }
      const exists = db.prepare('SELECT userId FROM DmsUser WHERE username = ?').get(username) as { userId: string } | undefined;
      const profile = action === 'create' || action === 'update' ? readUserProfile(request.profile) : undefined;
      const template = action === 'create' || action === 'update'
        ? request.profile?.roleTemplate ?? (request.role === 'ADMIN' ? 'COMPANY_ADMIN' : request.role)
        : undefined;
      if (template && (!Object.hasOwn(ROLE_TEMPLATES, template) ||
          ((action === 'create' || action === 'update') && ROLE_TEMPLATES[template].baseRole !== request.role))) {
        throw new Error('The role template does not match this account.');
      }
      // Account administration is distinct from operational permissions.
      // A company admin cannot promote an account to owner or change an existing owner.
      const existingRole = exists ? db.prepare('SELECT role, profile FROM DmsUser WHERE userId = ?')
        .get(exists.userId) as { role: DmsRole; profile: string | null } | undefined : undefined;
      const existingTemplate = existingRole?.profile
        ? (JSON.parse(existingRole.profile) as DmsUserProfile).roleTemplate
        : undefined;
      if (action === 'reset') {
        assertPasswordResetAuthority(session.user!.roleTemplate);
      } else {
        assertOwnerAccountAdministration(session.user!.roleTemplate, existingTemplate, template);
      }
      if (live) {
        if (action !== 'reset' && session.user!.standardRole !== 'COMPANY_OWNER' && (existingRole?.role === 'ADMIN' || (template && ROLE_TEMPLATES[template].baseRole === 'ADMIN'))) {
          throw new Error('Only the owner may administer administrative accounts.');
        }
        if (action === 'create' || action === 'update') {
          if (!template || !Object.values(storageTemplate).includes(template) || request.customRoleId ||
              !request.profile?.roleTemplate || !request.profile.salesOrderVisibility) throw new Error('Choose a standard role and visibility.');
          if (request.role !== 'ADMIN' && !request.branchIds?.length) throw new Error('Assign an authorized branch.');
          if (request.profile.assignedStockLocationsOnly && !request.stockLocationIds?.length) throw new Error('Assign an authorized location.');
          if (request.profile.assignedBankAccountsOnly && !request.bankAccountIds?.length) throw new Error('Assign a bank account.');
        }
      }
      const audit = db.prepare('INSERT INTO DmsUserEvent (username, actor, action) VALUES (?, ?, ?)');
      if (action === 'create') {
        if (exists) throw new Error('This username already exists.');
        const isActive = request.isActive === undefined ? 1 : Number(Boolean(request.isActive));
        db.prepare('INSERT INTO DmsUser (username, role, isActive, salt, passwordHash, profile, mustChangePassword) VALUES (?, ?, ?, ?, ?, ?, 1)')
          .run(username, request.role, isActive, ...credentials(request.password), profile ?? null);
        const created = db.prepare('SELECT userId FROM DmsUser WHERE username = ?').get(username) as { userId: string };
        if (request.customRoleId) {
          if (!db.prepare(`
            SELECT 1 FROM DmsCustomRole WHERE id = ? AND shopId = (SELECT id FROM Shop LIMIT 1)
              AND baseRole = ? AND COALESCE(templateId, baseRole) = ? AND isActive = 1
          `).get(request.customRoleId, request.role, template)) throw new Error('Select an active custom role for the chosen base role.');
          db.prepare('UPDATE DmsUser SET customRoleId = ? WHERE userId = ?').run(request.customRoleId, created.userId);
        }
        if (request.managerId) {
          if (typeof request.managerId !== 'string' || !db.prepare(
            'SELECT 1 FROM DmsUser WHERE userId = ? AND isActive = 1',
          ).get(request.managerId)) throw new Error('Choose an active reporting manager.');
          db.prepare('UPDATE DmsUser SET managerId = ? WHERE userId = ?').run(request.managerId, created.userId);
        }
        if (request.deniedPermissions?.length) {
          const domain = live ? accessRights : request.customRoleId ? DELEGATABLE_CAPABILITIES : (template ? templateCapabilities(template) : []);
          if (request.deniedPermissions.some(act => !domain.includes(act) || act === 'branches.view')) {
            throw new Error('Choose restrictable actions in the user’s role.');
          }
          db.prepare('UPDATE DmsUser SET deniedPermissions = ? WHERE userId = ?')
            .run(JSON.stringify([...new Set(request.deniedPermissions)]), created.userId);
        }
        if (request.branchIds?.length) updateUserBranches(created.userId, request.branchIds, request.defaultBranchId);
        if (request.bankAccountIds?.length) updateUserAccounts(created.userId, request.bankAccountIds);
        if (request.customerCodes?.length) updateUserCustomers(created.userId, request.customerCodes);
        if (request.stockLocationIds?.length) updateUserStockLocations(created.userId, request.stockLocationIds);
        audit.run(username, actor, 'CREATED');
      } else {
        if (!exists) throw new Error('User was not found.');
        if (action === 'update') {
          if (typeof request.isActive !== 'boolean') throw new Error('Choose a valid status.');
          if (username === actor.toLowerCase()) throw new Error('Your own role and account status cannot be changed here.');
          db.prepare('UPDATE DmsUser SET role = ?, isActive = ?, profile = COALESCE(?, profile) WHERE username = ?')
            .run(request.role, Number(request.isActive), profile ?? null, username);
          if (request.customRoleId !== undefined) {
            if (request.customRoleId !== null && !db.prepare(`
              SELECT 1 FROM DmsCustomRole WHERE id = ? AND shopId = (SELECT id FROM Shop LIMIT 1)
                AND baseRole = ? AND COALESCE(templateId, baseRole) = ? AND isActive = 1
            `).get(request.customRoleId, request.role, template)) throw new Error('Select an active custom role for the chosen base role.');
            db.prepare('UPDATE DmsUser SET customRoleId = ? WHERE userId = ?').run(request.customRoleId, exists.userId);
          } else if (db.prepare(`
            SELECT 1 FROM DmsUser u JOIN DmsCustomRole r ON r.id = u.customRoleId
            WHERE u.userId = ? AND (u.role != r.baseRole OR COALESCE(r.templateId, r.baseRole) != ?)
          `).get(exists.userId, template)) throw new Error('Remove the custom role before changing the base role.');
          if (request.managerId !== undefined) {
            if (request.managerId !== null && (typeof request.managerId !== 'string' || !db.prepare(
              'SELECT 1 FROM DmsUser WHERE userId = ? AND isActive = 1',
            ).get(request.managerId))) throw new Error('Choose an active reporting manager.');
            const cycle = request.managerId && db.prepare(`
              WITH RECURSIVE managers(userId) AS (
                SELECT ?
                UNION
                SELECT u.managerId FROM DmsUser u JOIN managers m ON m.userId = u.userId WHERE u.managerId IS NOT NULL
              )
              SELECT 1 FROM managers WHERE userId = ?
            `).get(request.managerId, exists.userId);
            if (cycle) throw new Error('The reporting manager would create a cycle.');
            db.prepare('UPDATE DmsUser SET managerId = ? WHERE userId = ?').run(request.managerId, exists.userId);
          }
          if (request.deniedPermissions !== undefined) {
            const hasCustomRole = request.customRoleId !== undefined
              ? Boolean(request.customRoleId)
              : Boolean((db.prepare('SELECT customRoleId FROM DmsUser WHERE userId = ?').get(exists.userId) as { customRoleId: string | null } | undefined)?.customRoleId);
            const domain = live ? accessRights : hasCustomRole ? DELEGATABLE_CAPABILITIES : (template ? templateCapabilities(template) : []);
            if (!Array.isArray(request.deniedPermissions) ||
                request.deniedPermissions.some(action => !domain.includes(action) || action === 'branches.view')) {
              throw new Error('Choose restrictable actions in the user?s base role.');
            }
            db.prepare('UPDATE DmsUser SET deniedPermissions = ? WHERE userId = ?')
              .run(JSON.stringify([...new Set(request.deniedPermissions)]), exists.userId);
          }
          if (request.bankAccountIds !== undefined) updateUserAccounts(exists.userId, request.bankAccountIds);
          if (request.customerCodes !== undefined) updateUserCustomers(exists.userId, request.customerCodes);
          if (request.branchIds !== undefined) updateUserBranches(exists.userId, request.branchIds, request.defaultBranchId);
          if (request.stockLocationIds !== undefined) updateUserStockLocations(exists.userId, request.stockLocationIds);
          audit.run(username, actor, 'UPDATED');
        } else if (action === 'reset') {
          db.prepare('UPDATE DmsUser SET salt = ?, passwordHash = ?, mustChangePassword = 1 WHERE username = ?')
            .run(...credentials(request.password), username);
          audit.run(username, actor, 'PASSWORD_RESET');
        } else {
          throw new Error('Unknown user action.');
        }
      }
      if (action === 'create' || action === 'update') {
        const staged = db.prepare('SELECT userId FROM DmsUser WHERE username = ?').get(username) as {userId:string};
        if ((template==='SALESPERSON'||template==='ORDER_CREATION') && request.profile?.salesOrderVisibility==='CUSTOMERS' &&
            !db.prepare('SELECT 1 FROM DmsUserBranch ub JOIN Branch b ON b.id=ub.branchId WHERE ub.userId=? AND b.isActive=1 AND b.shopId=(SELECT id FROM Shop LIMIT 1)').get(staged.userId)
            && db.prepare('SELECT 1 FROM DmsUser WHERE userId=? AND isActive=1').get(staged.userId))
          throw new Error('An active mapped DSR requires an assigned company branch.');
        stageUserStandardRole(db, staged.userId);
      }
      const shop = db.prepare('SELECT id FROM Shop LIMIT 1').get() as { id: string } | undefined;
      if (shop) {
        const target = db.prepare('SELECT userId, role, customRoleId, isActive, defaultBranchId, managerId, deniedPermissions FROM DmsUser WHERE username = ?')
          .get(username) as { userId: string };
        const branches = db.prepare('SELECT branchId FROM DmsUserBranch WHERE userId = ?').all(target.userId);
        const accounts = db.prepare('SELECT accountId FROM DmsUserBankAccount WHERE userId = ?').all(target.userId);
        const customers = db.prepare('SELECT customerId FROM DmsUserCustomer WHERE userId = ?').all(target.userId);
        const locations = db.prepare('SELECT locationId FROM DmsUserStockLocation WHERE userId = ?').all(target.userId);
        db.prepare(`
          INSERT INTO DmsSecurityEvent (shopId, actorUserId, action, entity, details, occurredAt)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(shop.id, session.user!.userId, 'USER_' + action.toUpperCase(), target.userId,
          JSON.stringify({ ...target, branches, customers, accounts, locations }), new Date().toISOString());
      }
    }).immediate();
    for (const [id, entry] of sessions) {
      if (entry.database === db && entry.user.username.toLowerCase() === username) logoutCompany(id);
    }
  }
  const users = db.prepare('SELECT userId, username, role, isActive, profile, defaultBranchId, customRoleId, managerId, deniedPermissions, createdAt, updatedAt FROM DmsUser ORDER BY username').all() as
    (Pick<DmsUserSummary, 'username' | 'userId' | 'role' | 'defaultBranchId' | 'customRoleId' | 'managerId' | 'createdAt' | 'updatedAt'> & { isActive: number; profile: string | null; deniedPermissions: string | null })[];
  const branches = db.prepare('SELECT branchId FROM DmsUserBranch WHERE userId = ?');
  const customers = db.prepare(`
    SELECT c.id,c.customerCode,c.name,c.city FROM DmsUserCustomer a JOIN Customer c ON c.id = a.customerId
    WHERE a.userId = ? ORDER BY c.customerCode
  `);
  const accounts = db.prepare('SELECT accountId FROM DmsUserBankAccount WHERE userId = ?');
  const locations = db.prepare('SELECT locationId FROM DmsUserStockLocation WHERE userId = ?');
  const showRetailers = !live || liveRights(session.user)?.includes('customers.view');
  return users.map(user => {
    const assigned = customers.all(user.userId) as NonNullable<DmsUserSummary['assignedRetailers']>;
    return ({
    ...user, deniedPermissions: user.deniedPermissions ? JSON.parse(user.deniedPermissions) as Capability[] : [],
    isActive: Boolean(user.isActive), profile: user.profile ? JSON.parse(user.profile) : {},
    bankAccountIds: (accounts.all(user.userId) as { accountId: string }[]).map(row => row.accountId),
    stockLocationIds: (locations.all(user.userId) as { locationId: string }[]).map(row => row.locationId),
    assignedRetailers: showRetailers ? assigned : undefined,
    customerCodes: assigned.map(row => row.customerCode),
    branchIds: (branches.all(user.userId) as { branchId: string }[]).map(({ branchId }) => branchId),
    activity: request.action === 'list' && request.activityFor === user.userId
      ? db.prepare(`
          SELECT id, action, actor, occurredAt FROM DmsUserEvent
          WHERE username = ? ORDER BY id DESC LIMIT 20
        `).all(user.username) as DmsUserActivity[]
      : undefined,
  });
  });
}

function readUserProfile(input?: DmsUserProfile): string | undefined {
  if (input === undefined) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Enter valid user profile details.');
  const profile: DmsUserProfile = {};
  for (const key of Object.keys(USER_PROFILE_FIELDS) as DmsUserProfileField[]) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.trim().length > 120) throw new Error(`Invalid ${USER_PROFILE_FIELDS[key]}.`);
    if (value.trim()) profile[key] = value.trim();
  }
  if (input.ownSalesOrdersOnly !== undefined) {
    if (typeof input.ownSalesOrdersOnly !== 'boolean') throw new Error('Choose a valid sales order visibility option.');
    profile.ownSalesOrdersOnly = input.ownSalesOrdersOnly;
  }
  if (input.salesOrderVisibility !== undefined) {
    if (!SALES_ORDER_VISIBILITY.includes(input.salesOrderVisibility)) throw new Error('Choose a supported sales order scope.');
    profile.salesOrderVisibility = input.salesOrderVisibility;
  }
  if (input.assignedStockLocationsOnly !== undefined) {
    if (typeof input.assignedStockLocationsOnly !== 'boolean') throw new Error('Choose a valid stock location scope.');
    profile.assignedStockLocationsOnly = input.assignedStockLocationsOnly;
  }
  if (input.assignedBankAccountsOnly !== undefined) {
    if (typeof input.assignedBankAccountsOnly !== 'boolean') throw new Error('Choose a valid bank account scope.');
    profile.assignedBankAccountsOnly = input.assignedBankAccountsOnly;
  }
  if (input.roleTemplate !== undefined) {
    if (!Object.hasOwn(ROLE_TEMPLATES, input.roleTemplate)) throw new Error('Choose a valid role template.');
    profile.roleTemplate = input.roleTemplate;
  }
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) throw new Error('Enter a valid email address.');
  return JSON.stringify(profile);
}

function updateUserStockLocations(userId: string, locationIds: string[]): void {
  const db = getDatabaseConnection();
  const find = db.prepare(`
    SELECT 1 FROM StockLocation l
    WHERE l.id = ? AND l.isActive = 1 AND EXISTS (
      SELECT 1 FROM DmsUserBranch WHERE userId = ? AND branchId = l.branchId
    )
  `);
  if (!Array.isArray(locationIds) || locationIds.length > 250 ||
      locationIds.some(id => typeof id !== 'string' || !find.get(id, userId))) {
    throw new Error('Choose active stock locations in the user’s assigned branches.');
  }
  db.prepare('DELETE FROM DmsUserStockLocation WHERE userId = ?').run(userId);
  const insert = db.prepare('INSERT INTO DmsUserStockLocation (userId, locationId) VALUES (?, ?)');
  for (const id of new Set(locationIds)) insert.run(userId, id);
}

function updateUserAccounts(userId: string, accountIds: string[]): void {
  const db = getDatabaseConnection();
  const find = db.prepare('SELECT 1 FROM BankAccount WHERE id = ? AND shopId = (SELECT id FROM Shop LIMIT 1)');
  if (!Array.isArray(accountIds) || accountIds.length > 250 ||
      accountIds.some(id => typeof id !== 'string' || !find.get(id))) {
    throw new Error('Choose existing bank or cash accounts in this company.');
  }
  db.prepare('DELETE FROM DmsUserBankAccount WHERE userId = ?').run(userId);
  const insert = db.prepare('INSERT INTO DmsUserBankAccount (userId, accountId) VALUES (?, ?)');
  for (const id of new Set(accountIds)) insert.run(userId, id);
}

function updateUserCustomers(userId: string, codes: string[]): void {
  if (!Array.isArray(codes) || codes.length > 250 ||
      codes.some(code => typeof code !== 'string' || !code.trim() || code.length > 120)) {
    throw new Error('Enter up to 250 valid customer codes.');
  }
  const db = getDatabaseConnection();
  const find = db.prepare(`
    SELECT id FROM Customer WHERE shopId = (SELECT id FROM Shop LIMIT 1)
      AND normalizedCustomerCode = ? AND isWalkIn = 0
  `);
  const ids = new Set(codes.map(code => {
    const row = find.get(code.trim().toLowerCase().replace(/\s+/g, ' ')) as { id: string } | undefined;
    if (!row) throw new Error(`Customer code "${code}" was not found in this company.`);
    return row.id;
  }));
  db.prepare('DELETE FROM DmsUserCustomer WHERE userId = ?').run(userId);
  const insert = db.prepare('INSERT INTO DmsUserCustomer (userId, customerId) VALUES (?, ?)');
  for (const id of ids) insert.run(userId, id);
}

function updateUserBranches(userId: string, branchIds: string[], defaultBranchId?: string | null): void {
  const db = getDatabaseConnection();
  if (!Array.isArray(branchIds) || branchIds.length > 250 ||
      branchIds.some(id => typeof id !== 'string' || !db.prepare(
        'SELECT 1 FROM Branch WHERE shopId = (SELECT id FROM Shop LIMIT 1) AND id = ? AND isActive = 1',
      ).get(id))) throw new Error('Choose active branches in this company.');
  if (defaultBranchId && !branchIds.includes(defaultBranchId)) throw new Error('Assign the default branch before selecting it.');
  db.prepare('DELETE FROM DmsUserBranch WHERE userId = ?').run(userId);
  const insert = db.prepare('INSERT INTO DmsUserBranch (userId, branchId) VALUES (?, ?)');
  for (const id of new Set(branchIds)) insert.run(userId, id);
  db.prepare('UPDATE DmsUser SET defaultBranchId = ? WHERE userId = ?').run(defaultBranchId ?? null, userId);
}

export function changeCompanyPassword(senderId: number, password: unknown, newPassword: unknown): DmsSession {
  const user = getDmsSession(senderId).user;
  if (!user || typeof password !== 'string' || typeof newPassword !== 'string' || password === newPassword) {
    throw new Error('Choose a different password and enter your current password.');
  }
  const db = getDatabaseConnection();
  const replacement = credentials(newPassword);
  loginCompany(senderId, user.username, password);
  db.transaction(() => {
    db.prepare('UPDATE DmsUser SET salt = ?, passwordHash = ?, mustChangePassword = 0 WHERE userId = ?')
      .run(...replacement, user.userId);
    db.prepare("INSERT INTO DmsUserEvent (username, actor, action) VALUES (?, ?, 'PASSWORD_RESET')")
      .run(user.username, user.username);
  }).immediate();
  for (const [id, entry] of sessions) {
    if (entry.user.userId === user.userId) logoutCompany(id);
  }
  return loginCompany(senderId, user.username, newPassword);
}

export function logoutCompany(senderId: number): void {
  sessions.delete(senderId);
  const { branchContextService } = require('./branch-context.service');
  branchContextService.clear(senderId);
}

export function setupCompanyAdministrator(senderId: number, username: unknown, password: unknown): DmsSession {
  const db = getDatabaseConnection();
  db.transaction(() => {
    if (!needsCompanyAdministrator() || typeof username !== 'string' || typeof password !== 'string') {
      throw new Error('Administrator setup is unavailable for this company.');
    }
    createLocalShopAdministrator(db, { username, password });
    db.prepare('UPDATE DmsUser SET profile = ? WHERE username = ?')
      .run(JSON.stringify({ roleTemplate: 'COMPANY_OWNER' }), username.trim().toLowerCase());
    const enrolled = db.prepare('SELECT userId FROM DmsUser WHERE username = ?').get(username.trim().toLowerCase()) as {userId:string};
    stageUserStandardRole(db, enrolled.userId);
  }).immediate();
  return loginCompany(senderId, username, password);
}

export function invalidateCustomRoleSessions(roleId: string): void {
  for (const [senderId, entry] of sessions) {
    if (entry.user.customRoleId === roleId) logoutCompany(senderId);
  }
}

/** Invalidate sessions only for the active company database after a committed policy change. */
export function invalidateCompanyPolicySessions(): void {
  const db = getDatabaseConnection();
  invalidateMatchingSessions(sessions, entry => entry.database === db, logoutCompany);
}

import type Database from 'better-sqlite3-multiple-ciphers';
import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { existsSync } from 'fs';
import path from 'path';
import { getDatabaseConnection } from '../database/database-connection';
import { DmsRole, DmsSession, DmsUserRequest, DmsUserSummary } from '../../shared/models/dms-session';

const hasDemoResource = typeof process.resourcesPath === 'string' &&
  existsSync(path.join(process.resourcesPath, 'dms-demo.profile'));
export const isDmsDemo = process.env.SMART_VYAPAR_TEST !== 'true' &&
  (hasDemoResource || process.argv.includes('--dms-demo'));
const sessions = new Map<number, NonNullable<DmsSession['user']>>();
const attempts = new Map<number, { count: number; unlockAt: number }>();

interface UserRow {
  username: string;
  role: DmsRole;
  salt: string;
  passwordHash: string;
  isActive: number;
}

function credentials(password: string): [string, string] {
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) {
    throw new Error('Use a password between 12 and 200 characters.');
  }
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
  const exists = db.prepare('SELECT 1 FROM DmsUser WHERE username = ?');
  const insert = db.prepare('INSERT INTO DmsUser (username, role, salt, passwordHash) VALUES (?, ?, ?, ?)');
  const users: [string, DmsRole, string][] = [
    ...Array.from({ length: 3 }, (_, i): [string, DmsRole, string] => [`admin${i + 1}`, 'ADMIN', 'VyaparDemoAdmin!']),
    ['banking', 'BANKING', 'VyaparDemoBank!'],
    ...Array.from({ length: 25 }, (_, i): [string, DmsRole, string] =>
      [`order${String(i + 1).padStart(2, '0')}`, 'ORDER_CREATION', 'VyaparDemoOrder!']),
  ];
  db.transaction(() => {
    for (const [name, role, password] of users) {
      if (exists.get(name)) continue;
      insert.run(name, role, ...credentials(password));
    }
  })();
}

export function getDmsSession(senderId: number): DmsSession {
  return { enabled: isDmsDemo, user: sessions.get(senderId) ?? null };
}

export function loginDemo(senderId: number, username: unknown, password: unknown): DmsSession {
  if (!isDmsDemo || typeof username !== 'string' || username.length > 100 ||
      typeof password !== 'string' || password.length > 200) throw new Error('Invalid login.');
  const now = Date.now();
  const previous = attempts.get(senderId);
  if (previous && now < previous.unlockAt && previous.count >= 5) throw new Error('Too many attempts. Try again in one minute.');
  const row = getDatabaseConnection().prepare('SELECT * FROM DmsUser WHERE username = ?').get(username.trim()) as UserRow | undefined;
  const hash = scryptSync(password, row ? Buffer.from(row.salt, 'hex') : Buffer.alloc(16), 64);
  if (!row || !timingSafeEqual(hash, Buffer.from(row.passwordHash, 'hex')) || !row.isActive) {
    const count = previous && previous.unlockAt > now ? previous.count + 1 : 1;
    attempts.set(senderId, { count, unlockAt: now + 60_000 });
    throw new Error('Invalid login.');
  }
  sessions.set(senderId, { username: row.username, role: row.role });
  attempts.delete(senderId);
  return getDmsSession(senderId);
}

export function manageDmsUsers(senderId: number, request: DmsUserRequest): DmsUserSummary[] {
  const session = getDmsSession(senderId);
  if (!session.enabled || session.user?.role !== 'ADMIN') throw new Error('Administrator access required.');
  const actor = session.user.username;
  const db = getDatabaseConnection();
  if (request.action !== 'list') {
    if (typeof request.username !== 'string' || !/^[a-z0-9][a-z0-9_.-]{1,39}$/i.test(request.username.trim())) {
      throw new Error('Enter a username with 2 to 40 letters, digits, dots, hyphens or underscores.');
    }
    const username = request.username.trim().toLowerCase();
    const action = request.action;
    db.transaction(() => {
      if (action === 'create' || action === 'update') {
        if (!['ADMIN', 'BANKING', 'ORDER_CREATION'].includes(request.role)) throw new Error('Choose a valid role.');
      }
      const exists = db.prepare('SELECT 1 FROM DmsUser WHERE username = ?').get(username);
      const audit = db.prepare('INSERT INTO DmsUserEvent (username, actor, action) VALUES (?, ?, ?)');
      if (action === 'create') {
        if (exists) throw new Error('This username already exists.');
        db.prepare('INSERT INTO DmsUser (username, role, salt, passwordHash) VALUES (?, ?, ?, ?)')
          .run(username, request.role, ...credentials(request.password));
        audit.run(username, actor, 'CREATED');
      } else {
        if (!exists) throw new Error('User was not found.');
        if (action === 'update') {
          if (typeof request.isActive !== 'boolean') throw new Error('Choose a valid status.');
          if (username === actor.toLowerCase()) throw new Error('Your own role and account status cannot be changed here.');
          db.prepare('UPDATE DmsUser SET role = ?, isActive = ? WHERE username = ?')
            .run(request.role, Number(request.isActive), username);
          audit.run(username, actor, 'UPDATED');
        } else if (action === 'reset') {
          db.prepare('UPDATE DmsUser SET salt = ?, passwordHash = ? WHERE username = ?')
            .run(...credentials(request.password), username);
          audit.run(username, actor, 'PASSWORD_RESET');
        } else {
          throw new Error('Unknown user action.');
        }
      }
    }).immediate();
    for (const [id, user] of sessions) {
      if (id !== senderId && user.username.toLowerCase() === username) sessions.delete(id);
    }
  }
  const users = db.prepare('SELECT username, role, isActive FROM DmsUser ORDER BY username').all() as
    { username: string; role: DmsRole; isActive: number }[];
  return users.map(user => ({ ...user, isActive: Boolean(user.isActive) }));
}

export function logoutDemo(senderId: number): void {
  sessions.delete(senderId);
  const { branchContextService } = require('./branch-context.service');
  branchContextService.clear(senderId);
}

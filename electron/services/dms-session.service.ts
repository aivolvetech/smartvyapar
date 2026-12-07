import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { existsSync } from 'fs';
import path from 'path';
import { getDatabaseConnection } from '../database/database-connection';
import { DmsRole, DmsSession } from '../../shared/models/dms-session';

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
}

export function seedDemoUsers(): void {
  if (!isDmsDemo) throw new Error('Demo accounts require the dedicated DMS profile.');
  const db = getDatabaseConnection();
  const exists = db.prepare('SELECT 1 FROM DmsUser WHERE username = ?');
  const insert = db.prepare('INSERT INTO DmsUser VALUES (?, ?, ?, ?)');
  const users: [string, DmsRole, string][] = [
    ...Array.from({ length: 3 }, (_, i): [string, DmsRole, string] => [`admin${i + 1}`, 'ADMIN', 'VyaparDemoAdmin!']),
    ['banking', 'BANKING', 'VyaparDemoBank!'],
    ...Array.from({ length: 25 }, (_, i): [string, DmsRole, string] =>
      [`order${String(i + 1).padStart(2, '0')}`, 'ORDER_CREATION', 'VyaparDemoOrder!']),
  ];
  db.transaction(() => {
    for (const [name, role, password] of users) {
      if (exists.get(name)) continue;
      const salt = randomBytes(16);
      insert.run(name, role, salt.toString('hex'), scryptSync(password, salt, 64).toString('hex'));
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
  if (!row || !timingSafeEqual(hash, Buffer.from(row.passwordHash, 'hex'))) {
    const count = previous && previous.unlockAt > now ? previous.count + 1 : 1;
    attempts.set(senderId, { count, unlockAt: now + 60_000 });
    throw new Error('Invalid login.');
  }
  sessions.set(senderId, { username: row.username, role: row.role });
  attempts.delete(senderId);
  return getDmsSession(senderId);
}

export function logoutDemo(senderId: number): void {
  sessions.delete(senderId);
}

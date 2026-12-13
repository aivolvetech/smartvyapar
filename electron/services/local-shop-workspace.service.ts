import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LocalShopCreateInput, LocalShopSummary, LocalShopWorkspace } from '../../shared/models/shop-workspace';
import { openEncryptedDatabaseAt } from '../database/database-connection';
import { runMigrations } from '../database/migrations/migration-runner';
import { ShopRepository } from '../database/repositories/shop.repository';
import { WindowsDpapiKeyProvider } from '../security/windows-dpapi-key-provider';
import { createLocalShopAdministrator, requiresCompanyAuthentication } from './dms-session.service';
import { readShopProfile } from './shop.service';

const PRIMARY = 'primary';
const profileId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const isolated = process.env.SMART_VYAPAR_TEST === 'true' || process.env.SMART_VYAPAR_ELECTRON_SMOKE === 'true';

interface ProfileIndex {
  activeId: string;
  shops: LocalShopSummary[];
}

let basePath: string;
let activeId = PRIMARY;
let changing = false;

function profilePath(id: string) {
  if (id === PRIMARY) return basePath;
  if (!profileId.test(id)) throw new Error('Invalid shop workspace.');
  return path.join(basePath, 'shops', id);
}

function indexPath() { return path.join(basePath, 'shop-workspaces.json'); }

function readIndex(): ProfileIndex {
  if (isolated || !fs.existsSync(indexPath())) return { activeId: PRIMARY, shops: [] };
  const data: ProfileIndex = JSON.parse(fs.readFileSync(indexPath(), 'utf8'));
  if (!data || !Array.isArray(data.shops) || typeof data.activeId !== 'string' ||
      data.shops.some((shop) => !shop || typeof shop.id !== 'string' ||
        (shop.id !== PRIMARY && !profileId.test(shop.id)) || typeof shop.name !== 'string') ||
      (data.activeId !== PRIMARY && !data.shops.some((shop) => shop.id === data.activeId))) {
    throw new Error('The local shop workspace index is invalid.');
  }
  return data;
}

function saveIndex(data: ProfileIndex) {
  const temp = path.join(basePath, `shop-workspaces-${randomUUID()}.tmp`);
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), { flag: 'wx' });
  try {
    fs.renameSync(temp, indexPath());
  } catch (error) {
    fs.unlinkSync(temp);
    throw error;
  }
}

// Capture the original userData path after obtaining the single-instance lock.
export function selectStartupShop() {
  basePath = app.getPath('userData');
  activeId = readIndex().activeId;
  if (activeId !== PRIMARY) {
    const selected = profilePath(activeId);
    if (!fs.existsSync(databasePath(selected)) || !fs.existsSync(keyPath(selected))) {
      // Preserve the record so a missing drive or a restored profile can be recovered later.
      activeId = PRIMARY;
      return;
    }
    app.setPath('userData', selected);
  }
}

export function isManagedShop() { return activeId !== PRIMARY; }

function databasePath(root: string) { return path.join(root, 'data', 'smart-vyapar.db'); }
function keyPath(root: string) { return path.join(root, 'security', 'database-key.bin'); }

function currentIndex(): ProfileIndex {
  const stored = readIndex();
  const current = new ShopRepository().getShop();
  const shops = stored.shops.filter((shop) => shop.id !== activeId);
  if (current) shops.push({ id: activeId, name: current.name });
  shops.sort((a, b) => a.id === PRIMARY ? -1 : b.id === PRIMARY ? 1 : a.name.localeCompare(b.name));
  return { activeId, shops };
}

export function listLocalShops(): LocalShopWorkspace {
  return { ...currentIndex(), requiresSignIn: requiresCompanyAuthentication() };
}

export async function createLocalShop(request: LocalShopCreateInput): Promise<LocalShopWorkspace> {
  if (isolated) throw new Error('Shop workspaces are unavailable in this application mode.');
  if (changing) throw new Error('Another shop operation is in progress.');
  const input = readShopProfile(request);
  const current = currentIndex();
  if (!current.shops.some((shop) => shop.id === activeId)) throw new Error('Save the current company profile first.');
  if (current.shops.some((shop) => shop.name.toLowerCase() === input.name.toLowerCase())) {
    throw new Error('A local shop with this name already exists.');
  }
  if (requiresCompanyAuthentication() && !request.administrator) throw new Error('Set up an administrator for the new shop.');

  changing = true;
  try {
    const id = randomUUID();
    const root = profilePath(id);
    fs.mkdirSync(path.dirname(databasePath(root)), { recursive: true });
    const key = await new WindowsDpapiKeyProvider(keyPath(root)).createKey();
    const db = openEncryptedDatabaseAt(databasePath(root), key);
    try {
      await runMigrations(db);
      db.transaction(() => {
        if (request.administrator) {
          createLocalShopAdministrator(db, request.administrator);
          const username = request.administrator.username.trim().toLowerCase();
          db.prepare('UPDATE DmsUser SET profile=? WHERE username=?').run(JSON.stringify({roleTemplate:'COMPANY_OWNER'}),username);
          db.prepare("UPDATE DmsUser SET standardRoleId='COMPANY_OWNER' WHERE username=?").run(username);
        }
        new ShopRepository(db).createShop(input);
      }).immediate();
    } finally {
      db.close();
    }
    saveIndex({ activeId, shops: [...current.shops, { id, name: input.name }] });
    return listLocalShops();
  } finally {
    changing = false;
  }
}

export function switchLocalShop(id: string) {
  if (isolated) throw new Error('Shop workspaces are unavailable in this application mode.');
  if (changing) throw new Error('Another shop operation is in progress.');
  const index = currentIndex();
  if (typeof id !== 'string' || !index.shops.some((shop) => shop.id === id)) throw new Error('Choose an existing shop.');
  if (id === activeId) return { restarting: false };
  const target = profilePath(id);
  if (!fs.existsSync(databasePath(target)) || !fs.existsSync(keyPath(target))) {
    throw new Error('The database or encryption key for this shop could not be found.');
  }
  saveIndex({ ...index, activeId: id });
  changing = true;
  app.relaunch();
  // Send the IPC result before the application closes.
  setTimeout(() => app.quit(), 200);
  return { restarting: true };
}

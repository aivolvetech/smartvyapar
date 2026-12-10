import crypto from 'crypto';
import type Database from 'better-sqlite3-multiple-ciphers';
import { getDatabaseConnection } from '../database-connection';
import type {
  Branch,
  BranchCreateInput,
  BranchFilter,
  BranchType,
  BranchUpdateInput,
  StockLocation,
  StockLocationType,
} from '../../../shared/models/branch';
import { RepositoryError } from './repository-errors';

interface BranchRow {
  profile: string | null;
  id: string;
  shopId: string;
  code: string;
  name: string;
  branchType: BranchType;
  isActive: number;
  isDefault: number;
  phone: string | null;
  email: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  locationCount?: number;
  createdAt: string;
  updatedAt: string;
}

interface StockLocationRow {
  id: string;
  shopId: string;
  branchId: string;
  branchName?: string;
  branchCode?: string;
  code: string;
  name: string;
  locationType: StockLocationType;
  description: string | null;
  address: string | null;
  contactPerson: string | null;
  contactNumber: string | null;
  isActive: number;
  isDefault: number;
  allowSales: number;
  allowPurchaseReceipt: number;
  allowSalesReturn: number;
  allowStockAdjustment: number;
  createdBy: string | null;
  createdAt: string;
  modifiedBy: string | null;
  updatedAt: string;
  version: number;
}

function mapBranch(row: BranchRow): Branch {
  return {
    id: row.id,
    profile: row.profile ? JSON.parse(row.profile) : undefined,
    shopId: row.shopId,
    code: row.code,
    name: row.name,
    branchType: row.branchType,
    isActive: Boolean(row.isActive),
    isDefault: Boolean(row.isDefault),
    phone: row.phone ?? null,
    email: row.email ?? null,
    billingAddress: row.billingAddress ?? null,
    shippingAddress: row.shippingAddress ?? null,
    locationCount: row.locationCount !== undefined ? Number(row.locationCount) : undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapLocation(row: StockLocationRow): StockLocation {
  return {
    id: row.id,
    shopId: row.shopId,
    branchId: row.branchId,
    branchName: row.branchName,
    branchCode: row.branchCode,
    code: row.code,
    name: row.name,
    locationType: row.locationType,
    description: row.description ?? null,
    address: row.address ?? null,
    contactPerson: row.contactPerson ?? null,
    contactNumber: row.contactNumber ?? null,
    isActive: Boolean(row.isActive),
    isDefault: Boolean(row.isDefault),
    allowSales: Boolean(row.allowSales ?? 1),
    allowPurchaseReceipt: Boolean(row.allowPurchaseReceipt ?? 1),
    allowSalesReturn: Boolean(row.allowSalesReturn ?? 1),
    allowStockAdjustment: Boolean(row.allowStockAdjustment ?? 1),
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt,
    modifiedBy: row.modifiedBy ?? null,
    updatedAt: row.updatedAt,
    version: row.version ?? 1,
  };
}

export class BranchRepository {
  constructor(private readonly database?: Database.Database) {}

  private get db() {
    return this.database ?? getDatabaseConnection();
  }

  public listByShop(shopId: string, filter?: BranchFilter): Branch[] {
    try {
      const clauses = ['b.shopId = ?'];
      const params: unknown[] = [shopId];

      if (filter?.status === 'ACTIVE') {
        clauses.push('b.isActive = 1');
      } else if (filter?.status === 'INACTIVE') {
        clauses.push('b.isActive = 0');
      }

      if (filter?.branchType && filter.branchType !== 'ALL') {
        clauses.push('b.branchType = ?');
        params.push(filter.branchType);
      }

      const search = filter?.search?.trim();
      if (search) {
        const pattern = `%${search}%`;
        clauses.push('(b.code LIKE ? OR b.name LIKE ? OR COALESCE(b.billingAddress, \'\') LIKE ? OR COALESCE(b.phone, \'\') LIKE ?)');
        params.push(pattern, pattern, pattern, pattern);
      }

      const rows = this.db.prepare(`
        SELECT b.id, b.shopId, b.code, b.name, b.branchType, b.isActive, b.isDefault,
               b.phone, b.email, b.billingAddress, b.shippingAddress, b.createdAt, b.updatedAt, b.profile,
               COUNT(l.id) AS locationCount
        FROM Branch b
        LEFT JOIN StockLocation l ON l.branchId = b.id AND l.isActive = 1
        WHERE ${clauses.join(' AND ')}
        GROUP BY b.id
        ORDER BY b.isDefault DESC, b.isActive DESC, b.name ASC
      `).all(...params) as BranchRow[];

      return rows.map(mapBranch);
    } catch (err: any) {
      throw new RepositoryError(`Failed to list branches: ${err.message || String(err)}`);
    }
  }

  public findById(shopId: string, id: string): Branch | null {
    try {
      const row = this.db.prepare(`
        SELECT b.id, b.shopId, b.code, b.name, b.branchType, b.isActive, b.isDefault,
               b.phone, b.email, b.billingAddress, b.shippingAddress, b.createdAt, b.updatedAt, b.profile,
               COUNT(l.id) AS locationCount
        FROM Branch b
        LEFT JOIN StockLocation l ON l.branchId = b.id AND l.isActive = 1
        WHERE b.shopId = ? AND b.id = ?
        GROUP BY b.id
      `).get(shopId, id) as BranchRow | undefined;

      return row ? mapBranch(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to fetch branch: ${err.message || String(err)}`);
    }
  }

  public getDefaultBranch(shopId: string): Branch | null {
    try {
      const row = this.db.prepare(`
        SELECT id, shopId, code, name, branchType, isActive, isDefault,
               phone, email, billingAddress, shippingAddress, createdAt, updatedAt, profile
        FROM Branch
        WHERE shopId = ? AND isActive = 1
        ORDER BY isDefault DESC, createdAt ASC
        LIMIT 1
      `).get(shopId) as BranchRow | undefined;
      return row ? mapBranch(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to fetch default branch: ${err.message || String(err)}`);
    }
  }

  /**
   * Ensures a company has a default Main Branch and default StockLocation.
   * Idempotent for upgrades and brand-new companies.
   */
  public ensureMainBranchForShop(shopId: string): Branch {
    const existing = this.getDefaultBranch(shopId);
    if (existing) {
      this.ensureDefaultLocationForBranch(shopId, existing.id, existing.code);
      return existing;
    }

    const anyBranch = this.db.prepare(`
      SELECT id, shopId, code, name, branchType, isActive, isDefault,
             phone, email, billingAddress, shippingAddress, createdAt, updatedAt, profile
      FROM Branch WHERE shopId = ? ORDER BY createdAt ASC LIMIT 1
    `).get(shopId) as BranchRow | undefined;

    if (anyBranch) {
      this.db.prepare('UPDATE Branch SET isActive = 1, isDefault = 1, updatedAt = ? WHERE id = ?')
        .run(new Date().toISOString(), anyBranch.id);
      this.ensureDefaultLocationForBranch(shopId, anyBranch.id, anyBranch.code);
      return this.findById(shopId, anyBranch.id)!;
    }

    const shop = this.db.prepare(`
      SELECT phone, address, billingAddress, shippingAddress, createdAt, updatedAt
      FROM Shop WHERE id = ?
    `).get(shopId) as {
      phone: string | null;
      address: string | null;
      billingAddress: string | null;
      shippingAddress: string | null;
      createdAt: string;
      updatedAt: string;
    } | undefined;

    if (!shop) {
      throw new RepositoryError('Company profile was not found.');
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO Branch (
        id, shopId, code, name, branchType, isActive, isDefault,
        phone, email, billingAddress, shippingAddress, createdAt, updatedAt
      ) VALUES (?, ?, 'MAIN', 'Main Branch', 'MAIN', 1, 1, ?, NULL, ?, ?, ?, ?)
    `).run(
      id,
      shopId,
      shop.phone || null,
      shop.billingAddress || shop.address || null,
      shop.shippingAddress || null,
      shop.createdAt || now,
      shop.updatedAt || now,
    );

    this.ensureDefaultLocationForBranch(shopId, id, 'MAIN');
    return this.findById(shopId, id)!;
  }

  public create(shopId: string, input: BranchCreateInput): Branch {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    const branchType = input.branchType ?? 'BRANCH';

    return this.db.transaction(() => {
      const duplicateCode = this.db.prepare('SELECT 1 FROM Branch WHERE shopId = ? AND code = ?').get(shopId, code);
      if (duplicateCode) {
        throw new Error(`Branch code "${code}" already exists in this company.`);
      }
      const duplicateName = this.db.prepare('SELECT 1 FROM Branch WHERE shopId = ? AND name = ?').get(shopId, name);
      if (duplicateName) {
        throw new Error(`Branch name "${name}" already exists in this company.`);
      }

      const existingCount = (this.db.prepare('SELECT COUNT(*) AS count FROM Branch WHERE shopId = ?').get(shopId) as { count: number }).count;
      const isDefault = existingCount === 0 || Boolean(input.isDefault);

      if (isDefault) {
        this.db.prepare('UPDATE Branch SET isDefault = 0, updatedAt = ? WHERE shopId = ? AND isDefault = 1').run(now, shopId);
      }

      this.db.prepare(`
        INSERT INTO Branch (
          id, shopId, code, name, branchType, isActive, isDefault,
          phone, email, billingAddress, shippingAddress, createdAt, updatedAt, profile
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        shopId,
        code,
        name,
        branchType,
        isDefault ? 1 : 0,
        input.phone?.trim() || null,
        input.email?.trim() || null,
        input.billingAddress?.trim() || null,
        input.shippingAddress?.trim() || null,
        now,
        now,
        input.profile ? JSON.stringify(input.profile) : null,
      );

      this.ensureDefaultLocationForBranch(shopId, id, code, name);
      return this.findById(shopId, id)!;
    })();
  }

  public update(shopId: string, id: string, input: BranchUpdateInput): Branch {
    const now = new Date().toISOString();

    return this.db.transaction(() => {
      const existing = this.findById(shopId, id);
      if (!existing) {
        throw new Error('Branch was not found.');
      }

      const code = input.code !== undefined ? input.code.trim().toUpperCase() : existing.code;
      const name = input.name !== undefined ? input.name.trim() : existing.name;
      const branchType = input.branchType !== undefined ? input.branchType : existing.branchType;
      const isDefault = input.isDefault !== undefined ? Boolean(input.isDefault) : existing.isDefault;

      if (isDefault && !existing.isActive) {
        throw new Error('Activate this branch before setting it as the default branch.');
      }
      if (existing.isDefault && input.isDefault === false) {
        throw new Error('Another active branch must be set as default instead of unchecking the current default.');
      }

      const duplicateCode = this.db.prepare('SELECT 1 FROM Branch WHERE shopId = ? AND code = ? AND id != ?').get(shopId, code, id);
      if (duplicateCode) {
        throw new Error(`Branch code "${code}" already exists in this company.`);
      }
      const duplicateName = this.db.prepare('SELECT 1 FROM Branch WHERE shopId = ? AND name = ? AND id != ?').get(shopId, name, id);
      if (duplicateName) {
        throw new Error(`Branch name "${name}" already exists in this company.`);
      }

      if (isDefault && !existing.isDefault) {
        this.db.prepare('UPDATE Branch SET isDefault = 0, updatedAt = ? WHERE shopId = ? AND isDefault = 1').run(now, shopId);
      }

      this.db.prepare(`
        UPDATE Branch
        SET code = ?, name = ?, branchType = ?, isDefault = ?,
            phone = ?, email = ?, billingAddress = ?, shippingAddress = ?, updatedAt = ?, profile = COALESCE(?, profile)
        WHERE shopId = ? AND id = ?
      `).run(
        code,
        name,
        branchType,
        isDefault ? 1 : 0,
        input.phone !== undefined ? (input.phone?.trim() || null) : existing.phone,
        input.email !== undefined ? (input.email?.trim() || null) : existing.email,
        input.billingAddress !== undefined ? (input.billingAddress?.trim() || null) : existing.billingAddress,
        input.shippingAddress !== undefined ? (input.shippingAddress?.trim() || null) : existing.shippingAddress,
        now,
        input.profile ? JSON.stringify(input.profile) : null,
        shopId,
        id,
      );

      return this.findById(shopId, id)!;
    })();
  }

  public setActiveStatus(shopId: string, id: string, isActive: boolean): Branch {
    if (!isActive && this.db.prepare('SELECT 1 FROM Shop WHERE id = ? AND legacyBranchId = ?').get(shopId, id)) {
      throw new RepositoryError('The branch used by existing transactions must remain active.');
    }
    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const existing = this.findById(shopId, id);
      if (!existing) {
        throw new Error('Branch was not found.');
      }

      if (!isActive) {
        if (this.db.prepare(`SELECT 1 FROM InventoryTransaction WHERE shopId = ? AND branchId = ?
          GROUP BY productId HAVING ABS(SUM(quantity)) > 0.000001 LIMIT 1`).get(shopId, id)) {
          throw new Error('A branch with remaining stock cannot be deactivated.');
        }
        if (existing.isDefault) {
          throw new Error('Default branch cannot be deactivated. Assign another default branch first.');
        }
        const activeCount = (this.db.prepare('SELECT COUNT(*) AS count FROM Branch WHERE shopId = ? AND isActive = 1').get(shopId) as { count: number }).count;
        if (activeCount <= 1 && existing.isActive) {
          throw new Error('At least one active branch must remain in the company.');
        }
      }

      this.db.prepare('UPDATE Branch SET isActive = ?, updatedAt = ? WHERE shopId = ? AND id = ?')
        .run(isActive ? 1 : 0, now, shopId, id);

      return this.findById(shopId, id)!;
    })();
  }

  public listLocationsByBranch(shopId: string, branchId?: string): StockLocation[] {
    try {
      const cols = `l.id, l.shopId, l.branchId, b.name AS branchName, b.code AS branchCode,
        l.code, l.name, l.locationType, l.description, l.address, l.contactPerson, l.contactNumber,
        l.isActive, l.isDefault, l.allowSales, l.allowPurchaseReceipt, l.allowSalesReturn, l.allowStockAdjustment,
        l.createdBy, l.createdAt, l.modifiedBy, l.updatedAt, l.version`;
      const rows = branchId
        ? this.db.prepare(`
            SELECT ${cols}
            FROM StockLocation l
            JOIN Branch b ON b.id = l.branchId
            WHERE l.shopId = ? AND l.branchId = ?
            ORDER BY l.isDefault DESC, l.name ASC
          `).all(shopId, branchId) as StockLocationRow[]
        : this.db.prepare(`
            SELECT ${cols}
            FROM StockLocation l
            JOIN Branch b ON b.id = l.branchId
            WHERE l.shopId = ?
            ORDER BY l.isDefault DESC, l.name ASC
          `).all(shopId) as StockLocationRow[];

      return rows.map(mapLocation);
    } catch (err: any) {
      throw new RepositoryError(`Failed to list stock locations: ${err.message || String(err)}`);
    }
  }

  private ensureDefaultLocationForBranch(shopId: string, branchId: string, branchCode: string, branchName?: string): void {
    const existing = this.db.prepare('SELECT id FROM StockLocation WHERE branchId = ? LIMIT 1').get(branchId);
    if (existing) return;

    const now = new Date().toISOString();
    const locCode = branchCode === 'MAIN' ? 'MAIN-LOC' : `${branchCode}-LOC`;
    const baseName = branchCode === 'MAIN' ? 'Main Godown' : `${branchName || branchCode} Godown`;
    const taken = this.db.prepare('SELECT 1 FROM StockLocation WHERE shopId = ? AND name = ?').get(shopId, baseName);
    const locName = taken ? `${baseName} (${branchCode})` : baseName;

    const hasCapabilities = (this.db.prepare("PRAGMA table_info(StockLocation)").all() as { name: string }[])
      .some((col) => col.name === 'allowSales');

    if (hasCapabilities) {
      this.db.prepare(`
        INSERT INTO StockLocation (
          id, shopId, branchId, code, name, locationType,
          isDefault, allowSales, allowPurchaseReceipt, allowSalesReturn, allowStockAdjustment,
          isActive, createdBy, createdAt, modifiedBy, updatedAt, version
        ) VALUES (?, ?, ?, ?, ?, 'GODOWN', 1, 1, 1, 1, 1, 1, 'System', ?, 'System', ?, 1)
      `).run(crypto.randomUUID(), shopId, branchId, locCode, locName, now, now);
    } else {
      this.db.prepare(`
        INSERT INTO StockLocation (
          id, shopId, branchId, code, name, locationType, isActive, isDefault, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, 'GODOWN', 1, 1, ?, ?)
      `).run(crypto.randomUUID(), shopId, branchId, locCode, locName, now, now);
    }
  }
}

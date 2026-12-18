import crypto from 'crypto';
import type Database from 'better-sqlite3-multiple-ciphers';
import { getDatabaseConnection } from '../database-connection';
import type {
  StockLocation,
  StockLocationAssignedUser,
  StockLocationCreateInput,
  StockLocationDetail,
  StockLocationFilter,
  StockLocationInventoryItem,
  StockLocationType,
  StockLocationUpdateInput,
} from '../../../shared/models/branch';
import { NON_SELLABLE_LOCATION_TYPES, STOCK_LOCATION_TYPES } from '../../../shared/models/branch';

interface LocationRow {
  id: string;
  shopId: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  code: string;
  name: string;
  locationType: StockLocationType;
  description: string | null;
  address: string | null;
  contactPerson: string | null;
  contactNumber: string | null;
  isDefault: number;
  allowSales: number;
  allowPurchaseReceipt: number;
  allowSalesReturn: number;
  allowStockAdjustment: number;
  isActive: number;
  stockQuantity: number;
  stockValue: number;
  productCount: number;
  assignedUserCount: number;
  createdBy: string | null;
  createdAt: string;
  modifiedBy: string | null;
  updatedAt: string;
  version: number;
}

const VALID_TYPES = new Set<string>([
  'GODOWN',
  'WAREHOUSE',
  'RETAIL_OUTLET',
  'RETURN_LOCATION',
  'DAMAGED_LOCATION',
  'QUARANTINE_LOCATION',
  'OTHER',
  'STORE',
  'SHOWROOM',
  'DAMAGED',
  'TRANSIT',
]);

function mapRow(row: LocationRow): StockLocation {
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
    isDefault: Boolean(row.isDefault),
    allowSales: Boolean(row.allowSales),
    allowPurchaseReceipt: Boolean(row.allowPurchaseReceipt),
    allowSalesReturn: Boolean(row.allowSalesReturn),
    allowStockAdjustment: Boolean(row.allowStockAdjustment),
    isActive: Boolean(row.isActive),
    stockQuantity: Number(row.stockQuantity ?? 0),
    stockValue: Number(row.stockValue ?? 0),
    productCount: Number(row.productCount ?? 0),
    assignedUserCount: Number(row.assignedUserCount ?? 0),
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt,
    modifiedBy: row.modifiedBy ?? null,
    updatedAt: row.updatedAt,
    version: Number(row.version ?? 1),
  };
}

function defaultCapsForType(locationType: StockLocationType) {
  const def = STOCK_LOCATION_TYPES.find((t) => t.value === locationType);
  if (def) return def.defaultCapabilities;
  if (NON_SELLABLE_LOCATION_TYPES.has(locationType)) {
    return { allowSales: false, allowPurchaseReceipt: false, allowSalesReturn: false, allowStockAdjustment: true };
  }
  return { allowSales: true, allowPurchaseReceipt: true, allowSalesReturn: true, allowStockAdjustment: true };
}

export class StockLocationRepository {
  constructor(private readonly database?: Database.Database) {}

  private get db() {
    return this.database ?? getDatabaseConnection();
  }

  public list(
    shopId: string,
    allowedLocationIds: string[] | null,
    filter?: StockLocationFilter,
  ): StockLocation[] {
    const clauses = ['l.shopId = ?'];
    const params: unknown[] = [shopId];

    if (allowedLocationIds !== null) {
      if (allowedLocationIds.length === 0) return [];
      clauses.push('l.id IN (SELECT value FROM json_each(?))');
      params.push(JSON.stringify(allowedLocationIds));
    }

    if (filter?.branchId && filter.branchId !== 'ALL') {
      clauses.push('l.branchId = ?');
      params.push(filter.branchId);
    }

    if (filter?.locationType && filter.locationType !== 'ALL') {
      clauses.push('l.locationType = ?');
      params.push(filter.locationType);
    }

    if (filter?.status === 'ACTIVE') {
      clauses.push('l.isActive = 1');
    } else if (filter?.status === 'INACTIVE') {
      clauses.push('l.isActive = 0');
    }

    const search = filter?.search?.trim();
    if (search) {
      const pattern = `%${search}%`;
      clauses.push("(l.code LIKE ? OR l.name LIKE ? OR b.name LIKE ? OR COALESCE(l.address, '') LIKE ?)");
      params.push(pattern, pattern, pattern, pattern);
    }

    const rows = this.db.prepare(`
      SELECT
        l.id, l.shopId, l.branchId, b.name AS branchName, b.code AS branchCode,
        l.code, l.name, l.locationType, l.description, l.address, l.contactPerson, l.contactNumber,
        l.isDefault, l.allowSales, l.allowPurchaseReceipt, l.allowSalesReturn, l.allowStockAdjustment,
        l.isActive, l.createdBy, l.createdAt, l.modifiedBy, l.updatedAt, l.version,
        COALESCE(inv.stockQuantity, 0) AS stockQuantity,
        COALESCE(inv.stockValue, 0) AS stockValue,
        COALESCE(inv.productCount, 0) AS productCount,
        COALESCE(usr.assignedUserCount, 0) AS assignedUserCount
      FROM StockLocation l
      JOIN Branch b ON b.id = l.branchId
      LEFT JOIN (
        SELECT
          stockLocationId,
          SUM(qty) AS stockQuantity,
          SUM(qty * unitCostAvg) AS stockValue,
          COUNT(CASE WHEN ABS(qty) > 0.000001 THEN 1 END) AS productCount
        FROM (
          SELECT
            t.stockLocationId,
            t.productId,
            SUM(t.quantity) AS qty,
            CASE
              WHEN SUM(CASE WHEN t.quantity > 0 THEN t.quantity ELSE 0 END) > 0
                THEN SUM(CASE WHEN t.quantity > 0 THEN COALESCE(t.totalCost, t.quantity * t.unitCost) ELSE 0 END)
                     / SUM(CASE WHEN t.quantity > 0 THEN t.quantity ELSE 0 END)
              ELSE COALESCE((SELECT p2.cachedPurchasePrice FROM Product p2 WHERE p2.id = t.productId), 0)
            END AS unitCostAvg
          FROM InventoryTransaction t
          WHERE t.shopId = ?
          GROUP BY t.stockLocationId, t.productId
        ) loc_prod
        GROUP BY stockLocationId
      ) inv ON inv.stockLocationId = l.id
      LEFT JOIN (
        SELECT locationId, COUNT(*) AS assignedUserCount
        FROM DmsUserStockLocation
        GROUP BY locationId
      ) usr ON usr.locationId = l.id
      WHERE ${clauses.join(' AND ')}
      ORDER BY b.isDefault DESC, b.name ASC, l.isDefault DESC, l.isActive DESC, l.name ASC
    `).all(shopId, ...params) as LocationRow[];

    return rows.map(mapRow);
  }

  public branchForLocation(shopId:string, id:string):string {
    const row=this.db.prepare('SELECT branchId FROM StockLocation WHERE shopId=? AND id=?')
      .get(shopId,id) as {branchId:string}|undefined;
    if (!row) throw Error('Stock location was not found.');
    return row.branchId;
  }

  public findById(shopId: string, id: string): StockLocation | null {
    const rows = this.list(shopId, null, undefined);
    return rows.find((r) => r.id === id) ?? null;
  }

  public getDetail(shopId: string, id: string): StockLocationDetail {
    const location = this.findById(shopId, id);
    if (!location) throw new Error('Stock location was not found.');

    const assignedUsers = this.db.prepare(`
      SELECT u.userId, u.username, json_extract(u.profile, '$.fullName') AS fullName, u.role, u.isActive
      FROM DmsUserStockLocation ul
      JOIN DmsUser u ON u.userId = ul.userId
      WHERE ul.locationId = ?
      ORDER BY u.username ASC
    `).all(id) as (Omit<StockLocationAssignedUser, 'isActive'> & { isActive: number })[];

    const inventorySummary = this.db.prepare(`
      SELECT
        p.id AS productId,
        p.productCode,
        p.name AS productName,
        COALESCE(u.shortName, 'PCS') AS unitShortName,
        ROUND(SUM(t.quantity), 4) AS onHandQuantity,
        ROUND(
          SUM(t.quantity) * CASE
            WHEN SUM(CASE WHEN t.quantity > 0 THEN t.quantity ELSE 0 END) > 0
              THEN SUM(CASE WHEN t.quantity > 0 THEN COALESCE(t.totalCost, t.quantity * t.unitCost) ELSE 0 END)
                   / SUM(CASE WHEN t.quantity > 0 THEN t.quantity ELSE 0 END)
            ELSE COALESCE(p.cachedPurchasePrice, 0)
          END,
          2
        ) AS stockValue,
        MAX(t.occurredAt) AS lastMovementAt
      FROM InventoryTransaction t
      JOIN Product p ON p.id = t.productId
      LEFT JOIN UnitOfMeasure u ON u.id = p.primaryUnitId
      WHERE t.shopId = ? AND t.stockLocationId = ?
      GROUP BY p.id
      HAVING ABS(SUM(t.quantity)) > 0.000001
      ORDER BY p.name ASC
    `).all(shopId, id) as StockLocationInventoryItem[];

    const auditEvents = this.db.prepare(`
      SELECT e.id, e.action, COALESCE(u.username, e.actorUserId) AS actor, e.occurredAt, e.details
      FROM DmsSecurityEvent e
      LEFT JOIN DmsUser u ON u.userId = e.actorUserId
      WHERE e.shopId = ? AND e.entity = ?
      ORDER BY e.id DESC
      LIMIT 30
    `).all(shopId, id) as { id: number; action: string; actor: string | null; occurredAt: string; details: string | null }[];

    return {
      location,
      assignedUsers: assignedUsers.map((u) => ({ ...u, isActive: Boolean(u.isActive) })),
      inventorySummary,
      auditEvents,
    };
  }

  public create(shopId: string, actorUserId: string | null, actorName: string, input: StockLocationCreateInput): StockLocation {
    const code = input.code?.trim().toUpperCase();
    const name = input.name?.trim();
    if (!code || code.length > 24 || !/^[A-Z0-9_-]+$/.test(code)) {
      throw new Error('Location code must be 1–24 alphanumeric characters (A–Z, 0–9, _, -).');
    }
    if (!name || name.length > 80) {
      throw new Error('Location name is required (up to 80 characters).');
    }
    const locationType: StockLocationType = input.locationType ?? 'GODOWN';
    if (!VALID_TYPES.has(locationType)) {
      throw new Error('Invalid stock location type.');
    }

    const defaults = defaultCapsForType(locationType);
    const allowSales = NON_SELLABLE_LOCATION_TYPES.has(locationType) ? false : (input.allowSales ?? defaults.allowSales);
    const allowPurchaseReceipt = input.allowPurchaseReceipt ?? defaults.allowPurchaseReceipt;
    const allowSalesReturn = input.allowSalesReturn ?? defaults.allowSalesReturn;
    const allowStockAdjustment = input.allowStockAdjustment ?? defaults.allowStockAdjustment;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    return this.db.transaction(() => {
      const branch = this.db.prepare('SELECT id, isActive FROM Branch WHERE shopId = ? AND id = ?')
        .get(shopId, input.branchId) as { id: string; isActive: number } | undefined;
      if (!branch) throw new Error('Selected branch does not belong to this company.');
      if (!branch.isActive) throw new Error('Locations can only be created under an active branch.');

      if (this.db.prepare('SELECT 1 FROM StockLocation WHERE shopId = ? AND code = ?').get(shopId, code)) {
        throw new Error(`Location code "${code}" already exists in this company.`);
      }
      if (this.db.prepare('SELECT 1 FROM StockLocation WHERE shopId = ? AND name = ?').get(shopId, name)) {
        throw new Error(`Location name "${name}" already exists in this company.`);
      }

      const existingInBranch = (this.db.prepare('SELECT COUNT(*) AS count FROM StockLocation WHERE branchId = ? AND isActive = 1')
        .get(branch.id) as { count: number }).count;
      const isDefault = Boolean(input.isDefault) || existingInBranch === 0;
      if (isDefault && NON_SELLABLE_LOCATION_TYPES.has(locationType)) {
        throw new Error('Damaged or quarantine locations cannot be set as the default operational location.');
      }

      if (isDefault) {
        this.db.prepare('UPDATE StockLocation SET isDefault = 0, updatedAt = ?, modifiedBy = ? WHERE branchId = ? AND isDefault = 1')
          .run(now, actorName, branch.id);
      }

      this.db.prepare(`
        INSERT INTO StockLocation (
          id, shopId, branchId, code, name, locationType,
          description, address, contactPerson, contactNumber,
          isDefault, allowSales, allowPurchaseReceipt, allowSalesReturn, allowStockAdjustment,
          isActive, createdBy, createdAt, modifiedBy, updatedAt, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 1)
      `).run(
        id, shopId, branch.id, code, name, locationType,
        input.description?.trim() || null,
        input.address?.trim() || null,
        input.contactPerson?.trim() || null,
        input.contactNumber?.trim() || null,
        isDefault ? 1 : 0,
        allowSales ? 1 : 0,
        allowPurchaseReceipt ? 1 : 0,
        allowSalesReturn ? 1 : 0,
        allowStockAdjustment ? 1 : 0,
        actorName, now, actorName, now,
      );

      this.audit(shopId, actorUserId, 'STOCK_LOCATION_CREATED', id, { code, name, branchId: branch.id, locationType, isDefault });
      return this.findById(shopId, id)!;
    })();
  }

  public update(shopId: string, actorUserId: string | null, actorName: string, id: string, input: StockLocationUpdateInput): StockLocation {
    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const existing = this.findById(shopId, id);
      if (!existing) throw new Error('Stock location was not found.');
      if (input.version !== undefined && input.version !== existing.version) {
        throw new Error('This stock location was modified elsewhere. Refresh and try again.');
      }

      const code = input.code !== undefined ? input.code.trim().toUpperCase() : existing.code;
      const name = input.name !== undefined ? input.name.trim() : existing.name;
      if (!code || code.length > 24 || !/^[A-Z0-9_-]+$/.test(code)) {
        throw new Error('Location code must be 1–24 alphanumeric characters (A–Z, 0–9, _, -).');
      }
      if (!name || name.length > 80) {
        throw new Error('Location name is required (up to 80 characters).');
      }

      const locationType = input.locationType ?? existing.locationType;
      if (!VALID_TYPES.has(locationType)) throw new Error('Invalid stock location type.');

      if (this.db.prepare('SELECT 1 FROM StockLocation WHERE shopId = ? AND code = ? AND id != ?').get(shopId, code, id)) {
        throw new Error(`Location code "${code}" already exists in this company.`);
      }
      if (this.db.prepare('SELECT 1 FROM StockLocation WHERE shopId = ? AND name = ? AND id != ?').get(shopId, name, id)) {
        throw new Error(`Location name "${name}" already exists in this company.`);
      }

      const allowSales = NON_SELLABLE_LOCATION_TYPES.has(locationType)
        ? false
        : (input.allowSales ?? existing.allowSales);
      const allowPurchaseReceipt = input.allowPurchaseReceipt ?? existing.allowPurchaseReceipt;
      const allowSalesReturn = input.allowSalesReturn ?? existing.allowSalesReturn;
      const allowStockAdjustment = input.allowStockAdjustment ?? existing.allowStockAdjustment;

      if (existing.isDefault && input.isDefault === false) {
        throw new Error('Set another active location in this branch as default instead of unchecking the current default.');
      }
      const isDefault = input.isDefault ?? existing.isDefault;
      if (isDefault && !existing.isActive) {
        throw new Error('Inactive locations cannot be set as default.');
      }
      if (isDefault && NON_SELLABLE_LOCATION_TYPES.has(locationType)) {
        throw new Error('Damaged or quarantine locations cannot be set as the default operational location.');
      }

      if (isDefault && !existing.isDefault) {
        this.db.prepare('UPDATE StockLocation SET isDefault = 0, updatedAt = ?, modifiedBy = ? WHERE branchId = ? AND isDefault = 1')
          .run(now, actorName, existing.branchId);
      }

      this.db.prepare(`
        UPDATE StockLocation
        SET code = ?, name = ?, locationType = ?,
            description = ?, address = ?, contactPerson = ?, contactNumber = ?,
            isDefault = ?, allowSales = ?, allowPurchaseReceipt = ?, allowSalesReturn = ?, allowStockAdjustment = ?,
            modifiedBy = ?, updatedAt = ?, version = version + 1
        WHERE shopId = ? AND id = ?
      `).run(
        code, name, locationType,
        input.description !== undefined ? (input.description?.trim() || null) : existing.description,
        input.address !== undefined ? (input.address?.trim() || null) : existing.address,
        input.contactPerson !== undefined ? (input.contactPerson?.trim() || null) : existing.contactPerson,
        input.contactNumber !== undefined ? (input.contactNumber?.trim() || null) : existing.contactNumber,
        isDefault ? 1 : 0,
        allowSales ? 1 : 0,
        allowPurchaseReceipt ? 1 : 0,
        allowSalesReturn ? 1 : 0,
        allowStockAdjustment ? 1 : 0,
        actorName, now, shopId, id,
      );

      this.audit(shopId, actorUserId, 'STOCK_LOCATION_UPDATED', id, { code, name, locationType, isDefault });
      return this.findById(shopId, id)!;
    })();
  }

  public setDefault(shopId: string, actorUserId: string | null, actorName: string, id: string): StockLocation {
    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const existing = this.findById(shopId, id);
      if (!existing) throw new Error('Stock location was not found.');
      if (!existing.isActive) throw new Error('Activate this location before setting it as default.');
      if (NON_SELLABLE_LOCATION_TYPES.has(existing.locationType)) {
        throw new Error('Damaged or quarantine locations cannot be set as the default operational location.');
      }
      this.db.prepare('UPDATE StockLocation SET isDefault = 0, updatedAt = ?, modifiedBy = ? WHERE branchId = ? AND isDefault = 1')
        .run(now, actorName, existing.branchId);
      this.db.prepare('UPDATE StockLocation SET isDefault = 1, updatedAt = ?, modifiedBy = ?, version = version + 1 WHERE shopId = ? AND id = ?')
        .run(now, actorName, shopId, id);
      this.audit(shopId, actorUserId, 'STOCK_LOCATION_SET_DEFAULT', id, { branchId: existing.branchId, code: existing.code });
      return this.findById(shopId, id)!;
    })();
  }

  public setActiveStatus(shopId: string, actorUserId: string | null, actorName: string, id: string, isActive: boolean): StockLocation {
    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const existing = this.findById(shopId, id);
      if (!existing) throw new Error('Stock location was not found.');
      if (existing.isActive === isActive) return existing;

      if (isActive) {
        const branch = this.db.prepare('SELECT isActive FROM Branch WHERE shopId = ? AND id = ?')
          .get(shopId, existing.branchId) as { isActive: number } | undefined;
        if (!branch?.isActive) throw new Error('Activate the owning branch before activating this stock location.');
      } else {
        if (existing.isDefault) {
          throw new Error('Default stock location cannot be deactivated. Assign another default location first.');
        }
        const hasStock = this.db.prepare(`
          SELECT 1 FROM InventoryTransaction
          WHERE shopId = ? AND stockLocationId = ?
          GROUP BY productId
          HAVING ABS(SUM(quantity)) > 0.000001
          LIMIT 1
        `).get(shopId, id);
        if (hasStock) {
          throw new Error('A stock location with non-zero inventory cannot be deactivated.');
        }
        const hasDrafts =
          this.db.prepare("SELECT 1 FROM PurchaseInvoice WHERE shopId = ? AND stockLocationId = ? AND status = 'DRAFT' LIMIT 1").get(shopId, id) ||
          this.db.prepare("SELECT 1 FROM SalesOrder WHERE shopId = ? AND stockLocationId = ? AND status IN ('DRAFT', 'CONFIRMED') LIMIT 1").get(shopId, id) ||
          this.db.prepare("SELECT 1 FROM SalesInvoice WHERE shopId = ? AND stockLocationId = ? AND status IN ('DRAFT', 'HELD') LIMIT 1").get(shopId, id) ||
          this.db.prepare("SELECT 1 FROM SalesReturn WHERE shopId = ? AND stockLocationId = ? AND status = 'DRAFT' LIMIT 1").get(shopId, id);
        if (hasDrafts) {
          throw new Error('Resolve or cancel active drafts/confirmed orders for this location before deactivating it.');
        }
      }

      this.db.prepare('UPDATE StockLocation SET isActive = ?, modifiedBy = ?, updatedAt = ?, version = version + 1 WHERE shopId = ? AND id = ?')
        .run(isActive ? 1 : 0, actorName, now, shopId, id);
      this.audit(shopId, actorUserId, isActive ? 'STOCK_LOCATION_ACTIVATED' : 'STOCK_LOCATION_DEACTIVATED', id, { code: existing.code });
      return this.findById(shopId, id)!;
    })();
  }

  private audit(shopId: string, actorUserId: string | null, action: string, entityId: string, details: Record<string, unknown>) {
    if (!actorUserId) return;
    this.db.prepare(`
      INSERT INTO DmsSecurityEvent (shopId, actorUserId, action, entity, details, occurredAt)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(shopId, actorUserId, action, entityId, JSON.stringify(details), new Date().toISOString());
  }
}

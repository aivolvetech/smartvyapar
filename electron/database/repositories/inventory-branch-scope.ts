import { getDatabaseConnection } from '../database-connection';
import { BranchRepository } from './branch.repository';
import { NON_SELLABLE_LOCATION_TYPES, type StockLocationType } from '../../../shared/models/branch';

/** Backend-only scope: never construct from a renderer-supplied branch or location identifier. */
export interface InventoryBranchScope {
  readonly branchIds: readonly string[];
  readonly writeBranchId: string | null;
  readonly locationIds?: readonly string[];
  readonly writeLocationId?: string | null;
}

export type LocationCapability =
  | 'allowSales'
  | 'allowPurchaseReceipt'
  | 'allowSalesReturn'
  | 'allowStockAdjustment';

export function legacyInventoryBranchId(shopId: string): string {
  const db = getDatabaseConnection();
  const find = () => db.prepare(`SELECT b.id FROM Shop s JOIN Branch b
    ON b.id = s.legacyBranchId AND b.shopId = s.id WHERE s.id = ?`).get(shopId) as { id: string } | undefined;
  if (!find()) new BranchRepository().ensureMainBranchForShop(shopId);
  const branch = find();
  if (!branch) throw new Error('Historical inventory branch is unavailable.');
  return branch.id;
}

export function inventoryReadBranchIds(shopId: string, scope?: InventoryBranchScope): readonly string[] {
  const ids = scope ? [...new Set(scope.branchIds)] : [legacyInventoryBranchId(shopId)];
  if (!ids.length) throw new Error('No authorized inventory branch.');
  const row = getDatabaseConnection().prepare(`SELECT COUNT(*) AS count FROM Branch
    WHERE shopId = ? AND id IN (SELECT value FROM json_each(?))`)
    .get(shopId, JSON.stringify(ids)) as { count: number };
  if (row.count !== ids.length) throw new Error('Inventory branch does not belong to this company.');
  return ids;
}

export function inventoryWriteBranchId(shopId: string, scope?: InventoryBranchScope): string {
  const ids = inventoryReadBranchIds(shopId, scope);
  const id = scope ? scope.writeBranchId : ids[0];
  if (!id || ids.length !== 1 || ids[0] !== id) throw new Error('Select an individual branch before posting stock.');
  if (!getDatabaseConnection().prepare('SELECT 1 FROM Branch WHERE id = ? AND shopId = ? AND isActive = 1').get(id, shopId)) {
    throw new Error('Selected inventory branch is inactive or unavailable.');
  }
  return id;
}

export function defaultBranchLocationId(shopId: string, branchId: string): string {
  const db = getDatabaseConnection();
  const row = db.prepare(`
    SELECT id FROM StockLocation
    WHERE shopId = ? AND branchId = ? AND isActive = 1
    ORDER BY isDefault DESC, createdAt ASC, id ASC
    LIMIT 1
  `).get(shopId, branchId) as { id: string } | undefined;
  if (row) return row.id;
  const historical = db.prepare('SELECT historicalLocationId FROM Branch WHERE id = ? AND shopId = ?')
    .get(branchId, shopId) as { historicalLocationId: string | null } | undefined;
  if (historical?.historicalLocationId) return historical.historicalLocationId;
  throw new Error('No active stock location is available for this branch.');
}

export function inventoryReadLocationIds(shopId: string, scope?: InventoryBranchScope): readonly string[] {
  const branchIds = inventoryReadBranchIds(shopId, scope);
  const db = getDatabaseConnection();
  if (scope?.writeLocationId) {
    const row = db.prepare(`
      SELECT 1 FROM StockLocation
      WHERE shopId = ? AND branchId IN (SELECT value FROM json_each(?)) AND id = ?
    `).get(shopId, JSON.stringify(branchIds), scope.writeLocationId);
    if (!row) throw new Error('Selected stock location does not belong to the authorized branch.');
    return [scope.writeLocationId];
  }
  if (scope?.locationIds && scope.locationIds.length > 0) {
    const ids = [...new Set(scope.locationIds)];
    const row = db.prepare(`
      SELECT COUNT(*) AS count FROM StockLocation
      WHERE shopId = ? AND branchId IN (SELECT value FROM json_each(?))
        AND id IN (SELECT value FROM json_each(?))
    `).get(shopId, JSON.stringify(branchIds), JSON.stringify(ids)) as { count: number };
    if (row.count !== ids.length) {
      throw new Error('Selected stock location does not belong to the authorized branch.');
    }
    return ids;
  }
  if (scope?.locationIds && scope.locationIds.length === 0) {
    throw new Error('No authorized stock location.');
  }
  const rows = db.prepare(`
    SELECT id FROM StockLocation
    WHERE shopId = ? AND branchId IN (SELECT value FROM json_each(?))
  `).all(shopId, JSON.stringify(branchIds)) as { id: string }[];
  if (!rows.length) {
    return branchIds.map((bId) => defaultBranchLocationId(shopId, bId));
  }
  return rows.map((r) => r.id);
}

export function inventoryWriteLocationId(
  shopId: string,
  scope?: InventoryBranchScope,
  requiredCapability?: LocationCapability,
  overrideLocationId?: string | null,
): string {
  const branchId = inventoryWriteBranchId(shopId, scope);
  const db = getDatabaseConnection();
  let candidateId = overrideLocationId?.trim() || scope?.writeLocationId || null;

  if (!candidateId) {
    if (scope?.locationIds && scope.locationIds.length > 1) {
      throw new Error('Select an individual stock location before posting stock.');
    }
    if (scope?.locationIds && scope.locationIds.length === 1) {
      candidateId = scope.locationIds[0];
    } else if (!scope?.locationIds) {
      candidateId = defaultBranchLocationId(shopId, branchId);
    } else {
      throw new Error('Select an individual stock location before posting stock.');
    }
  }

  if (scope?.locationIds && !scope.locationIds.includes(candidateId)) {
    throw new Error('Selected stock location is not authorized for your account.');
  }

  const row = db.prepare(`
    SELECT id, branchId, locationType, isActive,
           allowSales, allowPurchaseReceipt, allowSalesReturn, allowStockAdjustment
    FROM StockLocation
    WHERE id = ? AND shopId = ?
  `).get(candidateId, shopId) as {
    id: string;
    branchId: string;
    locationType: StockLocationType;
    isActive: number;
    allowSales: number;
    allowPurchaseReceipt: number;
    allowSalesReturn: number;
    allowStockAdjustment: number;
  } | undefined;

  if (!row || row.branchId !== branchId) {
    throw new Error('Stock location does not belong to the active branch.');
  }
  if (!row.isActive) {
    throw new Error('Selected stock location is inactive.');
  }
  if (requiredCapability === 'allowSales') {
    if (NON_SELLABLE_LOCATION_TYPES.has(row.locationType) || !row.allowSales) {
      throw new Error('Selected stock location cannot be used for sales or POS fulfillment.');
    }
  } else if (requiredCapability === 'allowPurchaseReceipt' && !row.allowPurchaseReceipt) {
    throw new Error('Selected stock location does not allow purchase receipts.');
  } else if (requiredCapability === 'allowSalesReturn' && !row.allowSalesReturn) {
    throw new Error('Selected stock location does not allow sales returns.');
  } else if (requiredCapability === 'allowStockAdjustment' && !row.allowStockAdjustment) {
    throw new Error('Selected stock location does not allow stock adjustments.');
  }

  return row.id;
}

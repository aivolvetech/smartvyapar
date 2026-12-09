import { getDatabaseConnection } from '../database-connection';
import { BranchRepository } from './branch.repository';

/** Backend-only scope: never construct from a renderer-supplied branch identifier. */
export interface InventoryBranchScope {
  readonly branchIds: readonly string[];
  readonly writeBranchId: string | null;
}

export function legacyInventoryBranchId(shopId: string): string {
  const db = getDatabaseConnection();
  const find = () => db.prepare(`SELECT b.id FROM Shop s JOIN Branch b
    ON b.id = s.legacyBranchId AND b.shopId = s.id WHERE s.id = ?`).get(shopId) as { id: string } | undefined;
  // Legacy internal operations may run immediately after company creation.
  // Never use the mutable default branch for existing stock.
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

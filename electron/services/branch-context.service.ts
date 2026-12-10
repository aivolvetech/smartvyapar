import { getDatabaseConnection } from '../database/database-connection';
import type { BranchContextState } from '../../shared/models/branch';
import { BranchRepository } from '../database/repositories/branch.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { getDmsSession } from './dms-session.service';
import type { InventoryBranchScope } from '../database/repositories/inventory-branch-scope';

export const ALL_BRANCHES_ID = 'ALL';

// Per-renderer active branch selection; never trusted without backend validation.
const selectedBranchBySender = new Map<number, string>();

export class BranchContextService {
  private readonly shops = new ShopRepository();
  private readonly branches = new BranchRepository();

  public clear(senderId: number): void {
    selectedBranchBySender.delete(senderId);
  }

  public authorizedBranchIds(senderId: number): string[] | null {
    const user = getDmsSession(senderId).user;
    if (user?.role === 'ADMIN') return null;
    if (!user) return [];
    const db = getDatabaseConnection();
    const ids = db.prepare(`SELECT a.branchId FROM DmsUserBranch a
      JOIN Branch b ON b.id = a.branchId AND b.isActive = 1
      WHERE a.userId = ? AND b.shopId = (SELECT id FROM Shop LIMIT 1) ORDER BY a.branchId`)
      .all(user.userId) as { branchId: string }[];
    return ids.map(row => row.branchId);
  }

  public getContext(senderId: number): BranchContextState | null {
    const shop = this.shops.getShop();
    if (!shop) return null;

    const defaultBranch = this.branches.ensureMainBranchForShop(shop.id);
    const allowed = this.authorizedBranchIds(senderId);
    const allBranches = this.branches.listByShop(shop.id, { status: 'ACTIVE' })
      .filter(branch => allowed === null || allowed.includes(branch.id));
    const session = getDmsSession(senderId);
    const canSelectAllBranches = !session.enabled || session.user?.role === 'ADMIN';

    const preference = session.user && getDatabaseConnection().prepare(
      'SELECT defaultBranchId FROM DmsUser WHERE userId = ?',
    ).get(session.user.userId) as { defaultBranchId: string | null } | undefined;
    const requestedId = selectedBranchBySender.get(senderId) ?? preference?.defaultBranchId;
    if (requestedId === ALL_BRANCHES_ID && canSelectAllBranches) {
      return {
        shopId: shop.id,
        companyName: shop.name,
        activeBranchId: ALL_BRANCHES_ID,
        isAllBranches: true,
        activeBranch: null,
        operationalBranchId: null,
        branches: allBranches,
        locations: this.listLocations(senderId, shop.id),
        canSelectAllBranches,
        supportsLegacyOperations: false,
      };
    }

    let activeBranch = requestedId ? allBranches.find((b) => b.id === requestedId && b.isActive) ?? null : null;
    if (!activeBranch) {
      activeBranch = allBranches.find(branch => branch.id === defaultBranch.id) ?? allBranches[0];
      if (!activeBranch) return null;
    }
    selectedBranchBySender.set(senderId, activeBranch.id);

    return {
      shopId: shop.id,
      companyName: shop.name,
      activeBranchId: activeBranch.id,
      isAllBranches: false,
      activeBranch,
      operationalBranchId: activeBranch.id,
      branches: allBranches,
      locations: this.listLocations(senderId, shop.id, activeBranch.id),
      canSelectAllBranches,
      supportsLegacyOperations: this.supportsLegacyOperations(senderId),
    };
  }

  public listLocations(senderId: number, shopId: string, branchId?: string) {
    const allowed = this.authorizedBranchIds(senderId);
    if (branchId && allowed !== null && !allowed.includes(branchId)) throw new Error('This branch is not assigned to your account.');
    const user = getDmsSession(senderId).user;
    const assigned = user?.assignedStockLocationsOnly ? new Set((getDatabaseConnection().prepare(
      'SELECT locationId FROM DmsUserStockLocation WHERE userId = ?',
    ).all(user.userId) as { locationId: string }[]).map(row => row.locationId)) : null;
    return this.branches.listLocationsByBranch(shopId, branchId).filter(location =>
      (allowed === null || allowed.includes(location.branchId)) &&
      (assigned === null || (location.isActive && assigned.has(location.id))));
  }

  public selectBranch(senderId: number, branchId: string): BranchContextState {
    const user = getDmsSession(senderId).user;
    if (!user || user.mustChangePassword) throw new Error('Sign in to this company to continue.');
    const shop = this.shops.getShop();
    if (!shop) {
      throw new Error('Set up the company profile before selecting a branch.');
    }

    const defaultBranch = this.branches.ensureMainBranchForShop(shop.id);
    if (typeof branchId !== 'string' || !branchId.trim()) {
      throw new Error('Select a valid branch.');
    }

    const canSelectAllBranches = user.role === 'ADMIN';

    if (branchId === ALL_BRANCHES_ID) {
      if (!canSelectAllBranches) {
        throw new Error('Only administrators can switch to All Branches context.');
      }
      selectedBranchBySender.set(senderId, ALL_BRANCHES_ID);
      return this.getContext(senderId)!;
    }

    const branch = this.branches.findById(shop.id, branchId.trim());
    if (!branch || branch.shopId !== shop.id) {
      throw new Error('Selected branch does not belong to the active company.');
    }
    const authorized = this.authorizedBranchIds(senderId);
    if (authorized !== null && !authorized.includes(branch.id)) throw new Error('This branch is not assigned to your account.');
    if (!branch.isActive) {
      throw new Error('Inactive branches cannot be selected.');
    }

    selectedBranchBySender.set(senderId, branch.id || defaultBranch.id);
    return this.getContext(senderId)!;
  }

  /** Resolve from the authenticated renderer session, not request payloads. */
  public requireInventoryScope(senderId: number, write = false): InventoryBranchScope {
    const user = getDmsSession(senderId).user;
    if (!user || user.mustChangePassword) throw new Error('Sign in to this company to continue.');
    const shop = this.shops.getShop();
    if (!shop) throw new Error('Company profile is required.');
    const selected = selectedBranchBySender.get(senderId);
    const authorized = this.authorizedBranchIds(senderId);
    // An invalidated explicit selection must not silently route a write to another branch.
    if (selected && selected !== ALL_BRANCHES_ID) {
      const branch = this.branches.findById(shop.id, selected);
      if (!branch?.isActive || (authorized !== null && !authorized.includes(selected))) {
        throw new Error('Selected branch is no longer authorized. Select an available branch.');
      }
    }
    if (selected === ALL_BRANCHES_ID && user.role !== 'ADMIN') throw new Error('Consolidated access is not authorized.');
    const context = this.getContext(senderId);
    if (!context) throw new Error('No active branch is assigned to your account.');
    if (context.isAllBranches) {
      if (write || user.role !== 'ADMIN') throw new Error('Select an individual branch before posting stock.');
      // Include inactive historical branches in company totals rather than dropping their stock.
      const branchIds = this.branches.listByShop(shop.id).map(branch => branch.id);
      if (!branchIds.length) throw new Error('No inventory branches are available.');
      return { branchIds, writeBranchId: null };
    }
    if (!context.activeBranch?.isActive || !context.operationalBranchId) throw new Error('Select an active branch.');
    return { branchIds: [context.operationalBranchId], writeBranchId: context.operationalBranchId };
  }

  public supportsLegacyOperations(senderId: number): boolean {
    const branch = getDatabaseConnection().prepare(`
      SELECT s.legacyBranchId, b.id AS defaultBranchId
      FROM Shop s LEFT JOIN Branch b ON b.shopId = s.id AND b.isDefault = 1 AND b.isActive = 1
      LIMIT 1
    `).get() as { legacyBranchId: string | null; defaultBranchId: string | null } | undefined;
    if (!branch) return false;
    if (!branch.legacyBranchId) {
      const shop = this.shops.getShop();
      if (!shop) return false;
      this.branches.ensureMainBranchForShop(shop.id);
      const pinned = getDatabaseConnection().prepare('SELECT legacyBranchId FROM Shop WHERE id = ?').get(shop.id) as { legacyBranchId: string | null } | undefined;
      return !!pinned?.legacyBranchId && this.supportsLegacyOperations(senderId);
    }
    const activeLegacy = getDatabaseConnection().prepare(`SELECT 1 FROM Branch b JOIN Shop s ON s.id = b.shopId
      AND s.legacyBranchId = b.id WHERE b.id = ? AND b.isActive = 1`).get(branch.legacyBranchId);
    if (!activeLegacy) return false;
    const allowed = this.authorizedBranchIds(senderId);
    if (allowed !== null && !allowed.includes(branch.legacyBranchId)) return false;
    const user = getDmsSession(senderId).user;
    const preferred = user && getDatabaseConnection().prepare(
      'SELECT defaultBranchId FROM DmsUser WHERE userId = ?',
    ).get(user.userId) as { defaultBranchId: string | null } | undefined;
    return (selectedBranchBySender.get(senderId) ?? preferred?.defaultBranchId ??
      (allowed === null ? branch.defaultBranchId : allowed[0])) === branch.legacyBranchId;
  }

  public assertLegacyOperations(senderId: number): void {
    if (!this.supportsLegacyOperations(senderId)) {
      throw new Error('This operation is only available in the Main Branch context.');
    }
  }
}

export const branchContextService = new BranchContextService();

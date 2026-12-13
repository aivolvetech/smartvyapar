import { getDatabaseConnection } from '../database/database-connection';
import type { BranchContextState, StockLocation } from '../../shared/models/branch';
import { BranchRepository } from '../database/repositories/branch.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import type { InventoryBranchScope } from '../database/repositories/inventory-branch-scope';
import { getDmsSession } from './dms-session.service';

export const ALL_BRANCHES_ID = 'ALL';
export const ALL_LOCATIONS_ID = 'ALL_LOCATIONS';

// Per-renderer active branch and location selection; never trusted without backend validation.
const selectedBranchBySender = new Map<number, string>();
const selectedLocationBySender = new Map<number, string>();

export class BranchContextService {
  private readonly shops = new ShopRepository();
  private readonly branches = new BranchRepository();

  public clear(senderId: number): void {
    selectedBranchBySender.delete(senderId);
    selectedLocationBySender.delete(senderId);
  }

  public authorizedBranchIds(senderId: number): string[] | null {
    const user = getDmsSession(senderId).user;
    if (user?.standardRole ? isManagement(user.standardRole) : user?.role === 'ADMIN') return null;
    if (!user) return [];
    const db = getDatabaseConnection();
    const ids = db.prepare('SELECT branchId FROM DmsUserBranch WHERE userId = ?').all(user.userId) as { branchId: string }[];
    return ids.map((row) => row.branchId);
  }

  public authorizedLocationIds(senderId: number): string[] | null {
    const user = getDmsSession(senderId).user;
    if (!user) return [];
    if (!user.standardRole && user.role === 'ADMIN') return null;
    if (!user.assignedStockLocationsOnly) return null;
    const rows = getDatabaseConnection()
      .prepare('SELECT locationId FROM DmsUserStockLocation WHERE userId = ?')
      .all(user.userId) as { locationId: string }[];
    return rows.map((row) => row.locationId);
  }

  public getContext(senderId: number): BranchContextState | null {
    const shop = this.shops.getShop();
    if (!shop) return null;

    const defaultBranch = this.branches.ensureMainBranchForShop(shop.id);
    const allowedBranches = this.authorizedBranchIds(senderId);
    const allBranches = this.branches
      .listByShop(shop.id, { status: 'ACTIVE' })
      .filter((branch) => allowedBranches === null || allowedBranches.includes(branch.id));
    const session = getDmsSession(senderId);
    const canSelectAllBranches = !session.enabled || (session.user?.standardRole ? isManagement(session.user.standardRole) : session.user?.role === 'ADMIN');
    const canSelectAllLocations = !session.enabled || !session.user?.assignedStockLocationsOnly;

    const preference =
      session.user &&
      (getDatabaseConnection()
        .prepare('SELECT defaultBranchId FROM DmsUser WHERE userId = ?')
        .get(session.user.userId) as { defaultBranchId: string | null } | undefined);
    const requestedId = selectedBranchBySender.get(senderId) ?? preference?.defaultBranchId;

    if (requestedId === ALL_BRANCHES_ID && canSelectAllBranches) {
      const locations = this.listLocations(senderId, shop.id);
      selectedLocationBySender.set(senderId, ALL_LOCATIONS_ID);
      return {
        shopId: shop.id,
        companyName: shop.name,
        activeBranchId: ALL_BRANCHES_ID,
        isAllBranches: true,
        activeBranch: null,
        operationalBranchId: defaultBranch.id,
        activeLocationId: ALL_LOCATIONS_ID,
        isAllLocations: true,
        activeLocation: null,
        canSelectAllLocations: true,
        branches: allBranches,
        locations,
        canSelectAllBranches,
        supportsLegacyOperations: false,
      };
    }

    let activeBranch = requestedId ? allBranches.find((b) => b.id === requestedId && b.isActive) ?? null : null;
    if (!activeBranch) {
      activeBranch = allBranches.find((branch) => branch.id === defaultBranch.id) ?? allBranches[0];
      if (!activeBranch) return null;
      selectedBranchBySender.set(senderId, activeBranch.id);
    }

    const branchLocations = this.listLocations(senderId, shop.id, activeBranch.id).filter((l) => l.isActive);
    const requestedLocId = selectedLocationBySender.get(senderId);
    let isAllLocations = false;
    let activeLocation: StockLocation | null = null;

    if (requestedLocId === ALL_LOCATIONS_ID && canSelectAllLocations && branchLocations.length > 0) {
      isAllLocations = true;
    } else if (requestedLocId) {
      activeLocation = branchLocations.find((l) => l.id === requestedLocId) ?? null;
    }

    if (!isAllLocations && !activeLocation && branchLocations.length > 0) {
      activeLocation = branchLocations.find((l) => l.isDefault) ?? branchLocations[0];
      selectedLocationBySender.set(senderId, activeLocation.id);
    }

    return {
      shopId: shop.id,
      companyName: shop.name,
      activeBranchId: activeBranch.id,
      isAllBranches: false,
      activeBranch,
      operationalBranchId: activeBranch.id,
      activeLocationId: isAllLocations ? ALL_LOCATIONS_ID : activeLocation?.id ?? '',
      isAllLocations,
      activeLocation,
      canSelectAllLocations,
      branches: allBranches,
      locations: branchLocations,
      canSelectAllBranches,
      supportsLegacyOperations: this.supportsLegacyOperations(senderId),
    };
  }

  public listLocations(senderId: number, shopId: string, branchId?: string): StockLocation[] {
    const allowedBranches = this.authorizedBranchIds(senderId);
    if (branchId && allowedBranches !== null && !allowedBranches.includes(branchId)) {
      throw new Error('This branch is not assigned to your account.');
    }
    const allowedLocations = this.authorizedLocationIds(senderId);
    const assignedSet = allowedLocations ? new Set(allowedLocations) : null;
    return this.branches
      .listLocationsByBranch(shopId, branchId)
      .filter(
        (location) =>
          (allowedBranches === null || allowedBranches.includes(location.branchId)) &&
          (assignedSet === null || (location.isActive && assignedSet.has(location.id))),
      );
  }

  public selectBranch(senderId: number, branchId: string): BranchContextState {
    const shop = this.shops.getShop();
    if (!shop) {
      throw new Error('Set up the company profile before selecting a branch.');
    }

    const defaultBranch = this.branches.ensureMainBranchForShop(shop.id);
    if (typeof branchId !== 'string' || !branchId.trim()) {
      throw new Error('Select a valid branch.');
    }

    const session = getDmsSession(senderId);
    const canSelectAllBranches = !session.enabled || (session.user?.standardRole ? isManagement(session.user.standardRole) : session.user?.role === 'ADMIN');

    if (branchId === ALL_BRANCHES_ID) {
      if (!canSelectAllBranches) {
        throw new Error('Only administrators can switch to All Branches context.');
      }
      selectedBranchBySender.set(senderId, ALL_BRANCHES_ID);
      selectedLocationBySender.set(senderId, ALL_LOCATIONS_ID);
      return this.getContext(senderId)!;
    }

    const branch = this.branches.findById(shop.id, branchId.trim());
    if (!branch || branch.shopId !== shop.id) {
      throw new Error('Selected branch does not belong to the active company.');
    }
    const authorized = this.authorizedBranchIds(senderId);
    if (authorized !== null && !authorized.includes(branch.id)) {
      throw new Error('This branch is not assigned to your account.');
    }
    if (!branch.isActive) {
      throw new Error('Inactive branches cannot be selected.');
    }

    selectedBranchBySender.set(senderId, branch.id || defaultBranch.id);
    selectedLocationBySender.delete(senderId);
    return this.getContext(senderId)!;
  }

  public selectLocation(senderId: number, locationId: string): BranchContextState {
    const shop = this.shops.getShop();
    if (!shop) {
      throw new Error('Set up the company profile before selecting a stock location.');
    }
    if (typeof locationId !== 'string' || !locationId.trim()) {
      throw new Error('Select a valid stock location.');
    }

    const current = this.getContext(senderId);
    if (!current) {
      throw new Error('No active branch is assigned to your account.');
    }
    const session = getDmsSession(senderId);
    const canSelectAllLocations = !session.enabled || !session.user?.assignedStockLocationsOnly;

    if (locationId === ALL_LOCATIONS_ID) {
      if (!canSelectAllLocations) {
        throw new Error('Your account is restricted to assigned stock locations.');
      }
      selectedLocationBySender.set(senderId, ALL_LOCATIONS_ID);
      return this.getContext(senderId)!;
    }

    if (current.isAllBranches) {
      throw new Error('Select an individual branch before selecting a stock location.');
    }

    const allowedBranches = this.authorizedBranchIds(senderId);
    const allowedLocations = this.authorizedLocationIds(senderId);
    const location = this.branches.listLocationsByBranch(shop.id, current.activeBranchId).find((l) => l.id === locationId.trim());
    if (!location || location.branchId !== current.activeBranchId) {
      throw new Error('Selected stock location does not belong to the active branch.');
    }
    if (allowedBranches !== null && !allowedBranches.includes(location.branchId)) {
      throw new Error('This branch is not assigned to your account.');
    }
    if (allowedLocations !== null && !allowedLocations.includes(location.id)) {
      throw new Error('This stock location is not assigned to your account.');
    }
    if (!location.isActive) {
      throw new Error('Inactive stock locations cannot be selected.');
    }

    selectedLocationBySender.set(senderId, location.id);
    return this.getContext(senderId)!;
  }

  public requireInventoryScope(senderId: number, write = false): InventoryBranchScope {
    const session = getDmsSession(senderId);
    const user = session.user;
    if (session.enabled && !user) throw new Error('Sign in to continue.');
    const shop = this.shops.getShop();
    if (!shop) throw new Error('Set up the company profile before accessing inventory.');
    const context = this.getContext(senderId);
    if (!context) throw new Error('No active branch is assigned to your account.');
    const allowedLocations = this.authorizedLocationIds(senderId);

    if (context.isAllBranches) {
      if (write || (user && (user.standardRole ? !isManagement(user.standardRole) : user.role !== 'ADMIN'))) throw new Error('Select an individual branch before posting stock.');
      const branchIds = this.branches.listByShop(shop.id).map((branch) => branch.id);
      if (!branchIds.length) throw new Error('No inventory branches are available.');
      const allLocs = this.branches
        .listLocationsByBranch(shop.id)
        .filter((l) => allowedLocations === null || allowedLocations.includes(l.id))
        .map((l) => l.id);
      return {
        branchIds,
        writeBranchId: null,
        locationIds: allLocs,
        writeLocationId: null,
      };
    }

    if (!context.activeBranch?.isActive || !context.operationalBranchId) {
      throw new Error('Select an active branch.');
    }

    if (context.isAllLocations) {
      if (write) {
        throw new Error('Select an individual stock location before posting stock.');
      }
      const branchLocIds = this.branches
        .listLocationsByBranch(shop.id, context.operationalBranchId)
        .filter((l) => allowedLocations === null || allowedLocations.includes(l.id))
        .map((l) => l.id);
      return {
        branchIds: [context.operationalBranchId],
        writeBranchId: context.operationalBranchId,
        locationIds: branchLocIds,
        writeLocationId: null,
      };
    }

    if (!context.activeLocation?.isActive) {
      throw new Error('Select an active stock location.');
    }

    const authorizedBranchLocIds = this.branches
      .listLocationsByBranch(shop.id, context.operationalBranchId)
      .filter((l) => allowedLocations === null || allowedLocations.includes(l.id))
      .map((l) => l.id);

    return {
      branchIds: [context.operationalBranchId],
      writeBranchId: context.operationalBranchId,
      locationIds: authorizedBranchLocIds,
      writeLocationId: context.activeLocation.id,
    };
  }

  public supportsLegacyOperations(senderId: number): boolean {
    const branch = getDatabaseConnection()
      .prepare(
        `SELECT s.legacyBranchId, b.id AS defaultBranchId
         FROM Shop s LEFT JOIN Branch b ON b.shopId = s.id AND b.isDefault = 1 AND b.isActive = 1
         LIMIT 1`,
      )
      .get() as { legacyBranchId: string | null; defaultBranchId: string | null } | undefined;
    if (!branch) return false;
    if (!branch.legacyBranchId) {
      const shop = this.shops.getShop();
      if (!shop) return false;
      this.branches.ensureMainBranchForShop(shop.id);
      const pinned = getDatabaseConnection()
        .prepare('SELECT legacyBranchId FROM Shop WHERE id = ?')
        .get(shop.id) as { legacyBranchId: string | null } | undefined;
      return !!pinned?.legacyBranchId && this.supportsLegacyOperations(senderId);
    }
    const activeLegacy = getDatabaseConnection()
      .prepare(
        `SELECT 1 FROM Branch b JOIN Shop s ON s.id = b.shopId
         AND s.legacyBranchId = b.id WHERE b.id = ? AND b.isActive = 1`,
      )
      .get(branch.legacyBranchId);
    if (!activeLegacy) return false;
    const allowed = this.authorizedBranchIds(senderId);
    if (allowed !== null && !allowed.includes(branch.legacyBranchId)) return false;
    const user = getDmsSession(senderId).user;
    const preferred =
      user &&
      (getDatabaseConnection()
        .prepare('SELECT defaultBranchId FROM DmsUser WHERE userId = ?')
        .get(user.userId) as { defaultBranchId: string | null } | undefined);
    return (
      (selectedBranchBySender.get(senderId) ??
        preferred?.defaultBranchId ??
        (allowed === null ? branch.defaultBranchId : allowed[0])) === branch.legacyBranchId
    );
  }

  public assertLegacyOperations(senderId: number): void {
    if (!this.supportsLegacyOperations(senderId)) {
      throw new Error('This operation is only available in the Main Branch context.');
    }
  }
}

export const branchContextService = new BranchContextService();

import { isManagement } from '../../shared/models/live-access';

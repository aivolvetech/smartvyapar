import type { BranchContextState } from '../../shared/models/branch';
import { BranchRepository } from '../database/repositories/branch.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { getDmsSession } from './dms-session.service';

export const ALL_BRANCHES_ID = 'ALL';

// Per-renderer active branch selection; never trusted without backend validation.
const selectedBranchBySender = new Map<number, string>();

export class BranchContextService {
  private readonly shops = new ShopRepository();
  private readonly branches = new BranchRepository();

  public clear(senderId: number): void {
    selectedBranchBySender.delete(senderId);
  }

  public getContext(senderId: number): BranchContextState | null {
    const shop = this.shops.getShop();
    if (!shop) return null;

    const defaultBranch = this.branches.ensureMainBranchForShop(shop.id);
    const allBranches = this.branches.listByShop(shop.id, { status: 'ACTIVE' });
    const session = getDmsSession(senderId);
    const canSelectAllBranches = !session.enabled || session.user?.role === 'ADMIN';

    let requestedId = selectedBranchBySender.get(senderId);
    if (requestedId === ALL_BRANCHES_ID && canSelectAllBranches) {
      return {
        shopId: shop.id,
        companyName: shop.name,
        activeBranchId: ALL_BRANCHES_ID,
        isAllBranches: true,
        activeBranch: null,
        operationalBranchId: defaultBranch.id,
        branches: allBranches,
        locations: this.branches.listLocationsByBranch(shop.id),
        canSelectAllBranches,
      };
    }

    let activeBranch = requestedId ? allBranches.find((b) => b.id === requestedId && b.isActive) ?? null : null;
    if (!activeBranch) {
      activeBranch = defaultBranch;
      selectedBranchBySender.set(senderId, defaultBranch.id);
    }

    return {
      shopId: shop.id,
      companyName: shop.name,
      activeBranchId: activeBranch.id,
      isAllBranches: false,
      activeBranch,
      operationalBranchId: activeBranch.id,
      branches: allBranches,
      locations: this.branches.listLocationsByBranch(shop.id, activeBranch.id),
      canSelectAllBranches,
    };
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
    const canSelectAllBranches = !session.enabled || session.user?.role === 'ADMIN';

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
    if (!branch.isActive) {
      throw new Error('Inactive branches cannot be selected.');
    }

    selectedBranchBySender.set(senderId, branch.id || defaultBranch.id);
    return this.getContext(senderId)!;
  }

  /**
   * Returns the validated active branch ID for legacy operational workflows
   * (falling back to the migrated Main Branch when All Branches is selected).
   */
  public getOperationalBranchId(senderId: number): string {
    const ctx = this.getContext(senderId);
    if (!ctx) {
      throw new Error('Set up the company profile first.');
    }
    return ctx.operationalBranchId;
  }
}

export const branchContextService = new BranchContextService();

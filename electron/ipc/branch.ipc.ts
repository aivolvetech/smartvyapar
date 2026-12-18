import { liveRights } from '../services/live-access.service';
import type { StockLocation } from '../../shared/models/branch';
import { INDIAN_STATES } from '../../shared/models/indian-states';
import type { BranchProfile } from '../../shared/models/branch';
import type {
  BranchCreateInput,
  BranchFilter,
  BranchUpdateInput,
  StockLocationCreateInput,
  StockLocationFilter,
  StockLocationUpdateInput,
} from '../../shared/models/branch';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { BranchRepository } from '../database/repositories/branch.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { StockLocationService } from '../services/stock-location.service';
import { branchContextService } from '../services/branch-context.service';
import { getDmsSession } from '../services/dms-session.service';
import { logError } from '../utils/logger';
import { handleBusinessIpc } from './security';

const branchRepo = new BranchRepository();
const shopRepo = new ShopRepository();
const stockLocationService = new StockLocationService();

// Location master scope is independent of the active warehouse for transactions.
function masterLocationIds(sender:number) {
  if (getDmsSession(sender).user?.standardRole==='COMPANY_ADMIN') return null;
  return branchContextService.authorizedLocationIds(sender);
}

function checkLocationWrite(sender:number, target:{id:string}|{branchId:string}) {
  const allowed = branchContextService.authorizedBranchIds(sender);
  const branchId = 'id' in target ? stockLocationService.branchForWrite(
    masterLocationIds(sender),target.id) : target.branchId;
  if (!branchId || (allowed && !allowed.includes(branchId))) throw new Error('Location outside assigned branches.');
}

export function locationProjection(sender:number) {
  const user = getDmsSession(sender).user;
  const rights = user && liveRights(user);
  const stock = rights === undefined || (rights?.includes('stockLocations.viewStock') &&
    rights.includes('stockLocations.viewValuation') && rights.includes('inventory.viewValuation'));
  const staff = rights === undefined || rights?.includes('users.manageSettings');
  const project = (location:StockLocation) => {
    const projected = {...location};
    if (!stock) {
      delete projected.stockQuantity;
      delete projected.stockValue;
      delete projected.productCount;
    }
    if (!staff) delete projected.assignedUserCount;
    return projected;
  };
  return {stock,staff,project};
}

function validateBranchInput(input: BranchCreateInput | BranchUpdateInput, requireAll: boolean) {
  if (!input || typeof input !== 'object') {
    throw new Error('Enter valid branch details.');
  }
  if (requireAll || input.code !== undefined) {
    if (typeof input.code !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,19}$/i.test(input.code.trim())) {
      throw new Error('Branch code must be 2–20 letters, numbers, hyphens, or underscores.');
    }
  }
  if (requireAll || input.name !== undefined) {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 100) {
      throw new Error('Branch name is required and must be up to 100 characters.');
    }
  }
  const validTypes = ['MAIN', 'BRANCH', 'WAREHOUSE', 'DEPOT', 'RETAIL'];
  if (input.branchType !== undefined && !validTypes.includes(input.branchType)) {
    throw new Error('Choose a valid branch type.');
  }
  if (input.phone !== undefined && input.phone !== null && input.phone.trim().length > 40) {
    throw new Error('Phone must be up to 40 characters.');
  }
  if (input.email !== undefined && input.email !== null && input.email.trim()) {
    if (input.email.trim().length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
      throw new Error('Enter a valid email address.');
    }
  }
  if (input.billingAddress !== undefined && input.billingAddress !== null && input.billingAddress.trim().length > 1000) {
    throw new Error('Billing address must be up to 1000 characters.');
  }
  if (input.shippingAddress !== undefined && input.shippingAddress !== null && input.shippingAddress.trim().length > 1000) {
    throw new Error('Shipping address must be up to 1000 characters.');
  }
  if (input.profile !== undefined) {
    if (!input.profile || typeof input.profile !== 'object' || Array.isArray(input.profile)) throw new Error('Enter valid branch profile details.');
    const clean: BranchProfile = {};
    for (const key of ['manager', 'stateCode', 'pinCode', 'country', 'gstNumber'] as const) {
      const value = input.profile[key];
      if (value === undefined) continue;
      if (typeof value !== 'string' || value.trim().length > 120) throw new Error('Invalid branch profile field.');
      if (value.trim()) clean[key] = value.trim();
    }
    if (clean.stateCode && !INDIAN_STATES.some(state => state.code === clean.stateCode)) throw new Error('Choose a valid state.');
    if (clean.pinCode && (!clean.country || clean.country.toLowerCase() === 'india') && !/^\d{6}$/.test(clean.pinCode)) {
      throw new Error('Enter a six-digit PIN code.');
    }
    if (clean.gstNumber) {
      clean.gstNumber = clean.gstNumber.toUpperCase();
      if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(clean.gstNumber) ||
          (clean.stateCode && !clean.gstNumber.startsWith(clean.stateCode))) {
        throw new Error('Enter a valid GSTIN for the selected state.');
      }
    }
    input.profile = clean;
  }

}

export function registerBranchIpc() {
  handleBusinessIpc(IPC_CHANNELS.BRANCH_LIST, (event, filter?: BranchFilter) => {
    try {
      const shop = shopRepo.getShop();
      if (!shop) return { success: true, data: [] };
      branchRepo.ensureMainBranchForShop(shop.id);
      const allowed = branchContextService.authorizedBranchIds(event.sender.id);
      return { success: true, data: branchRepo.listByShop(shop.id, filter)
        .filter(branch => allowed === null || allowed.includes(branch.id)) };
    } catch (err) {
      logError('IPC branch:list failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not load branches.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.BRANCH_CREATE, (_event, input: BranchCreateInput) => {
    try {
      const shop = shopRepo.getShop();
      if (!shop) throw new Error('Set up the company profile before creating a branch.');
      validateBranchInput(input, true);
      branchRepo.ensureMainBranchForShop(shop.id);
      const created = branchRepo.create(shop.id, input);
      return { success: true, data: created };
    } catch (err) {
      logError('IPC branch:create failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not create branch.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.BRANCH_UPDATE, (_event, payload: { id: string; input: BranchUpdateInput }) => {
    try {
      const shop = shopRepo.getShop();
      if (!shop) throw new Error('Company profile was not found.');
      if (!payload?.id) throw new Error('Branch ID is required.');
      validateBranchInput(payload.input, false);
      const updated = branchRepo.update(shop.id, payload.id, payload.input);
      return { success: true, data: updated };
    } catch (err) {
      logError('IPC branch:update failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not update branch.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.BRANCH_TOGGLE_ACTIVE, (_event, payload: { id: string; isActive: boolean }) => {
    try {
      const shop = shopRepo.getShop();
      if (!shop) throw new Error('Company profile was not found.');
      if (!payload?.id || typeof payload.isActive !== 'boolean') {
        throw new Error('Branch ID and status are required.');
      }
      const updated = branchRepo.setActiveStatus(shop.id, payload.id, payload.isActive);
      return { success: true, data: updated };
    } catch (err) {
      logError('IPC branch:toggleActive failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not update branch status.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.BRANCH_CONTEXT_GET, (event) => {
    try {
      return { success: true, data: branchContextService.getContext(event.sender.id) };
    } catch (err) {
      logError('IPC branch:contextGet failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not load branch context.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.BRANCH_CONTEXT_SELECT, (event, branchId: string) => {
    try {
      return { success: true, data: branchContextService.selectBranch(event.sender.id, branchId) };
    } catch (err) {
      logError('IPC branch:contextSelect failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not switch branch.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.STOCK_LOCATION_LIST, (event, branchIdOrFilter?: string | StockLocationFilter) => {
    try {
      const shop = shopRepo.getShop();
      if (!shop) return { success: true, data: [] };
      branchRepo.ensureMainBranchForShop(shop.id);
      if (typeof branchIdOrFilter === 'string' || branchIdOrFilter === undefined) {
        return { success: true, data: branchContextService.listLocations(event.sender.id, shop.id, branchIdOrFilter).map(locationProjection(event.sender.id).project) };
      }
      const allowedLocations = masterLocationIds(event.sender.id);
      const allowedBranches = branchContextService.authorizedBranchIds(event.sender.id);
      let items = stockLocationService.list(allowedLocations, branchIdOrFilter);
      if (allowedBranches !== null) {
        items = items.filter((loc) => allowedBranches.includes(loc.branchId));
      }
      return { success: true, data: items.map(locationProjection(event.sender.id).project) };
    } catch (err) {
      logError('IPC stockLocation:list failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not load stock locations.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.STOCK_LOCATION_DETAIL, (event, id: string) => {
    try {
      const allowedLocations = masterLocationIds(event.sender.id);
      const detail = stockLocationService.getDetail(allowedLocations, String(id || ''));
      const allowedBranches = branchContextService.authorizedBranchIds(event.sender.id);
      if (allowedBranches !== null && !allowedBranches.includes(detail.location.branchId)) {
        throw new Error('This stock location belongs to an unassigned branch.');
      }
      const {stock,staff,project} = locationProjection(event.sender.id);
      return { success: true, data: {...detail,location:project(detail.location),
        inventorySummary:stock ? detail.inventorySummary : [], auditEvents:staff ? detail.auditEvents : [],
        assignedUsers:staff ? detail.assignedUsers : []} };
    } catch (err) {
      logError('IPC stockLocation:detail failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not load stock location details.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.STOCK_LOCATION_CREATE, (event, payload: StockLocationCreateInput) => {
    try {
      const user = getDmsSession(event.sender.id).user;
      checkLocationWrite(event.sender.id,{branchId:payload.branchId});
      const created = stockLocationService.create(user?.userId ?? null, user?.username ?? 'System', payload);
      return { success: true, data: locationProjection(event.sender.id).project(created) };
    } catch (err) {
      logError('IPC stockLocation:create failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not create stock location.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.STOCK_LOCATION_UPDATE, (event, payload: { id: string; input: StockLocationUpdateInput }) => {
    try {
      const user = getDmsSession(event.sender.id).user;
      if (!payload?.id || !payload?.input) throw new Error('Stock location ID and update fields are required.');
      checkLocationWrite(event.sender.id,{id:payload.id});
      const updated = stockLocationService.update(user?.userId ?? null, user?.username ?? 'System', payload.id, payload.input);
      return { success: true, data: locationProjection(event.sender.id).project(updated) };
    } catch (err) {
      logError('IPC stockLocation:update failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not update stock location.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.STOCK_LOCATION_TOGGLE_ACTIVE, (event, payload: { id: string; isActive: boolean }) => {
    try {
      const user = getDmsSession(event.sender.id).user;
      if (!payload?.id || typeof payload.isActive !== 'boolean') {
        throw new Error('Stock location ID and status are required.');
      }
      checkLocationWrite(event.sender.id,{id:payload.id});
      const updated = stockLocationService.setActiveStatus(user?.userId ?? null, user?.username ?? 'System', payload.id, payload.isActive);
      return { success: true, data: locationProjection(event.sender.id).project(updated) };
    } catch (err) {
      logError('IPC stockLocation:toggleActive failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not update stock location status.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.STOCK_LOCATION_SET_DEFAULT, (event, id: string) => {
    try {
      const user = getDmsSession(event.sender.id).user;
      checkLocationWrite(event.sender.id,{id});
      const updated = stockLocationService.setDefault(user?.userId ?? null, user?.username ?? 'System', String(id || ''));
      return { success: true, data: locationProjection(event.sender.id).project(updated) };
    } catch (err) {
      logError('IPC stockLocation:setDefault failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not set default stock location.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.STOCK_LOCATION_CONTEXT_SELECT, (event, locationId: string) => {
    try {
      return { success: true, data: branchContextService.selectLocation(event.sender.id, locationId) };
    } catch (err) {
      logError('IPC stockLocation:contextSelect failed', err);
      return { success: false, error: err instanceof Error ? err.message : 'Could not switch stock location.' };
    }
  });
}

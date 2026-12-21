import { getDatabaseConnection } from '../database-connection';
import { inventoryReadBranchIds, inventoryReadLocationIds, type InventoryBranchScope } from './inventory-branch-scope';
import type { MoqReport } from '../../../shared/models/moq-reorder';
import {readMoqReportForScope} from './moq-reorder.queries';

export function readMoqReport(shopId: string, scope: InventoryBranchScope): MoqReport {
  const db = getDatabaseConnection();
  const branches = inventoryReadBranchIds(shopId, scope);
  if (branches.length !== 1 || scope.writeBranchId !== branches[0]) throw Error('Select one branch for Smart Reorder.');
  const branchId = branches[0];
  const locations = inventoryReadLocationIds(shopId, {...scope, writeLocationId:null});
  return readMoqReportForScope(db,shopId,branchId,locations);
}

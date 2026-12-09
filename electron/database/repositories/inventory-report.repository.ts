import { InventoryDashboardSummary, InventorySummaryFilter, InventorySummaryResult } from '../../../shared/models/inventory';
import { InventoryTransactionRepository } from './inventory-transaction.repository';
import type { InventoryBranchScope } from './inventory-branch-scope';

export class InventoryReportRepository {
  private readonly transactions: InventoryTransactionRepository;
  constructor(scope?: InventoryBranchScope) {
    this.transactions = new InventoryTransactionRepository(scope);
  }

  public listStock(shopId: string, filter: InventorySummaryFilter): InventorySummaryResult {
    return this.transactions.listStock(shopId, filter);
  }

  public dashboardSummary(shopId: string): InventoryDashboardSummary {
    return this.transactions.dashboardSummary(shopId);
  }
}


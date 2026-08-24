export interface InventoryOpeningBalance {
  id: string;
  productId: string;
  shopId: string;
  quantity: number;
  unitCost: number;
  recordedAt: string;
  reference: string | null;
  createdAt: string;
  transactionQuantity: number | null;
  transactionUomId: string | null;
  conversionFactor: number | null;
  baseQuantity: number | null;
}

export interface CreateInventoryOpeningBalanceInput {
  productId: string;
  shopId: string;
  quantity: number;
  unitCost?: number;
  recordedAt?: string;
  reference?: string;
  transactionQuantity?: number;
  transactionUomId?: string | null;
  conversionFactor?: number;
  baseQuantity?: number;
}

import type { WeightUnit } from './weight';

export type ProductType = 'GOODS' | 'SERVICE';

export interface Product {
  id: string;
  productCode: string;
  normalizedProductCode: string;
  name: string;
  normalizedName: string;
  printName: string | null;
  description: string | null;
  categoryId: string | null;
  brandId: string | null;
  defaultSupplierId?: string | null;
  primaryUnitId: string;
  hsnSacCode: string | null;
  taxRateId: string | null;
  weight: number | null;
  weightUnit: WeightUnit | null;
  productType: ProductType;
  trackInventory: boolean;
  allowNegativeStock: boolean;
  negativeStockPolicy?: 'INHERIT' | 'ALLOW' | 'BLOCK';
  minimumStockLevel: number | null;
  reorderLevel: number | null;
  maximumStockLevel: number | null;
  sku: string | null;
  normalizedSku: string | null;
  defaultSalesUomId: string | null;
  defaultPurchaseUomId: string | null;
  // Derived cache — updated ONLY by PricingService
  cachedPurchasePrice: number | null;
  cachedSellingPrice: number | null;
  cachedMrp: number | null;
  cachedWholesalePrice: number | null;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProductInput {
  productCode: string;
  name: string;
  printName?: string;
  description?: string;
  categoryId?: string;
  brandId?: string;
  defaultSupplierId?: string | null;
  primaryUnitId: string;
  hsnSacCode?: string;
  taxRateId?: string;
  weight?: number | null;
  weightUnit?: WeightUnit | null;
  productType?: ProductType;
  trackInventory?: boolean;
  allowNegativeStock?: boolean;
  negativeStockPolicy?: 'INHERIT' | 'ALLOW' | 'BLOCK';
  minimumStockLevel?: number;
  reorderLevel?: number;
  maximumStockLevel?: number;
  sku?: string;
  defaultSalesUomId?: string;
  defaultPurchaseUomId?: string;
}

export interface UpdateProductInput {
  productCode?: string;
  name?: string;
  printName?: string | null;
  description?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  defaultSupplierId?: string | null;
  primaryUnitId?: string;
  hsnSacCode?: string | null;
  taxRateId?: string | null;
  weight?: number | null;
  weightUnit?: WeightUnit | null;
  productType?: ProductType;
  trackInventory?: boolean;
  allowNegativeStock?: boolean;
  negativeStockPolicy?: 'INHERIT' | 'ALLOW' | 'BLOCK';
  minimumStockLevel?: number | null;
  reorderLevel?: number | null;
  maximumStockLevel?: number | null;
  sku?: string | null;
  isActive?: boolean;
  defaultSalesUomId?: string | null;
  defaultPurchaseUomId?: string | null;
}

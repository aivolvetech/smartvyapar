export interface ProductUOM {
  id: string;
  productId: string;
  uomId: string;
  conversionFactor: number;
  isBaseUOM: boolean;
  purchaseAllowed: boolean;
  salesAllowed: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProductUOMInput {
  productId: string;
  uomId: string;
  conversionFactor: number;
  isBaseUOM?: boolean;
  purchaseAllowed?: boolean;
  salesAllowed?: boolean;
  isActive?: boolean;
}

export interface UpdateProductUOMInput {
  conversionFactor?: number;
  isBaseUOM?: boolean;
  purchaseAllowed?: boolean;
  salesAllowed?: boolean;
  isActive?: boolean;
}

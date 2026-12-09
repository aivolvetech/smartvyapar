import type { FreightTaxTreatment } from './freight';

export interface Shop {
  id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  gstNumber?: string | null;
  merchantUpiId?: string | null;
  allowNegativeStockGlobally?: boolean;
  freightEnabled?: boolean;
  freightTaxTreatment?: FreightTaxTreatment;
  freightSacCode?: string;
  freightUom?: string;
  freightGstRate?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateShopInput {
  name: string;
  phone?: string;
  address?: string;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  gstNumber?: string;
  merchantUpiId?: string;
  allowNegativeStockGlobally?: boolean;
  freightEnabled?: boolean;
  freightTaxTreatment?: FreightTaxTreatment;
  freightSacCode?: string;
  freightUom?: string;
  freightGstRate?: number;
}

export interface UpdateShopInput {
  name?: string;
  phone?: string | null;
  address?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  gstNumber?: string | null;
  merchantUpiId?: string | null;
  allowNegativeStockGlobally?: boolean;
  freightEnabled?: boolean;
  freightTaxTreatment?: FreightTaxTreatment;
  freightSacCode?: string;
  freightUom?: string;
  freightGstRate?: number;
}

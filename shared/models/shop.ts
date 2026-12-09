import type { FreightTaxTreatment } from './freight';

export const COMPANY_PROFILE_FIELDS = {
  tradeName: 'Trade name',
  companyCode: 'Company code',
  businessType: 'Business type',
  pan: 'PAN',
  email: 'Email',
  registeredAddress: 'Registered address',
} as const;
export type CompanyProfileField = keyof typeof COMPANY_PROFILE_FIELDS;
export type CompanyProfile = Partial<Record<CompanyProfileField, string>> & {
  financialYearStartMonth?: number;
  logoDataUrl?: string;
};

export interface Shop {
  id: string;
  name: string;
  companyProfile?: CompanyProfile;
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
  companyProfile?: CompanyProfile;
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
  companyProfile?: CompanyProfile;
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

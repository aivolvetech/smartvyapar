import { COMPANY_PROFILE_FIELDS, type CompanyProfile, type CompanyProfileField } from '../../shared/models/shop';
import { ShopRepository } from '../database/repositories/shop.repository';
import { BranchRepository } from '../database/repositories/branch.repository';
import { ShopData, ShopCreateInput } from '../../shared/types/ipc';

export function readShopProfile(payload: ShopCreateInput): ShopCreateInput {
  if (!payload || typeof payload !== 'object' || typeof payload.name !== 'string' ||
      !payload.name.trim() || payload.name.trim().length > 120) {
    throw new Error('Enter a shop name of up to 120 characters.');
  }
  const text = (value: string | null | undefined, label: string, limit: number) => {
    if (value === undefined || value === null) return value;
    if (typeof value !== 'string' || value.trim().length > limit) {
      throw new Error(`${label} must be text of up to ${limit} characters.`);
    }
    return value.trim();
  };
  let companyProfile: CompanyProfile | undefined;
  if (payload.companyProfile !== undefined) {
    if (!payload.companyProfile || typeof payload.companyProfile !== 'object' || Array.isArray(payload.companyProfile)) {
      throw new Error('Enter valid company profile details.');
    }
    companyProfile = {};
    for (const key of Object.keys(COMPANY_PROFILE_FIELDS) as CompanyProfileField[]) {
      const value = text(payload.companyProfile[key], COMPANY_PROFILE_FIELDS[key], key === 'registeredAddress' ? 1000 : 120);
      if (value) companyProfile[key] = key === 'pan' ? value.toUpperCase() : value;
    }
    const { financialYearStartMonth, logoDataUrl } = payload.companyProfile;
    if (financialYearStartMonth !== undefined) {
      if (!Number.isInteger(financialYearStartMonth) || financialYearStartMonth < 1 || financialYearStartMonth > 12) {
        throw new Error('Select a valid financial year start month.');
      }
      companyProfile.financialYearStartMonth = financialYearStartMonth;
    }
    if (logoDataUrl) {
      if (typeof logoDataUrl !== 'string' || logoDataUrl.length > 350000 ||
          !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(logoDataUrl)) {
        throw new Error('Use a PNG, JPEG or WebP logo up to 256 KB.');
      }
      companyProfile.logoDataUrl = logoDataUrl;
    }
    if (companyProfile.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(companyProfile.pan)) throw new Error('Enter a valid PAN.');
    if (companyProfile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(companyProfile.email)) throw new Error('Enter a valid email address.');
  }
  return {
    name: payload.name.trim(),
    companyProfile,
    phone: text(payload.phone, 'Phone', 40) ?? undefined,
    address: text(payload.address, 'Address', 1000) ?? undefined,
    billingAddress: text(payload.billingAddress, 'Billing address', 1000),
    shippingAddress: text(payload.shippingAddress, 'Shipping address', 1000),
    gstNumber: text(payload.gstNumber, 'GSTIN', 30)?.toUpperCase(),
    merchantUpiId: text(payload.merchantUpiId, 'Merchant UPI ID', 150) ?? undefined,
    allowNegativeStockGlobally: payload.allowNegativeStockGlobally === undefined ? undefined : Boolean(payload.allowNegativeStockGlobally),
    freightEnabled: payload.freightEnabled === undefined ? undefined : Boolean(payload.freightEnabled),
    freightTaxTreatment: payload.freightTaxTreatment,
    freightSacCode: text(payload.freightSacCode, 'Freight SAC', 20) ?? undefined,
    freightUom: text(payload.freightUom, 'Freight UOM', 20)?.toUpperCase(),
    freightGstRate: payload.freightGstRate === undefined ? undefined : Number(payload.freightGstRate),
  };
}

export class ShopService {
  private repository = new ShopRepository();

  public async getShop(): Promise<ShopData | null> {
    const shop = this.repository.getShop();
    if (!shop) return null;

    return {
      id: shop.id,
      name: shop.name,
      companyProfile: shop.companyProfile,
      phone: shop.phone || null,
      address: shop.address || null,
      billingAddress: shop.billingAddress ?? null,
      shippingAddress: shop.shippingAddress ?? null,
      gstNumber: shop.gstNumber || null,
      merchantUpiId: shop.merchantUpiId || null,
      allowNegativeStockGlobally: Boolean(shop.allowNegativeStockGlobally),
      freightEnabled: shop.freightEnabled ?? true,
      freightTaxTreatment: shop.freightTaxTreatment ?? 'INCLUDED_IN_GOODS',
      freightSacCode: shop.freightSacCode ?? '996511',
      freightUom: shop.freightUom ?? 'SER',
      freightGstRate: shop.freightGstRate ?? 0,
      createdAt: shop.createdAt,
      updatedAt: shop.updatedAt,
    };
  }

  public async createOrUpdateShop(input: ShopCreateInput): Promise<ShopData> {
    if (!input.name || input.name.trim() === '') {
      throw new Error('Shop name is required.');
    }

    const existing = this.repository.getShop();
    let shop;
    if (existing) {
      shop = this.repository.updateShop({
        name: input.name,
        companyProfile: input.companyProfile,
        phone: input.phone || null,
        address: input.billingAddress === undefined ? input.address : undefined,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        gstNumber: input.gstNumber || null,
        merchantUpiId: input.merchantUpiId || null,
        allowNegativeStockGlobally: input.allowNegativeStockGlobally,
        freightEnabled: input.freightEnabled,
        freightTaxTreatment: input.freightTaxTreatment,
        freightSacCode: input.freightSacCode,
        freightUom: input.freightUom,
        freightGstRate: input.freightGstRate,
      });
    } else {
      shop = this.repository.createShop({
        name: input.name,
        companyProfile: input.companyProfile,
        phone: input.phone,
        address: input.address,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        gstNumber: input.gstNumber,
        merchantUpiId: input.merchantUpiId,
        allowNegativeStockGlobally: input.allowNegativeStockGlobally,
      });
    }

    // Programmatically ensure the system Walk-In Customer and default Main Branch exist for this company
    const { CustomerService } = require('./customer.service');
    const customerService = new CustomerService();
    customerService.ensureWalkInCustomer(shop.id);
    new BranchRepository().ensureMainBranchForShop(shop.id);

    return {
      id: shop.id,
      name: shop.name,
      companyProfile: shop.companyProfile,
      phone: shop.phone || null,
      address: shop.address || null,
      billingAddress: shop.billingAddress ?? null,
      shippingAddress: shop.shippingAddress ?? null,
      gstNumber: shop.gstNumber || null,
      merchantUpiId: shop.merchantUpiId || null,
      allowNegativeStockGlobally: Boolean(shop.allowNegativeStockGlobally),
      freightEnabled: shop.freightEnabled ?? true,
      freightTaxTreatment: shop.freightTaxTreatment ?? 'INCLUDED_IN_GOODS',
      freightSacCode: shop.freightSacCode ?? '996511',
      freightUom: shop.freightUom ?? 'SER',
      freightGstRate: shop.freightGstRate ?? 0,
      createdAt: shop.createdAt,
      updatedAt: shop.updatedAt,
    };
  }
}

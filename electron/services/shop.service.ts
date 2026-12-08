import { ShopRepository } from '../database/repositories/shop.repository';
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
  return {
    name: payload.name.trim(),
    phone: text(payload.phone, 'Phone', 40) ?? undefined,
    address: text(payload.address, 'Address', 1000) ?? undefined,
    billingAddress: text(payload.billingAddress, 'Billing address', 1000),
    shippingAddress: text(payload.shippingAddress, 'Shipping address', 1000),
    gstNumber: text(payload.gstNumber, 'GSTIN', 30)?.toUpperCase(),
    merchantUpiId: text(payload.merchantUpiId, 'Merchant UPI ID', 150) ?? undefined,
    allowNegativeStockGlobally: payload.allowNegativeStockGlobally === undefined ? undefined : Boolean(payload.allowNegativeStockGlobally),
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
      phone: shop.phone || null,
      address: shop.address || null,
      billingAddress: shop.billingAddress ?? null,
      shippingAddress: shop.shippingAddress ?? null,
      gstNumber: shop.gstNumber || null,
      merchantUpiId: shop.merchantUpiId || null,
      allowNegativeStockGlobally: Boolean(shop.allowNegativeStockGlobally),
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
        phone: input.phone || null,
        address: input.billingAddress === undefined ? input.address : undefined,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        gstNumber: input.gstNumber || null,
        merchantUpiId: input.merchantUpiId || null,
        allowNegativeStockGlobally: input.allowNegativeStockGlobally,
      });
    } else {
      shop = this.repository.createShop({
        name: input.name,
        phone: input.phone,
        address: input.address,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        gstNumber: input.gstNumber,
        merchantUpiId: input.merchantUpiId,
        allowNegativeStockGlobally: input.allowNegativeStockGlobally,
      });
    }

    // Programmatically ensure the system Walk-In Customer exists for this shop
    const { CustomerService } = require('./customer.service');
    const customerService = new CustomerService();
    customerService.ensureWalkInCustomer(shop.id);

    return {
      id: shop.id,
      name: shop.name,
      phone: shop.phone || null,
      address: shop.address || null,
      billingAddress: shop.billingAddress ?? null,
      shippingAddress: shop.shippingAddress ?? null,
      gstNumber: shop.gstNumber || null,
      merchantUpiId: shop.merchantUpiId || null,
      allowNegativeStockGlobally: Boolean(shop.allowNegativeStockGlobally),
      createdAt: shop.createdAt,
      updatedAt: shop.updatedAt,
    };
  }
}

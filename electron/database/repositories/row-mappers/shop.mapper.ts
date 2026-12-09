import { Shop } from '../../../../shared/models/shop';

export function mapRowToShop(row: any): Shop {
  if (!row) {
    throw new Error('Cannot map empty row to Shop');
  }
  return {
    id: row.id,
    name: row.name,
    companyProfile: row.companyProfile ? JSON.parse(row.companyProfile) : undefined,
    phone: row.phone || null,
    address: row.billingAddress ?? row.address ?? null,
    billingAddress: row.billingAddress ?? row.address ?? null,
    shippingAddress: row.shippingAddress ?? null,
    gstNumber: row.gstNumber || null,
    merchantUpiId: row.merchantUpiId || null,
    allowNegativeStockGlobally: Boolean(row.allowNegativeStockGlobally),
    freightEnabled: row.freightEnabled !== undefined ? Boolean(row.freightEnabled) : true,
    freightTaxTreatment: row.freightTaxTreatment || 'INCLUDED_IN_GOODS',
    freightSacCode: row.freightSacCode || '996511',
    freightUom: row.freightUom || 'SER',
    freightGstRate: Number(row.freightGstRate ?? 0),
    createdAt: typeof row.createdAt === 'number'
      ? new Date(row.createdAt).toISOString()
      : new Date(row.createdAt).toISOString(),
    updatedAt: typeof row.updatedAt === 'number'
      ? new Date(row.updatedAt).toISOString()
      : new Date(row.updatedAt).toISOString(),
  };
}

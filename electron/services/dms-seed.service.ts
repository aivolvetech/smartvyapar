import { getDatabaseConnection } from '../database/database-connection';
import { ShopRepository } from '../database/repositories/shop.repository';
import { isDmsDemo } from './dms-session.service';
import { CustomerService } from './customer.service';
import { ProductService } from './product.service';
import { PurchaseService } from './purchase.service';
import { SupplierService } from './supplier.service';
import { SalesOrderService } from './sales-order.service';
import { DmsBankingService } from './dms-banking.service';
import { CustomerRepository } from '../database/repositories/customer.repository';
import { SupplierRepository } from '../database/repositories/supplier.repository';
import { ProductRepository } from '../database/repositories/product.repository';

export async function seedDmsDemo(): Promise<void> {
  if (!isDmsDemo) throw new Error('Demo data requires the dedicated DMS profile.');
  const shops = new ShopRepository();
  const db = getDatabaseConnection();
  if (db.prepare("SELECT 1 FROM SalesOrder WHERE reference = 'SEED-1'").get()) return;
  const customers = new CustomerService();
  const products = new ProductService();
  const purchases = new PurchaseService();
  const suppliers = new SupplierService();
  const orders = new SalesOrderService();
  const shop = shops.getShop() ?? shops.createShop({
    name: 'Sahyadri Distribution Demo', phone: '9000000000',
    address: 'Demo Market Yard, Pune, Maharashtra', gstNumber: '27AAAAA1111A1Z1',
  });

  try {
    const supplierRepo = new SupplierRepository();
    const customerRepo = new CustomerRepository();
    const productRepo = new ProductRepository();
    const supplierIds: string[] = [];
    for (let index = 1; index <= 5; index++) {
      const supplier = supplierRepo.findByNormalizedCode(`sup-${index}`) ?? suppliers.createSupplier({ supplierCode: `SUP-${index}`, name: `Sahyadri Supplier ${index}`,
        state: 'Maharashtra', paymentTermsDays: 15 });
      supplierIds.push(supplier.id);
    }
    const areas = ['Kothrud', 'Hadapsar', 'Aundh', 'Katraj', 'Warje'];
    for (let index = 1; index <= 50; index++) {
      if (customerRepo.findByNormalizedCode(shop.id, `rtl-${index}`)) continue;
      customers.createCustomer({
        customerCode: `RTL-${index}`, name: `${areas[(index - 1) % areas.length]} Retail Mart ${index}`,
        customerType: 'RETAIL', state: 'Maharashtra', paymentTermsDays: 15, creditLimit: 25000,
      });
    }
    const productIds: string[] = [];
    const goods = ['Poha', 'Besan', 'Tur Dal', 'Rice', 'Jaggery', 'Rava', 'Chana Dal', 'Wheat Flour', 'Moong Dal', 'Sabudana'];
    for (let index = 1; index <= 100; index++) {
      const product = productRepo.findByNormalizedCode(`sku-${index}`) ?? await products.createProduct({
        product: { productCode: `SKU-${index}`, name: `${goods[(index - 1) % goods.length]} Pack ${index}`,
          primaryUnitId: 'uom-pcs', productType: 'GOODS', trackInventory: true, taxRateId: 'tax-gst-5' },
        barcodes: [{ barcode: `2900000${String(index).padStart(6, '0')}`, isPrimary: true }],
        defaultPrice: { purchasePrice: 40 + index, sellingPrice: 50 + index, mrp: 60 + index },
      });
      productIds.push(product.id);
    }
    const today = new Date().toISOString().slice(0, 10);
    db.transaction(() => {
      const banking = new DmsBankingService();
      banking.run({ action: 'account', name: 'Distributor Cash', kind: 'CASH' }, 'demo-seed');
      const accounts = banking.run({ action: 'account', name: 'Demo Current Account', kind: 'BANK' }, 'demo-seed').accounts;
      const cash = accounts.find(account => account.kind === 'CASH')!;
      for (let index = 0; index < 20; index++) {
        const draft = purchases.createPurchaseDraft({ supplierId: supplierIds[index % 5],
          supplierInvoiceNumber: `SEED-${index + 1}`, invoiceDate: today,
          lines: productIds.slice(index * 5, index * 5 + 5).map((productId, line) => ({
            productId, quantity: 30, unitPrice: 41 + index * 5 + line,
          })) });
        purchases.postPurchase(draft.invoice.id);
      }
      for (let index = 1; index <= 50; index++) {
        const order = orders.save({ retailerCode: `RTL-${index}`, reference: `SEED-${index}`, orderDate: today,
          salesperson: `REP-${(index % 5) + 1}`, lines: [{ productCode: `SKU-${index}`, quantity: 2, uom: 'PCS' }] });
        if (index <= 10) orders.advance(order.id, 'CONFIRMED');
        if (index <= 5) {
          const invoiced = orders.advance(order.id, 'INVOICED');
          if (index <= 2) banking.run({ action: 'payment', invoiceId: invoiced.invoiceId!, accountId: cash.id,
            mode: 'CASH', amount: 25, date: today, reference: `DEMO-CASH-${index}` }, 'demo-seed');
        }
        if (index <= 2) orders.advance(order.id, 'DISPATCHED');
      }
    }).immediate();
  } catch (error) {
    throw new Error(`Demo profile ${shop.name} could not finish seeding: ${error instanceof Error ? error.message : String(error)}`);
  }
}

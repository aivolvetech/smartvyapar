import './mock-electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDatabaseConnection, getDatabaseConnection } from '../electron/database/database-connection';
import { initializeDatabase } from '../electron/database/database-initializer';
import { BackupService } from '../electron/database/backup/backup.service';
import { RestoreService } from '../electron/database/backup/restore.service';
import { ProductRepository } from '../electron/database/repositories/product.repository';
import { ShopRepository } from '../electron/database/repositories/shop.repository';
import { UnitOfMeasureRepository } from '../electron/database/repositories/unit-of-measure.repository';
import { CustomerService } from '../electron/services/customer.service';
import { BulkImportService } from '../electron/services/import/bulk-import.service';
import { ImportMappingService } from '../electron/services/import/import-mapping.service';
import { ProductService } from '../electron/services/product.service';
import { SalesOrderService } from '../electron/services/sales-order.service';
import { SalesService } from '../electron/services/sales.service';
import { WindowsDpapiKeyProvider } from '../electron/security/windows-dpapi-key-provider';
import { formatTotalWeight } from '../shared/models/weight';

async function run() {
  const migrations = path.resolve(__dirname, '../prisma/migrations');
  const upgrade = '20261209000500_product_and_sales_line_weight';
  const originalDirectory = process.cwd();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-order-weight-'));
  const isolatedMigrations = path.join(workspace, 'prisma', 'migrations');
  const originalTestEnv = process.env.SMART_VYAPAR_TEST;
  try {
    fs.cpSync(migrations, isolatedMigrations, { recursive: true, filter: (source) => path.basename(source) !== upgrade });
    process.chdir(workspace);
    process.env.SMART_VYAPAR_TEST = 'true';
    assert(await initializeDatabase());
    const shop = new ShopRepository().createShop({
      name: 'Test Distributors', phone: '9888877777', address: 'Pune, Maharashtra',
    });
    const units = new UnitOfMeasureRepository();
    const base = units.findByNormalizedShortName('pcs')!;
    const box = units.findByNormalizedShortName('box') ?? units.create({
      shopId: shop.id, name: 'Box', shortName: 'BOX', decimalAllowed: false, decimalPlaces: 0, isActive: true,
    });
    const customer = new CustomerService().createCustomer({
      name: 'Test Retailer', customerCode: 'WT-CUSTOMER', customerType: 'RETAIL',
      phone: '9812345678', state: 'Maharashtra', creditLimit: 1,
    });
    const oldDb = getDatabaseConnection();
    oldDb.prepare(`
      INSERT INTO Product (id, productCode, normalizedProductCode, name, normalizedName, primaryUnitId, createdAt, updatedAt)
      VALUES ('old-product', 'LEGACY', 'legacy', 'Legacy Product', 'legacy product', ?, datetime('now'), datetime('now'))
    `).run(base.id);
    await closeDatabaseConnection();

    fs.cpSync(path.join(migrations, upgrade), path.join(isolatedMigrations, upgrade), { recursive: true });
    assert(await initializeDatabase());
    const products = new ProductRepository();
    const productService = new ProductService();
    assert.equal(products.findById('old-product')?.weight, 0);
    assert.equal(products.findById('old-product')?.weightUnit, 'KG');

    const importService = new BulkImportService();
    async function importWeights(rows: string[], update = false) {
      const fileName = update ? 'weights-update.csv' : 'weights-create.csv';
      const file = path.join(workspace, fileName);
      const headers = ['Product Code', 'Product Name', 'Product Type', 'Unit Code', 'Track Inventory', 'Selling Price', 'Weight', 'Weight Unit'];
      fs.writeFileSync(file, [headers.join(','), ...rows].join('\n'));
      const registered = importService.selectAndRegisterFile(fileName, file);
      const job = importService.createImportJob({
        importType: 'PRODUCT', fileName, fileHash: fileName, fileSize: registered.size,
        worksheetName: null, token: registered.token,
      });
      importService.parseAndPrepareJob(job.id, registered.token);
      if (update) importService.setDuplicatePolicy(job.id, 'UPDATE_EXISTING');
      const mapping = new ImportMappingService().autoMatchHeaders('PRODUCT', headers);
      importService.validateJob(job.id, mapping);
      const preview = getDatabaseConnection().prepare(
        'SELECT action, errorMessage FROM ImportJobRow WHERE importJobId = ? ORDER BY rowNumber',
      ).all(job.id) as { action: string; errorMessage: string | null }[];
      await importService.executeImport(job.id, 'VALID_ROWS_ONLY');
      return preview;
    }
    const csvPreview = await importWeights([
      'WEIGHTED,Weighted Product,GOODS,PCS,FALSE,100,250,g',
      'BAD-TEXT,Bad Text,GOODS,PCS,FALSE,100,heavy,KG',
      'BAD-NUMBER,Bad Number,GOODS,PCS,FALSE,100,-1,KG',
      'BAD-UNIT,Bad Unit,GOODS,PCS,FALSE,100,1,LB',
    ]);
    assert.deepEqual(csvPreview.map((row) => row.action), ['INSERT', 'REJECT', 'REJECT', 'REJECT']);
    assert.match(csvPreview[1].errorMessage ?? '', /non-negative number/);
    assert.match(csvPreview[2].errorMessage ?? '', /non-negative number/);
    assert.match(csvPreview[3].errorMessage ?? '', /Weight Unit/);
    assert.equal(products.findByNormalizedCode('weighted')?.weight, 250);
    assert.equal(products.findByNormalizedCode('weighted')?.weightUnit, 'G');
    await importWeights(['WEIGHTED,Weighted Product,GOODS,PCS,FALSE,100,500,'], true);
    const weighted = products.findByNormalizedCode('weighted')!;
    assert.equal(weighted.weight, 500);
    assert.equal(weighted.weightUnit, 'G');

    const product = await productService.createProduct({
      product: {
        productCode: 'ORDER-WT', name: 'Boxed Product', primaryUnitId: base.id,
        trackInventory: false, weight: 0.25, weightUnit: 'KG',
      },
      barcodes: [],
      defaultPrice: { purchasePrice: 5, sellingPrice: 10, mrp: 15 },
      allowedUoms: [{ uomId: box.id, conversionFactor: 4, purchaseAllowed: true, salesAllowed: true }],
    });
    assert.equal((await productService.getProductById(product.id))?.weight, 0.25);
    const orders = new SalesOrderService();
    const input = {
      retailerCode: customer.customerCode, reference: 'WT-REGRESSION',
      orderDate: new Date().toISOString().slice(0, 10),
      lines: [{ productCode: product.productCode, uom: box.shortName, quantity: 3, extraDiscountAmount: 20.50 }],
    };
    // A positive configured limit below the order value must not prevent preview, save or invoicing.
    assert.equal(customer.creditLimit, 1);
    const preview = orders.preview(input);
    assert.equal(preview.lines[0].pricePaise, 4000);
    assert.equal(preview.lines[0].amount, 99.5);
    assert.equal(preview.lines[0].weight, 3);
    const draft = orders.save(input);
    const edited = orders.save({
      ...input, lines: [{ ...input.lines[0], extraDiscountAmount: 21.50, extraDiscountPercent: 5 }],
    }, draft.id);
    assert.equal(edited.lines[0].extraDiscountAmount, 21.50);
    assert.equal(edited.lines[0].weight, 3);
    await productService.updateProduct(product.id, { product: { weight: 0.5 } });
    const invoiced = orders.advance(edited.id, 'INVOICED');
    const sales = new SalesService();
    const invoice = sales.getDraft(invoiced.invoiceId!);
    assert.equal(invoice.invoice.lineDiscountTotal, 27.50);
    assert.equal(invoice.lines[0].extraDiscountAmount, 21.50);
    assert.equal(invoice.lines[0].weight, 3);
    assert.equal(invoice.lines[0].weightUnit, 'KG');
    assert.equal(formatTotalWeight([{ weight: 500, weightUnit: 'G' }, invoice.lines[0], { weight: 250, weightUnit: 'ML' }]), '3.5 KG + 0.25 L');

    const key = await new WindowsDpapiKeyProvider().getKey();
    await new BackupService().createBackup(key);
    await productService.updateProduct(product.id, { product: { weight: 0 } });
    await closeDatabaseConnection();
    await new RestoreService().restoreBackup(key);
    assert(await initializeDatabase());
    assert.equal(sales.getDraft(invoiced.invoiceId!).lines[0].weight, 3);
    assert.equal(orders.get(edited.id).lines[0].extraDiscountAmount, 21.50);
    assert.equal(products.findById(product.id)?.weight, 0.5);
    console.log('Sales order discount, weight, CSV upsert, migration, backup and restore checks passed.');
  } finally {
    await closeDatabaseConnection();
    process.chdir(originalDirectory);
    if (originalTestEnv === undefined) delete process.env.SMART_VYAPAR_TEST;
    else process.env.SMART_VYAPAR_TEST = originalTestEnv;
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

void run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

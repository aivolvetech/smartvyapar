import './mock-electron';
import { BranchRepository } from '../electron/database/repositories/branch.repository';
import fs from 'fs';
import path from 'path';
import { initializeDatabase } from '../electron/database/database-initializer';
import { getDatabaseConnection, closeDatabaseConnection } from '../electron/database/database-connection';
import { getDatabasePath, getPlainDatabasePath } from '../electron/database/database-paths';
import { WindowsDpapiKeyProvider } from '../electron/security/windows-dpapi-key-provider';
import { ShopRepository } from '../electron/database/repositories/shop.repository';
import { ProductRepository } from '../electron/database/repositories/product.repository';
import { UnitOfMeasureRepository } from '../electron/database/repositories/unit-of-measure.repository';
import { TaxRateRepository } from '../electron/database/repositories/tax-rate.repository';
import { CustomerRepository } from '../electron/database/repositories/customer.repository';
import { PricingService } from '../electron/services/pricing.service';
import { ProductService } from '../electron/services/product.service';
import { SalesService } from '../electron/services/sales.service';
import { PurchaseService } from '../electron/services/purchase.service';
import { PurchaseCalculationService } from '../electron/services/purchase-calculation.service';
import { SalesPriceResolutionService } from '../electron/services/sales-price-resolution.service';
import { SalesBarcodeResolutionService } from '../electron/services/sales-barcode-resolution.service';
import { ConversionEngineService } from '../electron/services/conversion-engine.service';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`SUCCESS: ${msg}`);
}

async function runTests() {
  console.log('==================================================');
  console.log('SMART VYAPAR - PHASE 6.6.1 MULTI-UOM INTEGRATION TESTS');
  console.log('==================================================\n');

  const keyProvider = new WindowsDpapiKeyProvider();
  const shopRepo = new ShopRepository();
  const productRepo = new ProductRepository();
  const uomRepo = new UnitOfMeasureRepository();
  const taxRepo = new TaxRateRepository();
  const customerRepo = new CustomerRepository();

  const pricingService = new PricingService();
  const productService = new ProductService();
  const salesService = new SalesService();
  const purchaseService = new PurchaseService();
  const purchaseCalcService = new PurchaseCalculationService();
  const salesPriceResolution = new SalesPriceResolutionService();
  const salesBarcodeResolution = new SalesBarcodeResolutionService();
  const conversionEngine = new ConversionEngineService();

  const dbPath = getDatabasePath();
  const plainDbPath = getPlainDatabasePath();

  const testDataDir = path.dirname(plainDbPath);
  if (!fs.existsSync(testDataDir)) {
    fs.mkdirSync(testDataDir, { recursive: true });
  }

  // Clear previous runs
  await closeDatabaseConnection();
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  if (fs.existsSync(plainDbPath)) fs.unlinkSync(plainDbPath);
  await keyProvider.clearKey();

  // 1. Initialize Database
  console.log('Initializing Database...');
  const initOk = await initializeDatabase();
  assert(initOk, 'initializeDatabase should return true');

  // Verify seeds are present
  const uoms = uomRepo.listAll();
  assert(uoms.length > 0, 'UoM table should be seeded');
  const pcsUnit = uoms.find(u => u.shortName === 'PCS') || uoms[0];
  const boxUnit = uoms.find(u => u.shortName === 'BOX') || uoms[1];
  assert(!!pcsUnit && !!boxUnit, 'Base UOMs PCS and BOX should resolve from seeds');

  const taxes = taxRepo.listAll();
  assert(taxes.length > 0, 'TaxRate table should be seeded');
  const gst18 = taxes.find(t => t.rate === 18) || taxes[0];

  // Set up Shop
  console.log('\nSetting up Shop...');
  const shop = shopRepo.createShop({
    name: 'Multi UOM Test Shop',
    phone: '9876543210',
    address: '123 Main St',
    gstNumber: '07AAAAA1111A1Z1',
  });
  new BranchRepository().ensureMainBranchForShop(shop.id);
  assert(!!shop, 'Shop profile created');
  pricingService.ensureShopDefaultPriceBook(shop.id);

  // Set up Customer
  const customer = customerRepo.create({
    shopId: shop.id,
    customerCode: 'CUST-UOM-1',
    normalizedCustomerCode: 'cust-uom-1',
    name: 'Multi-UOM Customer',
    normalizedName: 'multi-uom customer',
    customerType: 'RETAIL',
    phone: '9898989898',
    normalizedPhone: '9898989898',
    isActive: true,
  } as any);
  assert(!!customer, 'Regular customer created');

  const db = getDatabaseConnection();

  // =========================================================================
  // TEST 1: Conversion Engine decimal checks
  // =========================================================================
  console.log('\n--- TEST 1: Conversion Engine safety checks ---');
  // Box -> PCS conversion factor 12
  const qtyBase = conversionEngine.convertToBaseQuantity(5, 12, false, 0);
  assert(qtyBase === 60, '5 BOX * 12 factor should be converted to 60 PCS');

  try {
    conversionEngine.convertToBaseQuantity(1.5, 12, false, 0);
    assert(false, 'Should throw error when decimal is passed for integer unit');
  } catch (err: any) {
    assert(err.message.includes('FRACTIONAL_QUANTITY_NOT_ALLOWED'), 'Decimal check failed properly');
  }

  // =========================================================================
  // TEST 2: Product Master setup, mapping alternate UOMs
  // =========================================================================
  console.log('\n--- TEST 2: Product Master creation with allowed UOMs ---');
  const productData = await productService.createProduct({
    product: {
      shopId: shop.id,
      productCode: 'PROD-UOM-TEST',
      name: 'UOM Test Product',
      productType: 'GOODS',
      trackInventory: true,
      primaryUnitId: pcsUnit.id,
      taxRateId: gst18.id,
    },
    barcodes: [
      { barcode: 'BAR-PCS', isPrimary: true, productUomId: pcsUnit.id },
      { barcode: 'BAR-BOX', isPrimary: false, productUomId: boxUnit.id }
    ],
    defaultPrice: {
      purchasePrice: 10.0,
      sellingPrice: 15.0,
      mrp: 20.0,
      uomId: pcsUnit.id,
    },
    allowedUoms: [
      { uomId: boxUnit.id, conversionFactor: 10.0, purchaseAllowed: true, salesAllowed: true }
    ]
  });

  assert(!!productData, 'Product created successfully');
  assert(productData.allowedUoms.length === 2, 'Should map 2 allowed UOMs (PCS base, BOX alternate)');
  
  const baseMapping = productData.allowedUoms.find(u => u.isBaseUOM);
  const altMapping = productData.allowedUoms.find(u => !u.isBaseUOM);
  assert(baseMapping?.uomId === pcsUnit.id, 'Base mapping should be PCS');
  assert(altMapping?.uomId === boxUnit.id && altMapping.conversionFactor === 10.0, 'Alt mapping should be BOX conversion factor 10.0');

  // Check default Sales/Purchase UOM resolved to base UOM mapped ProductUOM.id
  assert(productData.defaultSalesUomId === baseMapping?.id, 'Default sales UOM must resolve to base UOM row ID');

  // =========================================================================
  // TEST 3: Price Resolution Fallback & Explicit alternate pricing
  // =========================================================================
  console.log('\n--- TEST 3: Price Resolution Fallback & Explicit UOM Pricing ---');
  // Check derived (fallback) price for BOX (10.0 conversion factor)
  // PCS sellingPrice = 15.0 => BOX Derived Price = 15.0 * 10.0 = 150.0
  const derivedResolved = salesPriceResolution.resolvePrice({
    shopId: shop.id,
    productId: productData.id,
    customerId: customer.id,
    draftDate: new Date().toISOString().split('T')[0],
    uomId: boxUnit.id
  });

  assert(derivedResolved.sellingPrice === 150.0, 'Selling price for BOX should fall back to basePrice * 10 = 150.0');
  assert(derivedResolved.priceType === 'DERIVED', 'BOX price type should be marked as DERIVED');

  // Set explicit price for BOX = 140.0
  const defaultBook = db.prepare("SELECT id FROM PriceBook WHERE code = 'DEFAULT'").get() as any;
  pricingService.createDefaultPrice(productData.id, {
    purchasePrice: 90.0,
    sellingPrice: 140.0,
    mrp: 180.0,
    uomId: boxUnit.id
  });

  // Re-resolve
  const explicitResolved = salesPriceResolution.resolvePrice({
    shopId: shop.id,
    productId: productData.id,
    customerId: customer.id,
    draftDate: new Date().toISOString().split('T')[0],
    uomId: boxUnit.id
  });

  assert(explicitResolved.sellingPrice === 140.0, 'Explicit alternate UOM price must take precedence over derived price');
  assert(explicitResolved.priceType === 'EXPLICIT', 'BOX price type should be marked as EXPLICIT');

  // =========================================================================
  // TEST 4: Barcode UOM Resolution
  // =========================================================================
  console.log('\n--- TEST 4: Barcode resolution to UOM mappings ---');
  const scanPcs = salesBarcodeResolution.resolveProductByBarcode({ shopId: shop.id, barcode: 'BAR-PCS' });
  assert(scanPcs.unitId === pcsUnit.id && scanPcs.sellingPrice === 15.0, 'Scanning BAR-PCS resolves to PCS unit price');

  const scanBox = salesBarcodeResolution.resolveProductByBarcode({ shopId: shop.id, barcode: 'BAR-BOX' });
  assert(scanBox.unitId === boxUnit.id && scanBox.sellingPrice === 140.0, 'Scanning BAR-BOX resolves to BOX explicit unit price');

  // =========================================================================
  // TEST 5: Purchase Posting, Server-side revalidation & Stock Scaling
  // =========================================================================
  console.log('\n--- TEST 5: Purchase Posting validation and Base Cost Normalization ---');
  
  // Set up Supplier first
  const supplierRepoObj = new (require('../electron/database/repositories/supplier.repository').SupplierRepository)();
  const supplier = supplierRepoObj.create({
    shopId: shop.id,
    supplierCode: 'SUPP-UOM-1',
    normalizedSupplierCode: 'supp-uom-1',
    name: 'Multi-UOM Supplier',
    normalizedName: 'multi-uom supplier',
    phone: '9797979797',
    normalizedPhone: '9797979797',
    isActive: true,
  } as any);
  assert(!!supplier, 'Supplier created');

  // Create a purchase order drafting 2 BOXes of product at ₹95 each
  const draftPurchase = purchaseService.createPurchaseDraft({
    supplierId: supplier.id,
    invoiceDate: new Date().toISOString().split('T')[0],
    lines: [
      {
        productId: productData.id,
        quantity: 2,
        unitId: boxUnit.id,
        unitPrice: 95.0,
        mrp: 180.0,
      }
    ],
    invoiceDiscountType: 'NONE',
    invoiceDiscountValue: 0
  });

  assert(!!draftPurchase, 'Purchase draft created');

  // Post the purchase to inventory
  const postedPurchase = purchaseService.postPurchase(draftPurchase.invoice.id);
  assert(postedPurchase.invoice.status === 'POSTED', 'Purchase posted successfully');
  
  // Verify inventory transactions
  const inventoryTransactions = db.prepare('SELECT * FROM InventoryTransaction WHERE productId = ?').all(productData.id) as any[];
  assert(inventoryTransactions.length === 1, 'One inventory ledger transaction created');
  assert(inventoryTransactions[0].quantity === 20, '2 BOX purchase must record 20 units in base UOM (PCS)');
  assert(inventoryTransactions[0].unitCost === 9.5, 'BOX purchase price ₹95 must scale down to ₹9.5 per base unit (PCS)');

  // Verify Product standard price cache was updated to base cost ₹9.5
  const updatedProduct = productRepo.findById(productData.id)!;
  assert(updatedProduct.cachedPurchasePrice === 9.5, 'Product standard purchase price cache scaled down to 9.5');

  // =========================================================================
  // TEST 6: POS Sales posting, stock validations and ledger checking
  // =========================================================================
  console.log('\n--- TEST 6: POS Sales Posting, Cart calculations, and Stock constraints ---');
  // Create POS draft
  const salesDraft = salesService.createDraftForPOS(shop.id, customer.id);
  
  // Try to sell 3 BOXes (requires 30 PCS, but current stock is 20 PCS)
  // Without negative stock globally, this must fail with INSUFFICIENT_STOCK
  try {
    salesService.saveDraftFromPOS(salesDraft.id, {
      customerId: customer.id,
      invoiceDate: new Date().toISOString().split('T')[0],
      lines: [
        {
          productId: productData.id,
          quantity: 3,
          unitId: boxUnit.id,
          provisionalUnitPrice: 140.0,
          provisionalDiscountType: 'NONE',
          provisionalDiscountValue: 0
        }
      ],
      invoiceDiscountType: 'NONE',
      invoiceDiscountValue: 0
    });
    // Post
    salesService.postSale(salesDraft.id, [{ paymentMode: 'CASH', amount: 420.0 }], salesDraft.version + 1);
    assert(false, 'Posting sale exceeding stock must throw INSUFFICIENT_STOCK');
  } catch (err: any) {
    assert(err.message === 'INSUFFICIENT_STOCK', 'Insufficent stock correctly blocked checkout: ' + err.message);
  }

  // Resave POS draft to sell 1 BOX instead (requires 10 PCS, which is <= 20)
  const okSalesDraft = salesService.saveDraftFromPOS(salesDraft.id, {
    customerId: customer.id,
    invoiceDate: new Date().toISOString().split('T')[0],
    lines: [
      {
        productId: productData.id,
        quantity: 1,
        unitId: boxUnit.id,
        provisionalUnitPrice: 140.0,
        provisionalDiscountType: 'NONE',
        provisionalDiscountValue: 0
      }
    ],
    invoiceDiscountType: 'NONE',
    invoiceDiscountValue: 0
  });

  // Calculate correct total. Unit Price for 1 BOX is ₹140.0. 18% GST of 140.0 = 25.2. Grand total = ₹165.2 => rounded ₹165.
  const salesPayments = [{ paymentMode: 'CASH', amount: 165.0 }];
  const postedSale = salesService.postSale(salesDraft.id, salesPayments, okSalesDraft.version);
  assert(postedSale.invoice.status === 'POSTED', 'POS Sale posted successfully');

  // Verify stock levels after checkout
  const currentStockRow = db.prepare('SELECT SUM(quantity) as q FROM InventoryTransaction WHERE productId=?').get(productData.id) as any;
  assert(currentStockRow.q === 10, 'Remaining stock must be 20 - 10 = 10 base units (PCS)');

  // Verify sales line snapshots in DB
  const salesLines = db.prepare('SELECT * FROM SalesInvoiceLine WHERE salesInvoiceId=?').all(salesDraft.id) as any[];
  assert(salesLines[0].transactionQuantity === 1, 'Sales line transaction quantity must be 1');
  assert(salesLines[0].conversionFactor === 10.0, 'Sales line conversion factor must be snapshot at 10.0');
  assert(salesLines[0].baseQuantity === 10, 'Sales line base quantity must be snapshot at 10');
  assert(salesLines[0].quantity === 10, 'Stored quantity must be base quantity (10)');

  // =========================================================================
  // TEST 7: Base UOM Modification Lock
  // =========================================================================
  console.log('\n--- TEST 7: PRODUCT_BASE_UOM_LOCKED Constraint ---');
  // Attempting to change base UOM from PCS to anything else must throw error because transactions exist
  try {
    await productService.updateProduct(productData.id, {
      product: {
        primaryUnitId: boxUnit.id, // change primary UOM
      }
    });
    assert(false, 'Should throw PRODUCT_BASE_UOM_LOCKED');
  } catch (err: any) {
    assert(err.message.includes('PRODUCT_BASE_UOM_LOCKED'), 'Base UOM locking constraint enforced: ' + err.message);
  }

  // =========================================================================
  // TEST 8: Sale Cancellation & Inventory Reversal Safety
  // =========================================================================
  console.log('\n--- TEST 8: Sale Cancellation and Stock Reversal accuracy ---');
  // Cancel the sales invoice
  salesService.cancelSale(postedSale.invoice.id, 'Testing cancellation', postedSale.invoice.version);

  // Check that stock is restored to exactly 20 PCS (the original base qty snapshot, not re-evaluated)
  const finalStockRow = db.prepare('SELECT SUM(quantity) as q FROM InventoryTransaction WHERE productId=?').get(productData.id) as any;
  assert(finalStockRow.q === 20, 'Stock restored to exactly 20 units (original base quantity snapshot preserved)');

  console.log('\n==================================================');
  console.log('ALL PHASE 6.6.1 MULTI-UOM INTEGRATION TESTS PASSED');
  console.log('==================================================');

  await closeDatabaseConnection();
  process.exit(0);
}

runTests().catch(err => {
  console.error('Test execution failed:', err);
  closeDatabaseConnection().then(() => process.exit(1));
});

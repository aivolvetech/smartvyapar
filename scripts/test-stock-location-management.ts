// Install Electron mock before loading any database or logger dependency.
import './mock-electron';
import { ReportWorkspaceRepository } from '../electron/database/repositories/report-workspace.repository';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BackupService } from '../electron/database/backup/backup.service';
import { RestoreService } from '../electron/database/backup/restore.service';
import { closeDatabaseConnection, getDatabaseConnection } from '../electron/database/database-connection';
import { initializeDatabase } from '../electron/database/database-initializer';
import { BranchRepository } from '../electron/database/repositories/branch.repository';
import { DmsReportRepository } from '../electron/database/repositories/dms-report.repository';
import { InventoryTransactionRepository } from '../electron/database/repositories/inventory-transaction.repository';
import { ShopService } from '../electron/services/shop.service';
import { SupplierRepository } from '../electron/database/repositories/supplier.repository';
import { WindowsDpapiKeyProvider } from '../electron/security/windows-dpapi-key-provider';
import { ALL_BRANCHES_ID, ALL_LOCATIONS_ID, branchContextService } from '../electron/services/branch-context.service';
import { loginCompany, manageDmsUsers, createLocalShopAdministrator } from '../electron/services/dms-session.service';
import { InventoryService } from '../electron/services/inventory.service';
import { ProductService } from '../electron/services/product.service';
import { PurchaseService } from '../electron/services/purchase.service';
import { SalesOrderService } from '../electron/services/sales-order.service';
import { SalesReturnService } from '../electron/services/sales-return.service';
import { POSProductSearchService } from '../electron/services/pos-product-search.service';
import { SalesService } from '../electron/services/sales.service';
import { StockLocationService } from '../electron/services/stock-location.service';
import { featureAccessAllowed } from '../electron/services/feature-control.service';

async function main() {
  const initialDirectory = process.cwd();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-stock-loc-test-'));
  const source = path.join(initialDirectory, 'prisma', 'migrations');
  const migrations = path.join(workspace, 'prisma', 'migrations');
  const slMigration = '20261210000400_stock_location_management';
  let passedAssertions = 0;
  const check = (cond: unknown, msg: string) => {
    assert.ok(cond, msg);
    passedAssertions++;
  };
  const eq = <T>(a: T, b: T, msg: string) => {
    assert.equal(a, b, msg);
    passedAssertions++;
  };

  try {
    // 1. Initialize at 52-migration baseline (before SL migration)
    fs.cpSync(source, migrations, {
      recursive: true,
      filter: (entry) => !/^\d{14}_/.test(path.basename(entry)) || path.basename(entry) < slMigration,
    });
    process.chdir(workspace);
    const keyProvider = new WindowsDpapiKeyProvider();
    process.env.SMART_VYAPAR_DB_KEY = await keyProvider.createKey();
    assert.equal(await initializeDatabase(), true);

    const db = getDatabaseConnection();
    const now = new Date().toISOString();
    const shopId = 'shop-demo-upgrade';
    const legacyBranchId = 'branch-main-upgrade';
    const legacyLocId = 'loc-main-upgrade';
    db.prepare(`INSERT INTO Shop (id, name, address, gstNumber, allowNegativeStockGlobally, createdAt, updatedAt)
      VALUES (?, 'Demo Distributor', 'Pune Market Yard, Maharashtra', '27ABCDE1234F1Z5', 0, ?, ?)`).run(shopId, now, now);
    db.prepare(`INSERT INTO Branch (id, shopId, code, name, branchType, isActive, isDefault, billingAddress, createdAt, updatedAt)
      VALUES (?, ?, 'MAIN', 'Main Branch', 'MAIN', 1, 1, 'Pune Market Yard, Maharashtra', ?, ?)`).run(legacyBranchId, shopId, now, now);
    db.prepare('UPDATE Shop SET legacyBranchId = ? WHERE id = ?').run(legacyBranchId, shopId);
    db.prepare(`INSERT INTO StockLocation (id, shopId, branchId, code, name, locationType, isActive, isDefault, createdAt, updatedAt)
      VALUES (?, ?, ?, 'MAIN-LOC', 'Main Godown', 'GODOWN', 1, 1, ?, ?)`).run(legacyLocId, shopId, legacyBranchId, now, now);

    createLocalShopAdministrator(db,{username:'owner',password:'OwnerPassword123!'});
    db.prepare('UPDATE DmsUser SET profile=? WHERE username=?').run(JSON.stringify({roleTemplate:'COMPANY_OWNER'}),'owner');

    // Seed unit, tax, product, customer, supplier before SL migration
    const unitId = db.prepare("SELECT id FROM UnitOfMeasure WHERE shortName = 'PCS' LIMIT 1").get() as { id: string };
    const taxId = db.prepare('SELECT id FROM TaxRate WHERE rate = 5 LIMIT 1').get() as { id: string } | undefined
      ?? db.prepare('SELECT id FROM TaxRate LIMIT 1').get() as { id: string };
    const prod = await new ProductService().createProduct({
      product: {
        productCode: 'SKU-LOC-1',
        name: 'Refined Oil 1L',
        productType: 'GOODS',
        primaryUnitId: unitId.id,
        taxRateId: taxId.id,
        trackInventory: true,
      },
      barcodes: [],
      defaultPrice: { purchasePrice: 100, sellingPrice: 120, mrp: 150 },
    });
    // This fixture intentionally precedes the TDS migration. Use only historical columns.
    const cust = { id: 'legacy-retailer-01', customerCode: 'CUST-LOC-1' };
    getDatabaseConnection().prepare(`INSERT INTO Customer
      (id, shopId, customerCode, normalizedCustomerCode, name, normalizedName, customerType,
       phone, normalizedPhone, state, createdAt, updatedAt)
      VALUES (?, ?, ?, lower(?), 'Shivaji Retail', 'shivaji retail', 'RETAIL',
        NULL, NULL, 'Maharashtra', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
      .run(cust.id, shopId, cust.customerCode, cust.customerCode);
    const sup = new SupplierRepository().create({
      supplierCode: 'SUP-LOC-1',
      name: 'Maharashtra Oil Mills',
      state: 'Maharashtra',
      gstNumber: '27BBBBB2222B2Z2',
    });

    // Insert historical opening stock of 25 units in 52-migration schema before upgrade
    db.prepare(`INSERT INTO InventoryTransaction (id, shopId, branchId, productId, transactionType, quantity, unitCost, totalCost, reasonCode, occurredAt, postedAt, createdAt, updatedAt)
      VALUES ('hist-open-1', ?, ?, ?, 'OPENING', 25, 100, 2500, 'Pre-migration opening stock', ?, ?, ?, ?)`).run(shopId, legacyBranchId, prod.id, now, now, now, now);
    const shop = { id: shopId };

    // 2. Upgrade to 53-migration schema (including SL-01..04)
    closeDatabaseConnection();
    fs.cpSync(source, migrations, { recursive: true });
    assert.equal(await initializeDatabase(), true);
    const migratedRetailer = getDatabaseConnection().prepare('SELECT tdsRate, customerCode FROM Customer WHERE id = ?')
      .get(cust.id) as { tdsRate: number; customerCode: string };
    assert.equal(migratedRetailer.customerCode, cust.customerCode);
    assert.equal(migratedRetailer.tdsRate, 0, 'Existing retailers start with TDS disabled');
    const admin = loginCompany(1,'owner','OwnerPassword123!').user!;
    loginCompany(1, 'owner', 'OwnerPassword123!');

    const upgradedDb = getDatabaseConnection();
    const fkErrors = upgradedDb.prepare('PRAGMA foreign_key_check').all();
    eq(fkErrors.length, 0, 'No foreign key errors after SL migration');

    const mainBranch = new BranchRepository().getDefaultBranch(shop.id)!;
    const txRepo = new InventoryTransactionRepository(branchContextService.requireInventoryScope(1));
    eq(txRepo.currentStock(shop.id, prod.id), 25, 'Historical stock preserved identically after migration');

    // Clear historical 25 units so we can test the exact Section 5 reconciliation scenario cleanly
    const slService = new StockLocationService();
    const mainLocs = slService.list(null, { branchId: mainBranch.id });
    eq(mainLocs.length, 1, 'Main Branch starts with 1 default Main Godown');
    const branchAGodown1 = mainLocs[0];
    new InventoryService(branchContextService.requireInventoryScope(1, true)).postAdjustment({
      productId: prod.id,
      adjustmentType: 'ADJUSTMENT_OUT',
      quantity: 25,
      reason: 'Reset before Section 5 reconciliation test',
      stockLocationId: branchAGodown1.id,
    });

    // 3. Create Branch A extra locations + Branch B locations
    const branchAGodown2 = slService.create(admin.userId, admin.username, {
      branchId: mainBranch.id,
      code: 'MAIN-G2',
      name: 'Branch A Godown 2',
      locationType: 'GODOWN',
    });
    const branchADamaged = slService.create(admin.userId, admin.username, {
      branchId: mainBranch.id,
      code: 'MAIN-DMG',
      name: 'Branch A Damaged Location',
      locationType: 'DAMAGED_LOCATION',
    });
    const branchAReturn = slService.create(admin.userId, admin.username, {
      branchId: mainBranch.id,
      code: 'MAIN-RET',
      name: 'Branch A Return Location',
      locationType: 'RETURN_LOCATION',
    });

    // Duplicate code rejection
    assert.throws(() => slService.create(admin.userId, admin.username, {
      branchId: mainBranch.id,
      code: 'main-g2',
      name: 'Duplicate Code Test',
      locationType: 'GODOWN',
    }), /already exists/);
    passedAssertions++;

    // Branch B
    const branchB = new BranchRepository().create(shop.id, {
      code: 'BRB',
      name: 'Branch B',
      branchType: 'BRANCH',
    });
    const branchBGodown1 = slService.list(null, { branchId: branchB.id })[0];
    const branchBGodown2 = slService.create(admin.userId, admin.username, {
      branchId: branchB.id,
      code: 'BRB-G2',
      name: 'Branch B Godown 2',
      locationType: 'WAREHOUSE',
    });

    // 4. Mandatory Section 5 Reconciliation Scenario:
    // Branch A: Godown 1 = 500, Godown 2 = 200, Damaged = 20
    // Branch B: Godown 1 = 300, Godown 2 = 100
    branchContextService.selectBranch(1, mainBranch.id);
    const invA = new InventoryService(branchContextService.requireInventoryScope(1, true));
    invA.postOpeningStock({ productId: prod.id, quantity: 500, unitCost: 100, stockLocationId: branchAGodown1.id });
    invA.postOpeningStock({ productId: prod.id, quantity: 200, unitCost: 100, stockLocationId: branchAGodown2.id });
    invA.postOpeningStock({ productId: prod.id, quantity: 20, unitCost: 100, stockLocationId: branchADamaged.id });

    branchContextService.selectBranch(1, branchB.id);
    const invB = new InventoryService(branchContextService.requireInventoryScope(1, true));
    invB.postOpeningStock({ productId: prod.id, quantity: 300, unitCost: 100, stockLocationId: branchBGodown1.id });
    invB.postOpeningStock({ productId: prod.id, quantity: 100, unitCost: 100, stockLocationId: branchBGodown2.id });

    // Editing another branch's stocked location must not require inventory valuation.
    const beforeEdit=slService.getDetail(null,branchBGodown2.id);
    const productRow=beforeEdit.inventorySummary.find(item=>item.productId===prod.id);
    eq(productRow?.unitShortName,'PCS','Detail resolves product primary unit');
    eq(productRow?.onHandQuantity,100,'Detail reports the location stock');
    eq(slService.branchForWrite(null,branchBGodown2.id),branchB.id,'Company scope allows other branches');
    assert.throws(()=>slService.branchForWrite([branchAGodown1.id],branchBGodown2.id),/not assigned/);
    const changed=slService.update(admin.userId,admin.username,branchBGodown2.id,{
      description:'Updated warehouse',version:beforeEdit.location.version});
    eq(changed.description,'Updated warehouse','Stocked location description saved');
    eq(changed.branchId,branchB.id,'Edit preserves location ownership');
    assert.throws(()=>slService.update(admin.userId,admin.username,changed.id,
      {version:beforeEdit.location.version,name:'Stale edit'}),/modified elsewhere/);
    eq(slService.getDetail(null,changed.id).inventorySummary[0].onHandQuantity,100,'Edit preserves stock');

    // Check Branch A totals (Physical = 720, Sellable = 700)
    branchContextService.selectBranch(1, mainBranch.id);
    branchContextService.selectLocation(1, ALL_LOCATIONS_ID);
    const txA = new InventoryTransactionRepository(branchContextService.requireInventoryScope(1));
    eq(txA.currentStock(shop.id, prod.id), 720, 'Branch A physical stock = 720');
    eq(txA.currentSellableStock(shop.id, prod.id), 700, 'Branch A sellable stock = 700');

    // Reject write in ALL_LOCATIONS context
    assert.throws(() => branchContextService.requireInventoryScope(1, true), /individual stock location/);
    passedAssertions++;

    // Check Branch B totals (Physical = 400, Sellable = 400)
    branchContextService.selectBranch(1, branchB.id);
    branchContextService.selectLocation(1, ALL_LOCATIONS_ID);
    const txB = new InventoryTransactionRepository(branchContextService.requireInventoryScope(1));
    eq(txB.currentStock(shop.id, prod.id), 400, 'Branch B physical stock = 400');
    eq(txB.currentSellableStock(shop.id, prod.id), 400, 'Branch B sellable stock = 400');

    // Check Company consolidated totals (Physical = 1120, Sellable = 1100)
    branchContextService.selectBranch(1, ALL_BRANCHES_ID);
    assert.throws(() => branchContextService.requireInventoryScope(1, true), /individual branch/);
    passedAssertions++;
    const txCo = new InventoryTransactionRepository(branchContextService.requireInventoryScope(1));
    eq(txCo.currentStock(shop.id, prod.id), 1120, 'Company physical stock = 1,120');
    eq(txCo.currentSellableStock(shop.id, prod.id), 1100, 'Company sellable stock = 1,100');

    // Reject deactivation of location holding inventory
    assert.throws(() => slService.setActiveStatus(admin.userId, admin.username, branchAGodown2.id, false), /non-zero inventory/);
    passedAssertions++;

    // Reject normal sale from DAMAGED_LOCATION
    branchContextService.selectBranch(1, mainBranch.id);
    branchContextService.selectLocation(1, branchAGodown1.id);
    const godown1Scope = branchContextService.requireInventoryScope(1, true);
    const salesOrderSvc = new SalesOrderService();
    assert.throws(() => salesOrderSvc.preview({
      retailerCode: cust.customerCode,
      reference: 'SO-DMG-BLOCK',
      orderDate: '2026-12-10',
      stockLocationId: branchADamaged.id,
      lines: [{ productCode: prod.productCode, uom: 'PCS', quantity: 5 }],
    }, undefined, '2026-12-10', { branchScope: godown1Scope }), /cannot be used for sales/);
    passedAssertions++;

    // Backorder capture is allowed, but posting cannot borrow stock from another godown.
    const backorderInput = {
      retailerCode: cust.customerCode,
      reference: 'SO-INSUFF-G2',
      orderDate: '2026-12-10',
      stockLocationId: branchAGodown2.id,
      lines: [{ productCode: prod.productCode, uom: 'PCS', quantity: 250 }],
    };
    branchContextService.selectLocation(1, branchAGodown2.id);
    const scope = { branchScope: branchContextService.requireInventoryScope(1, true) };
    const invoiceCountBefore = (upgradedDb.prepare('SELECT COUNT(*) AS n FROM SalesInvoice').get() as {n:number}).n;
    const preview = salesOrderSvc.preview(backorderInput, undefined, backorderInput.orderDate, scope);
    eq(preview.lines[0].available, 200, 'Backorder quote uses selected godown stock only');
    const backorder = salesOrderSvc.save(backorderInput, undefined, admin.userId, admin.username, scope);
    eq(backorder.lines[0].quantity, 250, 'Original demand preserved');
    eq(salesOrderSvc.advance(backorder.id, 'CONFIRMED', admin.username, undefined, admin.userId, scope).status, 'CONFIRMED', 'Backorder can be confirmed');
    assert.throws(() => salesOrderSvc.advance(backorder.id, 'INVOICED', admin.username, undefined, admin.userId, scope), /Insufficient stock/);
    passedAssertions++;
    eq(salesOrderSvc.availableToBill(backorder.id,scope).quantities[0],200,'Auto-fill caps demand at selected warehouse stock');
    const afterBlocked = salesOrderSvc.get(backorder.id, scope);
    eq(afterBlocked.status, 'CONFIRMED', 'Failed full billing preserves confirmed order');
    eq(afterBlocked.invoiceId, null, 'Failed billing creates no linked invoice');
    eq((upgradedDb.prepare('SELECT COUNT(*) AS n FROM SalesInvoice').get() as {n:number}).n, invoiceCountBefore, 'Failed billing creates no invoice');
    eq(txA.currentStock(shop.id, prod.id, branchAGodown1.id), 500, 'Other godown untouched');
    eq(txA.currentStock(shop.id, prod.id, branchAGodown2.id), 200, 'Selected godown untouched');
    salesOrderSvc.advance(backorder.id, 'CANCELLED', admin.username, 'Backorder regression cleanup', admin.userId, scope);

    // Keep the downstream stock and ledger fixtures unchanged.
    upgradedDb.exec('SAVEPOINT split_invoice_test');
    try {
      const split = salesOrderSvc.save({...backorderInput, reference:'SO-SPLIT',
        lines:[{...backorderInput.lines[0],quantity:10}]},undefined,admin.userId,admin.username,scope);
      salesOrderSvc.advance(split.id,'CONFIRMED',admin.username,undefined,admin.userId,scope);
      const bill = (quantity:number,expectedCount:number) => salesOrderSvc.advance(split.id,'INVOICED',
        admin.username,undefined,admin.userId,scope,{expectedCount,quantities:[quantity]});
      const first = bill(4,0);
      eq(first.fulfillment?.lines[0].pending,6,'Remaining after first invoice');
      eq(first.status,'CONFIRMED','Partial order stays open');
      check(salesOrderSvc.list('',1,'BACKORDER',scope).some(o=>o.id===split.id),'Partial order in backorders');
      assert.throws(()=>bill(4,0),/Order changed/);
      assert.throws(()=>bill(7,1),/pending balance/);
      assert.throws(()=>salesOrderSvc.advance(split.id,'CANCELLED',admin.username,'test',admin.userId,scope),/Reconcile/);
      eq(txA.currentStock(shop.id,prod.id,branchAGodown2.id),196,'Rejected operations preserve stock');
      eq(salesOrderSvc.availableToBill(split.id,scope).quantities[0],6,'Auto-fill excludes billed units');
      upgradedDb.exec('SAVEPOINT return_and_close');
      try {
        const source = new SalesService(scope.branchScope).getDraft(first.linkedInvoices![0].id);
        const returns = new SalesReturnService(scope.branchScope);
        const draft = returns.saveDraft(shop.id,admin.username,{
          salesInvoiceId:source.invoice.id, stockLocationId:branchAReturn.id,
          returnDate:source.invoice.invoiceDate.slice(0,10),reason:'Return two',notes:'',
          refundMode:'ADJUST_OUTSTANDING',
          lines:[{salesInvoiceLineId:source.lines[0].id,returnedQty:2,itemCondition:'DAMAGED'}],
        });
        const line = ()=>salesOrderSvc.get(split.id,scope).fulfillment!.lines[0];
        eq(line().net,4,'Draft does not count');
        const posted=returns.post(shop.id,admin.username,draft.id,draft.version);
        eq(line().returned,2,'Posted returns linked to partial invoice');
        eq(line().net,2,'Net fulfilled excludes returns');
        eq(line().pending,6,'No replacement or automatic rebilling');
        returns.cancel(shop.id,admin.username,posted.id,'Reversal test',posted.version);
        eq(line().net,4,'Return cancellation restores net quantity');
        const close=(reason:string,history=1)=>salesOrderSvc.advance(split.id,'CANCELLED',admin.username,
          reason,admin.userId,scope,undefined,{active:1,history});
        assert.throws(()=>close(' '),/cancellation reason/);
        assert.throws(()=>close('Changed',2),/Order changed/);
        eq(close('No more required').fulfillment?.state,'PARTIAL_CLOSED','Close only outstanding balance');
        eq(line().cancelled,6,'Cancelled quantity preserved');
        eq(line().pending,0,'Closed balance cannot be billed');
        eq(line().invoiced,4,'Original invoice stays posted');
        eq(txA.currentStock(shop.id,prod.id,branchAGodown2.id),196,'Closing balance does not change stock');
        assert.throws(()=>bill(6,1),/Invalid order status/);
        check(!salesOrderSvc.list('',1,'BACKORDER',scope).some(o=>o.id===split.id),'Closed balance leaves backorders');
      } finally {
        upgradedDb.exec('ROLLBACK TO return_and_close; RELEASE return_and_close');
      }
      const last = bill(6,1);
      eq(last.status,'INVOICED','Final invoice closes order');
      eq(last.fulfillment?.invoiceCount,2,'Both invoices linked');
      eq(last.fulfillment?.lines[0].pending,0,'No balance left');
      eq(txA.currentStock(shop.id,prod.id,branchAGodown2.id),190,'Only selected quantities deducted');
      check(!salesOrderSvc.list('',1,'BACKORDER',scope).some(o=>o.id===split.id),'Completed order leaves backorders');
      const splitSales = new SalesService(scope.branchScope);
      const firstId = first.linkedInvoices![0].id;
      const original = splitSales.getDraft(firstId).invoice;
      const cancelFirst = (reason:string) => splitSales.cancelSale(firstId,reason,original.version,admin.username);
      assert.throws(()=>cancelFirst(' '),/REASON_REQUIRED/);
      cancelFirst('Incorrect quantity');
      assert.throws(()=>cancelFirst('Duplicate'),/ALREADY_CANCELLED/);
      const reopened = salesOrderSvc.get(split.id,scope);
      eq(reopened.status,'CONFIRMED','Split order reopened');
      eq(reopened.invoiceId,null,'Final pointer cleared');
      eq(reopened.fulfillment?.lines[0].pending,4,'Only cancelled units reopened');
      eq(reopened.fulfillment?.lines[0].invoiced,6,'Other invoice remains billed');
      eq(reopened.linkedInvoices?.length,2,'Original links retained');
      eq(txA.currentStock(shop.id,prod.id,branchAGodown2.id),194,'Only four restored');
      assert.throws(()=>bill(4,1),/Order changed/);
      const replaced = salesOrderSvc.advance(split.id,'INVOICED',admin.username,undefined,admin.userId,scope,
        {expectedCount:1,expectedHistoryCount:2,quantities:[4]});
      eq(replaced.fulfillment?.state,'FULL','Rebilling restores full status');
      eq(replaced.linkedInvoices?.length,3,'Replacement preserves history');
      for (const inv of replaced.linkedInvoices!.filter(i=>i.status==='POSTED')) {
        splitSales.cancelSale(inv.id,'Cancel remaining invoice',splitSales.getDraft(inv.id).invoice.version,admin.username);
      }
      const unbilled = salesOrderSvc.get(split.id,scope);
      eq(unbilled.fulfillment?.state,'UNBILLED','All split invoices cancelled');
      eq(unbilled.fulfillment?.lines[0].pending,10,'Original demand fully restored');
      eq(txA.currentStock(shop.id,prod.id,branchAGodown2.id),200,'Stock restored exactly once');
      eq(salesOrderSvc.advance(split.id,'CANCELLED',admin.username,'No longer required',admin.userId,scope).status,
        'CANCELLED','Separate order cancellation after all invoices reversed');
    } finally {
      upgradedDb.exec('ROLLBACK TO split_invoice_test; RELEASE split_invoice_test');
    }

    branchContextService.selectLocation(1, branchAGodown1.id);
    const salesScope = branchContextService.requireInventoryScope(1, true);
    assert.throws(() => salesOrderSvc.get(backorder.id, { branchScope: salesScope }), /Sales order was not found/);
    passedAssertions++;

    // Post a sale of 50 units from Branch A, Godown 1
    const order = salesOrderSvc.save({
      retailerCode: cust.customerCode,
      reference: 'SO-RECON-50',
      orderDate: '2026-12-10',
      stockLocationId: branchAGodown1.id,
      lines: [{ productCode: prod.productCode, uom: 'PCS', quantity: 50 }],
    }, undefined, admin.userId, admin.username, { branchScope: salesScope });
    const invoicedOrder = salesOrderSvc.advance(order.id, 'INVOICED', admin.username, undefined, admin.userId, { branchScope: salesScope });
    check(invoicedOrder.invoiceId, 'Order converted to posted invoice');

    // Verify post-sale balances
    eq(txA.currentStock(shop.id, prod.id, branchAGodown1.id), 450, 'Branch A Godown 1 = 450');
    eq(txA.currentStock(shop.id, prod.id, branchAGodown2.id), 200, 'Branch A Godown 2 = 200');
    eq(txA.currentStock(shop.id, prod.id, branchADamaged.id), 20, 'Branch A Damaged = 20');
    branchContextService.selectBranch(1, ALL_BRANCHES_ID);
    const txCoAfterSale = new InventoryTransactionRepository(branchContextService.requireInventoryScope(1));
    eq(txCoAfterSale.currentStock(shop.id, prod.id), 1070, 'Company physical stock = 1,070');
    eq(txCoAfterSale.currentSellableStock(shop.id, prod.id), 1050, 'Company sellable stock = 1,050');

    // Cancel the sale and verify all quantities return to original values
    branchContextService.selectBranch(1, mainBranch.id);
    branchContextService.selectLocation(1, branchAGodown2.id); // Switch location to prove cancellation restores ORIGINAL location!
    const salesSvc = new SalesService(branchContextService.requireInventoryScope(1, true));
    const postedInv = salesSvc.getDraft(invoicedOrder.invoiceId!).invoice;
    salesSvc.cancelSale(postedInv.id, 'Reconciliation cancellation test', postedInv.version, admin.username);

    const reopenedFull = salesOrderSvc.get(order.id,{branchScope:salesScope});
    eq(reopenedFull.status,'CONFIRMED','Single invoice cancellation reopens order');
    eq(reopenedFull.fulfillment?.lines[0].pending,50,'Full billing quantity restored');
    eq(txA.currentStock(shop.id, prod.id, branchAGodown1.id), 500, 'After cancel: Branch A Godown 1 restored to 500');
    eq(txA.currentStock(shop.id, prod.id, branchAGodown2.id), 200, 'After cancel: Branch A Godown 2 untouched at 200');
    branchContextService.selectBranch(1, ALL_BRANCHES_ID);
    const txCoAfterCancel = new InventoryTransactionRepository(branchContextService.requireInventoryScope(1));
    eq(txCoAfterCancel.currentStock(shop.id, prod.id), 1120, 'After cancel: Company physical stock = 1,120');
    eq(txCoAfterCancel.currentSellableStock(shop.id, prod.id), 1100, 'After cancel: Company sellable stock = 1,100');

    // 5. Purchase into Godown 2 & Cancel Purchase
    branchContextService.selectBranch(1, mainBranch.id);
    branchContextService.selectLocation(1, branchAGodown2.id);
    const purchSvc = new PurchaseService(branchContextService.requireInventoryScope(1, true));
    const draftP = purchSvc.createPurchaseDraft({
      supplierId: sup.id,
      stockLocationId: branchAGodown2.id,
      invoiceDate: '2026-12-10',
      lines: [{ productId: prod.id, quantity: 30, unitPrice: 100 }],
    });
    const postedP = purchSvc.postPurchase(draftP.invoice.id);
    eq(txA.currentStock(shop.id, prod.id, branchAGodown2.id), 230, 'Purchase added 30 to Godown 2 = 230');
    const posSearch = new POSProductSearchService(branchContextService.requireInventoryScope(1));
    eq(posSearch.searchPOSProducts({ shopId: shop.id, query: prod.productCode }).items.find(p => p.productId === prod.id)?.currentStock, 230, 'POS search reflects newly posted purchase in Godown 2 only');
    purchSvc.cancelPurchase(postedP.invoice.id, { reason: 'Wrong batch' });
    eq(txA.currentStock(shop.id, prod.id, branchAGodown2.id), 200, 'Purchase cancel restored Godown 2 = 200');

    // 6. Sales Return into RETURN_LOCATION & Cancel Return
    branchContextService.selectLocation(1, branchAGodown1.id);
    const posDraft = salesSvc.createDraftForPOS(shop.id, cust.id, admin.userId, branchAGodown1.id);
    const savedPos = salesSvc.saveDraftFromPOS(posDraft.id, {
      customerId: cust.id,
      invoiceDate: '2026-12-10',
      dueDate: '2026-12-10',
      invoiceDiscountType: 'NONE',
      invoiceDiscountValue: 0,
      notes: 'POS location test',
      lines: [{ productId: prod.id, quantity: 10, provisionalUnitPrice: 120, provisionalDiscountType: 'NONE', provisionalDiscountValue: 0 }],
    });
    const postedPos = salesSvc.postSale(posDraft.id, [{ paymentMode: 'CASH', amount: savedPos.cart.grandTotal }], savedPos.version);
    eq(txA.currentStock(shop.id, prod.id, branchAGodown1.id), 490, 'POS sale deducted 10 from Godown 1 = 490');

    const retSvc = new SalesReturnService(branchContextService.requireInventoryScope(1, true));
    const retDraft = retSvc.saveDraft(shop.id, admin.username, {
      salesInvoiceId: postedPos.invoice.id,
      stockLocationId: branchAReturn.id,
      returnDate: postedPos.invoice.invoiceDate.slice(0, 10),
      reason: 'Customer return',
      notes: '',
      refundMode: 'CASH',
      lines: [{ salesInvoiceLineId: postedPos.lines[0].id, returnedQty: 4, itemCondition: 'RESALEABLE' }],
    });
    const retPosted = retSvc.post(shop.id, admin.username, retDraft.id, retDraft.version);
    eq(txA.currentStock(shop.id, prod.id, branchAReturn.id), 4, 'Sales return restocked 4 into Return Location');
    retSvc.cancel(shop.id, admin.username, retPosted.id, 'Cancel return test', retPosted.version);
    eq(txA.currentStock(shop.id, prod.id, branchAReturn.id), 0, 'Cancel return reversed 4 from Return Location');

    // 7. Location-Restricted User Security
    manageDmsUsers(1, {
      action: 'create',
      username: 'loc_user',
      role: 'ORDER_CREATION',
      password: 'LocUserPass123!',
      profile: { roleTemplate: 'INVENTORY', assignedStockLocationsOnly: true },
      branchIds: [mainBranch.id],
      defaultBranchId: mainBranch.id,
      stockLocationIds: [branchAGodown2.id],
    });
    const locUser = loginCompany(2, 'loc_user', 'LocUserPass123!').user!;
    check(featureAccessAllowed(locUser, 'stockLocations.view'), 'Location user can view assigned stock locations');
    eq(featureAccessAllowed(locUser, 'stockLocations.create'), false, 'Location user cannot create stock locations');
    assert.throws(() => branchContextService.selectLocation(2, branchAGodown1.id), /not assigned/);
    passedAssertions++;
    assert.throws(() => branchContextService.selectLocation(2, ALL_LOCATIONS_ID), /restricted to assigned/);
    passedAssertions++;

    // 8. Report & Dashboard breakdown
    branchContextService.selectBranch(1, ALL_BRANCHES_ID);
    const report = new DmsReportRepository(branchContextService.requireInventoryScope(1)).overview(shop.id, postedPos.invoice.invoiceDate.slice(0, 10));
    check((report.locationStockBreakdown?.length ?? 0) >= 6, 'Dashboard includes location stock breakdown');
    check((report.sellableStockValue ?? 0) > 0 && (report.nonSellableStockValue ?? 0) > 0, 'Sellable & non-sellable stock values computed separately');

    // Atomic bulk adjustments at an explicitly selected authorized location.
    branchContextService.selectBranch(1,mainBranch.id);
    branchContextService.selectLocation(1,branchAGodown1.id);
    const bulkScope=branchContextService.requireInventoryScope(1);
    const bulkService=new InventoryService(bulkScope);
    const second=await new ProductService().createProduct({product:{productCode:'SKU-BULK-2',name:'Bulk test product',productType:'GOODS',primaryUnitId:unitId.id,taxRateId:taxId.id,trackInventory:true},barcodes:[],defaultPrice:{purchasePrice:10,sellingPrice:20,mrp:25}});
    const base={branchId:mainBranch.id,stockLocationId:branchAGodown2.id,adjustmentType:'ADJUSTMENT_IN' as const,reason:'Bulk fixture',occurredAt:new Date().toISOString()};
    const stockBefore=txA.currentStock(shop.id,prod.id,branchAGodown2.id);
    const countBefore=(getDatabaseConnection().prepare('SELECT COUNT(*) AS n FROM InventoryAdjustment').get() as {n:number}).n;
    assert.throws(()=>bulkService.postBulkAdjustment({...base,lines:[{productId:prod.id,quantity:5,unitCost:100},{productId:second.id,quantity:-1,unitCost:10}]}));
    eq(txA.currentStock(shop.id,prod.id,branchAGodown2.id),stockBefore,'Invalid second line rolls back all stock');
    eq((getDatabaseConnection().prepare('SELECT COUNT(*) AS n FROM InventoryAdjustment').get() as {n:number}).n,countBefore,'Invalid batch creates no header');
    const posted=bulkService.postBulkAdjustment({...base,lines:[{productId:prod.id,quantity:5,unitCost:100},{productId:second.id,quantity:5,unitCost:10}]});
    eq(posted[0].referenceId,posted[1].referenceId,'Shared adjustment header');
    eq(txA.currentStock(shop.id,prod.id,branchAGodown2.id),stockBefore+5,'Explicit location received stock');
    assert.throws(()=>bulkService.postBulkAdjustment({...base,stockLocationId:'unauthorized-location',lines:[{productId:prod.id,quantity:1,unitCost:100}]}));
    bulkService.postBulkAdjustment({...base,adjustmentType:'ADJUSTMENT_OUT',lines:[{productId:prod.id,quantity:5},{productId:second.id,quantity:5}]});
    eq(txA.currentStock(shop.id,prod.id,branchAGodown2.id),stockBefore,'Bulk out restores original stock');
    for(const adjustmentType of ['DAMAGE_OUT','EXPIRY_OUT','LOSS_OUT'] as const){
      bulkService.postBulkAdjustment({...base,lines:[{productId:second.id,quantity:1,unitCost:10}]});
      bulkService.postBulkAdjustment({...base,adjustmentType,lines:[{productId:second.id,quantity:1,expiryDate:'2026-12-15'}]});
      eq(txA.currentStock(shop.id,second.id,branchAGodown2.id),0,'Bulk '+adjustmentType+' deducts stock');
    }

    const movementRepo=new ReportWorkspaceRepository({...bulkScope,writeLocationId:branchAGodown2.id,locationIds:[branchAGodown2.id]});
    const day=base.occurredAt.slice(0,10);
    const history=movementRepo.read(shop.id,day,{report:'stock',view:'movement',dateFrom:day,dateTo:day,productId:second.id});
    assert.deepEqual(history.metrics.map(metric=>metric.value),[0,8,8,0]);
    check(history.lastPostedAt,'History exposes last posting');
    check(history.rows.length>1,'Multiple same-day movements');
    for(let i=1;i<history.rows.length;i++){
      eq(history.rows[i].values.opening,history.rows[i-1].values.closing,'Stock ledger continuity');
    }
    const movement=movementRepo.read(shop.id,day,{report:'stock',view:'movement-summary',dateFrom:day,dateTo:day,productId:second.id});
    eq(movement.totalRows,1,'One row per item');
    const m=movement.rows[0].values;
    eq(m.adjustIn,8,'Grouped adjustment in');eq(m.adjustOut,5,'Grouped adjustment out');
    eq(m.damage,1,'Grouped damage');eq(m.expiry,1,'Grouped expiry');eq(m.loss,1,'Grouped loss');
    eq(m.closing,0,'Closing balance reconciled');
    eq(Number(m.opening)+Number(m.totalIn)-Number(m.totalOut),Number(m.closing),'Movement reconciliation');
    eq(movementRepo.read(shop.id,day,{report:'stock',view:'movement-summary',dateFrom:day,dateTo:day,productId:second.id,movement:'WITHOUT'}).totalRows,0,'No movement filter');
    // 9. Backup, Restore & Restart Persistence
    const backupKey = await keyProvider.getKey();
    await new BackupService().createBackup(backupKey);
    await closeDatabaseConnection();
    await new RestoreService().restoreBackup(backupKey);
    assert.equal(await initializeDatabase(), true);
    loginCompany(1, 'owner', 'OwnerPassword123!');
    branchContextService.selectBranch(1, mainBranch.id);
    const txAfterRestore = new InventoryTransactionRepository(branchContextService.requireInventoryScope(1));
    eq(txAfterRestore.currentStock(shop.id, prod.id, branchAGodown1.id), 490, 'Restart & restore preserved Godown 1 stock (490)');
    eq(txAfterRestore.currentStock(shop.id, prod.id, branchAGodown2.id), 200, 'Restart & restore preserved Godown 2 stock (200)');

    console.log(`STOCK LOCATION MANAGEMENT E2E PASS (${passedAssertions} assertions verified)`);
  } finally {
    closeDatabaseConnection();
    process.chdir(initialDirectory);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

void main();

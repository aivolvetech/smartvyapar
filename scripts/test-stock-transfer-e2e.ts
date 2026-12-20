import './mock-electron';
import {StockTransferService} from '../electron/services/stock-transfer.service';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BackupService } from '../electron/database/backup/backup.service';
import { RestoreService } from '../electron/database/backup/restore.service';
import { closeDatabaseConnection, getDatabaseConnection } from '../electron/database/database-connection';
import { initializeDatabase } from '../electron/database/database-initializer';
import { BranchRepository } from '../electron/database/repositories/branch.repository';
import { ReportWorkspaceRepository } from '../electron/database/repositories/report-workspace.repository';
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
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-stock-transfer-test-'));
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


    await closeDatabaseConnection();
    fs.cpSync(source,migrations,{recursive:true});
    assert.equal(await initializeDatabase(),true);
    const migratedRetailer = getDatabaseConnection().prepare('SELECT tdsRate, customerCode FROM Customer WHERE id = ?')
      .get(cust.id) as { tdsRate: number; customerCode: string };
    assert.equal(migratedRetailer.customerCode, cust.customerCode);
    assert.equal(migratedRetailer.tdsRate, 0, 'Existing retailers start with TDS disabled');
    const admin = loginCompany(1,'owner','OwnerPassword123!').user!;
    const mainBranch=new BranchRepository().getDefaultBranch(shop.id)!;
    const locations=new StockLocationService();
    const from=locations.list(null,{branchId:mainBranch.id})[0];
    const to=locations.create(admin.userId,admin.username,{branchId:mainBranch.id,code:'TRANSFER-DEST',name:'Transfer Destination',locationType:'GODOWN'});
    const scope={branchIds:[mainBranch.id],writeBranchId:mainBranch.id,locationIds:[from.id,to.id]};
    const ledger=new InventoryTransactionRepository(scope);
    const actor={id:admin.userId,name:admin.username};
    const transfer=new StockTransferService(shop.id,scope,actor);
    const stock=(location:string)=>ledger.currentStock(shop.id,prod.id,location);
    eq(stock(from.id),25,'historical source stock preserved');
    eq(stock(to.id),0,'destination initially empty');
    const input={sourceLocationId:from.id,destinationLocationId:to.id,reason:'Test replenishment',lines:[{productId:prod.id,quantity:10}]};
    assert.throws(()=>transfer.create({...input,destinationLocationId:from.id}),/must differ/);
    assert.throws(()=>transfer.create({...input,lines:[{productId:prod.id,quantity:0}]}),/Invalid transfer quantity/);
    assert.throws(()=>new StockTransferService(shop.id,{...scope,locationIds:[from.id]},actor).create(input),/not authorized/);
    const over=transfer.create({...input,lines:[{productId:prod.id,quantity:26}]});
    assert.throws(()=>transfer.confirm(over.id,over.version),/Insufficient stock/);
    const cancelled=transfer.cancel(over.id,over.version,'Test cancellation');
    eq(cancelled.status,'CANCELLED','draft cancellation');
    eq(transfer.listLocations().length,2,'eligible locations');
    eq(transfer.searchProducts(from.id,'SKU-LOC-1')[0].available,25,'source product lookup');
    eq(transfer.stock(from.id,[prod.id])[0].available,25,'exact stock lookup');
    const csv=transfer.csv(from.id,'ProductCode,Quantity\nSKU-LOC-1,10\nUNKNOWN,2\nSKU-LOC-1,3\nSKU-LOC-1,0');
    eq(csv.rows.filter(r=>!r.error&&r.product).length,1,'CSV accepts valid rows only');
    eq(csv.rows.filter(r=>r.error).length,3,'CSV unknown duplicate zero rejected');
    eq(csv.rows.filter(r=>r.error&&r.product).length,0,'invalid CSV rows never expose product DTO');
    eq(csv.rows.find(r=>!r.error)?.product?.available,25,'valid CSV row includes source stock');
    assert.throws(()=>transfer.csv(from.id,'Bad,Header\nSKU-LOC-1,1'),/columns/);
    assert.throws(()=>new StockTransferService(shop.id,{...scope,locationIds:[to.id]},actor).csv(from.id,'ProductCode,Quantity\nSKU-LOC-1,1'),/not authorized/);
    const original=transfer.create({...input,lines:[{productId:prod.id,quantity:8}]});
    const draft=transfer.edit(original.id,original.version,input);
    eq(draft.id,original.id,'draft edit preserves identity');
    eq(draft.lines[0].quantity,10,'edited quantity');
    eq(draft.events.some(e=>e.action==='EDIT'),true,'edit audit exists');
    assert.throws(()=>transfer.edit(original.id,original.version,input),/version changed/);
    assert.throws(()=>transfer.edit(draft.id,draft.version,{...input,lines:[{productId:prod.id,quantity:0}]}),/Invalid transfer quantity/);
    eq(transfer.get(draft.id).lines[0].quantity,10,'invalid edit rolls back');
    eq(transfer.list(1,draft.transferNumber,'DRAFT').total,1,'filtered list');
    eq(new StockTransferService(shop.id,{...scope,locationIds:[from.id]},actor).list(1).total,0,'list hides unauthorized endpoint');
    eq(stock(from.id),25,'draft has no stock impact');
    const confirmed=transfer.confirm(draft.id,draft.version);
    eq(stock(from.id),25,'confirmation has no stock impact');
    assert.throws(()=>transfer.edit(confirmed.id,confirmed.version,input),/version changed/);
    const sent=transfer.dispatch(confirmed.id,confirmed.version);
    assert.throws(()=>transfer.cancel(sent.id,sent.version,'Invalid cancel'),/version changed/);
    eq(stock(from.id),15,'dispatch deducts source');
    eq(stock(to.id),0,'dispatch does not add destination');
    assert.throws(()=>transfer.dispatch(sent.id,confirmed.version),/version changed/);
    const lineId=sent.lines[0].id;
    assert.throws(()=>transfer.receive(sent.id,sent.version,[{lineId,quantity:11}]),/exceeds/);
    eq(stock(to.id),0,'failed receipt rolls back');
    const partial=transfer.receive(sent.id,sent.version,[{lineId,quantity:4}]);
    eq(partial.status,'PARTIALLY_RECEIVED','partial status');
    eq(stock(to.id),4,'partial destination stock');
    eq(ledger.currentSellableStock(shop.id,prod.id,to.id),4,'partial transfer available to sales at destination');
    eq(stock(from.id)+stock(to.id)+partial.lines[0].quantity-partial.lines[0].received,25,'stock including transit conserved');
    assert.throws(()=>transfer.receive(sent.id,sent.version,[{lineId,quantity:4}]),/version changed/);
    const complete=transfer.receive(partial.id,partial.version,[{lineId,quantity:6}]);
    eq(complete.status,'COMPLETED','completed status');
    eq(stock(from.id)+stock(to.id),25,'completed total conserved');
    eq(stock(to.id),10,'destination received full amount');
    eq(ledger.currentSellableStock(shop.id,prod.id,to.id),10,'completed transfer available to sales at destination');
    eq(ledger.currentSellableStock(shop.id,prod.id,from.id),15,'source sale availability after dispatch');
    eq(getDatabaseConnection().prepare('PRAGMA foreign_key_check').all().length,0,'foreign keys valid');
    await closeDatabaseConnection();
    assert.equal(await initializeDatabase(),true);
    eq(transfer.get(complete.id).status,'COMPLETED','restart preserves status');
    eq(stock(to.id),10,'restart preserves destination stock');
    eq(transfer.report(1,complete.transferNumber,'HISTORY').total,1,'history report');
    const reversed=transfer.reverse(complete.id,complete.version,'Physically returned all goods');
    eq(reversed.status,'REVERSED','completed reversal');
    eq(stock(from.id),25,'reversal restores source');
    eq(stock(to.id),0,'reversal removes destination receipt');
    assert.throws(()=>transfer.reverse(complete.id,complete.version,'Duplicate'),/version changed/);
    const d2=transfer.create(input),c2=transfer.confirm(d2.id,d2.version),s2=transfer.dispatch(c2.id,c2.version);
    eq(transfer.report(1,s2.transferNumber,'TRANSIT').items[0].inTransit,10,'transit report');
    const issue=transfer.discrepancy(s2.id,s2.version,s2.lines[0].id,2,'SHORTAGE','Count mismatch');
    eq(transfer.report(1,s2.transferNumber,'DISCREPANCY').total,1,'discrepancy report');
    eq(stock(from.id),15,'discrepancy does not post stock');
    assert.throws(()=>transfer.reverse(issue.id,issue.version,'Return'),/discrepancy/);
    assert.throws(()=>transfer.receive(issue.id,issue.version,[{lineId:issue.lines[0].id,quantity:9}]),/exceeds/);
    const settled=transfer.settle(issue.id,issue.version,issue.discrepancies[0].id,'APPROVE','Confirmed missing goods');
    eq(settled.lines[0].settled,2,'approved shortage settles transit');
    eq(stock(from.id),15,'shortage not deducted twice');
    eq(transfer.report(1,s2.transferNumber,'TRANSIT').items[0].inTransit,8,'transit after shortage');
    assert.throws(()=>transfer.settle(settled.id,settled.version,issue.discrepancies[0].id,'APPROVE','Duplicate'),/already decided/);
    const closed=transfer.receive(settled.id,settled.version,[{lineId:settled.lines[0].id,quantity:8}]);
    eq(closed.status,'COMPLETED','shortage plus receipt completes transfer');
    eq(stock(to.id),8,'received stock excludes shortage');
    const d3=transfer.create({...input,lines:[{productId:prod.id,quantity:5}]}),c3=transfer.confirm(d3.id,d3.version),s3=transfer.dispatch(c3.id,c3.version);
    eq(transfer.reverse(s3.id,s3.version,'Returned before receipt').status,'REVERSED','dispatched reversal');
    eq(stock(from.id),15,'dispatched reversal restores stock');
    const d4=transfer.create({...input,lines:[{productId:prod.id,quantity:5}]}),c4=transfer.confirm(d4.id,d4.version),s4=transfer.dispatch(c4.id,c4.version),p4=transfer.receive(s4.id,s4.version,[{lineId:s4.lines[0].id,quantity:2}]);
    eq(transfer.reverse(p4.id,p4.version,'Returned partial and transit').status,'REVERSED','partial reversal');
    eq(stock(from.id),15,'partial reversal source restored');
    eq(stock(to.id),8,'partial reversal destination restored');
    eq(transfer.report(1,'','REVERSAL').total,3,'reversal report');
    // Cross-branch and damage receipt use actual branch/location records and separate ledger scopes.
    const branchRepo=new BranchRepository(),profile={gstNumber:'27ABCDE1234F1Z5',stateCode:'27'};
    branchRepo.update(shop.id,mainBranch.id,{profile});
    const second=branchRepo.create(shop.id,{code:'XFER-B2',name:'Transfer Branch Two',profile});
    const third=branchRepo.create(shop.id,{code:'XFER-B3',name:'Different Registration',profile:{gstNumber:'29ABCDE1234F1Z5',stateCode:'29'}});
    const dest=locations.create(admin.userId,admin.username,{branchId:second.id,code:'XFER-B2-G',name:'Branch Two Godown',locationType:'GODOWN'});
    const damage=locations.create(admin.userId,admin.username,{branchId:second.id,code:'XFER-B2-D',name:'Branch Two Damage',locationType:'DAMAGED_LOCATION'});
    const other=locations.create(admin.userId,admin.username,{branchId:third.id,code:'XFER-B3-G',name:'Branch Three Godown',locationType:'GODOWN'});
    const crossScope={branchIds:[mainBranch.id,second.id,third.id],writeBranchId:null,locationIds:[from.id,to.id,dest.id,damage.id,other.id]};
    const cross=new StockTransferService(shop.id,crossScope,actor);
    const destinationLedger=new InventoryTransactionRepository({branchIds:[second.id],writeBranchId:second.id,locationIds:[dest.id,damage.id]});
    const crossInput={...input,destinationLocationId:dest.id,lines:[{productId:prod.id,quantity:6}]};
    assert.throws(()=>transfer.create(crossInput),/not authorized/);
    assert.throws(()=>cross.create({...crossInput,destinationLocationId:other.id}),/GSTIN/);
    const cd=cross.create(crossInput),cc=cross.confirm(cd.id,cd.version),cs=cross.dispatch(cc.id,cc.version);
    eq(stock(from.id),9,'cross branch source dispatch');
    eq(destinationLedger.currentStock(shop.id,prod.id,dest.id),0,'cross branch transit not on hand');
    assert.throws(()=>transfer.get(cs.id),/unavailable/);
    eq(transfer.report(1,cs.transferNumber,'HISTORY').total,0,'cross branch report scope isolation');
    assert.throws(()=>destinationLedger.create({shopId:shop.id,productId:prod.id,stockLocationId:dest.id,transactionType:'TRANSFER_IN',quantity:1,unitCost:100,referenceType:'STOCK_TRANSFER',referenceId:'missing',reasonCode:'TRANSFER_RECEIPT'}),/matching transfer/);
    assert.throws(()=>destinationLedger.create({shopId:shop.id,productId:prod.id,stockLocationId:dest.id,transactionType:'TRANSFER_OUT',quantity:-1,unitCost:100,referenceType:'STOCK_TRANSFER',referenceId:cs.id,reasonCode:'TRANSFER_DISPATCH'}),/matching transfer/);
    eq(destinationLedger.currentStock(shop.id,prod.id,dest.id),0,'invalid transfer ledger writes rolled back');
    const cr=cross.receive(cs.id,cs.version,[{lineId:cs.lines[0].id,quantity:3}]);
    eq(destinationLedger.currentSellableStock(shop.id,prod.id,dest.id),3,'cross branch receipt sellable stock');
    const reported=cross.discrepancy(cr.id,cr.version,cr.lines[0].id,2,'DAMAGE','Physical damage');
    eq(cross.damageLocations(reported.id).some(l=>l.id===damage.id),true,'authorized damage location');
    assert.throws(()=>cross.settle(reported.id,reported.version,reported.discrepancies[0].id,'APPROVE','Invalid destination',dest.id),/non-sellable/);
    assert.throws(()=>cross.settle(reported.id,reported.version,reported.discrepancies[0].id,'APPROVE','Invalid branch',other.id),/non-sellable/);
    assert.throws(()=>cross.receive(reported.id,reported.version,[{lineId:reported.lines[0].id,quantity:2}]),/exceeds/);
    const approved=cross.settle(reported.id,reported.version,reported.discrepancies[0].id,'APPROVE','Physical verification',damage.id);
    eq(destinationLedger.currentStock(shop.id,prod.id,damage.id),2,'damaged stock posted');
    eq(destinationLedger.currentSellableStock(shop.id,prod.id,damage.id),0,'damaged stock excluded from sale');
    eq(approved.lines[0].settled,2,'damage settlement quantity');
    const missing=cross.discrepancy(approved.id,approved.version,approved.lines[0].id,1,'SHORTAGE','Count under review');
    const rejected=cross.settle(missing.id,missing.version,missing.discrepancies.find(d=>d.status==='PENDING')!.id,'REJECT','Goods located');
    eq(rejected.lines[0].settled,2,'rejected issue leaves settlement unchanged');
    const done=cross.receive(rejected.id,rejected.version,[{lineId:rejected.lines[0].id,quantity:1}]);
    eq(done.status,'COMPLETED','cross branch completes after damage and rejection');
    eq(destinationLedger.currentSellableStock(shop.id,prod.id,dest.id),4,'destination only good stock sellable');
    eq(cross.report(1,done.transferNumber,'TRANSIT').total,0,'completed transfer excluded from transit');
    eq(stock(from.id)+stock(to.id)+destinationLedger.currentStock(shop.id,prod.id,dest.id)+destinationLedger.currentStock(shop.id,prod.id,damage.id),23,'company physical stock conserved after previous shortage');
    eq(getDatabaseConnection().prepare('PRAGMA foreign_key_check').all().length,0,'cross branch foreign keys valid');
    await closeDatabaseConnection();
    assert.equal(await initializeDatabase(),true);
    eq(cross.get(done.id).status,'COMPLETED','cross branch status persisted');
    eq(destinationLedger.currentStock(shop.id,prod.id,damage.id),2,'damage stock persisted');
    const reportRepo=new ReportWorkspaceRepository(crossScope),today=new Date().toISOString().slice(0,10);
    const report=reportRepo.read(shop.id,today,{report:'stock',view:'location',productId:prod.id},true);
    const damaged=report.rows.find(r=>r.values.location===damage.name);
    eq(damaged?.values.closing,2,'location report damaged on hand');
    eq(damaged?.values.available,0,'location report damaged not sellable');
    const destinationReport=new ReportWorkspaceRepository({branchIds:[second.id],writeBranchId:null,locationIds:[dest.id]});
    const onlyDest=destinationReport.read(shop.id,today,{report:'stock',view:'location',productId:prod.id},true);
    eq(onlyDest.rows.length,1,'report scope only destination location');
    eq(onlyDest.rows[0].values.available,4,'destination report sellable balance');
    eq(reportRepo.read(shop.id,today,{report:'stock-transfer',view:'register',search:done.transferNumber},true).totalRows,1,'transfer report register integrated');
    eq(destinationReport.read(shop.id,today,{report:'stock-transfer',view:'register',search:done.transferNumber},true).totalRows,0,'transfer report both endpoints scope');
    const dashboard=new DmsReportRepository(crossScope).overview(shop.id,today,{dateRange:'today'});
    eq(dashboard.inventoryValue,report.totals.value,'dashboard matches recorded stock report');
    eq(new DmsReportRepository(crossScope).overview(shop.id,today,{dateRange:'today',location:dest.id}).inventoryValue,onlyDest.totals.value,'dashboard selected location valuation');
    assert.throws(()=>new DmsReportRepository({branchIds:[second.id],writeBranchId:null,locationIds:[dest.id]}).overview(shop.id,today,{location:from.id}),/authorized scope/);
    console.log('Stock transfer backend integration PASS: '+passedAssertions+' counted checks plus rejection assertions');
  } finally {
    await closeDatabaseConnection();
    process.chdir(initialDirectory);
    fs.rmSync(workspace,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import './mock-electron';
import { initializeDatabase } from '../electron/database/database-initializer';
import { closeDatabaseConnection } from '../electron/database/database-connection';
import { ShopRepository } from '../electron/database/repositories/shop.repository';
import { BranchRepository } from '../electron/database/repositories/branch.repository';
import { SupplierRepository } from '../electron/database/repositories/supplier.repository';
import { PurchaseInvoiceRepository } from '../electron/database/repositories/purchase-invoice.repository';
import { PurchaseService } from '../electron/services/purchase.service';
import { SupplierLedgerRepository } from '../electron/database/repositories/supplier-ledger.repository';
import { PurchaseReportRepository } from '../electron/database/repositories/purchase-report.repository';

async function main() {
  const original=process.cwd();
  const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'sv-purchase-scope-'));
  try {
    fs.cpSync(path.resolve(__dirname,'../prisma/migrations'),path.join(workspace,'prisma/migrations'),{recursive:true});
    process.chdir(workspace);
    process.env.SMART_VYAPAR_TEST='true';
    assert(await initializeDatabase());
    const shop=new ShopRepository().createShop({name:'Purchase scope fixture',phone:'9000000000',address:'Test'});
    const branches=new BranchRepository();
    const main=branches.ensureMainBranchForShop(shop.id);
    const remote=branches.create(shop.id,{code:'REMOTE',name:'Remote branch'});
    const supplier=new SupplierRepository().create({supplierCode:'SUP',name:'Test supplier'});
    const legacy=new PurchaseInvoiceRepository();
    const remoteRepo=new PurchaseInvoiceRepository({branchIds:[remote.id],writeBranchId:remote.id});
    const allRepo=new PurchaseInvoiceRepository({branchIds:[main.id,remote.id],writeBranchId:null});
    const draft={shopId:shop.id,supplierId:supplier.id,purchaseNumber:'SCOPE-001',invoiceDate:'2026-12-09',invoiceDiscountType:'NONE' as const,invoiceDiscountValue:0};
    const p=legacy.createDraft(draft);
    assert.equal(p.branchId,main.id);
    assert.equal(remoteRepo.findById(p.id),null);
    const filter={page:1,pageSize:25,sortBy:'invoiceDate' as const,sortDirection:'DESC' as const};
    assert.equal(remoteRepo.list(filter).pagination.totalItems,0);
    assert.equal(allRepo.list(filter).pagination.totalItems,1);
    assert.throws(()=>remoteRepo.deleteDraft(p.id));
    assert.throws(()=>allRepo.deleteDraft(p.id));
    assert.throws(()=>remoteRepo.createDraft({...draft,purchaseNumber:'SCOPE-002'}),/historical branch/);
    assert.throws(()=>new PurchaseService({branchIds:[remote.id],writeBranchId:remote.id}).postPurchase(p.id),/not enabled/);
    assert.equal(legacy.findById(p.id)?.status,'DRAFT');
    const remoteScope={branchIds:[remote.id],writeBranchId:remote.id};
    const allScope={branchIds:[main.id,remote.id],writeBranchId:null};
    const ledger=new SupplierLedgerRepository();
    const entry=ledger.create({supplierId:supplier.id,shopId:shop.id,entryType:'OPENING_BALANCE',referenceType:'SUPPLIER_OPENING',referenceId:supplier.id,creditAmount:500});
    assert.equal(entry.branchId,main.id);
    assert.equal(new SupplierLedgerRepository(remoteScope).findById(entry.id),null);
    assert.equal(new SupplierLedgerRepository(remoteScope).outstanding(supplier.id).outstanding,0);
    assert.equal(new SupplierLedgerRepository(allScope).outstanding(supplier.id).outstanding,500);
    assert.equal(new SupplierRepository(remoteScope).findById(supplier.id)?.outstanding,0);
    assert.equal(new SupplierRepository(allScope).findById(supplier.id)?.outstanding,500);
    assert.equal(new PurchaseReportRepository(remoteScope).dashboardSummary(shop.id).draftPurchases,0);
    assert.equal(new PurchaseReportRepository(allScope).dashboardSummary(shop.id).supplierOutstanding,500);
    assert.throws(()=>new SupplierLedgerRepository(allScope).create({supplierId:supplier.id,shopId:shop.id,entryType:'ADJUSTMENT',referenceType:'TEST',referenceId:'test',creditAmount:1}));
    console.log('PASS: purchase repository and ledger branch scoping, supplier balances, dashboard totals, consolidated reads and write restrictions.');
  } finally {
    try { await closeDatabaseConnection(); } finally { process.chdir(original); }
    fs.rmSync(workspace,{recursive:true,force:true,maxRetries:8,retryDelay:250});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

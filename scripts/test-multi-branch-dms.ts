import { sum as reportMoneySum } from '../electron/database/repositories/report-queries';
import './mock-electron';
import { manageCustomRoles } from '../electron/services/feature-control.service';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';
import type { POSDraftViewModel } from '../shared/types/pos';
import type { SalesInvoiceDetail } from '../shared/models/sales';
import { IPC_CHANNELS } from '../shared/types/ipc';
import { REPORT_VIEWS, type ReportId } from '../shared/models/report-workspace';
import { CustomerLedgerService } from '../electron/services/customer-ledger.service';
import { BackupService } from '../electron/database/backup/backup.service';
import { RestoreService } from '../electron/database/backup/restore.service';
import { closeDatabaseConnection, getDatabaseConnection } from '../electron/database/database-connection';
import { initializeDatabase } from '../electron/database/database-initializer';
import { AccountsRepository } from '../electron/database/repositories/accounts.repository';
import { BranchRepository } from '../electron/database/repositories/branch.repository';
import { DmsReportRepository } from '../electron/database/repositories/dms-report.repository';
import { ReportWorkspaceRepository } from '../electron/database/repositories/report-workspace.repository';
import { ShopRepository } from '../electron/database/repositories/shop.repository';
import { SupplierRepository } from '../electron/database/repositories/supplier.repository';
import { WindowsDpapiKeyProvider } from '../electron/security/windows-dpapi-key-provider';
import { ALL_BRANCHES_ID, branchContextService } from '../electron/services/branch-context.service';
import { CommercialNoteService } from '../electron/services/commercial-note.service';
import { CustomerService } from '../electron/services/customer.service';
import { DataExportService } from '../electron/services/data-export.service';
import { DmsBankingService } from '../electron/services/dms-banking.service';
import { changeCompanyPassword, getDmsSession, loginCompany, manageDmsUsers, setupCompanyAdministrator } from '../electron/services/dms-session.service';
import { InventoryService } from '../electron/services/inventory.service';
import { ProductService } from '../electron/services/product.service';
import { PurchaseService } from '../electron/services/purchase.service';
import { SalesOrderService } from '../electron/services/sales-order.service';
import { SalesReturnService } from '../electron/services/sales-return.service';
import { SalesService } from '../electron/services/sales.service';

async function main() {
  const initialDirectory = process.cwd();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-two-branch-dms-'));
  const source = path.join(initialDirectory, 'prisma', 'migrations');
  const migrations = path.join(workspace, 'prisma', 'migrations');
  const activation = '20261210000100_sales_branch_activation';
  try {
    fs.cpSync(source, migrations, { recursive: true, filter: entry => !/^\d{14}_/.test(path.basename(entry)) || path.basename(entry) < activation });
    process.chdir(workspace);
    process.env.SMART_VYAPAR_TEST = 'true';
    assert(await initializeDatabase());
    const shop = new ShopRepository().createShop({
      name: 'Branch integration company', phone: '9000000000', address: 'Pune, Maharashtra', gstNumber: '27AAAAA1111A1Z1',
    });
    const branches = new BranchRepository();
    const mainBranch = branches.ensureMainBranchForShop(shop.id);
    const remote = branches.create(shop.id, { code: 'B', name: 'Location B', profile: { gstNumber: '29AAAAA1111A1Z1', stateCode: '29' } });
    // This fixture intentionally precedes the TDS migration. Use only historical columns.
    const customer = { id: 'legacy-retailer-01', customerCode: 'RETAILER' };
    getDatabaseConnection().prepare(`INSERT INTO Customer
      (id, shopId, customerCode, normalizedCustomerCode, name, normalizedName, customerType,
       phone, normalizedPhone, state, createdAt, updatedAt)
      VALUES (?, ?, ?, lower(?), 'Shared Retailer', 'shared retailer', 'RETAIL',
        '9000000001', '9000000001', 'Maharashtra', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
      .run(customer.id, shop.id, customer.customerCode, customer.customerCode);
    const supplier = new SupplierRepository().create({ supplierCode: 'SUPPLIER', name: 'Shared Supplier', state: 'Maharashtra', gstNumber: '27BBBBB2222B2Z2' });
    const tax = getDatabaseConnection().prepare('SELECT id FROM TaxRate WHERE rate=18 AND isActive=1 LIMIT 1').get() as { id: string };
    assert(tax, 'Fixture requires the seeded 18% GST rate');
    const product = await new ProductService().createProduct({
      product: { productCode: 'BR-SALE', name: 'Shared Product', primaryUnitId: 'uom-pcs', productType: 'GOODS', trackInventory: true, taxRateId: tax.id },
      barcodes: [], defaultPrice: { purchasePrice: 100, sellingPrice: 150, mrp: 200 },
    });
    getDatabaseConnection().prepare(`INSERT INTO SalesOrder (id, shopId, customerId, reference, orderDate, status, totalPaise)
      VALUES ('historical-order', ?, ?, 'HISTORICAL', '2026-01-01', 'CANCELLED', 1000)`).run(shop.id, customer.id);
    await closeDatabaseConnection();
    fs.cpSync(source, migrations, { recursive: true });
    assert(await initializeDatabase());
    const migratedRetailer = getDatabaseConnection().prepare('SELECT tdsRate, customerCode FROM Customer WHERE id = ?')
      .get(customer.id) as { tdsRate: number; customerCode: string };
    assert.equal(migratedRetailer.customerCode, customer.customerCode);
    assert.equal(migratedRetailer.tdsRate, 0, 'Existing retailers start with TDS disabled');
    assert.equal(new SalesOrderService().get('historical-order').branchId, mainBranch.id);
    const owner = setupCompanyAdministrator(1, 'owner', 'Integration-Owner-Password!').user!;
    // Isolated test credentials; confirm reset, forced change, and self-reset session invalidation.
    manageDmsUsers(1,{action:'create',username:'reset_fixture',role:'ADMIN',password:'Fixture-Initial-Password!'});
    assert.equal(loginCompany(80,'reset_fixture','Fixture-Initial-Password!').user?.mustChangePassword,true);
    changeCompanyPassword(80,'Fixture-Initial-Password!','Fixture-First-Permanent!');
    manageDmsUsers(1,{action:'reset',username:'reset_fixture',password:'Fixture-Temporary-Reset!'});
    assert.equal(getDmsSession(80).user,null);
    assert.throws(()=>loginCompany(80,'reset_fixture','Fixture-First-Permanent!'),/Invalid login/);
    assert.equal(loginCompany(80,'reset_fixture','Fixture-Temporary-Reset!').user?.mustChangePassword,true);
    assert.equal(changeCompanyPassword(80,'Fixture-Temporary-Reset!','Fixture-Second-Permanent!').user?.mustChangePassword,false);
    manageDmsUsers(80,{action:'reset',username:'reset_fixture',password:'Fixture-Self-Reset!'});
    assert.equal(getDmsSession(80).user,null);
    assert.equal(loginCompany(80,'reset_fixture','Fixture-Self-Reset!').user?.mustChangePassword,true);
    changeCompanyPassword(80,'Fixture-Self-Reset!','Fixture-Final-Permanent!');
    const orders = new SalesOrderService();
    const date = new Date().toISOString().slice(0, 10);

    function postBranch(branchId: string, label: string, quantity: number) {
      branchContextService.selectBranch(1, branchId);
      const scope = branchContextService.requireInventoryScope(1, true);
      const purchase = new PurchaseService(scope);
      const document = purchase.createPurchaseDraft({
        supplierId: supplier.id, supplierInvoiceNumber: label, invoiceDate: date,
        lines: [{ productId: product.id, quantity, unitPrice: 100, mrp: 200 }],
      }).invoice;
      purchase.postPurchase(document.id);
      const orderScope = { branchScope: scope };
      const input = {
        retailerCode: customer.customerCode, reference: label, orderDate: date, placeOfSupply: '27',
        lines: [{ productCode: product.productCode, uom: 'PCS', quantity: 2 }],
      };
      const draft = orders.save(input, undefined, owner.userId, owner.username, orderScope);
      assert.equal(draft.branchId, branchId);
      const edited = orders.save({ ...input, notes: 'Edited in branch' }, draft.id, owner.userId, owner.username, orderScope);
      assert.equal(edited.notes, 'Edited in branch');
      const confirmed = orders.advance(draft.id, 'CONFIRMED', owner.username, undefined, owner.userId, orderScope);
      assert.equal(confirmed.status, 'CONFIRMED');
      const posted = orders.advance(draft.id, 'INVOICED', owner.username, undefined, owner.userId, orderScope);
      const sales = new SalesService(scope);
      const detail = sales.getDraft(posted.invoiceId!);
      assert.equal(detail.invoice.branchId, branchId);
      assert.equal(detail.invoice.grandTotal * 100, confirmed.totalPaise);
      if (branchId === mainBranch.id) {
        const dispatched = orders.advance(draft.id, 'DISPATCHED', owner.username, undefined, owner.userId, orderScope);
        assert.equal(dispatched.status, 'DISPATCHED');
      }
      assert.throws(() => orders.advance(draft.id, 'INVOICED', owner.username, undefined, owner.userId, orderScope));
      assert.equal(new InventoryService(scope).getProductStock(product.id).quantityOnHand, quantity - 2);
      return { scope, sales, detail, orderId: draft.id };
    }

    const a = postBranch(mainBranch.id, 'LOCATION-A', 12);
    const b = postBranch(remote.id, 'LOCATION-B', 22);
    assert(a.detail.invoice.cgstTotal > 0);
    assert.equal(a.detail.invoice.cgstTotal, a.detail.invoice.sgstTotal);
    assert.equal(a.detail.invoice.igstTotal, 0);
    assert.equal(b.detail.invoice.cgstTotal, 0);
    assert.equal(b.detail.invoice.sgstTotal, 0);
    assert.equal(b.detail.invoice.igstTotal, a.detail.invoice.cgstTotal + a.detail.invoice.sgstTotal);
    assert.equal(b.detail.invoice.placeOfSupply?.slice(0, 2), '27');
    assert.equal(b.detail.invoice.taxIdentitySnapshot?.sellerGstin, '29AAAAA1111A1Z1');
    assert.throws(() => b.sales.cancelSale(a.detail.invoice.id, 'Cross branch', a.detail.invoice.version));
    assert.throws(() => orders.advance(a.orderId, 'CLOSED', owner.username, undefined, owner.userId, { branchScope: b.scope }));
    assert.throws(() => getDatabaseConnection().prepare('UPDATE SalesInvoice SET branchId=? WHERE id=?').run(remote.id, a.detail.invoice.id));
    const bank = new DmsBankingService(b.scope);
    const account = bank.run({ action: 'account', name: 'Sales Cash', kind: 'CASH' }, 'owner').accounts.find(item => item.name === 'Sales Cash')!;
    const payment = { action: 'payment' as const, accountId: account.id, mode: 'CASH' as const, amount: 50, date };
    assert.throws(() => bank.run({ ...payment, invoiceId: a.detail.invoice.id }, 'owner'));
    const received = bank.run({ ...payment, invoiceId: b.detail.invoice.id }, 'owner');
    const outstanding = (scope: typeof a.scope) => new AccountsRepository(scope).read(shop.id, { party: 'customer', partyId: customer.id }).balances.find(row => row.id === customer.id)!.balance;
    assert.equal(outstanding(a.scope), a.detail.invoice.grandTotal);
    assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal - 50);
    const receiptMovement=received.movements.find(m=>m.source===b.detail.invoice.invoiceNumber&&m.amountPaise===5000)!;
    assert.ok(receiptMovement);
    const reconciled=bank.run({action:'reconcile',id:receiptMovement.id},'owner');
    assert.equal(reconciled.accounts.find(a=>a.id===account.id)?.balancePaise,5000);
    assert.equal(reconciled.movements.find(m=>m.id===receiptMovement.id)?.reconciledBy,'owner');
    assert.equal(outstanding(b.scope),b.detail.invoice.grandTotal-50);
    assert.throws(()=>bank.run({action:'reconcile',id:receiptMovement.id},'owner'),/already reconciled/);
    assert.throws(()=>bank.run({action:'reverse',id:receiptMovement.id,reason:'  '},'owner'),/reason/);
    const reversed=bank.run({ action: 'reverse', id: receiptMovement.id, reason: 'Payment returned' }, 'owner');
    assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal);
    assert.equal(reversed.accounts.find(a=>a.id===account.id)?.balancePaise,0);
    assert.equal(reversed.movements.find(m=>m.id===receiptMovement.id)?.reversalReason,'Payment returned');
    assert.equal(reversed.movements.find(m=>m.id===receiptMovement.id)?.reversedBy,'owner');
    assert.equal(reversed.movements.filter(m=>m.reversalOf===receiptMovement.id).length,1);
    const revertedInvoice=getDatabaseConnection().prepare('SELECT paidAmount,outstandingAmount,paymentStatus FROM SalesInvoice WHERE id=?').get(b.detail.invoice.id) as {paidAmount:number;outstandingAmount:number;paymentStatus:string};
    assert.equal(revertedInvoice.paidAmount,0);
    assert.equal(revertedInvoice.outstandingAmount,b.detail.invoice.grandTotal);
    assert.equal(revertedInvoice.paymentStatus,'UNPAID');
    assert.throws(()=>bank.run({action:'reverse',id:receiptMovement.id,reason:'Duplicate'},'owner'),/already reversed/);

    const returns = new SalesReturnService(b.scope);
    const input = {
      salesInvoiceId: b.detail.invoice.id, returnDate: date, reason: 'Fixture return', notes: '',
      refundMode: 'ADJUST_OUTSTANDING' as const,
      lines: [{ salesInvoiceLineId: b.detail.lines[0].id, returnedQty: 1, itemCondition: 'RESALEABLE' as const }],
    };
    assert.throws(() => new SalesReturnService(a.scope).saveDraft(shop.id, 'owner', input));
    const cashDraft = returns.saveDraft(shop.id, 'owner', { ...input, refundMode: 'CASH' });
    const refunded = returns.post(shop.id, 'owner', cashDraft.id, cashDraft.version);
    assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal);
    const cashRefund = bank.run({ action: 'list' }, 'owner').movements.find(movement => movement.source === refunded.returnNumber);
    assert.equal(cashRefund?.amountPaise, -Math.round(refunded.grandTotal * 100));
    returns.cancel(shop.id, 'owner', refunded.id, 'Refund reversed', refunded.version);
    assert.equal(new InventoryService(b.scope).getProductStock(product.id).quantityOnHand, 20);
    const draftReturn = returns.saveDraft(shop.id, 'owner', input);
    const postedReturn = returns.post(shop.id, 'owner', draftReturn.id, draftReturn.version);
    assert.equal(new InventoryService(b.scope).getProductStock(product.id).quantityOnHand, 21);
    assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal - postedReturn.grandTotal);
    returns.cancel(shop.id, 'owner', postedReturn.id, 'Return reversed', postedReturn.version);
    assert.equal(new InventoryService(b.scope).getProductStock(product.id).quantityOnHand, 20);
    assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal);

    for (const kind of ['CREDIT', 'DEBIT'] as const) {
      const notes = new CommercialNoteService(b.scope);
      const [note] = notes.run(shop.id, 'owner', { action: 'draft', kind, amountPaise: 1000, customerId: customer.id, reason: 'Fixture note' });
      notes.run(shop.id, 'owner', { action: 'post', kind, id: note.id });
      assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal + (kind === 'CREDIT' ? -10 : 10));
      notes.run(shop.id, 'owner', { action: 'reverse', kind, id: note.id, reason: 'Reversal' });
      assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal);
    }

    branchContextService.selectBranch(1, ALL_BRANCHES_ID);
    const all = branchContextService.requireInventoryScope(1);
    assert.throws(() => branchContextService.requireInventoryScope(1, true));
    assert.throws(() => new SalesService(all).createDraftForPOS(shop.id, customer.id));
    assert.throws(() => new DmsBankingService(all).run({ ...payment, invoiceId: b.detail.invoice.id }, 'owner'));
    assert.equal(new InventoryService(all).getProductStock(product.id).quantityOnHand, 30);
    assert.equal(outstanding(all), a.detail.invoice.grandTotal + b.detail.invoice.grandTotal);
    const exportPath = path.join(workspace, 'branch-business-data.xlsx');
    branchContextService.selectBranch(1, remote.id);
    await new DataExportService().exportBusinessData(exportPath, 'FULL', 1);
    branchContextService.selectBranch(1, ALL_BRANCHES_ID);
    const sheets = XLSX.read(fs.readFileSync(exportPath)).Sheets;
    const salesSheet = XLSX.utils.sheet_to_csv(sheets.SALES);
    assert(salesSheet.includes(b.detail.invoice.invoiceNumber!));
    assert(!salesSheet.includes(a.detail.invoice.invoiceNumber!));
    assert.equal(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheets.STOCK_SNAPSHOT)
      .find(row => row['Product Code'] === product.productCode)?.['Current Stock'], 20);
    // Verify expression precedence independently of report fixtures.
    const moneyCheck=getDatabaseConnection().prepare(`SELECT ${reportMoneySum('debit-credit')} AS balance,${reportMoneySum('cgst+sgst+igst')} AS tax FROM (SELECT 354.25 debit, 50.10 credit, 9.12 cgst, 9.12 sgst, 0 igst)`).get() as {balance:number;tax:number};
    assert.equal(moneyCheck.balance,304.15);
    assert.equal(moneyCheck.tax,18.24);
    const negativeCheck=getDatabaseConnection().prepare(`SELECT ${reportMoneySum('gross-returned')} AS net FROM (SELECT 0 gross, 12.34 returned)`).get() as {net:number};
    assert.equal(negativeCheck.net,-12.34);
    const reports = new ReportWorkspaceRepository(b.scope);
    const salesQuery = { report: 'sales', view: 'invoice' } as const;
    assert.equal(reports.read(shop.id, date, salesQuery).totalRows, 1);
    assert.equal(reports.read(shop.id, date, salesQuery, true).rows.length, 1);
    assert.equal(new ReportWorkspaceRepository(all).read(shop.id, date, salesQuery).totalRows, 2);
    assert.throws(() => reports.document(shop.id, date, { kind: 'sale', id: a.detail.invoice.id }));
    for (const [scope, sales, count] of [
      [a.scope, a.detail.invoice.grandTotal, 1],
      [b.scope, b.detail.invoice.grandTotal, 1],
      [all, a.detail.invoice.grandTotal + b.detail.invoice.grandTotal, 2],
    ] as const) {
      const dashboard = new DmsReportRepository(scope).overview(shop.id, date);
      assert.equal(dashboard.sales, sales);
      assert.equal(dashboard.salesCount, count);
      assert.equal(dashboard.receivables, sales);
      const repo=new ReportWorkspaceRepository(scope);
      const period={dateFrom:date,dateTo:date};
      const saleReport=repo.read(shop.id,date,{report:'sales',view:'invoice',...period},true);
      const purchaseReport=repo.read(shop.id,date,{report:'purchase',view:'invoice',...period},true);
      const collections=repo.read(shop.id,date,{report:'collection',view:'payment',...period},true);
      const receivable=repo.read(shop.id,date,{report:'outstanding',view:'customer'},true);
      const payable=repo.read(shop.id,date,{report:'outstanding',view:'supplier'},true);
      assert.equal(dashboard.sales,saleReport.metrics.find(m=>m.label==='Gross Sales')?.value);
      assert.equal(Math.round((dashboard.sales-dashboard.salesReturns)*100),Math.round(Number(saleReport.metrics.find(m=>m.label==='Net Sales')?.value)*100));
      assert.equal(dashboard.purchases,purchaseReport.totals.total??0);
      assert.equal(dashboard.collection,collections.metrics.find(m=>m.label==='Collections')?.value??0);
      assert.equal(dashboard.receivables,receivable.metrics.find(m=>m.label==='Receivables')?.value??0);
      assert.equal(dashboard.payables,payable.metrics.find(m=>m.label==='Payables')?.value??0);
      assert.equal(Math.round(dashboard.paymentModes.reduce((n,m)=>n+m.value,0)*100),Math.round(dashboard.collection*100));
    }
    const gst=reports.read(shop.id,date,{report:'gst',view:'sales'},true);
    assert.equal(gst.rows[0].values.gstin,b.detail.invoice.taxIdentitySnapshot?.customerGstin??null);
    assert.equal(gst.rows[0].values.place,b.detail.invoice.taxIdentitySnapshot?.placeOfSupply??null);
    for (const report of Object.keys(REPORT_VIEWS) as ReportId[]) {
      for (const { key: view, pending } of REPORT_VIEWS[report]) {
        const page = reports.read(shop.id, date, { report, view });
        if (pending) assert.equal(page.pending, pending);
        else assert.equal(reports.read(shop.id, date, { report, view }, true).rows.length, page.totalRows);
      }
    }

    manageDmsUsers(1, { action: 'create', username: 'branch-user', role: 'ORDER_CREATION', password: 'Temporary-Password!',
      branchIds: [remote.id], defaultBranchId: remote.id });
    loginCompany(2, 'branch-user', 'Temporary-Password!');
    changeCompanyPassword(2, 'Temporary-Password!', 'Permanent-Password!');
    assert.throws(() => branchContextService.selectBranch(2, mainBranch.id));
    const staff = { branchScope: branchContextService.requireInventoryScope(2) };
    assert.equal(orders.get(b.orderId, staff).id, b.orderId);
    assert.throws(() => orders.get(a.orderId, staff));

    // Run the actual IPC handlers against authenticated branch sessions.
    const Module = require('node:module');
    const originalRequire = Module.prototype.require;
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<{
      success: boolean; error?: string; data?: unknown;
    }>>();
    let output = '';
    let beforeSave: (() => void) | undefined;
    Module.prototype.require = function (id: string) {
      const real = originalRequire.apply(this, arguments);
      return id === 'electron' ? {
        ...real,
        app: { ...real.app, getAppPath: () => workspace },
        ipcMain: { handle: (channel: string, callback: typeof handlers extends Map<string, infer Value> ? Value : never) =>
          handlers.set(channel, callback) },
        dialog: { showSaveDialog: async () => { beforeSave?.(); return { canceled: false, filePath: output }; } },
      } : real;
    };
    try {
      require('../electron/ipc/sales.ipc').registerSalesIpc();
      require('../electron/ipc/customer.ipc').registerCustomerIpc();
      require('../electron/ipc/dms-session.ipc').registerDmsSessionIpc();
      require('../electron/ipc/data-management.ipc').registerDataManagementIpc();
      require('../electron/ipc/report-workspace.ipc').registerReportWorkspaceIpc();
      const invoke = async (sender: number, channel: string, ...args: unknown[]) => {
        const frame = { url: 'http://localhost:5173' };
        const handler = handlers.get(channel);
        assert(handler, channel);
        return handler({ senderFrame: frame, sender: { id: sender, mainFrame: frame } }, ...args);
      };
      assert.equal((await invoke(2, IPC_CHANNELS.SALES_ORDER, { action: 'get', id: b.orderId })).success, true);
      assert.equal((await invoke(2, IPC_CHANNELS.SALES_ORDER, { action: 'get', id: a.orderId })).success, false);
      assert.equal((await invoke(1, IPC_CHANNELS.POS_CREATE_DRAFT, { shopId: shop.id, customerId: customer.id })).success, false);
      branchContextService.selectBranch(1, remote.id);
      assert.equal((await invoke(1, IPC_CHANNELS.POS_CREATE_DRAFT, { shopId: shop.id, customerId: customer.id, branchId: mainBranch.id })).success, false);
      const csv = [
        'ExternalOrderReference,RetailerCode,OrderDate,ProductCode,UOM,Quantity,WarehouseCode',
        `REMOTE-CSV,${customer.customerCode},${date},${product.productCode},PCS,1,B`,
      ].join('\n');
      const mapping = Object.fromEntries(csv.split('\n')[0].split(',').map(col => [col, col]));
      const imported = await invoke(1, IPC_CHANNELS.SALES_ORDER_CSV, { csv, mapping, importDrafts: true });
      assert.equal(imported.success, true, imported.error);
      const csvId = (imported.data as { groups: { draftId?: string }[] }).groups[0].draftId;
      assert(csvId);
      assert.equal(orders.get(csvId, { branchScope: b.scope }).branchId, remote.id);
      assert.throws(() => orders.get(csvId, { branchScope: a.scope }));
      for (const format of ['csv', 'xlsx'] as const) {
        output = path.join(workspace, 'sales.' + format);
        const exported = await invoke(1, IPC_CHANNELS.REPORT_WORKSPACE_EXPORT, salesQuery, format);
        assert.equal(exported.success, true, exported.error);
        const workbook = XLSX.read(fs.readFileSync(output));
        const values = XLSX.utils.sheet_to_csv(workbook.Sheets[workbook.SheetNames[0]]);
        assert(values.includes(b.detail.invoice.invoiceNumber!));
        assert(!values.includes(a.detail.invoice.invoiceNumber!));
      }
      const restrictedRole = manageCustomRoles(owner, {
        action: 'save', name: 'Assigned customer finance', baseRole: 'BANKING', isActive: true,
        permissions: ['customers.view', 'outstanding.customerBalance', 'banking.view', 'banking.viewCashBalance',
          'banking.post', 'banking.editDraft', 'banking.reverse', 'accounts.view', 'creditNotes.view',
          'data.export', 'salesOrders.view'],
      }).find(role => role.name === 'Assigned customer finance')!;
      const other = new CustomerService().createCustomer({
        name: 'Unassigned Retailer', customerCode: 'UNASSIGNED', customerType: 'RETAIL', phone: '9000000022', state: 'Karnataka',
      });
      const seededLedger = new CustomerLedgerService(b.scope);
      const allowedReceipt = seededLedger.recordCustomerDirectPayment({ customerId: customer.id, amount: 10, paymentMode: 'CASH', isAdvance: true });
      const hiddenReceipt = seededLedger.recordCustomerDirectPayment({ customerId: other.id, amount: 30, paymentMode: 'CASH', isAdvance: true });
      const db = getDatabaseConnection();
      const movementFor = (receiptId: string) => (db.prepare('SELECT id, accountId FROM BankMovement WHERE customerReceiptId = ?').get(receiptId) as { id: string; accountId: string });
      const allowedMovement = movementFor(allowedReceipt.id);
      const hiddenMovement = movementFor(hiddenReceipt.id);
      assert.throws(() => db.prepare(`INSERT INTO BankMovement
        (id, accountId, mode, amountPaise, transactionDate, supplierId, recordedBy, branchId)
        VALUES ('unbacked-supplier', ?, 'CASH', -1000, ?, ?, 'fixture', ?)`).run(account.id, date, supplier.id, remote.id), /financial source/);
      assert.throws(() => db.prepare('UPDATE BankMovement SET amountPaise=1 WHERE id=?').run(hiddenMovement.id), /cannot change/);
      manageDmsUsers(1, {
        action: 'create', username: 'assigned-finance', role: 'BANKING', password: 'Temp-Finance-Password!',
        customRoleId: restrictedRole.id, branchIds: [remote.id], defaultBranchId: remote.id,
        customerCodes: [customer.customerCode], profile: { salesOrderVisibility: 'CUSTOMERS' },
      });
      loginCompany(3, 'assigned-finance', 'Temp-Finance-Password!');
      changeCompanyPassword(3, 'Temp-Finance-Password!', 'Actual-Finance-Password!');
      const restrictedBank = await invoke(3, IPC_CHANNELS.BANKING_WORKSPACE, { action: 'list' });
      assert.equal(restrictedBank.success, true, restrictedBank.error);
      const finance = restrictedBank.data as ReturnType<DmsBankingService['run']>;
      assert(finance.movements.some(row => row.id === allowedMovement.id));
      assert(!finance.movements.some(row => row.id === hiddenMovement.id));
      assert.equal(finance.accounts.find(row => row.id === allowedMovement.accountId)?.balancePaise, 1000);
      assert.equal((await invoke(3, IPC_CHANNELS.BANKING_WORKSPACE, { action: 'reconcile', id: hiddenMovement.id })).success, false);
      assert.equal((await invoke(3, IPC_CHANNELS.BANKING_WORKSPACE, { action: 'reverse', id: hiddenMovement.id, reason: 'Denied' })).success, false);
      for (const [channel, allowed, denied] of [
        [IPC_CHANNELS.CUSTOMER_LEDGER, { customerId: customer.id }, { customerId: other.id }],
        [IPC_CHANNELS.CUSTOMER_OUTSTANDING, customer.id, other.id],
        [IPC_CHANNELS.DMS_ACCOUNTS, { party: 'customer', partyId: customer.id }, { party: 'customer', partyId: other.id }],
      ] as const) {
        const result = await invoke(3, channel, allowed);
        assert.equal(result.success, true, result.error);
        assert.equal((await invoke(3, channel, denied)).success, false);
      }
      assert.equal((await invoke(3, IPC_CHANNELS.DMS_COMMERCIAL_NOTES,
        { action: 'draft', kind: 'CREDIT', customerId: other.id, amountPaise: 100, reason: 'Denied' })).success, false);
      const noteService = new CommercialNoteService(b.scope);
      const notes = noteService.run(shop.id, 'owner', { action: 'draft', kind: 'CREDIT', customerId: other.id, amountPaise: 100, reason: 'Outside scope' });
      const hiddenNote = notes.find(note => note.customerName === other.name)!;
      assert.equal((await invoke(3, IPC_CHANNELS.DMS_COMMERCIAL_NOTES, { action: 'post', kind: 'CREDIT', id: hiddenNote.id })).success, false);
      const visibleNotes = await invoke(3, IPC_CHANNELS.DMS_COMMERCIAL_NOTES, { action: 'list', kind: 'CREDIT' });
      assert.equal(visibleNotes.success, true, visibleNotes.error);
      assert(!(visibleNotes.data as typeof notes).some(note => note.id === hiddenNote.id));
      output = path.join(workspace, 'denied-workbook.xlsx');
      for (const scope of ['FULL', ' all ', 'complete', 'CUSTOMERS']) {
        assert.equal((await invoke(3, IPC_CHANNELS.DATA_EXPORT, { scope })).success, false);
        await assert.rejects(new DataExportService().exportBusinessData(output, scope, 3));
      }
      assert(!fs.existsSync(output));
      assert.throws(() => db.prepare(`INSERT INTO BankMovement
        (id, accountId, mode, amountPaise, transactionDate, reversalOf, recordedBy, branchId)
        VALUES ('cross-branch-reversal', ?, 'CASH', -3000, ?, ?, 'fixture', ?)`)
        .run(hiddenMovement.accountId, date, hiddenMovement.id, mainBranch.id), /branch or reference/);
      for (const salesOrderVisibility of ['OWN', 'TEAM', 'COMPANY'] as const) {
        manageDmsUsers(1, { action: 'update', username: 'assigned-finance', role: 'BANKING', isActive: true,
          profile: { salesOrderVisibility } });
        assert.equal((await invoke(3, IPC_CHANNELS.BANKING_WORKSPACE, { action: 'list' })).success, false);
        loginCompany(3, 'assigned-finance', 'Actual-Finance-Password!');
        const canReadBranch = salesOrderVisibility === 'COMPANY';
        assert.equal((await invoke(3, IPC_CHANNELS.CUSTOMER_OUTSTANDING, other.id)).success, canReadBranch);
        assert.equal((await invoke(3, IPC_CHANNELS.BANKING_WORKSPACE, { action: 'list' })).success, canReadBranch);
      }
      assert.equal((await invoke(3, IPC_CHANNELS.DATA_EXPORT, { scope: 'SUPPLIERS' })).success, false);
      assert(!fs.existsSync(output));
      beforeSave = () => {
        manageDmsUsers(1, { action: 'update', username: 'assigned-finance', role: 'BANKING', isActive: true,
          profile: { salesOrderVisibility: 'CUSTOMERS' } });
      };
      assert.equal((await invoke(3, IPC_CHANNELS.DATA_EXPORT, { scope: 'CUSTOMERS' })).success, false);
      assert(!fs.existsSync(output));
      beforeSave = () => { branchContextService.selectBranch(1, mainBranch.id); };
      assert.equal((await invoke(1, IPC_CHANNELS.DATA_EXPORT, { scope: 'FULL' })).success, false);
      branchContextService.selectBranch(1, remote.id);
      assert.equal((await invoke(1, IPC_CHANNELS.REPORT_WORKSPACE_EXPORT, salesQuery, 'xlsx')).success, false);
      assert(!fs.existsSync(output));
      beforeSave = undefined;
      branchContextService.selectBranch(1, remote.id);
      bank.run({ action: 'reverse', id: allowedMovement.id, reason: 'Fixture cleanup' }, 'owner');
      bank.run({ action: 'reverse', id: hiddenMovement.id, reason: 'Fixture cleanup' }, 'owner');
      const draft = await invoke(1, IPC_CHANNELS.POS_CREATE_DRAFT, { shopId: shop.id, customerId: customer.id });
      assert.equal(draft.success, true, draft.error);
      const draftId = (draft.data as POSDraftViewModel).id;
      const saved = await invoke(1, IPC_CHANNELS.POS_SAVE_DRAFT, { id: draftId, input: {
        customerId: customer.id, invoiceDate: date, dueDate: null, invoiceDiscountType: 'NONE', invoiceDiscountValue: 0,
        notes: null, placeOfSupply: '29', lines: [{ productId: product.id, quantity: 1, provisionalUnitPrice: 150,
          provisionalDiscountType: 'NONE', provisionalDiscountValue: 0 }],
      } });
      assert.equal(saved.success, true, saved.error);
      const { version, cart } = saved.data as POSDraftViewModel;
      assert(cart.cgstTotal > 0);
      assert.equal(cart.igstTotal, 0);
      const checkout = { id: draftId, version, payments: [{ paymentMode: 'CASH', amount: cart.grandTotal }] };
      const posted = await invoke(1, IPC_CHANNELS.POS_POST_SALE, checkout);
      assert.equal(posted.success, true, posted.error);
      assert.equal((await invoke(1, IPC_CHANNELS.POS_POST_SALE, checkout)).success, false);
      const invoice = (posted.data as SalesInvoiceDetail).invoice;
      assert.equal(invoice.branchId, remote.id);
      assert.equal(invoice.grandTotal, cart.grandTotal);
      assert.equal(new InventoryService(b.scope).getProductStock(product.id).quantityOnHand, 19);
      const cancelled = await invoke(1, IPC_CHANNELS.POS_CANCEL_SALE, { invoiceId: invoice.id, version: invoice.version, reason: 'Fixture cancellation' });
      assert.equal(cancelled.success, true, cancelled.error);
      assert.equal(new InventoryService(b.scope).getProductStock(product.id).quantityOnHand, 20);
    } finally { Module.prototype.require = originalRequire; }

    const ledger = new CustomerLedgerService(b.scope);
    const advance = ledger.recordCustomerDirectPayment({ customerId: customer.id, amount: 10, paymentMode: 'CASH', isAdvance: true });
    assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal - 10);
    const advanceMovement = getDatabaseConnection().prepare('SELECT id FROM BankMovement WHERE customerReceiptId=?')
      .get(advance.id) as { id: string };
    bank.run({ action: 'reverse', id: advanceMovement.id, reason: 'Advance returned' }, 'owner');
    assert.equal(outstanding(b.scope), b.detail.invoice.grandTotal);

    const current = b.sales.getDraft(b.detail.invoice.id).invoice;
    b.sales.cancelSale(current.id, 'Cancellation fixture', current.version);
    assert.equal(new InventoryService(b.scope).getProductStock(product.id).quantityOnHand, 22);
    assert.equal(new InventoryService(a.scope).getProductStock(product.id).quantityOnHand, 10);
    assert.equal(outstanding(b.scope), 0);
    const key = await new WindowsDpapiKeyProvider().getKey();
    await new BackupService().createBackup(key);
    await closeDatabaseConnection();
    assert(await initializeDatabase());
    assert.equal(b.sales.getDraft(current.id).invoice.status, 'CANCELLED');
    await closeDatabaseConnection();
    await new RestoreService().restoreBackup(key);
    assert(await initializeDatabase());
    assert.equal(a.sales.getDraft(a.detail.invoice.id).invoice.status, 'POSTED');
    assert.equal(new InventoryService(b.scope).getProductStock(product.id).quantityOnHand, 22);
    assert.deepEqual(getDatabaseConnection().pragma('foreign_key_check'), []);
    assert.equal(loginCompany(80,'reset_fixture','Fixture-Final-Permanent!').user?.mustChangePassword,false);
    console.log('PASS: two-branch sales, GST, returns, banking, reports, access, upgrade, restart and encrypted restore.');
  } finally {
    try { await closeDatabaseConnection(); } finally { process.chdir(initialDirectory); }
    fs.rmSync(workspace, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

void main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

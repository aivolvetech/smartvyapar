import './mock-electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { initializeDatabase } from '../electron/database/database-initializer';
import { closeDatabaseConnection, getDatabaseConnection } from '../electron/database/database-connection';
import { ShopRepository } from '../electron/database/repositories/shop.repository';
import { BranchRepository } from '../electron/database/repositories/branch.repository';
import { ProductService } from '../electron/services/product.service';
import { InventoryService } from '../electron/services/inventory.service';
import { branchContextService, ALL_BRANCHES_ID } from '../electron/services/branch-context.service';
import { IPC_CHANNELS } from '../shared/types/ipc';
import { setupCompanyAdministrator, manageDmsUsers, loginCompany, changeCompanyPassword } from '../electron/services/dms-session.service';

async function main() {
  const original = process.cwd();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-branch-inventory-'));
  const migration = '20261209002000_branch_inventory_ownership';
  const source = path.resolve(__dirname, '../prisma/migrations');
  const target = path.join(workspace, 'prisma/migrations');
  try {
    fs.cpSync(source, target, {
      recursive: true,
      filter: entry => !/^\d{14}_/.test(path.basename(entry)) || path.basename(entry) < migration,
    });
    process.chdir(workspace);
    process.env.SMART_VYAPAR_TEST = 'true';
    assert(await initializeDatabase());
    // Create pre-upgrade history using original schema, not branch-aware writers.
    const shop = new ShopRepository().createShop({name: 'Branch fixture', phone: '9000000000', address: 'Test'});
    const branches = new BranchRepository();
    const legacy = branches.ensureMainBranchForShop(shop.id);
    const remote = branches.create(shop.id, { code: 'REMOTE', name: 'Remote branch', isDefault: true });
    const product = await new ProductService().createProduct({ product: { productCode: 'BR-STOCK', name: 'Branch stock fixture', primaryUnitId: 'uom-pcs', productType: 'GOODS', trackInventory: true, allowNegativeStock: false }, barcodes: [], defaultPrice: {purchasePrice: 50, sellingPrice: 70, mrp: 80} });
    const db = getDatabaseConnection();
    db.prepare(`INSERT INTO InventoryTransaction(id,shopId,productId,transactionType,quantity,unitCost,referenceType,referenceId,occurredAt,postedAt,createdAt,updatedAt) VALUES ('historic',?,?, 'OPENING',100,50,'OPENING','historic',datetime('now'),datetime('now'),datetime('now'),datetime('now'))`).run(shop.id, product.id);
    await closeDatabaseConnection();
    fs.cpSync(source, target, { recursive: true });
    assert(await initializeDatabase());
    const upgraded = getDatabaseConnection();
    assert.equal((upgraded.prepare('SELECT branchId FROM InventoryTransaction WHERE id=?').get('historic') as {branchId:string}).branchId,legacy.id);
    assert.equal(new InventoryService().getProductStock(product.id).quantityOnHand,100);
    const admin=setupCompanyAdministrator(1,'owner','Local-Owner-Password!').user!;
    branchContextService.selectBranch(1, remote.id);
    const remoteStock = new InventoryService(branchContextService.requireInventoryScope(1,true));
    const inMovement = remoteStock.postAdjustment({productId:product.id,adjustmentType:'ADJUSTMENT_IN',quantity:200,unitCost:50,reason:'Fixture count'});
    remoteStock.postAdjustment({productId:product.id,adjustmentType:'ADJUSTMENT_OUT',quantity:50,reason:'Fixture count'});
    assert.equal(remoteStock.getProductStock(product.id).quantityOnHand,150);
    assert.equal(new InventoryService().getProductStock(product.id).quantityOnHand,100);
    assert.throws(()=>remoteStock.postAdjustment({productId:product.id,adjustmentType:'ADJUSTMENT_OUT',quantity:151,reason:'Insufficient stock'}),/Insufficient stock/);
    assert.throws(()=>new InventoryService().reverseTransaction({transactionId:inMovement.id,reason:'Cross branch'}));
    branchContextService.selectBranch(1,ALL_BRANCHES_ID);
    assert.equal(new InventoryService(branchContextService.requireInventoryScope(1)).getProductStock(product.id).quantityOnHand,250);
    assert.throws(()=>branchContextService.requireInventoryScope(1,true));
    manageDmsUsers(1,{action:'create',username:'remote',role:'ORDER_CREATION',password:'Temporary-Password!',profile:{roleTemplate:'INVENTORY'},branchIds:[remote.id],defaultBranchId:remote.id});
    loginCompany(2,'remote','Temporary-Password!');
    changeCompanyPassword(2,'Temporary-Password!','Permanent-Password!');
    assert.deepEqual(branchContextService.requireInventoryScope(2).branchIds,[remote.id]);
    assert.throws(()=>branchContextService.selectBranch(2,legacy.id),/not assigned/);
    assert.throws(()=>branchContextService.selectBranch(2,ALL_BRANCHES_ID));
    assert.throws(()=>branchContextService.assertLegacyOperations(2));
    // Exercise the actual IPC authorization wrapper with trusted renderer events.
    const Module = require('node:module');
    const originalRequire = Module.prototype.require;
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    Module.prototype.require = function (id: string) {
      const value = originalRequire.apply(this, arguments);
      return id === 'electron' ? { ...value, app: { ...value.app, getAppPath: () => workspace }, ipcMain: { handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, listener) } } : value;
    };
    try {
      require('../electron/ipc/inventory.ipc').registerInventoryIpc();
      require('../electron/ipc/security').handleBusinessIpc(IPC_CHANNELS.PURCHASE_LIST, () => ({ success: true }));
      const invoke = async (sender: number, channel: string, payload?: unknown) => {
        const frame = { url: 'http://localhost:5173' };
        const listener = handlers.get(channel);
        assert(listener, `Missing handler: ${channel}`);
        return await listener({ senderFrame: frame, sender: { id: sender, mainFrame: frame } }, payload) as { success: boolean; data?: any; error?: string };
      };
      const stock = await invoke(2, IPC_CHANNELS.INVENTORY_PRODUCT_STOCK, product.id);
      assert.equal(stock.success, true);
      assert.equal(stock.data.quantityOnHand, 150);
      const movements = await invoke(2, IPC_CHANNELS.INVENTORY_MOVEMENTS, {productId: product.id, page: 1, pageSize: 1});
      assert.equal(movements.success, true);
      assert.equal(movements.data.pagination.totalItems, 2);
      assert.equal(movements.data.items[0].branchId, remote.id);
      const forged = await invoke(2, IPC_CHANNELS.INVENTORY_POST_ADJUSTMENT, {branchId: legacy.id, productId: product.id, adjustmentType: 'ADJUSTMENT_IN', quantity: 1, reason: 'Forged'});
      assert.equal(forged.success, false);
      assert.equal((await invoke(1, IPC_CHANNELS.INVENTORY_POST_OPENING, {productId: product.id, quantity: 1})).success, false);
      branchContextService.selectBranch(1, remote.id);
      assert.equal((await invoke(1, IPC_CHANNELS.PURCHASE_LIST)).success, true);
      branchContextService.selectBranch(1, legacy.id);
      assert.equal((await invoke(1, IPC_CHANNELS.PURCHASE_LIST)).success, true);
      assert.equal((await invoke(999, IPC_CHANNELS.INVENTORY_PRODUCT_STOCK, product.id)).success, false);
    } finally { Module.prototype.require = originalRequire; }
    assert.deepEqual(upgraded.pragma('foreign_key_check'),[]);
    await closeDatabaseConnection();
    assert(await initializeDatabase());
    assert.equal(new InventoryService().getProductStock(product.id).quantityOnHand,100);
    assert.equal(new InventoryService({branchIds:[remote.id],writeBranchId:null}).getProductStock(product.id).quantityOnHand,150);
    console.log('PASS: historical migration, branch inventory isolation, negative stock, cross-branch reversal, owner consolidated reads, assigned branch restrictions, restart persistence.');
  } catch (businessError) {
    try { await cleanup(); }
    catch (cleanupError) { throw new AggregateError([businessError, cleanupError], 'Inventory test and cleanup failed'); }
    throw businessError;
  }
  await cleanup();

  async function cleanup() {
    try { await closeDatabaseConnection(); }
    finally { process.chdir(original); }
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.promises.rm(workspace, { recursive: true, force: true });
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (attempt === 7 || !['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(code ?? '')) throw error;
        await delay(250 * (attempt + 1));
      }
    }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

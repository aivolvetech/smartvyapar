import { getDatabaseConnection } from '../database/database-connection';
import { ProductRepository } from '../database/repositories/product.repository';
import { PurchaseInvoiceRepository } from '../database/repositories/purchase-invoice.repository';
import { PurchaseLineRepository } from '../database/repositories/purchase-line.repository';
import { PurchaseReportRepository } from '../database/repositories/purchase-report.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { SupplierLedgerRepository } from '../database/repositories/supplier-ledger.repository';
import { SupplierRepository } from '../database/repositories/supplier.repository';
import {
  CancelPurchaseInput,
  PurchaseDashboardSummary,
  PurchaseDetail,
  PurchaseDraftInput,
  PurchaseFilter,
  PurchaseInvoice,
  PurchaseListResult,
} from '../../shared/models/supplier-purchase';
import { InventoryService } from './inventory.service';
import { type InventoryBranchScope, inventoryWriteBranchId, inventoryWriteLocationId, legacyInventoryBranchId } from '../database/repositories/inventory-branch-scope';
import { PricingService } from './pricing.service';
import { PurchaseCalculationService } from './purchase-calculation.service';
import { PurchaseNumberService } from './purchase-number.service';
import { SupplierLedgerService } from './supplier-ledger.service';

function addDays(date: string, days: number): string {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function sanitizeDraft(input: PurchaseDraftInput): PurchaseDraftInput {
  if (!input?.supplierId?.trim()) throw new Error('Supplier is required.');
  if (!input.invoiceDate?.trim()) throw new Error('Invoice date is required.');
  return {
    supplierId: input.supplierId,
    stockLocationId: input.stockLocationId?.trim() || undefined,
    supplierInvoiceNumber: input.supplierInvoiceNumber?.trim() || undefined,
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate || undefined,
    invoiceDiscountType: input.invoiceDiscountType || 'NONE',
    invoiceDiscountValue: Number(input.invoiceDiscountValue ?? 0),
    notes: input.notes?.trim() || undefined,
    lines: input.lines || [],
  };
}

export class PurchaseService {
  private invoiceRepo: PurchaseInvoiceRepository;
  private lineRepo = new PurchaseLineRepository();
  private supplierRepo: SupplierRepository;
  private shopRepo = new ShopRepository();
  private productRepo = new ProductRepository();
  private ledgerRepo: SupplierLedgerRepository;
  private reportRepo: PurchaseReportRepository;
  private calculator: PurchaseCalculationService;
  private numberService = new PurchaseNumberService();
  private inventory: InventoryService;
  private ledger: SupplierLedgerService;
  private pricing = new PricingService();

  constructor(private readonly scope?: InventoryBranchScope) {
    this.invoiceRepo = new PurchaseInvoiceRepository(scope);
    this.calculator = new PurchaseCalculationService(scope);
    this.inventory = new InventoryService(scope);
    this.ledger = new SupplierLedgerService(scope);
    this.reportRepo = new PurchaseReportRepository(scope);
    this.ledgerRepo = new SupplierLedgerRepository(scope);
    this.supplierRepo = new SupplierRepository(scope);
  }


  public listPurchases(filter: PurchaseFilter): PurchaseListResult {
    return this.invoiceRepo.list(filter);
  }

  public getPurchaseById(id: string): PurchaseDetail | null {
    if (!id?.trim()) throw new Error('Purchase ID is required.');
    const invoice = this.invoiceRepo.findById(id);
    if (!invoice) return null;
    const supplier = this.supplierRepo.findById(invoice.supplierId);
    if (!supplier) throw new Error('Supplier not found.');
    return {
      invoice,
      supplier,
      lines: this.lineRepo.listByInvoice(invoice.id),
      ledgerEntries: this.ledgerRepo.listByReference('PURCHASE_INVOICE', invoice.id),
    };
  }

  public createPurchaseDraft(input: PurchaseDraftInput): PurchaseDetail {
    const prepared = this.prepareDraft(input);
    const shop = this.requireShop();
    const db = getDatabaseConnection();
    const detail = db.transaction(() => {
      const purchaseNumber = this.numberService.nextPurchaseNumber(prepared.invoiceDate);
      const invoice = this.invoiceRepo.createDraft({
        shopId: shop.id,
        supplierId: prepared.supplierId,
        stockLocationId: prepared.stockLocationId,
        purchaseNumber,
        supplierInvoiceNumber: prepared.supplierInvoiceNumber,
        invoiceDate: prepared.invoiceDate,
        dueDate: prepared.dueDate,
        invoiceDiscountType: prepared.invoiceDiscountType || 'NONE',
        invoiceDiscountValue: prepared.invoiceDiscountValue || 0,
        notes: prepared.notes,
      });
      this.applyDraftLines(invoice.id, prepared);
      return this.getPurchaseById(invoice.id)!;
    })();
    return detail;
  }

  public updatePurchaseDraft(id: string, input: PurchaseDraftInput): PurchaseDetail {
    const shop = this.requireShop();
    inventoryWriteBranchId(shop.id, this.scope);
    const existing = this.invoiceRepo.findById(id);
    if (!existing) throw new Error('Purchase not found.');
    if (existing.status !== 'DRAFT') throw new Error('Only draft purchases can be edited.');
    const prepared = this.prepareDraft(input, id);
    const resolvedLoc = inventoryWriteLocationId(shop.id, this.scope, 'allowPurchaseReceipt', prepared.stockLocationId ?? existing.stockLocationId);
    const db = getDatabaseConnection();
    return db.transaction(() => {
      this.invoiceRepo.updateDraftLocation(id, resolvedLoc);
      this.applyDraftLines(id, prepared);
      return this.getPurchaseById(id)!;
    })();
  }

  public deletePurchaseDraft(id: string): void {
    inventoryWriteBranchId(this.requireShop().id, this.scope);
    const existing = this.invoiceRepo.findById(id);
    if (!existing) throw new Error('Purchase not found.');
    if (existing.status !== 'DRAFT') throw new Error('Only draft purchases can be deleted.');
    this.invoiceRepo.deleteDraft(id);
  }

  public calculatePurchase(input: PurchaseDraftInput) {
    return this.calculator.calculate(this.prepareDraft(input, undefined, false));
  }

  public postPurchase(id: string): PurchaseDetail {
    inventoryWriteBranchId(this.requireShop().id, this.scope);
    const db = getDatabaseConnection();
    return db.transaction(() => {
      const detail = this.getPurchaseById(id);
      if (!detail) throw new Error('Purchase not found.');
      if (detail.invoice.status !== 'DRAFT') throw new Error('Only draft purchases can be submitted.');
      if (detail.lines.length === 0) throw new Error('Purchase must have at least one line.');
      const receivingLocationId = inventoryWriteLocationId(
        detail.invoice.shopId,
        this.scope,
        'allowPurchaseReceipt',
        detail.invoice.stockLocationId,
      );
      if (detail.invoice.stockLocationId !== receivingLocationId) {
        this.invoiceRepo.updateDraftLocation(id, receivingLocationId);
      }

      const { ConversionEngineService } = require('./conversion-engine.service');
      const conversionEngine = new ConversionEngineService();

      for (const line of detail.lines) {
        const product = this.productRepo.findById(line.productId);
        if (!product) throw new Error(`Product not found for line ${line.productNameSnapshot}.`);

        // Revalidate Unit of Measure
        const selectedUnitId = line.unitId || product.primaryUnitId;
        const unit = db.prepare('SELECT * FROM UnitOfMeasure WHERE id = ?').get(selectedUnitId) as any;
        if (!unit || !unit.isActive) {
          throw new Error(`Unit of measure is invalid or inactive for product "${product.name}".`);
        }

        let conversionFactor = 1.0;
        if (selectedUnitId !== product.primaryUnitId) {
          const mapping = db.prepare('SELECT * FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1').get(product.id, selectedUnitId) as any;
          if (!mapping || !mapping.purchaseAllowed) {
            throw new Error(`Unit of measure "${unit.shortName}" is not allowed for purchase on product "${product.name}".`);
          }
          conversionFactor = Number(mapping.conversionFactor);
        }

        // Recompute baseQuantity server-side
        const recomputedBaseQty = conversionEngine.convertToBaseQuantity(
          line.transactionQuantity ?? line.quantity,
          conversionFactor,
          Boolean(unit.decimalAllowed),
          unit.decimalPlaces ?? 3
        );

        // Update database row snapshot to ensure authoritative correctness
        db.prepare(`
          UPDATE PurchaseInvoiceLine
          SET conversionFactor = ?, baseQuantity = ?, quantity = ?, unitWeightSnapshot = ?, weightUnitSnapshot = ?
          WHERE id = ?
        `).run(conversionFactor, recomputedBaseQty, recomputedBaseQty, product.weight ?? 0, product.weightUnit ?? 'KG', line.id);

        line.conversionFactor = conversionFactor;
        line.baseQuantity = recomputedBaseQty;
        line.quantity = recomputedBaseQty;

        if (product.productType === 'GOODS' && product.trackInventory) {
          if (line.inventoryTransactionId) throw new Error('Purchase line is already linked to inventory.');
          const tx = this.inventory.postPurchaseIn({
            productId: product.id,
            quantity: recomputedBaseQty,
            unitCost: line.unitPrice / conversionFactor,
            referenceType: 'PURCHASE_INVOICE',
            referenceId: detail.invoice.id,
            referenceNumber: detail.invoice.purchaseNumber,
            occurredAt: detail.invoice.invoiceDate,
            stockLocationId: receivingLocationId,
          });
          this.lineRepo.setInventoryTransaction(line.id, tx.id);
        }
        // The default price book is shared; secondary receipts must not overwrite it.
        if (inventoryWriteBranchId(detail.invoice.shopId,this.scope) === legacyInventoryBranchId(detail.invoice.shopId)) this.updateLastPurchasePrice(product, line.unitPrice, line.mrp, conversionFactor);
      }

      const posted = this.invoiceRepo.markPosted(id);
      this.ledger.recordPurchase({
        supplierId: posted.supplierId,
        shopId: posted.shopId,
        purchaseId: posted.id,
        purchaseNumber: posted.purchaseNumber,
        amount: posted.grandTotal,
        occurredAt: posted.postedAt || new Date().toISOString(),
      });
      return this.getPurchaseById(id)!;
    })();
  }

  public cancelPurchase(id: string, input: CancelPurchaseInput): PurchaseDetail {
    inventoryWriteBranchId(this.requireShop().id, this.scope);
    if (!input.reason?.trim()) throw new Error('Cancellation reason is required.');
    const db = getDatabaseConnection();
    return db.transaction(() => {
      const detail = this.getPurchaseById(id);
      if (!detail) throw new Error('Purchase not found.');
      if (detail.invoice.status !== 'POSTED') throw new Error('Only submitted purchases can be cancelled.');
      if (this.ledgerRepo.outstanding(detail.invoice.supplierId).outstanding < detail.invoice.grandTotal && this.ledgerRepo.outstanding(detail.invoice.supplierId).outstanding >= 0) {
        const hasPayment = db.prepare(`SELECT 1 FROM SupplierLedgerEntry WHERE supplierId=? AND branchId=? AND entryType='PAYMENT' LIMIT 1`).get(detail.invoice.supplierId, inventoryWriteBranchId(detail.invoice.shopId, this.scope));
        if (hasPayment) throw new Error('Reverse or settle supplier payments before cancelling this purchase.');
      }
      for (const line of detail.lines) {
        if (line.inventoryTransactionId) {
          this.inventory.reverseTransaction({
            transactionId: line.inventoryTransactionId,
            reason: 'PURCHASE_CANCELLED',
            notes: input.reason.trim(),
          });
        }
      }
      const cancelled = this.invoiceRepo.markCancelled(id, input.reason.trim());
      this.ledger.recordPurchaseCancellation({
        supplierId: cancelled.supplierId,
        shopId: cancelled.shopId,
        purchaseId: cancelled.id,
        purchaseNumber: cancelled.purchaseNumber,
        amount: cancelled.grandTotal,
        occurredAt: cancelled.cancelledAt || new Date().toISOString(),
        reason: input.reason.trim(),
      });
      return this.getPurchaseById(id)!;
    })();
  }

  public getPurchaseDashboardSummary(): PurchaseDashboardSummary {
    const shop = this.requireShop();
    return this.reportRepo.dashboardSummary(shop.id);
  }

  private prepareDraft(input: PurchaseDraftInput, excludeId?: string, requireActiveSupplier = true): PurchaseDraftInput {
    const prepared = sanitizeDraft(input);
    const supplier = this.supplierRepo.findById(prepared.supplierId);
    if (!supplier) throw new Error('Supplier not found.');
    if (requireActiveSupplier && !supplier.isActive) throw new Error('Inactive supplier cannot be used for new purchases.');
    if (prepared.supplierInvoiceNumber && this.invoiceRepo.duplicateSupplierInvoice(supplier.id, prepared.supplierInvoiceNumber, excludeId)) {
      throw new Error('This supplier invoice number already exists for the selected supplier.');
    }
    if (!prepared.dueDate) prepared.dueDate = addDays(prepared.invoiceDate, supplier.paymentTermsDays);
    return prepared;
  }

  private applyDraftLines(id: string, input: PurchaseDraftInput): PurchaseInvoice {
    const calc = this.calculator.calculate(input);
    this.invoiceRepo.updateDraft(id, {
      supplierId: input.supplierId,
      supplierInvoiceNumber: input.supplierInvoiceNumber,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate,
      invoiceDiscountType: input.invoiceDiscountType || 'NONE',
      invoiceDiscountValue: input.invoiceDiscountValue || 0,
      notes: input.notes,
      totals: calc,
    });
    this.lineRepo.replaceForInvoice(id, calc.lines.map(line => ({
      purchaseInvoiceId: id,
      ...line,
      inventoryTransactionId: null,
    })));
    return this.invoiceRepo.findById(id)!;
  }

  private updateLastPurchasePrice(product: NonNullable<ReturnType<ProductRepository['findById']>>, unitPrice: number, mrp: number, conversionFactor: number): void {
    const current = this.pricing.resolveDefaultPrice(product.id);
    const baseUnitPrice = unitPrice / conversionFactor;
    const baseMrp = mrp / conversionFactor;
    this.pricing.updateDefaultPrice(product.id, {
      uomId: product.primaryUnitId,
      purchasePrice: baseUnitPrice,
      sellingPrice: current.sellingPrice ?? product.cachedSellingPrice ?? 0,
      mrp: current.mrp ?? product.cachedMrp ?? baseMrp ?? 0,
      wholesalePrice: current.wholesalePrice ?? product.cachedWholesalePrice ?? undefined,
    });
  }

  private requireShop() {
    const shop = this.shopRepo.getShop();
    if (!shop) throw new Error('Shop profile is required before creating purchases.');
    return shop;
  }
}

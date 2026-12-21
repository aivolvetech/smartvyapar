import {useAdvance} from '../database/repositories/retailer-settlement';
import { calculateLineWeight, type LineWeight } from '../../shared/models/weight';
import { calculateSalesLineDiscount } from '../../shared/models/sales-line-discount';
import crypto from 'crypto';
import { getDatabaseConnection } from '../database/database-connection';
import { inventoryReadBranchIds, inventoryWriteBranchId, inventoryWriteLocationId, legacyInventoryBranchId, type InventoryBranchScope } from '../database/repositories/inventory-branch-scope';
import { SalesInvoiceRepository } from '../database/repositories/sales-invoice.repository';
import { SalesLineRepository } from '../database/repositories/sales-line.repository';
import { CustomerRepository } from '../database/repositories/customer.repository';
import { ProductRepository } from '../database/repositories/product.repository';
import { ProductBarcodeRepository } from '../database/repositories/product-barcode.repository';
import { UnitOfMeasureRepository } from '../database/repositories/unit-of-measure.repository';
import { TaxRateRepository } from '../database/repositories/tax-rate.repository';
import { DocumentSequenceRepository } from '../database/repositories/document-sequence.repository';
import { NumberSeriesRepository } from '../database/repositories/number-series.repository';
import { InventoryTransactionRepository } from '../database/repositories/inventory-transaction.repository';
import { CustomerLedgerRepository } from '../database/repositories/customer-ledger.repository';
import { resolvePlaceOfSupply } from '../../shared/models/indian-states';
import { ShopRepository } from '../database/repositories/shop.repository';
import { mapRowToSalesPayment } from '../database/repositories/row-mappers/sales.mapper';
import { SalesPriceResolutionService } from './sales-price-resolution.service';
import { SalesBarcodeResolutionService } from './sales-barcode-resolution.service';
import { CustomerLedgerService } from './customer-ledger.service';
import { recordSalesBankMovement } from './bank-account.helper';
import { resolveEffectiveNegativeStock } from './stock-policy';
import { calculateFreightAllocation, DEFAULT_FREIGHT_CONFIG, type FreightConfig } from '../../shared/models/freight';
import {
  SalesInvoice,
  SalesInvoiceLine,
  SalesInvoiceDetail,
  DraftSalesInvoiceInput,
  DraftSalesInvoiceLineInput,
  SalesHistoryFilter,
  SalesHistoryResult
} from '../../shared/models/sales';
import {
  POSDraftViewModel,
  POSCart,
  POSCartLine,
  POSCartLineInput,
  POSDraftSaveInput,
  POSHeldBillListItem,
  POSCustomerRepriceResult,
  POSPriceChange,
  POSWarning,
  POSPriceSource
} from '../../shared/types/pos';
import { SalesDashboardFilter, SalesDashboardSummary } from '../../shared/types/ipc';

// Standard two-decimal rounding helper
type SalesOrderInvoiceLine = LineWeight & { extraDiscountAmount?: number };

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export class SalesService {
  private salesInvoiceRepo: SalesInvoiceRepository;
  private salesLineRepo = new SalesLineRepository();
  private customerRepo = new CustomerRepository();
  private productRepo = new ProductRepository();
  private barcodeRepo = new ProductBarcodeRepository();
  private unitRepo = new UnitOfMeasureRepository();
  private taxRateRepo = new TaxRateRepository();
  private priceResolutionService = new SalesPriceResolutionService();
  private barcodeResolutionService = new SalesBarcodeResolutionService();
  private sequenceRepo = new DocumentSequenceRepository();
  private numberSeriesRepo = new NumberSeriesRepository();
  private inventoryTxRepo: InventoryTransactionRepository;
  private customerLedgerRepo: CustomerLedgerRepository;
  private shopRepo = new ShopRepository();

  constructor(private readonly scope?: InventoryBranchScope) {
    this.salesInvoiceRepo = new SalesInvoiceRepository(scope);
    this.inventoryTxRepo = new InventoryTransactionRepository(scope);
    this.customerLedgerRepo = new CustomerLedgerRepository(scope);
  }

  /**
   * Helper to verify a Customer exists, belongs to the Shop, and is active.
   */
  private validateCustomerForShop(customerId: string, shopId: string): any {
    const customer = this.customerRepo.findById(customerId);
    if (!customer) {
      throw new Error(`Customer with ID ${customerId} not found.`);
    }
    if (customer.shopId !== shopId) {
      throw new Error(`Customer does not belong to this shop.`);
    }
    if (!customer.isActive) {
      throw new Error(`Customer ${customer.name} is inactive.`);
    }
    return customer;
  }

  /**
   * Helper to calculate provisional totals for an invoice detail.
   */
  private resolveTaxIdentity(invoice: Pick<SalesInvoice, 'shopId' | 'branchId' | 'placeOfSupply'>, customer: any, shop: any) {
    const branchId = invoice.branchId ?? inventoryWriteBranchId(invoice.shopId, this.scope);
    const legacy = branchId === legacyInventoryBranchId(invoice.shopId);
    const branch = getDatabaseConnection().prepare('SELECT profile FROM Branch WHERE id=? AND shopId=?')
      .get(branchId, invoice.shopId) as { profile: string | null } | undefined;
    if (!branch) throw new Error('Sales branch is unavailable.');
    const profile = JSON.parse(branch.profile || '{}') as { gstNumber?: string; stateCode?: string };
    const gst = (profile.gstNumber || (legacy ? shop?.gstNumber : null))?.trim().toUpperCase() || null;
    const origin = resolvePlaceOfSupply(profile.stateCode || gst?.slice(0, 2));
    const customerGstin = customer?.gstNumber?.trim().toUpperCase() || null;
    const walkIn = customer?.isWalkIn || customer?.customerType === 'WALK_IN';
    const destination = invoice.placeOfSupply ?? (customerGstin
      ? resolvePlaceOfSupply(customerGstin.slice(0, 2))
      : resolvePlaceOfSupply(customer?.state)) ?? (walkIn ? origin : null);
    if (!legacy || profile.gstNumber || (profile.stateCode && gst)) {
      if (!gst || !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gst) ||
          !origin || origin.slice(0, 2) !== gst.slice(0, 2)) {
        throw new Error('Configure a valid GSTIN and matching state for the sales branch.');
      }
      if (!destination) throw new Error('Configure the customer state before calculating branch sales tax.');
    }
    if (invoice.placeOfSupply && !origin) throw new Error('Configure the seller state before choosing a place of supply.');
    const fallbackState = customer?.state?.trim().toLowerCase();
    return {
      interState: origin && destination
        ? origin.slice(0, 2) !== destination.slice(0, 2)
        : Boolean(legacy && fallbackState && shop?.address && !shop.address.trim().toLowerCase().includes(fallbackState)),
      snapshot: {
        sellerGstin: gst,
        sellerStateCode: origin?.slice(0, 2) ?? null,
        customerGstin,
        placeOfSupply: destination,
      },
    };
  }

  private calculateProvisionalTotals(
    invoice: SalesInvoice,
    lines: SalesInvoiceLine[],
    customer: any,
    shop: any
  ): POSCart {
    const { interState } = this.resolveTaxIdentity(invoice, customer, shop);

    let subtotal = 0;
    let lineDiscountTotal = 0;

    // Calculate line taxable amounts and base amounts
    const processedLines = lines.map(line => {
      const unitPrice = line.unitPrice;
      const quantity = line.transactionQuantity ?? line.quantity;
      const legacyUnitDiscount = line.discountType === 'PERCENT' ? money(unitPrice * line.discountValue / 100)
        : line.discountType === 'AMOUNT' ? money(line.discountValue) : 0;
      const exactDiscount = line.extraDiscountAmount ? calculateSalesLineDiscount(
        Math.round(unitPrice * 100), quantity, line.discountType, line.discountValue, line.extraDiscountAmount,
      ) : undefined;
      const baseAmount = exactDiscount ? exactDiscount.grossPaise / 100 : money(quantity * unitPrice);
      const lineDiscount = exactDiscount ? exactDiscount.discountPaise / 100 : money(quantity * legacyUnitDiscount);
      const discountAmount = exactDiscount ? lineDiscount / quantity : legacyUnitDiscount;
      const taxableAmount = money(baseAmount - lineDiscount);

      subtotal += taxableAmount;
      lineDiscountTotal += lineDiscount;

      return {
        ...line,
        discountAmount,
        taxableAmount,
        lineTotal: taxableAmount // Will update after allocating invoice discount
      };
    });

    // Calculate invoice discount
    let invoiceDiscountTotal = 0;
    if (invoice.invoiceDiscountType === 'PERCENT') {
      invoiceDiscountTotal = money((subtotal * invoice.invoiceDiscountValue) / 100);
    } else if (invoice.invoiceDiscountType === 'AMOUNT') {
      invoiceDiscountTotal = money(invoice.invoiceDiscountValue);
    }

    const overallTaxableAmount = money(Math.max(0, subtotal - invoiceDiscountTotal));

    // Allocate invoice discount and calculate line taxes
    let allocatedTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    let cessTotal = 0;

    const cartLines: POSCartLine[] = processedLines.map((line, idx) => {
      let allocation = 0;
      if (subtotal > 0) {
        if (idx === processedLines.length - 1) {
          allocation = money(invoiceDiscountTotal - allocatedTotal);
        } else {
          allocation = money((invoiceDiscountTotal * line.taxableAmount) / subtotal);
          allocatedTotal = money(allocatedTotal + allocation);
        }
      }

      const allocatedTaxableAmount = money(Math.max(0, line.taxableAmount - allocation));

      // Calculate taxes
      const taxRate = line.taxRateSnapshot;
      let cgstRate = 0;
      let sgstRate = 0;
      let igstRate = 0;
      let cessRate = line.cessRate || 0;

      if (line.taxCategorySnapshot === 'GST') {
        if (interState) {
          igstRate = taxRate;
        } else {
          cgstRate = line.cgstRate || (taxRate / 2);
          sgstRate = line.sgstRate || (taxRate / 2);
        }
      }

      const cgstAmount = money((allocatedTaxableAmount * cgstRate) / 100);
      const sgstAmount = money((allocatedTaxableAmount * sgstRate) / 100);
      const igstAmount = money((allocatedTaxableAmount * igstRate) / 100);
      const cessAmount = money((allocatedTaxableAmount * cessRate) / 100);

      cgstTotal += cgstAmount;
      sgstTotal += sgstAmount;
      igstTotal += igstAmount;
      cessTotal += cessAmount;

      const lineTotal = money(allocatedTaxableAmount + cgstAmount + sgstAmount + igstAmount + cessAmount);

      // Advisory stock at fulfillment location
      const db = getDatabaseConnection();
      const advisoryStock = this.inventoryTxRepo.currentSellableStock(
        invoice.shopId,
        line.productId,
        invoice.stockLocationId || undefined,
      );

      // Resolve warnings and priceSource for line item
      let priceSource: POSPriceSource = 'STANDARD_PRICE_BOOK';
      let warnings: POSWarning[] = [];
      try {
        const resolved = this.priceResolutionService.resolvePrice({
          shopId: invoice.shopId,
          productId: line.productId,
          customerId: invoice.customerId,
          draftDate: invoice.invoiceDate
        });
        priceSource = resolved.priceSource;
        warnings = resolved.warnings;
      } catch (err) {
        // Fallback warnings
      }

      return {
        id: line.id,
        productId: line.productId,
        productCodeSnapshot: line.productCodeSnapshot,
        productNameSnapshot: line.productNameSnapshot,
        barcodeSnapshot: line.barcodeSnapshot,
        unitId: line.unitId,
        unitNameSnapshot: line.unitNameSnapshot,
        taxRateId: line.taxRateId,
        taxCategorySnapshot: line.taxCategorySnapshot,
        taxRateSnapshot: line.taxRateSnapshot,
        hsnSacCodeSnapshot: line.hsnSacCodeSnapshot,
        productTypeSnapshot: line.productTypeSnapshot,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        mrp: line.mrp,
        minimumSellingPrice: null,
        minimumSellingPriceConfigured: false,
        discountType: line.discountType,
        discountValue: line.discountValue,
        discountAmount: line.discountAmount,
        taxableAmount: allocatedTaxableAmount,
        cgstAmount,
        sgstAmount,
        igstAmount,
        cessAmount,
        lineTotal,
        priceSource,
        advisoryStock,
        warnings,
        productUomId: (db.prepare('SELECT id FROM ProductUOM WHERE productId = ? AND uomId = ?').get(line.productId, line.unitId) as any)?.id || null,
        conversionFactor: line.conversionFactor || 1,
        baseQuantity: line.baseQuantity || line.quantity
      };
    });

    const freightAmt = Number(invoice.freightAmount || 0);
    const freightConfig: FreightConfig = {
      freightEnabled: shop?.freightEnabled !== undefined ? Boolean(shop.freightEnabled) : DEFAULT_FREIGHT_CONFIG.freightEnabled,
      freightTaxTreatment: shop?.freightTaxTreatment || DEFAULT_FREIGHT_CONFIG.freightTaxTreatment,
      freightSacCode: shop?.freightSacCode || DEFAULT_FREIGHT_CONFIG.freightSacCode,
      freightUom: shop?.freightUom || DEFAULT_FREIGHT_CONFIG.freightUom,
      freightGstRate: Number(shop?.freightGstRate ?? DEFAULT_FREIGHT_CONFIG.freightGstRate),
    };
    const freightAlloc = calculateFreightAllocation({
      freightAmount: freightAmt,
      config: freightConfig,
      isInterstate: interState,
      lines: cartLines.map((cl) => ({
        hsnSac: cl.hsnSacCodeSnapshot || '',
        gstRate: cl.taxRateSnapshot || 0,
        taxableAmount: cl.taxableAmount,
        cgstAmount: cl.cgstAmount,
        sgstAmount: cl.sgstAmount,
        igstAmount: cl.igstAmount ?? 0,
        cessAmount: cl.cessAmount ?? 0,
      })),
    });

    const totalCgst = money(cgstTotal + freightAlloc.freightCgstAmount);
    const totalSgst = money(sgstTotal + freightAlloc.freightSgstAmount);
    const totalIgst = money(igstTotal + freightAlloc.freightIgstAmount);
    const subtotalWithTaxes = money(overallTaxableAmount + freightAlloc.freightAmount + totalCgst + totalSgst + totalIgst + cessTotal);
    const grandTotalRounded = Math.round(subtotalWithTaxes);
    const roundOff = money(grandTotalRounded - subtotalWithTaxes);

    return {
      lines: cartLines,
      subtotal: money(subtotal),
      lineDiscountTotal: money(lineDiscountTotal),
      invoiceDiscountType: invoice.invoiceDiscountType,
      invoiceDiscountValue: invoice.invoiceDiscountValue,
      invoiceDiscountTotal: money(invoiceDiscountTotal),
      taxableAmount: money(overallTaxableAmount),
      cgstTotal: totalCgst,
      sgstTotal: totalSgst,
      igstTotal: totalIgst,
      cessTotal: money(cessTotal),
      freightAmount: freightAlloc.freightAmount,
      freightTaxTreatment: freightAlloc.freightTaxTreatment,
      freightSacCode: freightAlloc.freightSacCode,
      freightUom: freightAlloc.freightUom,
      freightGstRate: freightAlloc.freightGstRate,
      freightCgstAmount: freightAlloc.freightCgstAmount,
      freightSgstAmount: freightAlloc.freightSgstAmount,
      freightIgstAmount: freightAlloc.freightIgstAmount,
      freightTaxAmount: freightAlloc.freightTaxAmount,
      roundOff,
      grandTotal: grandTotalRounded
    };
  }

  /**
   * Helper to build the POS Draft ViewModel.
   */
  private buildDraftViewModel(invoice: SalesInvoice, lines: SalesInvoiceLine[]): POSDraftViewModel {
    const db = getDatabaseConnection();
    const customer = db.prepare('SELECT * FROM Customer WHERE id = ?').get(invoice.customerId);
    const shop = db.prepare('SELECT * FROM Shop WHERE id = ?').get(invoice.shopId);

    const cart = this.calculateProvisionalTotals(invoice, lines, customer, shop);

    const paymentRows = db.prepare('SELECT * FROM SalesPayment WHERE salesInvoiceId = ? ORDER BY createdAt ASC').all(invoice.id) as any[];
    const payments = paymentRows.map(mapRowToSalesPayment);

    return {
      id: invoice.id,
      shopId: invoice.shopId,
      customerId: invoice.customerId,
      stockLocationId: invoice.stockLocationId,
      draftReference: invoice.draftReference,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      status: invoice.status as any,
      notes: invoice.notes,
      cart,
      heldAt: invoice.heldAt,
      createdAt: invoice.createdAt,
      updatedAt: invoice.updatedAt,
      version: invoice.version,
      invoiceNumber: invoice.invoiceNumber,
      paymentStatus: invoice.paymentStatus as any,
      paidAmount: invoice.paidAmount,
      outstandingAmount: invoice.outstandingAmount,
      payments
    };
  }

  public createDraft(shopId: string, customerId: string): SalesInvoice {
    const customer = this.customerRepo.findById(customerId);
    if (!customer) {
      throw new Error(`Customer with ID ${customerId} not found.`);
    }
    if (customer.shopId !== shopId) {
      throw new Error(`Customer does not belong to this shop.`);
    }
    if (!customer.isActive) {
      throw new Error(`Customer ${customer.name} is inactive.`);
    }

    const nextSeq = this.salesInvoiceRepo.getNextDraftSequence(shopId);
    const draftRef = `DFT-${String(nextSeq).padStart(6, '0')}`;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const invoiceDate = now.split('T')[0];

    return this.salesInvoiceRepo.create({
      id,
      shopId,
      customerId,
      draftReference: draftRef,
      invoiceDate,
      status: 'DRAFT',
      createdAt: now,
      updatedAt: now
    });
  }

  public listDrafts(shopId: string): SalesInvoice[] {
    return this.salesInvoiceRepo.listDrafts(shopId);
  }

  public listSalesHistory(filter: SalesHistoryFilter): SalesHistoryResult {
    const shop = this.shopRepo.getShop();
    if (!shop || shop.id !== filter.shopId) throw new Error('SALE_NOT_FOUND');
    return this.salesInvoiceRepo.listHistory(filter);
  }

  public saveDraft(id: string, input: DraftSalesInvoiceInput): SalesInvoice {
    const db = getDatabaseConnection();
    
    return db.transaction(() => {
      const invoice = this.salesInvoiceRepo.findById(id);
      if (!invoice) {
        throw new Error(`Sales invoice ${id} not found.`);
      }
      if (invoice.status === 'POSTED' || invoice.status === 'CANCELLED') {
        throw new Error(`Cannot edit posted or cancelled invoice.`);
      }
      if (invoice.status === 'HELD') {
        throw new Error(`Held bills must be resumed to DRAFT before editing.`);
      }

      const customer = this.customerRepo.findById(input.customerId);
      if (!customer) {
        throw new Error(`Customer with ID ${input.customerId} not found.`);
      }
      if (customer.shopId !== invoice.shopId) {
        throw new Error(`Customer does not belong to this shop.`);
      }
      if (!customer.isActive) {
        throw new Error(`Customer ${customer.name} is inactive.`);
      }

      const now = new Date().toISOString();
      invoice.customerId = input.customerId;
      invoice.invoiceDate = input.invoiceDate.trim();
      invoice.dueDate = input.dueDate ? input.dueDate.trim() : null;
      invoice.invoiceDiscountType = input.invoiceDiscountType;
      invoice.invoiceDiscountValue = input.invoiceDiscountValue ?? 0;
      invoice.freightAmount = Number(input.freightAmount ?? invoice.freightAmount ?? 0);
      if (input.placeOfSupply !== undefined) {
        invoice.placeOfSupply = resolvePlaceOfSupply(input.placeOfSupply);
        if (input.placeOfSupply && !invoice.placeOfSupply) throw new Error('Choose a valid place of supply.');
      }
      invoice.notes = input.notes ? input.notes.trim() : null;
      invoice.updatedAt = now;

      this.salesLineRepo.deleteByInvoiceId(id);

      let subtotal = 0;
      let lineDiscountTotal = 0;

      for (const lineInput of input.lines) {
        if (lineInput.quantity <= 0 || !Number.isFinite(lineInput.quantity)) {
          throw new Error('Quantity must be greater than zero.');
        }
        if (lineInput.unitPrice < 0 || !Number.isFinite(lineInput.unitPrice)) {
          throw new Error('Unit price cannot be negative.');
        }
        if (lineInput.discountValue < 0 || !Number.isFinite(lineInput.discountValue)) {
          throw new Error('Discount value cannot be negative.');
        }

        const product = this.productRepo.findById(lineInput.productId);
        if (!product) {
          throw new Error(`Product with ID ${lineInput.productId} not found.`);
        }
        if (!product.isActive) {
          throw new Error(`Product ${product.name} is inactive.`);
        }

        const barcodes = this.barcodeRepo.listByProduct(product.id);
        const primaryBarcode = barcodes.find(b => b.isPrimary)?.barcode || barcodes[0]?.barcode || null;

        const selectedUnitId = lineInput.unitId || product.primaryUnitId;
        const unit = this.unitRepo.findById(selectedUnitId);
        if (!unit || !unit.isActive) {
          throw new Error('Selected unit of measure does not exist or is inactive.');
        }

        let conversionFactor = 1.0;
        if (selectedUnitId !== product.primaryUnitId) {
          const mapping = db.prepare('SELECT conversionFactor FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1').get(product.id, selectedUnitId) as any;
          if (!mapping) {
            throw new Error('Selected unit of measure is not allowed or inactive for product.');
          }
          conversionFactor = Number(mapping.conversionFactor);
        }

        const { ConversionEngineService } = require('./conversion-engine.service');
        const conversionEngine = new ConversionEngineService();
        const baseQuantity = conversionEngine.convertToBaseQuantity(
          lineInput.quantity,
          conversionFactor,
          Boolean(unit.decimalAllowed),
          unit.decimalPlaces ?? 3
        );

        let unitNameSnapshot: string | null = unit ? unit.shortName : null;

        let taxCategorySnapshot = 'EXEMPT';
        let taxRateSnapshot = 0;
        let cgstRate = 0;
        let sgstRate = 0;
        let igstRate = 0;
        let cessRate = 0;

        if (product.taxRateId) {
          const tax = this.taxRateRepo.findById(product.taxRateId);
          if (tax) {
            taxCategorySnapshot = tax.taxType;
            taxRateSnapshot = tax.rate;
            cgstRate = tax.cgstRate || 0;
            sgstRate = tax.sgstRate || 0;
            igstRate = tax.igstRate || 0;
            cessRate = tax.cessRate || 0;
          }
        }

        let discountAmount = 0;
        if (lineInput.discountType === 'PERCENT') {
          discountAmount = money((lineInput.unitPrice * lineInput.discountValue) / 100);
        } else if (lineInput.discountType === 'AMOUNT') {
          discountAmount = money(lineInput.discountValue);
        }
        const lineTotal = money(lineInput.quantity * money(lineInput.unitPrice - discountAmount));

        subtotal += lineTotal;
        lineDiscountTotal += money(lineInput.quantity * discountAmount);

        const lineId = crypto.randomUUID();
        const line: SalesInvoiceLine = {
          id: lineId,
          salesInvoiceId: id,
          productId: product.id,
          productCodeSnapshot: product.productCode,
          productNameSnapshot: product.name,
          barcodeSnapshot: primaryBarcode,
          hsnSacCodeSnapshot: product.hsnSacCode,
          productTypeSnapshot: product.productType,
          unitId: selectedUnitId,
          unitNameSnapshot,
          taxRateId: product.taxRateId,
          taxCategorySnapshot: taxCategorySnapshot as any,
          taxRateSnapshot,
          quantity: baseQuantity,
          unitPrice: lineInput.unitPrice,
          mrp: product.cachedMrp || lineInput.unitPrice || 0,
          minimumSellingPrice: product.cachedSellingPrice || 0,
          discountType: lineInput.discountType,
          discountValue: lineInput.discountValue,
          discountAmount,
          invoiceDiscountAllocation: 0,
          taxableAmount: lineTotal,
          cgstRate,
          cgstAmount: 0,
          sgstRate,
          sgstAmount: 0,
          igstRate,
          igstAmount: 0,
          cessRate,
          cessAmount: 0,
          lineTotal,
          inventoryTransactionId: null,
          createdAt: now,
          updatedAt: now,
          transactionQuantity: lineInput.quantity,
          conversionFactor,
          baseQuantity
        };

        this.salesLineRepo.create(line);
      }
      let invoiceDiscountTotal = 0;
      if (invoice.invoiceDiscountType === 'PERCENT') {
        invoiceDiscountTotal = money((subtotal * invoice.invoiceDiscountValue) / 100);
      } else if (invoice.invoiceDiscountType === 'AMOUNT') {
        invoiceDiscountTotal = money(invoice.invoiceDiscountValue);
      }

      const grandTotal = money(Math.max(0, subtotal - invoiceDiscountTotal));

      invoice.subtotal = money(subtotal);
      invoice.lineDiscountTotal = money(lineDiscountTotal);
      invoice.invoiceDiscountTotal = money(invoiceDiscountTotal);
      invoice.taxableAmount = money(grandTotal);
      invoice.grandTotal = money(grandTotal);
      invoice.outstandingAmount = money(grandTotal);

      this.salesInvoiceRepo.update(invoice);
      return invoice;
    })();
  }

  /**
   * Creates a new draft sales invoice for POS.
   */
  public createDraftForPOS(shopId: string, customerId: string, posOwnerUserId?: string, stockLocationId?: string | null): POSDraftViewModel {
    const db = getDatabaseConnection();
    return db.transaction(() => {
      // Validate customer
      this.validateCustomerForShop(customerId, shopId);

      const nextSeq = this.salesInvoiceRepo.getNextDraftSequence(shopId);
      const draftRef = `DFT-${String(nextSeq).padStart(6, '0')}`;
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const invoiceDate = now.split('T')[0];

      const invoice = this.salesInvoiceRepo.create({
        id,
        shopId,
        customerId,
        draftReference: draftRef,
        invoiceDate,
        status: 'DRAFT',
        posOwnerUserId,
        stockLocationId,
        createdAt: now,
        updatedAt: now
      });

      return this.buildDraftViewModel(invoice, []);
    })();
  }

  /**
   * Retrieves a draft invoice for POS.
   */
  public getDraftForPOS(id: string, shopId?: string): POSDraftViewModel {
    const detail = this.getDraft(id, shopId);
    return this.buildDraftViewModel(detail.invoice, detail.lines);
  }

  /**
   * Retrieves detail object directly (for legacy compatibility and sub-operations).
   */
  public getDraft(id: string, shopId?: string): SalesInvoiceDetail {
    const invoice = this.salesInvoiceRepo.findById(id);
    if (!invoice) {
      throw new Error(`Sales invoice ${id} not found.`);
    }
    if (shopId && invoice.shopId !== shopId) {
      throw new Error(`Access denied. Invoice does not belong to this shop.`);
    }
    const lines = this.salesLineRepo.findByInvoiceId(id);
    const db = getDatabaseConnection();
    const paymentRows = db.prepare('SELECT * FROM SalesPayment WHERE salesInvoiceId = ? ORDER BY createdAt ASC').all(id) as any[];
    const payments = paymentRows.map(mapRowToSalesPayment);
    return { invoice, lines, payments };
  }

  /**
   * Lists held bills for POS.
   */
  public listHeldBillsForPOS(shopId: string, posOwnerUserId?: string): POSHeldBillListItem[] {
    const db = getDatabaseConnection();
    const rows = db.prepare(`
      SELECT 
        si.id,
        si.draftReference,
        si.customerId,
        c.name AS customerName,
        c.phone AS customerPhone,
        si.heldAt,
        si.createdAt,
        si.status,
        si.grandTotal AS provisionalTotal,
        si.notes,
        (SELECT COUNT(*) FROM SalesInvoiceLine WHERE salesInvoiceId = si.id) AS lineCount,
        (SELECT COALESCE(SUM(quantity), 0) FROM SalesInvoiceLine WHERE salesInvoiceId = si.id) AS totalQty
      FROM SalesInvoice si
      JOIN Customer c ON c.id = si.customerId
      WHERE si.shopId = ? AND si.branchId IN (SELECT value FROM json_each(?)) AND (? IS NULL OR si.posOwnerUserId = ?) AND (si.status = 'HELD' OR si.status = 'DRAFT')
      ORDER BY COALESCE(si.heldAt, si.createdAt) DESC
    `).all(shopId, JSON.stringify(inventoryReadBranchIds(shopId, this.scope)), posOwnerUserId ?? null, posOwnerUserId ?? null) as any[];

    return rows.map(r => ({
      id: r.id,
      draftReference: r.draftReference,
      customerId: r.customerId,
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      heldAt: r.heldAt || r.createdAt || new Date().toISOString(),
      createdAt: r.createdAt,
      status: r.status,
      lineCount: r.lineCount ?? 0,
      totalQty: r.totalQty ?? 0,
      provisionalTotal: r.provisionalTotal ?? 0,
      notes: r.notes || null
    }));
  }

  /**
   * Saves the entire POS draft atomically.
   */
  public saveDraftFromPOS(id: string, input: POSDraftSaveInput, orderLines?: readonly SalesOrderInvoiceLine[], createdIds?: string[]): POSDraftViewModel {
    const db = getDatabaseConnection();

    return db.transaction(() => {
      const invoice = this.salesInvoiceRepo.findById(id);
      if (!invoice) {
        throw new Error(`Sales invoice ${id} not found.`);
      }
      if (invoice.status === 'POSTED' || invoice.status === 'CANCELLED') {
        throw new Error(`Cannot edit posted or cancelled invoice.`);
      }
      if (invoice.status === 'HELD') {
        throw new Error(`Held bills must be resumed to DRAFT before editing.`);
      }

      // 1. Verify customer is active and belongs to shop
      const customer = this.validateCustomerForShop(input.customerId, invoice.shopId);

      const now = new Date().toISOString();
      invoice.customerId = input.customerId;
      invoice.invoiceDate = input.invoiceDate.trim();
      invoice.dueDate = input.dueDate ? input.dueDate.trim() : null;
      invoice.invoiceDiscountType = input.invoiceDiscountType;
      invoice.invoiceDiscountValue = input.invoiceDiscountValue ?? 0;
      invoice.freightAmount = Number(input.freightAmount ?? invoice.freightAmount ?? 0);
      if (input.placeOfSupply !== undefined) {
        invoice.placeOfSupply = resolvePlaceOfSupply(input.placeOfSupply);
        if (input.placeOfSupply && !invoice.placeOfSupply) throw new Error('Choose a valid place of supply.');
      }
      invoice.notes = input.notes ? input.notes.trim() : null;
      invoice.updatedAt = now;

      // Clean lines first
      this.salesLineRepo.deleteByInvoiceId(id);

      const linesToInsert: SalesInvoiceLine[] = [];

      for (const [index, lineInput] of input.lines.entries()) {
        // Enforce validations
        const product = this.productRepo.findById(lineInput.productId);
        if (!product) {
          throw new Error(`Product with ID ${lineInput.productId} not found.`);
        }
        if (!product.isActive) {
          throw new Error(`Product "${product.name}" is inactive.`);
        }

        const selectedUnitId = lineInput.unitId || product.primaryUnitId;
        const unit = this.unitRepo.findById(selectedUnitId);
        if (!unit || !unit.isActive) {
          throw new Error('Selected unit of measure does not exist or is inactive.');
        }

        let conversionFactor = 1.0;
        if (selectedUnitId !== product.primaryUnitId) {
          const mapping = db.prepare('SELECT conversionFactor FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1').get(product.id, selectedUnitId) as any;
          if (!mapping) {
            throw new Error('Selected unit of measure is not allowed or inactive for product.');
          }
          conversionFactor = Number(mapping.conversionFactor);
        }

        const { ConversionEngineService } = require('./conversion-engine.service');
        const conversionEngine = new ConversionEngineService();
        const baseQuantity = conversionEngine.convertToBaseQuantity(
          lineInput.quantity,
          conversionFactor,
          Boolean(unit.decimalAllowed),
          unit.decimalPlaces ?? 3
        );

        if (lineInput.provisionalUnitPrice < 0 || !Number.isFinite(lineInput.provisionalUnitPrice)) {
          throw new Error('Provisional unit price cannot be negative.');
        }

        if (lineInput.provisionalDiscountValue < 0 || !Number.isFinite(lineInput.provisionalDiscountValue)) {
          throw new Error('Provisional discount value cannot be negative.');
        }

        // Snapshots from database
        const barcodes = this.barcodeRepo.listByProduct(product.id);
        const primaryBarcode = barcodes.find(b => b.isPrimary)?.barcode || barcodes[0]?.barcode || null;

        let unitNameSnapshot: string | null = unit ? unit.shortName : null;

        let taxCategorySnapshot = 'EXEMPT';
        let taxRateSnapshot = 0;
        let cgstRate = 0;
        let sgstRate = 0;
        let igstRate = 0;
        let cessRate = 0;

        if (product.taxRateId) {
          const tax = this.taxRateRepo.findById(product.taxRateId);
          if (tax) {
            taxCategorySnapshot = tax.taxType;
            taxRateSnapshot = tax.rate;
            cgstRate = tax.cgstRate || 0;
            sgstRate = tax.sgstRate || 0;
            igstRate = tax.igstRate || 0;
            cessRate = tax.cessRate || 0;
          }
        }

        const lineId = crypto.randomUUID();
        const line: SalesInvoiceLine = {
          id: lineId,
          salesInvoiceId: id,
          productId: product.id,
          productCodeSnapshot: product.productCode,
          productNameSnapshot: product.name,
          barcodeSnapshot: primaryBarcode,
          hsnSacCodeSnapshot: product.hsnSacCode,
          productTypeSnapshot: product.productType,
          unitId: selectedUnitId,
          unitNameSnapshot,
          taxRateId: product.taxRateId,
          taxCategorySnapshot: taxCategorySnapshot as any,
          taxRateSnapshot,
          quantity: baseQuantity,
          unitPrice: lineInput.provisionalUnitPrice,
          mrp: product.cachedMrp || lineInput.provisionalUnitPrice || 0,
          minimumSellingPrice: null,
          discountType: lineInput.provisionalDiscountType,
          discountValue: lineInput.provisionalDiscountValue,
          discountAmount: 0,
          invoiceDiscountAllocation: 0,
          taxableAmount: 0,
          cgstRate,
          cgstAmount: 0,
          sgstRate,
          sgstAmount: 0,
          igstRate,
          igstAmount: 0,
          cessRate,
          cessAmount: 0,
          lineTotal: 0,
          inventoryTransactionId: null,
          createdAt: now,
          updatedAt: now,
          transactionQuantity: lineInput.quantity,
          conversionFactor,
          baseQuantity,
          ...orderLines?.[index],
        };

        linesToInsert.push(line);
        createdIds?.push(lineId);
      }

      // Persist lines in database
      for (const line of linesToInsert) {
        this.salesLineRepo.create(line);
      }

      // Recalculate and update invoice header
      const shop = db.prepare('SELECT * FROM Shop WHERE id = ?').get(invoice.shopId);
      const cart = this.calculateProvisionalTotals(invoice, linesToInsert, customer, shop);

      // Save provisional values into database SalesInvoice header fields
      invoice.subtotal = cart.subtotal;
      invoice.lineDiscountTotal = cart.lineDiscountTotal;
      invoice.invoiceDiscountTotal = cart.invoiceDiscountTotal;
      invoice.taxableAmount = cart.taxableAmount;
      invoice.cgstTotal = cart.cgstTotal;
      invoice.sgstTotal = cart.sgstTotal;
      invoice.igstTotal = cart.igstTotal;
      invoice.cessTotal = cart.cessTotal;
      invoice.freightAmount = cart.freightAmount ?? 0;
      invoice.freightTaxTreatment = cart.freightTaxTreatment ?? null;
      invoice.freightSacCode = cart.freightSacCode ?? null;
      invoice.freightUom = cart.freightUom ?? null;
      invoice.freightGstRate = cart.freightGstRate ?? 0;
      invoice.freightCgstAmount = cart.freightCgstAmount ?? 0;
      invoice.freightSgstAmount = cart.freightSgstAmount ?? 0;
      invoice.freightIgstAmount = cart.freightIgstAmount ?? 0;
      invoice.freightTaxAmount = cart.freightTaxAmount ?? 0;
      invoice.roundOff = cart.roundOff;
      invoice.grandTotal = cart.grandTotal;
      invoice.outstandingAmount = cart.grandTotal;

      this.salesInvoiceRepo.update(invoice);

      return this.buildDraftViewModel(invoice, linesToInsert);
    })();
  }

  /**
   * Adds a product to a draft cart or increments quantity if duplicate.
   */
  public addDraftLine(invoiceId: string, input: POSCartLineInput): POSDraftViewModel {
    const db = getDatabaseConnection();

    return db.transaction(() => {
      const invoice = this.salesInvoiceRepo.findById(invoiceId);
      if (!invoice) throw new Error(`Draft ${invoiceId} not found.`);
      if (invoice.status !== 'DRAFT') throw new Error('Cannot edit non-draft invoice.');

      const existingLines = this.salesLineRepo.findByInvoiceId(invoiceId);
      const duplicateLine = existingLines.find(line =>
        line.productId === input.productId &&
        (!input.unitId || line.unitId === input.unitId) &&
        Math.abs((line.unitPrice ?? 0) - (input.provisionalUnitPrice ?? 0)) < 0.005 &&
        (line.discountType || 'NONE') === (input.provisionalDiscountType || 'NONE') &&
        Math.abs((line.discountValue ?? 0) - (input.provisionalDiscountValue ?? 0)) < 0.005
      );

      if (duplicateLine) {
        // Enforce increment
        const transactionQuantity = (duplicateLine.transactionQuantity ?? duplicateLine.quantity) + input.quantity;
        const conversionFactor = duplicateLine.conversionFactor ?? 1.0;
        const baseQuantity = Number((transactionQuantity * conversionFactor).toFixed(6));

        duplicateLine.transactionQuantity = transactionQuantity;
        duplicateLine.baseQuantity = baseQuantity;
        duplicateLine.quantity = baseQuantity;
        this.salesLineRepo.update(duplicateLine);
      } else {
        // Create new line snapshot
        const product = this.productRepo.findById(input.productId);
        if (!product) throw new Error('Product not found.');
        if (!product.isActive) throw new Error('Product is inactive.');

        const barcodes = this.barcodeRepo.listByProduct(product.id);
        const primaryBarcode = barcodes.find(b => b.isPrimary)?.barcode || barcodes[0]?.barcode || null;

        const selectedUnitId = input.unitId || product.primaryUnitId;
        let conversionFactor = 1.0;
        let productUomId: string | null = null;
        if (selectedUnitId !== product.primaryUnitId) {
          const mapping = db.prepare('SELECT * FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1').get(product.id, selectedUnitId) as any;
          if (mapping) {
            conversionFactor = Number(mapping.conversionFactor);
            productUomId = mapping.id;
          }
        } else {
          const baseMapping = db.prepare('SELECT * FROM ProductUOM WHERE productId = ? AND isBaseUOM = 1').get(product.id) as any;
          if (baseMapping) {
            productUomId = baseMapping.id;
          }
        }

        const transactionQuantity = input.quantity;
        const baseQuantity = Number((transactionQuantity * conversionFactor).toFixed(6));

        let unitNameSnapshot: string | null = null;
        if (selectedUnitId) {
          const unit = this.unitRepo.findById(selectedUnitId);
          if (unit) {
            unitNameSnapshot = unit.shortName;
          }
        }

        let taxCategorySnapshot = 'EXEMPT';
        let taxRateSnapshot = 0;
        let cgstRate = 0;
        let sgstRate = 0;
        let igstRate = 0;
        let cessRate = 0;

        if (product.taxRateId) {
          const tax = this.taxRateRepo.findById(product.taxRateId);
          if (tax) {
            taxCategorySnapshot = tax.taxType;
            taxRateSnapshot = tax.rate;
            cgstRate = tax.cgstRate || 0;
            sgstRate = tax.sgstRate || 0;
            igstRate = tax.igstRate || 0;
            cessRate = tax.cessRate || 0;
          }
        }

        const now = new Date().toISOString();
        this.salesLineRepo.create({
          id: crypto.randomUUID(),
          salesInvoiceId: invoiceId,
          productId: product.id,
          productCodeSnapshot: product.productCode,
          productNameSnapshot: product.name,
          barcodeSnapshot: primaryBarcode,
          hsnSacCodeSnapshot: product.hsnSacCode,
          productTypeSnapshot: product.productType,
          unitId: selectedUnitId,
          unitNameSnapshot,
          taxRateId: product.taxRateId,
          taxCategorySnapshot: taxCategorySnapshot as any,
          taxRateSnapshot,
          quantity: baseQuantity,
          unitPrice: input.provisionalUnitPrice,
          mrp: product.cachedMrp || input.provisionalUnitPrice || 0,
          minimumSellingPrice: null,
          discountType: input.provisionalDiscountType,
          discountValue: input.provisionalDiscountValue,
          discountAmount: 0,
          invoiceDiscountAllocation: 0,
          taxableAmount: 0,
          cgstRate,
          cgstAmount: 0,
          sgstRate,
          sgstAmount: 0,
          igstRate,
          igstAmount: 0,
          cessRate,
          cessAmount: 0,
          lineTotal: 0,
          inventoryTransactionId: null,
          createdAt: now,
          updatedAt: now,
          transactionQuantity,
          conversionFactor,
          baseQuantity
        });
      }

      // Re-read and build resolved view model
      const updatedLines = this.salesLineRepo.findByInvoiceId(invoiceId);
      const customer = this.customerRepo.findById(invoice.customerId);
      const shop = db.prepare('SELECT * FROM Shop WHERE id = ?').get(invoice.shopId);

      const cart = this.calculateProvisionalTotals(invoice, updatedLines, customer, shop);
      invoice.subtotal = cart.subtotal;
      invoice.lineDiscountTotal = cart.lineDiscountTotal;
      invoice.invoiceDiscountTotal = cart.invoiceDiscountTotal;
      invoice.taxableAmount = cart.taxableAmount;
      invoice.cgstTotal = cart.cgstTotal;
      invoice.sgstTotal = cart.sgstTotal;
      invoice.igstTotal = cart.igstTotal;
      invoice.cessTotal = cart.cessTotal;
      invoice.freightAmount = cart.freightAmount ?? 0;
      invoice.freightTaxTreatment = cart.freightTaxTreatment ?? null;
      invoice.freightSacCode = cart.freightSacCode ?? null;
      invoice.freightUom = cart.freightUom ?? null;
      invoice.freightGstRate = cart.freightGstRate ?? 0;
      invoice.freightCgstAmount = cart.freightCgstAmount ?? 0;
      invoice.freightSgstAmount = cart.freightSgstAmount ?? 0;
      invoice.freightIgstAmount = cart.freightIgstAmount ?? 0;
      invoice.freightTaxAmount = cart.freightTaxAmount ?? 0;
      invoice.roundOff = cart.roundOff;
      invoice.grandTotal = cart.grandTotal;
      invoice.outstandingAmount = cart.grandTotal;
      this.salesInvoiceRepo.update(invoice);

      return this.buildDraftViewModel(invoice, updatedLines);
    })();
  }

  /**
   * Modifies an existing draft line quantity or price.
   */
  public updateDraftLine(invoiceId: string, lineId: string, input: POSCartLineInput): POSDraftViewModel {
    const db = getDatabaseConnection();

    return db.transaction(() => {
      const invoice = this.salesInvoiceRepo.findById(invoiceId);
      if (!invoice) throw new Error(`Draft ${invoiceId} not found.`);
      if (invoice.status !== 'DRAFT') throw new Error('Cannot edit non-draft invoice.');

      const line = this.salesLineRepo.findById(lineId);
      if (!line || line.salesInvoiceId !== invoiceId) {
        throw new Error(`Line ${lineId} not found in this draft.`);
      }

      // Enforce decimal checks
      const product = this.productRepo.findById(line.productId)!;
      const unit = this.unitRepo.findById(line.unitId || product.primaryUnitId);
      const decimalAllowed = unit ? Boolean(unit.decimalAllowed) : false;
      const decimalPlaces = unit ? (unit.decimalPlaces ?? 0) : 0;

      if (input.quantity <= 0 || !Number.isFinite(input.quantity)) {
        throw new Error('Quantity must be greater than zero.');
      }

      if (!decimalAllowed && input.quantity % 1 !== 0) {
        throw new Error(`Product "${product.name}" does not allow decimal quantities.`);
      }

      if (decimalAllowed) {
        const roundedQuantity = Number(input.quantity.toFixed(decimalPlaces));
        if (input.quantity !== roundedQuantity) {
          throw new Error('Quantity exceeds allowed decimal places.');
        }
      }

      const conversionFactor = line.conversionFactor ?? 1;
      const baseQuantity = Number((input.quantity * conversionFactor).toFixed(6));
      line.transactionQuantity = input.quantity;
      line.baseQuantity = baseQuantity;
      line.quantity = baseQuantity;
      line.unitPrice = input.provisionalUnitPrice;
      line.discountType = input.provisionalDiscountType;
      line.discountValue = input.provisionalDiscountValue;
      line.updatedAt = new Date().toISOString();

      this.salesLineRepo.update(line);

      const updatedLines = this.salesLineRepo.findByInvoiceId(invoiceId);
      const customer = this.customerRepo.findById(invoice.customerId);
      const shop = db.prepare('SELECT * FROM Shop WHERE id = ?').get(invoice.shopId);

      const cart = this.calculateProvisionalTotals(invoice, updatedLines, customer, shop);
      invoice.subtotal = cart.subtotal;
      invoice.lineDiscountTotal = cart.lineDiscountTotal;
      invoice.invoiceDiscountTotal = cart.invoiceDiscountTotal;
      invoice.taxableAmount = cart.taxableAmount;
      invoice.cgstTotal = cart.cgstTotal;
      invoice.sgstTotal = cart.sgstTotal;
      invoice.igstTotal = cart.igstTotal;
      invoice.cessTotal = cart.cessTotal;
      invoice.freightAmount = cart.freightAmount ?? 0;
      invoice.freightTaxTreatment = cart.freightTaxTreatment ?? null;
      invoice.freightSacCode = cart.freightSacCode ?? null;
      invoice.freightUom = cart.freightUom ?? null;
      invoice.freightGstRate = cart.freightGstRate ?? 0;
      invoice.freightCgstAmount = cart.freightCgstAmount ?? 0;
      invoice.freightSgstAmount = cart.freightSgstAmount ?? 0;
      invoice.freightIgstAmount = cart.freightIgstAmount ?? 0;
      invoice.freightTaxAmount = cart.freightTaxAmount ?? 0;
      invoice.roundOff = cart.roundOff;
      invoice.grandTotal = cart.grandTotal;
      invoice.outstandingAmount = cart.grandTotal;
      this.salesInvoiceRepo.update(invoice);

      return this.buildDraftViewModel(invoice, updatedLines);
    })();
  }

  /**
   * Deletes a draft line from the cart.
   */
  public removeDraftLine(invoiceId: string, lineId: string): POSDraftViewModel {
    const db = getDatabaseConnection();

    return db.transaction(() => {
      const invoice = this.salesInvoiceRepo.findById(invoiceId);
      if (!invoice) throw new Error(`Draft ${invoiceId} not found.`);
      if (invoice.status !== 'DRAFT') throw new Error('Cannot edit non-draft invoice.');

      this.salesLineRepo.delete(lineId);

      const updatedLines = this.salesLineRepo.findByInvoiceId(invoiceId);
      const customer = this.customerRepo.findById(invoice.customerId);
      const shop = db.prepare('SELECT * FROM Shop WHERE id = ?').get(invoice.shopId);

      const cart = this.calculateProvisionalTotals(invoice, updatedLines, customer, shop);
      invoice.subtotal = cart.subtotal;
      invoice.lineDiscountTotal = cart.lineDiscountTotal;
      invoice.invoiceDiscountTotal = cart.invoiceDiscountTotal;
      invoice.taxableAmount = cart.taxableAmount;
      invoice.cgstTotal = cart.cgstTotal;
      invoice.sgstTotal = cart.sgstTotal;
      invoice.igstTotal = cart.igstTotal;
      invoice.cessTotal = cart.cessTotal;
      invoice.freightAmount = cart.freightAmount ?? 0;
      invoice.freightTaxTreatment = cart.freightTaxTreatment ?? null;
      invoice.freightSacCode = cart.freightSacCode ?? null;
      invoice.freightUom = cart.freightUom ?? null;
      invoice.freightGstRate = cart.freightGstRate ?? 0;
      invoice.freightCgstAmount = cart.freightCgstAmount ?? 0;
      invoice.freightSgstAmount = cart.freightSgstAmount ?? 0;
      invoice.freightIgstAmount = cart.freightIgstAmount ?? 0;
      invoice.freightTaxAmount = cart.freightTaxAmount ?? 0;
      invoice.roundOff = cart.roundOff;
      invoice.grandTotal = cart.grandTotal;
      invoice.outstandingAmount = cart.grandTotal;
      this.salesInvoiceRepo.update(invoice);

      return this.buildDraftViewModel(invoice, updatedLines);
    })();
  }

  /**
   * Atomically reprices a cart when the customer changes.
   */
  public repriceCartForCustomer(invoiceId: string, customerId: string): POSCustomerRepriceResult {
    const db = getDatabaseConnection();

    return db.transaction(() => {
      const invoice = this.salesInvoiceRepo.findById(invoiceId);
      if (!invoice) throw new Error(`Draft ${invoiceId} not found.`);
      if (invoice.status !== 'DRAFT') throw new Error('Only draft invoices can be repriced.');

      // Validate new customer
      const newCustomer = this.validateCustomerForShop(customerId, invoice.shopId);
      const shop = db.prepare('SELECT * FROM Shop WHERE id = ?').get(invoice.shopId);
      const existingLines = this.salesLineRepo.findByInvoiceId(invoiceId);

      const priceChanges: POSPriceChange[] = [];
      const updatedLinesPayload: { line: SalesInvoiceLine; oldPrice: number; oldSource: POSPriceSource; resolvedPrice: any }[] = [];

      for (const line of existingLines) {
        // Resolve new price for customer
        let oldPriceSource: POSPriceSource = 'STANDARD_PRICE_BOOK';
        try {
          const oldResolved = this.priceResolutionService.resolvePrice({
            shopId: invoice.shopId,
            productId: line.productId,
            customerId: invoice.customerId,
            draftDate: invoice.invoiceDate
          });
          oldPriceSource = oldResolved.priceSource;
        } catch {
          // Old fallback
        }

        const newResolved = this.priceResolutionService.resolvePrice({
          shopId: invoice.shopId,
          productId: line.productId,
          customerId: customerId,
          draftDate: invoice.invoiceDate
        });

        priceChanges.push({
          productId: line.productId,
          productName: line.productNameSnapshot,
          oldPrice: line.unitPrice,
          newPrice: newResolved.sellingPrice,
          oldPriceSource,
          newPriceSource: newResolved.priceSource,
          warnings: newResolved.warnings
        });

        const lineCopy = { ...line };
        lineCopy.unitPrice = newResolved.sellingPrice;
        lineCopy.mrp = newResolved.mrp;

        updatedLinesPayload.push({
          line: lineCopy,
          oldPrice: line.unitPrice,
          oldSource: oldPriceSource,
          resolvedPrice: newResolved
        });
      }

      // Apply changes atomically to DB
      for (const item of updatedLinesPayload) {
        this.salesLineRepo.update(item.line);
      }

      // Update header customerId and recalculate totals
      invoice.customerId = customerId;
      const updatedInvoiceLines = this.salesLineRepo.findByInvoiceId(invoiceId);
      const cart = this.calculateProvisionalTotals(invoice, updatedInvoiceLines, newCustomer, shop);

      invoice.subtotal = cart.subtotal;
      invoice.lineDiscountTotal = cart.lineDiscountTotal;
      invoice.invoiceDiscountTotal = cart.invoiceDiscountTotal;
      invoice.taxableAmount = cart.taxableAmount;
      invoice.cgstTotal = cart.cgstTotal;
      invoice.sgstTotal = cart.sgstTotal;
      invoice.igstTotal = cart.igstTotal;
      invoice.cessTotal = cart.cessTotal;
      invoice.freightAmount = cart.freightAmount ?? 0;
      invoice.freightTaxTreatment = cart.freightTaxTreatment ?? null;
      invoice.freightSacCode = cart.freightSacCode ?? null;
      invoice.freightUom = cart.freightUom ?? null;
      invoice.freightGstRate = cart.freightGstRate ?? 0;
      invoice.freightCgstAmount = cart.freightCgstAmount ?? 0;
      invoice.freightSgstAmount = cart.freightSgstAmount ?? 0;
      invoice.freightIgstAmount = cart.freightIgstAmount ?? 0;
      invoice.freightTaxAmount = cart.freightTaxAmount ?? 0;
      invoice.roundOff = cart.roundOff;
      invoice.grandTotal = cart.grandTotal;
      invoice.outstandingAmount = cart.grandTotal;
      this.salesInvoiceRepo.update(invoice);

      return {
        success: true,
        repricedLines: cart.lines,
        priceChanges,
        totals: {
          subtotal: cart.subtotal,
          grandTotal: cart.grandTotal
        }
      };
    })();
  }

  /**
   * Resumes a held bill, transitioning status to DRAFT and re-resolving prices.
   */
  public resumeBillForPOS(id: string, shopId?: string): POSDraftViewModel {
    const db = getDatabaseConnection();

    return db.transaction(() => {
      const invoice = this.salesInvoiceRepo.findById(id);
      if (!invoice) throw new Error(`Sales invoice ${id} not found.`);
      if (shopId && invoice.shopId !== shopId) {
        throw new Error('Invoice does not belong to this shop.');
      }
      if (invoice.status !== 'HELD') {
        throw new Error('Only HELD bills can be resumed.');
      }

      // Transition state HELD -> DRAFT
      const now = new Date().toISOString();
      invoice.status = 'DRAFT';
      invoice.heldAt = null;
      invoice.updatedAt = now;
      this.salesInvoiceRepo.update(invoice);

      // Re-resolve prices
      const lines = this.salesLineRepo.findByInvoiceId(id);
      for (const line of lines) {
        try {
          const resolved = this.priceResolutionService.resolvePrice({
            shopId: invoice.shopId,
            productId: line.productId,
            customerId: invoice.customerId,
            draftDate: invoice.invoiceDate
          });
          line.unitPrice = resolved.sellingPrice;
          line.mrp = resolved.mrp;
          this.salesLineRepo.update(line);
        } catch (err) {
          // Keep original price if resolution fails on resume, or let it throw.
          // The policy says: "re-resolve Customer and prices, show price-change warnings"
        }
      }

      const updatedLines = this.salesLineRepo.findByInvoiceId(id);
      const customer = this.customerRepo.findById(invoice.customerId);
      const shop = db.prepare('SELECT * FROM Shop WHERE id = ?').get(invoice.shopId);

      const cart = this.calculateProvisionalTotals(invoice, updatedLines, customer, shop);
      invoice.subtotal = cart.subtotal;
      invoice.lineDiscountTotal = cart.lineDiscountTotal;
      invoice.invoiceDiscountTotal = cart.invoiceDiscountTotal;
      invoice.taxableAmount = cart.taxableAmount;
      invoice.cgstTotal = cart.cgstTotal;
      invoice.sgstTotal = cart.sgstTotal;
      invoice.igstTotal = cart.igstTotal;
      invoice.cessTotal = cart.cessTotal;
      invoice.freightAmount = cart.freightAmount ?? 0;
      invoice.freightTaxTreatment = cart.freightTaxTreatment ?? null;
      invoice.freightSacCode = cart.freightSacCode ?? null;
      invoice.freightUom = cart.freightUom ?? null;
      invoice.freightGstRate = cart.freightGstRate ?? 0;
      invoice.freightCgstAmount = cart.freightCgstAmount ?? 0;
      invoice.freightSgstAmount = cart.freightSgstAmount ?? 0;
      invoice.freightIgstAmount = cart.freightIgstAmount ?? 0;
      invoice.freightTaxAmount = cart.freightTaxAmount ?? 0;
      invoice.roundOff = cart.roundOff;
      invoice.grandTotal = cart.grandTotal;
      invoice.outstandingAmount = cart.grandTotal;
      this.salesInvoiceRepo.update(invoice);

      return this.buildDraftViewModel(invoice, updatedLines);
    })();
  }

  /**
   * Holds a draft bill.
   */
  public holdBill(id: string, shopId?: string): void {
    const invoice = this.salesInvoiceRepo.findById(id);
    if (!invoice) {
      throw new Error(`Sales invoice ${id} not found.`);
    }
    if (shopId && invoice.shopId !== shopId) {
      throw new Error(`Access denied. Invoice does not belong to this shop.`);
    }
    if (invoice.status !== 'DRAFT') {
      throw new Error('Only DRAFT invoices can be held.');
    }

    const lines = this.salesLineRepo.findByInvoiceId(id);
    if (lines.length === 0) {
      throw new Error('Draft must contain at least one line to be held.');
    }

    const now = new Date().toISOString();
    invoice.status = 'HELD';
    invoice.heldAt = now;
    invoice.updatedAt = now;

    this.salesInvoiceRepo.update(invoice);
  }

  /**
   * Resumes a held bill (legacy method compatibility).
   */
  public resumeBill(id: string, shopId?: string): void {
    const invoice = this.salesInvoiceRepo.findById(id);
    if (!invoice) {
      throw new Error(`Sales invoice ${id} not found.`);
    }
    if (shopId && invoice.shopId !== shopId) {
      throw new Error(`Access denied. Invoice does not belong to this shop.`);
    }
    if (invoice.status !== 'HELD') {
      throw new Error('Only HELD invoices can be resumed.');
    }

    const now = new Date().toISOString();
    invoice.status = 'DRAFT';
    invoice.heldAt = null;
    invoice.updatedAt = now;

    this.salesInvoiceRepo.update(invoice);
  }

  /**
   * Deletes a draft invoice.
   */
  public deleteDraft(id: string, shopId?: string): void {
    const invoice = this.salesInvoiceRepo.findById(id);
    if (!invoice) {
      throw new Error(`Sales invoice ${id} not found.`);
    }
    if (shopId && invoice.shopId !== shopId) {
      throw new Error(`Access denied. Invoice does not belong to this shop.`);
    }
    if (invoice.status !== 'DRAFT' && invoice.status !== 'HELD') {
      throw new Error('Only unposted draft or held invoices can be deleted.');
    }

    this.salesInvoiceRepo.delete(id);
  }

  /**
   * Authoritatively posts a sales invoice in a single transactional unit.
   */
  public postSale(
    invoiceId: string,
    payments: { paymentMode: string; amount: number; referenceNumber?: string | null }[],
    version: number,
    paymentContext?: { contextToken: string; upiConfirmed?: boolean; confirmedUpiAmount?: number },
    order?: {id:string; positions:ReadonlyMap<string,number>}
  ): SalesInvoiceDetail {
    const db = getDatabaseConnection();

    const runTx = db.transaction(() => {
      const now = new Date().toISOString();
      const today = now.substring(0, 10);
      // 1. Read draft invoice
      const invoice = this.salesInvoiceRepo.findById(invoiceId);
      if (!invoice) {
        throw new Error('SALE_NOT_FOUND');
      }
      if (invoice.status === 'POSTED') {
        throw new Error('SALE_ALREADY_POSTED');
      }
      if (invoice.status !== 'DRAFT') {
        throw new Error('SALE_NOT_DRAFT');
      }
      if (invoice.version !== version) {
        throw new Error('STALE_INVOICE_VERSION');
      }

      // 2. Validate customer & shop settings
      const customer = this.customerRepo.findById(invoice.customerId);
      if (!customer) {
        throw new Error('CUSTOMER_NOT_FOUND');
      }
      const shop = this.shopRepo.getShop();
      if (!shop || shop.id !== invoice.shopId) {
        throw new Error('SHOP_NOT_FOUND');
      }

      // 3. Re-resolve prices and recalculate totals
      const lines = this.salesLineRepo.findByInvoiceId(invoiceId);
      if (lines.length === 0) {
        throw new Error('EMPTY_CART');
      }

      const { interState, snapshot } = this.resolveTaxIdentity(invoice, customer, shop);

      let subtotalPaise = 0;
      let lineDiscountTotalPaise = 0;

      const resolvedLines: SalesInvoiceLine[] = lines.map(line => {
        const product = this.productRepo.findById(line.productId);
        if (!product) throw new Error('PRODUCT_NOT_FOUND');

        // Resolve UOM details
        const selectedUnitId = line.unitId || product.primaryUnitId;
        const unit = this.unitRepo.findById(selectedUnitId);
        if (!unit || !unit.isActive) {
          throw new Error('INVALID_UOM');
        }

        let conversionFactor = 1.0;
        if (selectedUnitId !== product.primaryUnitId) {
          const mapping = db.prepare('SELECT * FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1').get(product.id, selectedUnitId) as any;
          if (!mapping || !mapping.salesAllowed) {
            throw new Error('UOM_NOT_ALLOWED_FOR_SALES');
          }
          conversionFactor = Number(mapping.conversionFactor);
        }

        // Recompute baseQuantity server-side
        const { ConversionEngineService } = require('./conversion-engine.service');
        const conversionEngine = new ConversionEngineService();
        const authoritativeBaseQty = conversionEngine.convertToBaseQuantity(
          line.transactionQuantity ?? line.quantity,
          conversionFactor,
          Boolean(unit.decimalAllowed),
          unit.decimalPlaces ?? 3
        );

        if (order) {
          // Only a persisted, same-scope order can authorize a historical rate.
          const saved = db.prepare(`SELECT l.pricePaise FROM SalesOrderLine l JOIN SalesOrder o ON o.id=l.orderId
            JOIN SalesInvoice i ON i.id=? AND i.shopId=o.shopId AND i.branchId=o.branchId
              AND i.stockLocationId=o.stockLocationId AND i.customerId=o.customerId
            WHERE o.id=? AND o.status IN ('DRAFT','CONFIRMED') AND l.position=? AND l.productId=? AND l.unitId=?`)
            .get(invoiceId,order.id,order.positions.get(line.id)??-1,line.productId,selectedUnitId) as {pricePaise:number}|undefined;
          if (!saved || saved.pricePaise/100 !== line.unitPrice) throw Error('ORDER_PRICE_MISMATCH');
        } else {
          const resolved = this.priceResolutionService.resolvePrice({
            shopId: invoice.shopId,
            productId: line.productId,
            customerId: invoice.customerId,
            draftDate: invoice.invoiceDate,
            uomId: selectedUnitId
          });
          if (!resolved || resolved.sellingPrice === undefined) {
            throw new Error('PRODUCT_PRICE_NOT_FOUND');
          }
          if (resolved.sellingPrice !== line.unitPrice) {
            throw new Error('PRICE_CHANGED');
          }
        }

        const qty = line.transactionQuantity ?? line.quantity;
        const { grossPaise: baseAmountPaise, discountPaise: lineDiscountPaise, unitDiscountPaise } =
          calculateSalesLineDiscount(
            Math.round(line.unitPrice * 100), qty, line.discountType, line.discountValue, line.extraDiscountAmount ?? 0,
          );
        const taxableAmountPaise = baseAmountPaise - lineDiscountPaise;

        subtotalPaise += taxableAmountPaise;
        lineDiscountTotalPaise += lineDiscountPaise;

        return {
          ...line,
          ...(order || line.weightUnit ? {} : calculateLineWeight(product, authoritativeBaseQty)),
          discountAmount: line.extraDiscountAmount ? lineDiscountPaise / 100 / qty : unitDiscountPaise / 100,
          taxableAmount: taxableAmountPaise / 100,
          lineTotal: taxableAmountPaise / 100
        };
      });

      let invoiceDiscountTotalPaise = 0;
      if (invoice.invoiceDiscountType === 'PERCENT') {
        invoiceDiscountTotalPaise = Math.round((subtotalPaise * invoice.invoiceDiscountValue) / 100);
      } else if (invoice.invoiceDiscountType === 'AMOUNT') {
        invoiceDiscountTotalPaise = Math.round(invoice.invoiceDiscountValue * 100);
      }

      let overallTaxableAmountPaise = Math.max(0, subtotalPaise - invoiceDiscountTotalPaise);

      // Allocate invoice discount and calculate line taxes
      let allocatedTotalPaise = 0;
      let cgstTotalPaise = 0;
      let sgstTotalPaise = 0;
      let igstTotalPaise = 0;
      let cessTotalPaise = 0;

      const processedLines: SalesInvoiceLine[] = resolvedLines.map((line, idx) => {
        let allocationPaise = 0;
        const lineTaxablePaise = Math.round(line.taxableAmount * 100);

        if (subtotalPaise > 0) {
          if (idx === resolvedLines.length - 1) {
            allocationPaise = invoiceDiscountTotalPaise - allocatedTotalPaise;
          } else {
            allocationPaise = Math.round((invoiceDiscountTotalPaise * lineTaxablePaise) / subtotalPaise);
            allocatedTotalPaise += allocationPaise;
          }
        }

        const allocatedTaxableAmountPaise = Math.max(0, lineTaxablePaise - allocationPaise);

        // Taxes
        const taxRate = line.taxRateSnapshot;
        let cgstRate = 0;
        let sgstRate = 0;
        let igstRate = 0;
        let cessRate = line.cessRate || 0;

        if (line.taxCategorySnapshot === 'GST') {
          if (interState) {
            igstRate = taxRate;
          } else {
            cgstRate = taxRate / 2;
            sgstRate = taxRate / 2;
          }
        }

        const cgstAmountPaise = Math.round((allocatedTaxableAmountPaise * cgstRate) / 100);
        const sgstAmountPaise = Math.round((allocatedTaxableAmountPaise * sgstRate) / 100);
        const igstAmountPaise = Math.round((allocatedTaxableAmountPaise * igstRate) / 100);
        const cessAmountPaise = Math.round((allocatedTaxableAmountPaise * cessRate) / 100);

        cgstTotalPaise += cgstAmountPaise;
        sgstTotalPaise += sgstAmountPaise;
        igstTotalPaise += igstAmountPaise;
        cessTotalPaise += cessAmountPaise;

        const lineTotalPaise = allocatedTaxableAmountPaise + cgstAmountPaise + sgstAmountPaise + igstAmountPaise + cessAmountPaise;

        return {
          ...line,
          invoiceDiscountAllocation: allocationPaise / 100,
          taxableAmount: allocatedTaxableAmountPaise / 100,
          cgstRate,
          cgstAmount: cgstAmountPaise / 100,
          sgstRate,
          sgstAmount: sgstAmountPaise / 100,
          igstRate,
          igstAmount: igstAmountPaise / 100,
          cessRate,
          cessAmount: cessAmountPaise / 100,
          lineTotal: lineTotalPaise / 100
        };
      });

      const freightAmt = Number(invoice.freightAmount || 0);
      const freightConfig: FreightConfig = {
        freightEnabled: shop?.freightEnabled !== undefined ? Boolean((shop as any).freightEnabled) : DEFAULT_FREIGHT_CONFIG.freightEnabled,
        freightTaxTreatment: (shop as any)?.freightTaxTreatment || DEFAULT_FREIGHT_CONFIG.freightTaxTreatment,
        freightSacCode: (shop as any)?.freightSacCode || DEFAULT_FREIGHT_CONFIG.freightSacCode,
        freightUom: (shop as any)?.freightUom || DEFAULT_FREIGHT_CONFIG.freightUom,
        freightGstRate: Number((shop as any)?.freightGstRate ?? DEFAULT_FREIGHT_CONFIG.freightGstRate),
      };
      const freightAlloc = calculateFreightAllocation({
        freightAmount: freightAmt,
        config: freightConfig,
        isInterstate: interState,
        lines: processedLines.map((pl) => ({
          hsnSac: pl.hsnSacCodeSnapshot || '',
          gstRate: pl.taxRateSnapshot || 0,
          taxableAmount: pl.taxableAmount,
          cgstAmount: pl.cgstAmount,
          sgstAmount: pl.sgstAmount,
          igstAmount: pl.igstAmount,
          cessAmount: pl.cessAmount,
        })),
      });
      const freightPaise = Math.round(freightAlloc.freightAmount * 100);
      const freightCgstPaise = Math.round(freightAlloc.freightCgstAmount * 100);
      const freightSgstPaise = Math.round(freightAlloc.freightSgstAmount * 100);
      const freightIgstPaise = Math.round(freightAlloc.freightIgstAmount * 100);

      cgstTotalPaise += freightCgstPaise;
      sgstTotalPaise += freightSgstPaise;
      igstTotalPaise += freightIgstPaise;

      const grandTotalPaise = overallTaxableAmountPaise + freightPaise + cgstTotalPaise + sgstTotalPaise + igstTotalPaise + cessTotalPaise;
      const grandTotalRounded = Math.round(grandTotalPaise / 100);
      const roundOffPaise = (grandTotalRounded * 100) - grandTotalPaise;

      // 4. Validate Fulfillment Location & Stock
      const fulfillmentLocationId = inventoryWriteLocationId(
        invoice.shopId,
        this.scope,
        'allowSales',
        invoice.stockLocationId,
      );
      if (invoice.stockLocationId !== fulfillmentLocationId) {
        db.prepare('UPDATE SalesInvoice SET stockLocationId = ? WHERE id = ?').run(fulfillmentLocationId, invoice.id);
        invoice.stockLocationId = fulfillmentLocationId;
      }

      for (const line of processedLines) {
        if (line.productTypeSnapshot === 'GOODS') {
          const product = this.productRepo.findById(line.productId);
          if (product && product.trackInventory) {
            const currentStock = this.inventoryTxRepo.currentSellableStock(
              invoice.shopId,
              line.productId,
              fulfillmentLocationId,
            );

            const shop = this.shopRepo.getShop();
            const allowNegativeStock = resolveEffectiveNegativeStock(product, shop || { allowNegativeStockGlobally: false });
            if (currentStock - line.baseQuantity < 0 && !allowNegativeStock) {
              throw new Error('INSUFFICIENT_STOCK');
            }
          }
        }
      }

      // 5. Validate Payments
      let totalAllocatedPaise = 0;
      let cashAllocatedPaise = 0;
      let cardAllocatedPaise = 0;
      let bankTransferAllocatedPaise = 0;
      let upiAllocatedPaise = 0;
      let creditAllocatedPaise = 0;

      for (const pay of payments) {
        if (!Number.isFinite(pay.amount) || pay.amount < 0 ||
            !['CASH', 'CARD', 'UPI', 'BANK_TRANSFER', 'CREDIT'].includes(pay.paymentMode)) {
          throw new Error('INVALID_PAYMENT_ALLOCATION');
        }
        const amtPaise = Math.round(pay.amount * 100);
        totalAllocatedPaise += amtPaise;

        if (pay.paymentMode === 'CASH') cashAllocatedPaise += amtPaise;
        else if (pay.paymentMode === 'CARD') cardAllocatedPaise += amtPaise;
        else if (pay.paymentMode === 'BANK_TRANSFER') bankTransferAllocatedPaise += amtPaise;
        else if (pay.paymentMode === 'UPI') upiAllocatedPaise += amtPaise;
        else if (pay.paymentMode === 'CREDIT') creditAllocatedPaise += amtPaise;
      }

      if (totalAllocatedPaise !== grandTotalRounded * 100) {
        throw new Error('INVALID_PAYMENT_ALLOCATION');
      }

      // Credit Customer Rules
      if (creditAllocatedPaise > 0) {
        if (customer.customerType === 'WALK_IN' || customer.isWalkIn || customer.customerCode === 'WALKIN') {
          throw new Error('CREDIT_CUSTOMER_REQUIRED');
        }
      }

      // UPI Settings & Context checks
      if (upiAllocatedPaise > 0) {
        if (!shop.merchantUpiId || !shop.merchantUpiId.trim()) {
          throw new Error('UPI_NOT_CONFIGURED');
        }
        if (!paymentContext || !paymentContext.upiConfirmed || paymentContext.confirmedUpiAmount !== (upiAllocatedPaise / 100)) {
          throw new Error('UPI_CONFIRMATION_REQUIRED');
        }
      }

      // 6. Draw Official sequence from configurable Number Series
      const invoiceNumber = this.numberSeriesRepo.nextFormattedNumber(invoice.shopId, 'SALES_INVOICE', invoice.invoiceDate);

      // 7. Update SalesInvoice
      const nonCreditPaidPaise = cashAllocatedPaise + cardAllocatedPaise + upiAllocatedPaise + bankTransferAllocatedPaise;
      const outstandingPaise = (grandTotalRounded * 100) - nonCreditPaidPaise;

      let paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' = 'UNPAID';
      if (outstandingPaise === 0) {
        paymentStatus = 'PAID';
      } else if (outstandingPaise > 0 && nonCreditPaidPaise > 0) {
        paymentStatus = 'PARTIALLY_PAID';
      }

      invoice.invoiceNumber = invoiceNumber;
      invoice.invoiceDate = today;
      invoice.status = 'POSTED';
      invoice.taxIdentitySnapshot = snapshot;
      invoice.paymentStatus = paymentStatus;
      invoice.subtotal = subtotalPaise / 100;
      invoice.lineDiscountTotal = lineDiscountTotalPaise / 100;
      invoice.invoiceDiscountTotal = invoiceDiscountTotalPaise / 100;
      invoice.taxableAmount = overallTaxableAmountPaise / 100;
      invoice.cgstTotal = cgstTotalPaise / 100;
      invoice.sgstTotal = sgstTotalPaise / 100;
      invoice.igstTotal = igstTotalPaise / 100;
      invoice.cessTotal = cessTotalPaise / 100;
      invoice.freightAmount = freightAlloc.freightAmount;
      invoice.freightTaxTreatment = freightAlloc.freightTaxTreatment;
      invoice.freightSacCode = freightAlloc.freightSacCode;
      invoice.freightUom = freightAlloc.freightUom;
      invoice.freightGstRate = freightAlloc.freightGstRate;
      invoice.freightCgstAmount = freightAlloc.freightCgstAmount;
      invoice.freightSgstAmount = freightAlloc.freightSgstAmount;
      invoice.freightIgstAmount = freightAlloc.freightIgstAmount;
      invoice.freightTaxAmount = freightAlloc.freightTaxAmount;
      invoice.roundOff = roundOffPaise / 100;
      invoice.grandTotal = grandTotalRounded;
      invoice.paidAmount = nonCreditPaidPaise / 100;
      invoice.outstandingAmount = outstandingPaise / 100;
      invoice.postedAt = now;
      invoice.updatedAt = now;

      this.salesInvoiceRepo.update(invoice);

      // 8. Update lines and create inventory transactions
      for (const line of processedLines) {
        let invTxId: string | null = null;

        if (line.productTypeSnapshot === 'GOODS') {
          const product = this.productRepo.findById(line.productId);
          if (product && product.trackInventory) {
            const invTx = this.inventoryTxRepo.create({
              shopId: invoice.shopId,
              productId: line.productId,
              stockLocationId: fulfillmentLocationId,
              requiredCapability: 'allowSales',
              transactionType: 'SALE_OUT',
              quantity: -line.quantity,
              unitCost: product.cachedPurchasePrice || 0,
              referenceType: 'SALES_INVOICE',
              referenceId: invoice.id,
              referenceNumber: invoiceNumber,
              occurredAt: invoice.invoiceDate
            });
            invTxId = invTx.id;
          }
        }

        const lineCopy = {
          ...line,
          inventoryTransactionId: invTxId,
          updatedAt: now
        };
        this.salesLineRepo.update(lineCopy);
      }

      // 9. Persist SalesPayments
      for (const pay of payments) {
        if (pay.amount > 0) {
          const paymentId = crypto.randomUUID();
          db.prepare(`
            INSERT INTO SalesPayment (
              id, salesInvoiceId, paymentMode, amount, referenceNumber, paymentDate, status, notes, idempotencyKey, createdAt, paymentSource
            ) VALUES (?, ?, ?, ?, ?, ?, 'CAPTURED', NULL, NULL, ?, 'SALE_CHECKOUT')
          `).run(
            paymentId,
            invoice.id,
            pay.paymentMode,
            pay.amount,
            pay.referenceNumber || null,
            invoice.invoiceDate,
            now
          );
          if (pay.paymentMode !== 'CREDIT') {
            recordSalesBankMovement(db, {
              shopId: invoice.shopId,
              paymentId,
              paymentMode: pay.paymentMode,
              amountPaise: Math.round(pay.amount * 100),
              transactionDate: invoice.invoiceDate,
              referenceNumber: pay.referenceNumber || null,
              recordedBy: 'Sales Checkout',
            });
          }
        }
      }

      // 10. Ledger posting for registered customers
      const isWalkIn = customer.customerType === 'WALK_IN' || customer.isWalkIn || customer.customerCode === 'WALKIN';
      if (!isWalkIn) {
        // Debit grandTotal
        this.customerLedgerRepo.create({
          customerId: invoice.customerId,
          shopId: invoice.shopId,
          entryType: 'SALE',
          referenceType: 'SALES_INVOICE',
          referenceId: invoice.id,
          referenceNumber: invoiceNumber,
          debitAmount: grandTotalRounded,
          creditAmount: 0,
          occurredAt: invoice.invoiceDate
        });

        // Credit non-credit paid
        const nonCreditPaidVal = nonCreditPaidPaise / 100;
        if (nonCreditPaidVal > 0) {
          this.customerLedgerRepo.create({
            customerId: invoice.customerId,
            shopId: invoice.shopId,
            entryType: 'RECEIPT',
            referenceType: 'SALES_INVOICE',
            referenceId: invoice.id,
            referenceNumber: invoiceNumber,
            debitAmount: 0,
            creditAmount: nonCreditPaidVal,
            occurredAt: invoice.invoiceDate
          });
        }
      }

      if(outstandingPaise>0 && useAdvance(invoice.shopId,inventoryWriteBranchId(invoice.shopId,this.scope),invoiceId)){
        return {invoice:this.salesInvoiceRepo.findById(invoiceId)!,lines:this.salesLineRepo.findByInvoiceId(invoiceId)};
      }
      return {
        invoice,
        lines: this.salesLineRepo.findByInvoiceId(invoiceId)
      };
    });

    return runTx() as SalesInvoiceDetail;
  }

  public calculatePOSCartInMem(
    shopId: string,
    customerId: string,
    linesInput: any[],
    invoiceDiscountType: 'NONE' | 'PERCENT' | 'AMOUNT',
    invoiceDiscountValue: number,
    freightAmount = 0,
    orderLines?: readonly SalesOrderInvoiceLine[], placeOfSupply?: string | null,
  ): POSCart {
    const customer = this.customerRepo.findById(customerId);
    if (!customer) throw new Error('Customer not found');
    const shop = this.shopRepo.getShop();
    if (!shop) throw new Error('Shop not found');

    const invoice: any = {
      shopId,
      branchId: inventoryWriteBranchId(shopId, this.scope),
      stockLocationId: inventoryWriteLocationId(shopId, this.scope, 'allowSales'),
      placeOfSupply,
      customerId,
      invoiceDate: new Date().toISOString().slice(0, 10),
      invoiceDiscountType,
      invoiceDiscountValue,
      freightAmount: Number(freightAmount || 0),
    };

    const lines: SalesInvoiceLine[] = linesInput.map((lineInput, index) => {
      const product = this.productRepo.findById(lineInput.productId);
      if (!product) throw new Error(`Product ${lineInput.productId} not found`);
      
      const barcodes = this.barcodeRepo.listByProduct(product.id);
      const primaryBarcode = barcodes.find(b => b.isPrimary)?.barcode || barcodes[0]?.barcode || null;

      const selectedUnitId = lineInput.unitId || product.primaryUnitId;
      const db = getDatabaseConnection();
      let conversionFactor = 1.0;
      if (selectedUnitId !== product.primaryUnitId) {
        const mapping = db.prepare('SELECT * FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1').get(product.id, selectedUnitId) as any;
        if (mapping) {
          conversionFactor = Number(mapping.conversionFactor);
        }
      }

      const transactionQuantity = lineInput.quantity;
      const baseQuantity = Number((transactionQuantity * conversionFactor).toFixed(6));

      let unitNameSnapshot: string | null = null;
      if (selectedUnitId) {
        const unit = this.unitRepo.findById(selectedUnitId);
        if (unit) unitNameSnapshot = unit.shortName;
      }

      let taxCategorySnapshot = 'EXEMPT';
      let taxRateSnapshot = 0;
      let cgstRate = 0;
      let sgstRate = 0;
      let igstRate = 0;
      let cessRate = 0;

      if (product.taxRateId) {
        const tax = this.taxRateRepo.findById(product.taxRateId);
        if (tax) {
          taxCategorySnapshot = tax.taxType;
          taxRateSnapshot = tax.rate;
          cgstRate = tax.cgstRate || 0;
          sgstRate = tax.sgstRate || 0;
          igstRate = tax.igstRate || 0;
          cessRate = tax.cessRate || 0;
        }
      }

      return {
        id: `temp-line-${index}`,
        salesInvoiceId: 'temp-invoice',
        productId: product.id,
        productCodeSnapshot: product.productCode,
        productNameSnapshot: product.name,
        barcodeSnapshot: primaryBarcode,
        unitId: selectedUnitId,
        unitNameSnapshot,
        taxRateId: product.taxRateId,
        taxCategorySnapshot: taxCategorySnapshot as any,
        taxRateSnapshot,
        cgstRate,
        sgstRate,
        igstRate,
        cessRate,
        hsnSacCodeSnapshot: product.hsnSacCode,
        productTypeSnapshot: product.productType,
        quantity: baseQuantity,
        unitPrice: lineInput.provisionalUnitPrice,
        mrp: product.cachedMrp || 0,
        minimumSellingPrice: null,
        discountType: lineInput.provisionalDiscountType,
        discountValue: lineInput.provisionalDiscountValue,
        discountAmount: 0,
        invoiceDiscountAllocation: 0,
        taxableAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: 0,
        inventoryTransactionId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        transactionQuantity,
        conversionFactor,
        baseQuantity,
        extraDiscountAmount: orderLines?.[index]?.extraDiscountAmount,
      };
    });

    return this.calculateProvisionalTotals(invoice, lines, customer, shop);
  }

  /**
   * Authoritatively records customer payment against a posted invoice.
   */
  public receiveCustomerPayment(
    invoiceId: string,
    paymentMode: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER',
    amount: number,
    referenceNumber?: string | null,
    paymentContext?: { upiConfirmed?: boolean; confirmedUpiAmount?: number },
    manual?: { id: string; date: string; modeLabel: string }
  ): SalesInvoiceDetail {
    const db = getDatabaseConnection();

    return db.transaction(() => {
      const now = new Date().toISOString();
      const today = manual?.date ?? now.substring(0, 10);

      // 1. Read invoice
      const invoice = this.salesInvoiceRepo.findById(invoiceId);
      if (!invoice) {
        throw new Error('SALE_NOT_FOUND');
      }

      // 2. Status check
      if (invoice.status === 'CANCELLED') {
        throw new Error('SALE_ALREADY_CANCELLED');
      }
      if (invoice.status !== 'POSTED') {
        throw new Error('SALE_NOT_POSTED');
      }

      // 3. Customer validation
      const customer = this.customerRepo.findById(invoice.customerId);
      if (!customer) {
        throw new Error('CUSTOMER_NOT_FOUND');
      }
      const isWalkIn = customer.customerType === 'WALK_IN' || customer.isWalkIn || customer.customerCode === 'WALKIN' || customer.customerCode === 'WALK-IN';
      if (isWalkIn) {
        throw new Error('CUSTOMER_PAYMENT_NOT_ALLOWED');
      }

      // 4. Shop Settings
      const shop = this.shopRepo.getShop();
      if (!shop || shop.id !== invoice.shopId) {
        throw new Error('SHOP_NOT_FOUND');
      }

      // 5. Amount validation
      if (amount <= 0 || !Number.isFinite(amount)) {
        throw new Error('PAYMENT_AMOUNT_INVALID');
      }

      const outstandingPaise = Math.round(invoice.outstandingAmount * 100);
      if (outstandingPaise === 0) {
        throw new Error('INVOICE_ALREADY_PAID');
      }

      const inputPaise = Math.round(amount * 100);
      if (inputPaise <= 0) throw new Error('PAYMENT_AMOUNT_INVALID');
      if (inputPaise > outstandingPaise) {
        throw new Error('PAYMENT_EXCEEDS_OUTSTANDING');
      }

      // 6. UPI QR validation
      if (paymentMode === 'UPI' && !manual) {
        if (!shop.merchantUpiId || !shop.merchantUpiId.trim()) {
          throw new Error('UPI_NOT_CONFIGURED');
        }
        if (!paymentContext || !paymentContext.upiConfirmed || paymentContext.confirmedUpiAmount !== amount) {
          throw new Error('UPI_CONFIRMATION_REQUIRED');
        }
      }

      // 7. Insert SalesPayment
      const paymentId = manual?.id ?? crypto.randomUUID();
      db.prepare(`
        INSERT INTO SalesPayment (
          id, salesInvoiceId, paymentMode, amount, referenceNumber, paymentDate, status, notes, idempotencyKey, createdAt, paymentSource
        ) VALUES (?, ?, ?, ?, ?, ?, 'CAPTURED', NULL, NULL, ?, 'OUTSTANDING_RECOVERY')
      `).run(
        paymentId,
        invoice.id,
        paymentMode,
        inputPaise / 100,
        referenceNumber || null,
        today,
        now
      );

      // 8. Insert CustomerLedger RECEIPT
      this.customerLedgerRepo.create({
        customerId: invoice.customerId,
        shopId: invoice.shopId,
        entryType: 'RECEIPT',
        // Reversals verify the exact captured payment, including POS recoveries.
        referenceType: 'SALES_PAYMENT',
        referenceId: paymentId,
        referenceNumber: invoice.invoiceNumber,
        debitAmount: 0,
        creditAmount: inputPaise / 100,
        occurredAt: today,
        notes: manual ? `Manually recorded ${manual.modeLabel} receipt` : `Outstanding recovery via ${paymentMode}`
      });

      if (!manual) {
        recordSalesBankMovement(db, {
          shopId: invoice.shopId,
          paymentId,
          paymentMode,
          amountPaise: inputPaise,
          transactionDate: today,
          referenceNumber: referenceNumber || null,
          recordedBy: 'Customer Receipt',
        });
      }

      // 9. Recalculate paid & outstanding fields
      const newPaidPaise = Math.round(invoice.paidAmount * 100) + inputPaise;
      const newOutstandingPaise = outstandingPaise - inputPaise;

      let paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' = 'UNPAID';
      if (newOutstandingPaise === 0) {
        paymentStatus = 'PAID';
      } else if (newOutstandingPaise < Math.round(invoice.grandTotal * 100)) {
        paymentStatus = 'PARTIALLY_PAID';
      }

      invoice.paidAmount = newPaidPaise / 100;
      invoice.outstandingAmount = newOutstandingPaise / 100;
      invoice.paymentStatus = paymentStatus;
      invoice.updatedAt = now;

      // Persist update (triggers version/concurrency mismatch check)
      this.salesInvoiceRepo.update(invoice);

      return this.getDraft(invoiceId, shop.id);
    })();
  }

  public reverseDmsReceipt(paymentId: string, reason: string): void {
    const db = getDatabaseConnection();
    db.transaction(() => {
      const payment = db.prepare(`
        SELECT p.salesInvoiceId, p.amount FROM SalesPayment p JOIN BankMovement m ON m.paymentId = p.id
        WHERE p.id = ? AND p.status = 'CAPTURED'
      `).get(paymentId) as { salesInvoiceId: string; amount: number } | undefined;
      const invoice = payment && this.salesInvoiceRepo.findById(payment.salesInvoiceId);
      if (!payment || !invoice || invoice.status !== 'POSTED' || !invoice.invoiceNumber) {
        throw new Error('Receipt is unavailable for reversal.');
      }
      if (!reason.trim()) throw new Error('Enter a reversal reason.');
      const paid = Math.round(invoice.paidAmount * 100) - Math.round(payment.amount * 100);
      if (paid < 0) throw new Error('Receipt amount exceeds the invoice paid amount.');
      const now = new Date().toISOString();
      new CustomerLedgerService(this.scope).recordReceiptReversal({
        customerId: invoice.customerId, shopId: invoice.shopId, paymentId, invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber, amount: payment.amount, occurredAt: now, reason,
      });
      db.prepare("UPDATE SalesPayment SET status = 'REVERSED' WHERE id = ?").run(paymentId);
      invoice.paidAmount = paid / 100;
      invoice.outstandingAmount = (Math.round(invoice.outstandingAmount * 100) + Math.round(payment.amount * 100)) / 100;
      invoice.paymentStatus = invoice.outstandingAmount < invoice.grandTotal ? 'PARTIALLY_PAID' : 'UNPAID';
      invoice.updatedAt = now;
      this.salesInvoiceRepo.update(invoice);
    })();
  }

  /**
   * Cancels a posted sale invoice, reversing all stock, payment, and ledger effects.
   */
  public cancelSale(invoiceId: string, reason: string, version: number, actor = 'Desktop'): SalesInvoiceDetail {
    const db = getDatabaseConnection();

    return db.transaction(() => {
      const now = new Date().toISOString();
      const today = now.substring(0, 10);

      // 1. Read invoice
      const invoice = this.salesInvoiceRepo.findById(invoiceId);
      if (!invoice) {
        throw new Error('SALE_NOT_FOUND');
      }

      // 2. State & validation checks
      if (invoice.status === 'CANCELLED') {
        throw new Error('SALE_ALREADY_CANCELLED');
      }
      if (invoice.status !== 'POSTED') {
        throw new Error('SALE_NOT_POSTED');
      }
      if (invoice.version !== version) {
        throw new Error('STALE_INVOICE_VERSION');
      }
      if (!reason || !reason.trim()) {
        throw new Error('CANCELLATION_REASON_REQUIRED');
      }
      if (db.prepare(`SELECT 1 FROM SalesPayment p JOIN BankMovement m ON m.paymentId = p.id
        WHERE p.salesInvoiceId = ? AND p.status = 'CAPTURED' AND p.paymentSource = 'OUTSTANDING_RECOVERY'`).get(invoiceId)) {
        throw new Error('Reverse the allocated bank receipts before cancelling this invoice.');
      }
      if (db.prepare("SELECT 1 FROM SalesReturn WHERE salesInvoiceId = ? AND status = 'POSTED'").get(invoiceId)) {
        throw new Error('Cancel the posted sales returns before cancelling this invoice.');
      }
      // The final invoice pointer is only a convenience. Earlier splits belong to the same order.
      const order = db.prepare(`SELECT o.id,o.status,o.invoiceId FROM SalesOrderInvoiceLink k
        JOIN SalesOrder o ON o.id=k.orderId JOIN SalesInvoice i ON i.id=k.invoiceId
        WHERE k.invoiceId=? AND o.shopId=i.shopId AND o.branchId=i.branchId
          AND o.customerId=i.customerId AND o.stockLocationId=i.stockLocationId`)
        .get(invoiceId) as {id:string; status:string; invoiceId:string|null}|undefined;
      if (!order && db.prepare(`SELECT 1 FROM SalesOrderInvoiceLink WHERE invoiceId=?
          UNION ALL SELECT 1 FROM SalesOrder WHERE invoiceId=?`).get(invoiceId,invoiceId))
        throw Error('Reconcile the order invoice link before cancellation.');
      if (order) {
        if (!['INVOICED','CONFIRMED'].includes(order.status))
          throw Error('A dispatched or closed order requires a sales return.');
        if (invoice.paidAmount > 0 || db.prepare(`SELECT 1 FROM SalesPayment
          WHERE salesInvoiceId=? AND status='CAPTURED' AND paymentMode<>'CREDIT'`).get(invoiceId))
          throw Error('Reverse received payments before cancelling this order invoice.');
        if (db.prepare(`SELECT 1 FROM SalesOrderInvoiceLink k JOIN SalesInvoice i ON i.id=k.invoiceId
          WHERE k.orderId=? AND k.invoiceId<>? AND i.status='POSTED' AND NOT EXISTS
          (SELECT 1 FROM SalesOrderInvoiceAllocation a WHERE a.invoiceId=k.invoiceId AND a.orderId=k.orderId)`)
          .get(order.id,invoiceId)) throw Error('Reconcile unallocated invoices before cancellation.');
        db.prepare("UPDATE SalesOrder SET status='CONFIRMED', invoiceId=NULL WHERE id=?").run(order.id);
        db.prepare("INSERT INTO SalesOrderEvent (orderId,status,actor,reason) VALUES (?,'CONFIRMED',?,?)")
          .run(order.id,actor,'Invoice cancelled '+(invoice.invoiceNumber || invoiceId)+' — '+reason.trim());
      }

      // 3. Customer & Shop details
      const customer = this.customerRepo.findById(invoice.customerId);
      if (!customer) {
        throw new Error('CUSTOMER_NOT_FOUND');
      }
      const shop = this.shopRepo.getShop();
      if (!shop || shop.id !== invoice.shopId) {
        throw new Error('SHOP_NOT_FOUND');
      }

      const paidBeforeCancellation = invoice.paidAmount;

      // 4. Update SalesInvoice status to CANCELLED
      invoice.status = 'CANCELLED';
      invoice.cancelledAt = now;
      invoice.cancellationReason = reason.trim();
      invoice.paidAmount = 0;
      invoice.outstandingAmount = 0;
      invoice.paymentStatus = 'UNPAID';
      invoice.updatedAt = now;

      // Persist status change (updates version, triggers concurrency mismatch check)
      this.salesInvoiceRepo.update(invoice);

      // 5. Reverse Stock (InventoryTransactions)
      const lines = this.salesLineRepo.findByInvoiceId(invoiceId);
      for (const line of lines) {
        if (line.productTypeSnapshot === 'GOODS' && line.inventoryTransactionId) {
          // Programmatic check: verify if a reversal already exists for this transaction
          const existingReversal = db.prepare('SELECT id FROM InventoryTransaction WHERE reversalOfTransactionId = ?').get(line.inventoryTransactionId);
          if (!existingReversal) {
            const origTx = db.prepare('SELECT * FROM InventoryTransaction WHERE id = ? AND shopId = ? AND branchId = ? AND productId = ?').get(line.inventoryTransactionId, invoice.shopId, inventoryWriteBranchId(invoice.shopId, this.scope), line.productId) as any;
            if (!origTx) throw new Error('Original stock movement is outside the invoice branch.');
            if (origTx) {
              const reversalQty = -origTx.quantity;
              db.prepare(`
                INSERT INTO InventoryTransaction (
                  id, shopId, branchId, stockLocationId, productId, transactionType, quantity, unitCost, totalCost,
                  referenceType, referenceId, referenceNumber, reversalOfTransactionId, occurredAt, postedAt, createdAt, updatedAt, version
                ) VALUES (?, ?, ?, ?, ?, 'REVERSAL', ?, ?, ?, 'SALES_INVOICE', ?, ?, ?, ?, ?, ?, ?, 1)
              `).run(
                crypto.randomUUID(),
                invoice.shopId,
                inventoryWriteBranchId(invoice.shopId, this.scope),
                origTx.stockLocationId,
                line.productId,
                reversalQty,
                origTx.unitCost || 0,
                money(reversalQty * (origTx.unitCost || 0)),
                invoice.id,
                invoice.invoiceNumber,
                origTx.id,
                today,
                now,
                now,
                now
              );
            }
          }
        }
      }

      // 6. Reverse Payments & Checkout Bank Movements
      const checkoutMovements = db.prepare(`
        SELECT m.id, m.accountId, m.mode, m.amountPaise
        FROM SalesPayment p
        JOIN BankMovement m ON m.paymentId = p.id
        WHERE p.salesInvoiceId = ? AND p.paymentMode != 'CREDIT' AND p.status = 'CAPTURED'
          AND p.paymentSource = 'SALE_CHECKOUT' AND m.reversalOf IS NULL
          AND m.branchId = ?
          AND NOT EXISTS (SELECT 1 FROM BankMovement r WHERE r.reversalOf = m.id)
      `).all(invoiceId, inventoryWriteBranchId(invoice.shopId, this.scope)) as Array<{ id: string; accountId: string; mode: string; amountPaise: number }>;

      for (const m of checkoutMovements) {
        db.prepare(
          `INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reversalOf, recordedBy, reason, branchId)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          m.accountId,
          m.mode,
          -m.amountPaise,
          today,
          m.id,
          actor,
          `Sale cancelled: ${reason.trim()}`,
          inventoryWriteBranchId(invoice.shopId, this.scope)
        );
      }

      db.prepare(`
        UPDATE SalesPayment
        SET status = 'REVERSED'
        WHERE salesInvoiceId = ? AND paymentMode != 'CREDIT' AND status = 'CAPTURED'
      `).run(invoiceId);

      // 7. Reverse Ledger for registered customers
      const isWalkIn = customer.customerType === 'WALK_IN' || customer.isWalkIn || customer.customerCode === 'WALKIN' || customer.customerCode === 'WALK-IN';
      if (!isWalkIn) {
        // SALE_CANCELLATION Credit Entry to reverse the original SALE Debit
        this.customerLedgerRepo.create({
          customerId: invoice.customerId,
          shopId: invoice.shopId,
          entryType: 'SALE_CANCELLATION',
          referenceType: 'SALES_INVOICE',
          referenceId: invoice.id,
          referenceNumber: invoice.invoiceNumber,
          debitAmount: 0,
          creditAmount: invoice.grandTotal,
          occurredAt: today,
          notes: `Reversal of Sales Invoice ${invoice.invoiceNumber}`
        });

        // Earlier bank reversals have already reduced the paid balance.
        if (paidBeforeCancellation > 0) {
          this.customerLedgerRepo.create({
            customerId: invoice.customerId,
            shopId: invoice.shopId,
            entryType: 'RECEIPT_REVERSAL',
            referenceType: 'SALES_INVOICE',
            referenceId: invoice.id,
            referenceNumber: invoice.invoiceNumber,
            debitAmount: paidBeforeCancellation,
            creditAmount: 0,
            occurredAt: today,
            notes: `Reversal of remaining receipts for invoice ${invoice.invoiceNumber}`,
          });
        }
      }

      return this.getDraft(invoiceId, shop.id);
    }).immediate();
  }

  /**
   * Calculates dashboard summary metrics for a given date range.
   */
  public getSalesDashboardSummary(shopId: string, filter: SalesDashboardFilter): SalesDashboardSummary {
    let fromStr = filter.dateFrom || '';
    let toStr = filter.dateTo || '';

    if (filter.rangeType) {
      const now = new Date();
      const todayStr = now.toISOString().substring(0, 10);
      if (filter.rangeType === 'today') {
        fromStr = todayStr;
        toStr = todayStr;
      } else if (filter.rangeType === 'week') {
        const day = now.getDay();
        const diff = now.getDate() - day + (day === 0 ? -6 : 1);
        const startOfWeek = new Date(now.setDate(diff));
        fromStr = startOfWeek.toISOString().substring(0, 10);
        toStr = todayStr;
      } else if (filter.rangeType === 'month') {
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        fromStr = `${year}-${month}-01`;
        toStr = todayStr;
      }
    }

    // Default to current month if no range specified
    if (!fromStr || !toStr) {
      const now = new Date();
      const todayStr = now.toISOString().substring(0, 10);
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      fromStr = `${year}-${month}-01`;
      toStr = todayStr;
    }

    const db = getDatabaseConnection();
    const branches = JSON.stringify(inventoryReadBranchIds(shopId, this.scope));

    // 1. Gross Sales: Sum of grandTotal for posted invoices in range (includes cancelled ones for gross sales)
    const grossRow = db.prepare(`
      SELECT COALESCE(SUM(grandTotal), 0) AS total
      FROM SalesInvoice
      WHERE shopId = ? AND branchId IN (SELECT value FROM json_each(?)) AND postedAt IS NOT NULL
        AND substr(postedAt, 1, 10) >= ?
        AND substr(postedAt, 1, 10) <= ?
    `).get(shopId, branches, fromStr, toStr) as { total: number };

    // 2. Cancelled Sales: Sum of grandTotal for cancelled invoices where cancelledAt is in range
    const cancelledRow = db.prepare(`
      SELECT COALESCE(SUM(grandTotal), 0) AS total
      FROM SalesInvoice
      WHERE shopId = ? AND branchId IN (SELECT value FROM json_each(?)) AND status = 'CANCELLED' AND cancelledAt IS NOT NULL
        AND substr(cancelledAt, 1, 10) >= ?
        AND substr(cancelledAt, 1, 10) <= ?
    `).get(shopId, branches, fromStr, toStr) as { total: number };

    // 3. Collections: Sum of captured non-credit payments in range
    const collectionsRow = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) AS total
      FROM SalesPayment
      WHERE salesInvoiceId IN (SELECT id FROM SalesInvoice WHERE shopId = ? AND branchId IN (SELECT value FROM json_each(?)))
        AND status = 'CAPTURED'
        AND paymentMode != 'CREDIT'
        AND substr(paymentDate, 1, 10) >= ?
        AND substr(paymentDate, 1, 10) <= ?
    `).get(shopId, branches, fromStr, toStr) as { total: number };

    // 4. Current Receivables: Ledger-derived total balance (not limited to date range)
    const receivablesRow = db.prepare(`
      SELECT COALESCE(SUM(debitAmount), 0) - COALESCE(SUM(creditAmount), 0) AS balance
      FROM CustomerLedgerEntry
      WHERE shopId = ? AND branchId IN (SELECT value FROM json_each(?))
    `).get(shopId, branches) as { balance: number };

    const grossSales = money(grossRow.total || 0);
    const cancelledSales = money(cancelledRow.total || 0);
    const operationalNetSales = money(grossSales - cancelledSales);
    const collections = money(collectionsRow.total || 0);
    const currentReceivables = money(receivablesRow.balance || 0);

    return {
      grossSales,
      cancelledSales,
      operationalNetSales,
      collections,
      currentReceivables
    };
  }
}

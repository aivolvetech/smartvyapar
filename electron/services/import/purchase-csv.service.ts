import * as XLSX from 'xlsx';
import { getDatabaseConnection } from '../../database/database-connection';
import { ProductRepository } from '../../database/repositories/product.repository';
import { PurchaseInvoiceRepository } from '../../database/repositories/purchase-invoice.repository';
import { normalizeSupplierText, SupplierRepository } from '../../database/repositories/supplier.repository';
import { PurchaseDraftInput, PurchaseLineInput } from '../../../shared/models/supplier-purchase';
import {
  PURCHASE_CSV_COLUMNS, PURCHASE_CSV_REQUIRED, TransactionCsvGroup, TransactionCsvRequest, TransactionCsvResult,
} from '../../../shared/types/transaction-csv';
import { PurchaseService } from '../purchase.service';
import { inventoryWriteLocationId, inventoryWriteBranchId, type InventoryBranchScope } from '../../database/repositories/inventory-branch-scope';
import { ShopRepository } from '../../database/repositories/shop.repository';

type CsvLine = Record<typeof PURCHASE_CSV_COLUMNS[number], string>;

function decimal(value: string, label: string, min: number, max: number): number {
  const number = Number(value);
  if (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(number) || number < min || number > max) {
    throw new Error(`${label} must be a decimal between ${min} and ${max}.`);
  }
  return number;
}

export class PurchaseCsvService {
  private readonly purchases: PurchaseService;
  private readonly invoices: PurchaseInvoiceRepository;
  private readonly suppliers: SupplierRepository;
  constructor(private readonly scope?: InventoryBranchScope) {
    this.purchases = new PurchaseService(scope);
    this.invoices = new PurchaseInvoiceRepository(scope);
    this.suppliers = new SupplierRepository(scope);
  }
  private readonly products = new ProductRepository();

  run(request: TransactionCsvRequest): TransactionCsvResult {
    if (typeof request?.csv !== 'string' || !request.csv.trim() || Buffer.byteLength(request.csv) > 2_000_000) {
      throw new Error('Select a nonempty UTF-8 CSV file up to 2 MB.');
    }
    // Force text parsing and preserve leading zeros in references and codes.
    const workbook = XLSX.read(request.csv.replace(/^\uFEFF/, ''), {
      type: 'string', raw: true, FS: ',', cellFormula: false, sheetRows: 5002,
    });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, blankrows: true, defval: '' });
    const headers = (matrix.shift() ?? []).map(value => String(value).trim());
    if (headers.length > 100 || headers.some(header => !header) || new Set(headers).size !== headers.length) {
      throw new Error('CSV must have up to 100 distinct, nonempty column headers.');
    }
    if (matrix.length > 5000) throw new Error('CSV may contain at most 5,000 data records.');
    if (!matrix.some(row => row.some(value => String(value).trim()))) throw new Error('CSV contains no data records.');
    if (!request.mapping) return { headers, groups: [] };

    const index = new Map(PURCHASE_CSV_COLUMNS.map(column => [column, headers.indexOf(request.mapping?.[column] ?? '')]));
    const missing = PURCHASE_CSV_REQUIRED.filter(column => index.get(column) === -1);
    if (missing.length) throw new Error(`Map required columns: ${missing.join(', ')}.`);
    const mapped = [...index.values()].filter(position => position >= 0);
    if (new Set(mapped).size !== mapped.length) throw new Error('Map each CSV column to at most one field.');

    // Keep the original invoice grouping stable across supplier and warehouse edits.
    const targets = new Map<number,NonNullable<TransactionCsvRequest['purchaseTargets']>[number]>();
    if (request.purchaseTargets !== undefined) {
      if (!Array.isArray(request.purchaseTargets) || request.purchaseTargets.length>matrix.length)
        throw Error('Invalid purchase selections.');
      for (const target of request.purchaseTargets) {
        if (!target || !Number.isSafeInteger(target.firstRow) || targets.has(target.firstRow) ||
            [target.supplierId,target.stockLocationId].some(id=>id!==undefined && (typeof id!=='string'||!id.trim()||id.length>128)))
          throw Error('Invalid invoice selections. Refresh the preview.');
        targets.set(target.firstRow,target);
      }
    }
    const groups = new Map<string, { result: TransactionCsvGroup; header: CsvLine; lines: PurchaseLineInput[] }>();
    matrix.forEach((cells, position) => {
      if (!cells.some(value => String(value).trim())) return;
      const rowNumber = position + 2;
      const row = Object.fromEntries(PURCHASE_CSV_COLUMNS.map(column => [
        column, String(cells[index.get(column)!] ?? '').trim(),
      ])) as CsvLine;
      const { SupplierCode: party, SupplierInvoiceNumber: reference, ProductCode: product, Quantity: quantity } = row;
      const key = reference ? JSON.stringify([normalizeSupplierText(party), reference]) : String(rowNumber);
      let group = groups.get(key);
      if (!group) {
        group = { result: { reference, party, rows: [], duplicate: false, invoiceDate:row.InvoiceDate, warehouseCode:row.WarehouseCode, target:{firstRow:rowNumber} }, header: row, lines: [] };
        groups.set(key, group);
      }
      const preview = { rowNumber, reference, party, product, quantity, error: undefined as string | undefined };
      group.result.rows.push(preview);
      try {
        if (!reference) throw new Error('Supplier invoice number is required.');
        if (['InvoiceDate', 'WarehouseCode', 'Remarks'].some(field => {
          const column = field as keyof CsvLine;
          if (column==='WarehouseCode' && targets.get(group.result.target!.firstRow)?.stockLocationId) return false;
          return row[column] !== group.header[column];
        })) throw new Error('Invoice date, warehouse and remarks must agree across the invoice.');
        group.lines.push(this.resolveLine(row));
      } catch (error) {
        preview.error = error instanceof Error ? error.message : String(error);
      }
    });

    const shop = new ShopRepository().getShop();
    if (!shop) throw new Error('Company profile is required.');
    const branchId = inventoryWriteBranchId(shop.id, this.scope);
    const db=getDatabaseConnection();
    const byCode = db.prepare('SELECT id FROM StockLocation WHERE shopId=? AND branchId=? AND code=? COLLATE NOCASE AND isActive=1 AND allowPurchaseReceipt=1');
    const ready = new Map<TransactionCsvGroup, PurchaseDraftInput>();
    const seen = new Map<string,TransactionCsvGroup>();
    for (const { result, header, lines } of groups.values()) {
      const target=result.target!;
      const choice=targets.get(target.firstRow);
      targets.delete(target.firstRow);
      try {
        const supplier = choice?.supplierId ? this.suppliers.findById(choice.supplierId)
          : header.SupplierCode ? this.suppliers.findByNormalizedCode(normalizeSupplierText(header.SupplierCode)) : null;
        if (supplier?.isActive) {
          target.supplierId=supplier.id;
          result.party=supplier.supplierCode;
          for (const row of result.rows) row.party=result.party;
        }
        const matched = header.WarehouseCode
          ? byCode.get(shop.id,branchId,header.WarehouseCode) as {id:string}|undefined : undefined;
        const locationId=choice?.stockLocationId ?? matched?.id;
        if (locationId) target.stockLocationId=inventoryWriteLocationId(shop.id,this.scope,'allowPurchaseReceipt',locationId);
        if (!supplier?.isActive) throw Error('Select an active supplier.');
        if (!target.stockLocationId) throw Error('Select a receiving stock location.');
        const identity=JSON.stringify([supplier.id,header.SupplierInvoiceNumber]);
        const previous=seen.get(identity);
        if (previous) {
          previous.duplicate=result.duplicate=true;
          previous.error='Duplicate supplier invoice in this CSV.';
          ready.delete(previous);
          throw Error(previous.error);
        }
        seen.set(identity,result);
        if (this.invoices.duplicateSupplierInvoice(supplier.id, header.SupplierInvoiceNumber)) {
          result.duplicate = true;
          throw new Error('Supplier invoice already exists.');
        }
        const date = new Date(header.InvoiceDate);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(header.InvoiceDate) || !Number.isFinite(date.getTime()) ||
            date.toISOString().slice(0, 10) !== header.InvoiceDate) throw new Error('Use a valid invoice date in YYYY-MM-DD format.');
        if (result.rows.some(row => row.error)) throw new Error('Correct the invalid rows before importing this invoice.');
        const draft = { supplierId: supplier.id, stockLocationId:target.stockLocationId, supplierInvoiceNumber: header.SupplierInvoiceNumber,
          invoiceDate: header.InvoiceDate, notes: header.Remarks, lines };
        const calculation = this.purchases.calculatePurchase(draft);
        calculation.lines.forEach((line, i) => { result.rows[i].amount = line.lineTotal; });
        result.gst={cgst:calculation.cgstTotal,sgst:calculation.sgstTotal,igst:calculation.igstTotal,cess:calculation.cessTotal};
        result.total = calculation.grandTotal;
        ready.set(result, draft);
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
      }
    }
    if (targets.size) throw Error('Invoice grouping changed. Refresh the preview.');
    if (request.importDrafts && request.approvedPurchaseRows!==undefined) {
      if (!Array.isArray(request.approvedPurchaseRows)) throw Error('Refresh invoice preview.');
      const approved=new Set(request.approvedPurchaseRows);
      for (const group of ready.keys()) {
        if (!approved.has(group.target!.firstRow)) {
          ready.delete(group);
          group.error='Skipped in preview.';
        }
      }
      if (approved.size!==ready.size) throw Error('Invoice eligibility changed. Refresh the preview.');
    }
    if (request.importDrafts === true && (request.skipBlocked === true || ready.size === groups.size)) {
      for (const [result, draft] of ready) {
        try {
          const id = getDatabaseConnection().transaction(() => {
            const invoice = this.purchases.createPurchaseDraft(draft).invoice;
            if (request.postPurchases === true) this.purchases.postPurchase(invoice.id);
            return invoice.id;
          }).immediate();
          if (request.postPurchases === true) result.postedId = id;
          else result.draftId = id;
        } catch (error) {
          result.error = error instanceof Error ? error.message : String(error);
        }
      }
    }
    return { headers, groups: [...groups.values()].map(group => group.result) };
  }

  private resolveLine(row: CsvLine): PurchaseLineInput {
    const code = row.ProductCode.toLowerCase().replace(/\s+/g, ' ');
    const product = this.products.findByNormalizedCode(code);
    if (!product?.isActive) throw new Error(`Unknown or inactive product code "${row.ProductCode}".`);
    if (row.BatchNumber || decimal(row.FreeQuantity || '0', 'Free quantity', 0, 1e9) !== 0) {
      throw new Error('Batch and free quantity are unavailable for purchase drafts.');
    }
    const unit = getDatabaseConnection().prepare(`
      SELECT u.id, t.rate
      FROM UnitOfMeasure u
      JOIN Product p ON p.id = ?
      LEFT JOIN ProductUOM m ON m.productId = p.id AND m.uomId = u.id
      LEFT JOIN TaxRate t ON t.id = p.taxRateId AND t.isActive = 1
      WHERE u.isActive = 1 AND u.normalizedShortName = ?
        AND (u.id = p.primaryUnitId OR (m.isActive = 1 AND m.purchaseAllowed = 1))
    `).get(product.id, row.UOM.toLowerCase()) as { id: string; rate: number | null } | undefined;
    if (!unit) throw new Error(`UOM "${row.UOM}" is unavailable for this product.`);
    if (product.taxRateId && unit.rate == null) throw new Error('The configured product tax is inactive.');
    if (row.GSTPercent && decimal(row.GSTPercent, 'GST percent', 0, 100) !== (unit.rate ?? 0)) {
      throw new Error('GST percent must match the configured product tax.');
    }
    return { productId: product.id, unitId: unit.id,
      quantity: decimal(row.Quantity, 'Quantity', 0.000001, 1e9),
      unitPrice: decimal(row.PurchaseRate, 'Purchase rate', 0, 1e9),
      discountType: 'PERCENT', discountValue: decimal(row.DiscountPercent || '0', 'Discount percent', 0, 100) };
  }
}

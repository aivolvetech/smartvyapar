import * as XLSX from 'xlsx';
import { SalesOrderInput, SalesOrderScope } from '../../../shared/models/sales-order';
import { resolvePlaceOfSupply } from '../../../shared/models/indian-states';
import { SALES_CSV_COLUMNS, SALES_CSV_REQUIRED, TransactionCsvGroup, TransactionCsvRequest, TransactionCsvResult } from '../../../shared/types/transaction-csv';
import { SalesOrderService } from '../sales-order.service';
import { ShopRepository } from '../../database/repositories/shop.repository';
import { BranchRepository } from '../../database/repositories/branch.repository';

type CsvOrder = Record<typeof SALES_CSV_COLUMNS[number], string>;

export class SalesCsvService {
  private readonly orders = new SalesOrderService();

  run(request: TransactionCsvRequest, actorUserId?: string, actor?: string, scope: SalesOrderScope = {}): TransactionCsvResult {
    if (typeof request?.csv !== 'string' || !request.csv.trim() || Buffer.byteLength(request.csv) > 2_000_000) {
      throw new Error('Select a nonempty UTF-8 CSV file up to 2 MB.');
    }
    const workbook = XLSX.read(request.csv.replace(/^\uFEFF/, ''), {
      type: 'string', raw: true, FS: ',', cellFormula: false, sheetRows: 5002,
    });
    const records = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[workbook.SheetNames[0]], {
      header: 1, blankrows: true, defval: '',
    });
    const headers = (records.shift() ?? []).map(cell => String(cell).trim());
    if (headers.length > 100 || headers.some(header => !header) || new Set(headers).size !== headers.length) {
      throw new Error('CSV must have up to 100 distinct, nonempty column headers.');
    }
    if (records.length > 5000) throw new Error('CSV may contain at most 5,000 data records.');
    if (!records.some(row => row.some(cell => String(cell).trim()))) throw new Error('CSV contains no data records.');
    if (!request.mapping) return { headers, groups: [] };
    const indexes = new Map(SALES_CSV_COLUMNS.map(column => [column, headers.indexOf(request.mapping?.[column] ?? '')]));
    const missing = SALES_CSV_REQUIRED.filter(column => indexes.get(column) === -1);
    if (missing.length) throw new Error(`Map required columns: ${missing.join(', ')}.`);
    const mapped = [...indexes.values()].filter(index => index >= 0);
    if (new Set(mapped).size !== mapped.length) throw new Error('Map each CSV column to at most one field.');

    const shop = new ShopRepository().getShop();
    const selectedBranchId = scope.branchScope?.writeBranchId;
    const branchCode = shop && selectedBranchId ? new BranchRepository().findById(shop.id, selectedBranchId)?.code : 'MAIN';
    const groups = new Map<string, { result: TransactionCsvGroup; header: CsvOrder; input: SalesOrderInput }>();
    records.forEach((cells, position) => {
      if (!cells.some(cell => String(cell).trim())) return;
      const row = Object.fromEntries(SALES_CSV_COLUMNS.map(column => [column, String(cells[indexes.get(column)!] ?? '').trim()])) as CsvOrder;
      const { RetailerCode: party, ExternalOrderReference: reference, ProductCode: product, Quantity: quantity } = row;
      const key = party && reference ? JSON.stringify([party.toLowerCase().replace(/\s+/g, ' '), reference.toLowerCase()]) : String(position);
      let group = groups.get(key);
      if (!group) {
        group = {
          result: { reference, party, rows: [], duplicate: false }, header: row,
          input: { retailerCode: party, reference, orderDate: row.OrderDate, deliveryDate: row.PreferredDeliveryDate,
            salesperson: row.SalespersonCode, paymentTerms: row.PaymentTerms,
            placeOfSupply: row.PlaceOfSupply || undefined, notes: row.Remarks, lines: [] },
        };
        groups.set(key, group);
      }
      const preview = { rowNumber: position + 2, reference, party, product, quantity, error: undefined as string | undefined };
      group.result.rows.push(preview);
      const consistent: (keyof CsvOrder)[] = ['OrderDate', 'PreferredDeliveryDate', 'SalespersonCode', 'PaymentTerms', 'PlaceOfSupply', 'Remarks', 'WarehouseCode'];
      const validNum = (v: string) => /^\d+(\.\d+)?$/.test(v);
      const validMoney = (v: string) => /^\d+(\.\d{1,2})?$/.test(v);
      const discPct = row.DiscountPercent ? Number(row.DiscountPercent) : undefined;
      const extraPct = row.ExtraDiscountPercent ? Number(row.ExtraDiscountPercent) : undefined;
      const extraAmt = row.ExtraDiscountAmount ? Number(row.ExtraDiscountAmount) : undefined;

      if (!party || !reference) preview.error = 'Retailer and external order reference are required.';
      else if (consistent.some(column => row[column] !== group.header[column])) preview.error = 'Order header fields disagree across rows.';
      else if (row.WarehouseCode && row.WarehouseCode.toUpperCase() !== branchCode?.toUpperCase()) preview.error = 'Warehouse code must match the active branch.';
      else if (row.PlaceOfSupply && !resolvePlaceOfSupply(row.PlaceOfSupply)) preview.error = `Invalid Place of Supply "${row.PlaceOfSupply}".`;
      else if (row.DiscountPercent && (!validNum(row.DiscountPercent) || discPct! > 100)) preview.error = 'DiscountPercent must be between 0 and 100.';
      else if (row.ExtraDiscountPercent && (!validNum(row.ExtraDiscountPercent) || extraPct! > 100)) preview.error = 'ExtraDiscountPercent must be between 0 and 100.';
      else if (row.ExtraDiscountAmount && !validMoney(row.ExtraDiscountAmount)) preview.error = 'ExtraDiscountAmount must be a non-negative amount with up to 2 decimal places.';
      else if (!validNum(quantity)) preview.error = 'Enter a positive decimal quantity.';
      else if (row.SellingRate && !validMoney(row.SellingRate)) preview.error = 'Selling rate must have at most two decimal places.';
      group.input.lines.push({
        productCode: product,
        uom: row.UOM,
        quantity: Number(quantity),
        uploadedRate: row.SellingRate ? Number(row.SellingRate) : undefined,
        discountPercent: discPct,
        extraDiscountPercent: extraPct,
        extraDiscountAmount: extraAmt,
      });
    });

    const ready = new Map<TransactionCsvGroup, SalesOrderInput>();
    for (const { result, input } of groups.values()) {
      if (result.rows.some(row => row.error)) {
        result.error = 'Correct the invalid rows before importing this order.';
        continue;
      }
      try {
        const preview = this.orders.preview(input, undefined, input.orderDate, scope);
        preview.lines.forEach((line, index) => { result.rows[index].amount = line.amount; });
        ready.set(result, input);
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
        result.duplicate = result.error === 'Order reference already exists for this retailer.';
        const line = /^Line (\d+):/.exec(result.error);
        if (line) result.rows[Number(line[1]) - 1].error = result.error;
      }
    }

    if (request.importDrafts === true && (request.skipBlocked === true || ready.size === groups.size)) {
      for (const [result, input] of ready) {
        try {
          result.draftId = this.orders.save(input, undefined, actorUserId, actor, scope).id;
        } catch (error) {
          result.error = error instanceof Error ? error.message : String(error);
        }
      }
    }
    return { headers, groups: [...groups.values()].map(group => group.result) };
  }
}

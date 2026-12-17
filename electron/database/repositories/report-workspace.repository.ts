import { inventoryReadBranchIds, inventoryReadLocationIds, type InventoryBranchScope } from './inventory-branch-scope';
import { getDatabaseConnection } from '../database-connection';
import { REPORT_VIEWS } from '../../../shared/models/report-workspace';
import type {
  ProductBookRate, ReportCell, ReportDocument, ReportPage, ReportReference, ReportRequest, ReportRow,
} from '../../../shared/models/report-workspace';
import { notesReport, collectionReport, outstandingReport } from './accounts-report.queries';
import { adjustmentReport, gstReport, returnReport, stockReport, transferReport } from './stock-tax-return-report.queries';
import { purchaseReport, salesReport } from './sales-purchase-report.queries';
import { sum } from './report-queries';
import type { ReportQuery } from './report-queries';

const PAGE_SIZE = 25;
type Data = Record<string, ReportCell>;
// purchaseBranches is the historical binding name; it now scopes all transaction sources.
type Bindings = Record<string, string | number | null>;

function asDate(value?: string) {
  if (!value) return null;
  const stamp = new Date(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(stamp.getTime()) || stamp.toISOString().slice(0,10) !== value) {
    throw new Error('Enter a valid report date.');
  }
  return value;
}

function toRow(query: ReportQuery, data: Data): ReportRow {
  const values = Object.fromEntries(query.columns.map(({ key }) => [key, data[key] ?? null]));
  const reference = typeof data.docId === 'string' && typeof data.docKind === 'string'
    ? { id: data.docId, kind: data.docKind as ReportReference['kind'] } : undefined;
  return { values, reference };
}

function resolveQuery(input: ReportRequest): ReportQuery {
  switch (input.report) {
    case 'sales': return salesReport(input.view, !!input.productId);
    case 'purchase': return purchaseReport(input.view, !!input.productId);
    case 'stock': return stockReport(input.view, !!input.productId);
    case 'stock-transfer': return transferReport(input.view);
    case 'stock-adjustment': return adjustmentReport();
    case 'gst': return gstReport(input.view);
    case 'return': return returnReport(input.view, !!input.productId);
    case 'outstanding': return outstandingReport(input.view);
    case 'collection': return collectionReport(input.view);
    case 'notes': return notesReport(input.view);
    default: throw new Error('This report is unavailable.');
  }
}

function documentQuery(kind: ReportReference['kind']): ReportQuery {
  switch (kind) {
    case 'sale': return salesReport('invoice', true);
    case 'purchase': return purchaseReport('invoice', true);
    case 'return': return returnReport('sales', false);
    case 'adjustment': return adjustmentReport();
    case 'movement': return stockReport('movement');
    case 'receipt': return collectionReport('payment');
    case 'note': return notesReport('customer-register');
    default: throw new Error('Unknown document type.');
  }
}

export class ReportWorkspaceRepository {
  constructor(private readonly scope?: InventoryBranchScope) {}
  read(shopId: string, today: string, input: ReportRequest, exportAll = false): ReportPage {
    const views = Object.hasOwn(REPORT_VIEWS, input?.report) ? REPORT_VIEWS[input.report] : undefined;
    const view = views?.find((item) => item.key === input.view);
    if (!view) throw new Error('Choose a valid report view.');
    if (view.pending) return { columns: [], rows: [], metrics: [], totals: {}, pageSize: PAGE_SIZE, totalRows: 0, pending: view.pending };
    const dateFrom = view.dates ? asDate(input.dateFrom) : null;
    const dateTo = view.dates ? asDate(input.dateTo) : null;
    if (dateFrom && dateTo && dateFrom > dateTo) throw new Error('Start date must precede the end date.');
    if (input.productId != null && (typeof input.productId !== 'string' || !['sales','purchase','stock','return'].includes(input.report))) {
      throw new Error('Product filtering is unavailable for this report.');
    }
    for (const filter of [input.search, input.party, input.salesperson, input.paymentMode,input.brand,input.category]) {
      if (filter != null && (typeof filter !== 'string' || filter.length > 250)) throw new Error('Enter a shorter report filter.');
    }
    if (input.movement != null && !['ALL','WITH','WITHOUT'].includes(input.movement)) throw new Error('Invalid movement filter.');
    const page = input.page ?? 1;
    if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) throw new Error('Invalid report page.');

    const query = resolveQuery(input);
    const sort = query.columns.some((item) => item.key === input.sort) ? input.sort! : query.defaultSort;
    const ledger = input.report==='stock' && input.view==='movement' && sort==='date';
    const direction = input.direction === 'ASC' ? 'ASC' : input.direction === 'DESC' ? 'DESC'
      : ledger ? 'ASC' : ['date','net','total','amount','outstanding','overdueDays'].includes(sort) ? 'DESC' : 'ASC';
    const db = getDatabaseConnection();
    const params: Bindings = {
      shop: shopId, purchaseBranches: JSON.stringify(inventoryReadBranchIds(shopId, this.scope)), locations: JSON.stringify(inventoryReadLocationIds(shopId, this.scope)), today, dateFrom, dateTo, search: input.search?.trim() || '', productId: input.productId ?? null,
      party: input.party?.trim() || '', salesperson: input.salesperson?.trim() || '', paymentMode: input.paymentMode?.trim() || '',
      brand: input.brand?.trim() || '', category: input.category?.trim() || '', movement: input.movement || 'ALL',
      documentId: null,
    };
    const aggregate = query.columns.filter((item) => item.total).map(({ key, format }) => {
      const field = query.totalPredicate ? `CASE WHEN ${query.totalPredicate} THEN "${key}" END` : `"${key}"`;
      return `${format === 'money' ? sum(field) : `SUM(${field})`} AS "${key}"`;
    });
    return db.transaction(() => {
      const total = db.prepare(`SELECT COUNT(*) AS rowCount${aggregate.length ? ', ' + aggregate.join(', ') : ''}
        FROM (${query.sql})`).get(params) as Data;
      const totalRows = Number(total.rowCount);
      const offset = (Math.min(page, Math.max(1, Math.ceil(totalRows / PAGE_SIZE))) - 1) * PAGE_SIZE;
      const data = db.prepare(`SELECT * FROM (${query.sql}) ORDER BY "${sort}" COLLATE NOCASE ${direction},
        ${ledger ? `posted ${direction}, entrySequence ${direction},` : ''}
        "${query.columns[0].key}" COLLATE NOCASE ASC${query.columns.some((column) => column.document) ? ', docId ASC' : ''}
        ${exportAll ? '' : ' LIMIT @limit OFFSET @offset'}`)
        .all(exportAll ? params : { ...params, limit: PAGE_SIZE, offset }) as Data[];
      const measured = query.metrics ? db.prepare(query.metrics.sql).get(params) as Data | undefined : undefined;
      return {
        columns: query.columns, rows: data.map((row) => toRow(query,row)), totalRows, pageSize: PAGE_SIZE,
        lastPostedAt: typeof measured?.lastPostedAt==='string' ? measured.lastPostedAt : undefined,
        note: input.report==='stock' && input.view==='movement' && input.productId
          ? [measured?.futureDate ? 'Future-dated stock included. Check the stock date before relying on past balances.' : '',
            'Totals cover all authorized warehouses for the date range. Search filters rows only. Running balances are per warehouse.'].filter(Boolean).join(' ')
          : query.note,
        totals: Object.fromEntries(query.columns.filter((column) => column.total)
          .map(({ key }) => {
            const value = total[key];
            return [key, typeof value === 'number' ? value : null] as const;
          })),
        metrics: query.metrics?.fields.map(({ key, label, format }) => {
          const value = measured?.[key];
          return { label, format, value: typeof value === 'number' ? value : null };
        }) ?? [],
      };
    })();
  }

  document(shopId: string, today: string, ref: ReportReference): ReportDocument {
    if (!ref || typeof ref.id !== 'string' || !ref.id || ref.id.length > 100) throw new Error('Choose a document.');
    const query = documentQuery(ref.kind);
    const rows = getDatabaseConnection().prepare(`SELECT * FROM (${query.sql})
      WHERE docId = @id AND docKind = @kind`).all({
      shop: shopId, purchaseBranches: JSON.stringify(inventoryReadBranchIds(shopId, this.scope)), locations: JSON.stringify(inventoryReadLocationIds(shopId, this.scope)), today, dateFrom: null, dateTo: null, search: '', productId: null, id: ref.id, kind: ref.kind,
      party: '', salesperson: '', paymentMode: '', documentId: ref.id,
    }) as Data[];
    if (!rows.length) throw new Error('This document is unavailable.');
    const first = rows[0];
    const headerKeys = ['date','party','original','salesperson','status','reason','reference','account','mode'];
    const fields = query.columns.filter((col) => rows.length === 1 ? !col.document : headerKeys.includes(col.key))
      .filter((col) => first[col.key] != null)
      .map((col) => ({ label: col.label, value: first[col.key], format: col.format }));
    const columns = query.columns.filter((col) => !col.document && !headerKeys.includes(col.key));
    return {
      title: String(first.document ?? ref.id),
      fields,
      lines: rows.length > 1 ? { columns, rows: rows.map((row) => toRow(query,row)) } : undefined,
    };
  }

  productRates(productId: string, today: string): ProductBookRate[] {
    if (typeof productId !== 'string' || !productId || productId.length > 100) throw new Error('Choose a product.');
    return getDatabaseConnection().prepare(`SELECT pp.id, b.name book, u.shortName unit, pp.sellingPrice, pp.purchasePrice,
      pp.wholesalePrice, pp.mrp, pp.effectiveFrom, pp.effectiveTo,
      CASE WHEN pp.isActive=0 OR b.isActive=0 THEN 'INACTIVE'
        WHEN pp.effectiveFrom>@today OR b.effectiveFrom>@today THEN 'SCHEDULED'
        WHEN pp.effectiveTo<@today OR b.effectiveTo<@today THEN 'EXPIRED' ELSE 'ACTIVE' END status
      FROM ProductPrice pp JOIN PriceBook b ON b.id=pp.priceBookId JOIN Product p ON p.id=pp.productId
      JOIN UnitOfMeasure u ON u.id=COALESCE(pp.uomId,p.primaryUnitId)
      WHERE pp.productId=@productId ORDER BY b.isDefault DESC,b.name,u.shortName,pp.effectiveFrom DESC,pp.id`)
      .all({productId,today}) as ProductBookRate[];
  }
}

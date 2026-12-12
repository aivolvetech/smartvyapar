import { getDatabaseConnection } from '../database-connection';
import { inventoryReadBranchIds, inventoryReadLocationIds, type InventoryBranchScope } from './inventory-branch-scope';
import { stockReport, transferReport } from './stock-tax-return-report.queries';
import { collectionReport } from './accounts-report.queries';
import { InventoryReportRepository } from './inventory-report.repository';
import {
  DmsReport,
  DmsReportFilter,
  DmsReportValue,
  RecentOrderRow,
  SalespersonPerformanceRow,
  SalesVsPurchasePoint,
  SupplierProductSaleRow,
} from '../../../shared/models/dms-report';

function resolvePeriod(today: string, filter?: DmsReportFilter): { from: string; to: string } {
  const range = filter?.dateRange || 'month';
  if (range === 'today') return { from: today, to: today };
  if (range === 'custom' && filter?.dateFrom && filter?.dateTo) {
    return filter.dateFrom <= filter.dateTo
      ? { from: filter.dateFrom, to: filter.dateTo }
      : { from: filter.dateTo, to: filter.dateFrom };
  }
  const d = new Date(`${today}T00:00:00Z`);
  if (range === 'week') {
    d.setUTCDate(d.getUTCDate() - 6);
    return { from: d.toISOString().slice(0, 10), to: today };
  }
  // Default: This Month (1st of month to today)
  const monthStart = `${today.slice(0, 7)}-01`;
  return { from: monthStart, to: today };
}

export class DmsReportRepository {
  constructor(private readonly scope?: InventoryBranchScope) {}
  overview(shopId: string, today: string, filter?: DmsReportFilter): DmsReport {
    const db = getDatabaseConnection();
    const branches = JSON.stringify(inventoryReadBranchIds(shopId, this.scope));
    const allowedLocations=inventoryReadLocationIds(shopId,this.scope);
    const selected=filter?.location;
    if(selected && selected!=='ALL' && !allowedLocations.includes(selected))throw new Error('Stock location is outside the authorized scope.');
    const locIds=JSON.stringify(selected&&selected!=='ALL'?[selected]:allowedLocations);
    const reportScope:InventoryBranchScope={branchIds:inventoryReadBranchIds(shopId,this.scope),writeBranchId:null,locationIds:JSON.parse(locIds)};
    const { from, to } = resolvePeriod(today, filter);
    const salesperson = filter?.salesperson?.trim() || '';

    const scopedSql = (sql: string): string => {
      const tables = ['SalesOrder','SalesInvoice','SalesReturn','PurchaseInvoice','CustomerLedgerEntry',
        'SupplierLedgerEntry','InventoryTransaction','BankMovement'] as const;
      const used = tables.filter(table => new RegExp('\\b' + table + '\\b').test(sql));
      if (!used.length) return sql;
      const scope = 'sv_dashboard_scope AS (SELECT value AS id FROM json_each(?))';
      const locationTables=['SalesOrder','SalesInvoice','SalesReturn','PurchaseInvoice','InventoryTransaction'];
      const definitions = used.map(table => table + ' AS (SELECT t.rowid AS rowid, t.* FROM main.' + table +
        ' t WHERE t.branchId IN (SELECT id FROM sv_dashboard_scope)' + (locationTables.includes(table) ? ' AND t.stockLocationId IN (SELECT value FROM json_each(?))' : '') + ')');
      return 'WITH ' + [scope, ...definitions].join(', ') + (sql.trimStart().startsWith('WITH ')
        ? ', ' + sql.trimStart().slice(5) : ' ' + sql);
    };
    const prepare = (sql: string) => {
      const scoped = scopedSql(sql);
      const statement = db.prepare(scoped);
      const bind: string[] = scoped === sql ? [] : [branches, ...['SalesOrder','SalesInvoice','SalesReturn','PurchaseInvoice','CustomerLedgerEntry','SupplierLedgerEntry','InventoryTransaction','BankMovement'].filter(table=>new RegExp('\\b'+table+'\\b').test(sql)&&['SalesOrder','SalesInvoice','SalesReturn','PurchaseInvoice','InventoryTransaction'].includes(table)).map(()=>locIds)];
      return {
        get: (...args: (string | number)[]) => statement.get(...bind, ...args),
        all: (...args: (string | number)[]) => statement.all(...bind, ...args),
      };
    };

    const scalar = (sql: string, ...args: (string | number)[]) =>
      (prepare(sql).get(...args) as { value: number } | undefined)?.value ?? 0;
    const series = (sql: string, ...args: (string | number)[]) =>
      prepare(sql).all(...args) as DmsReportValue[];

    const chartStartDate = new Date(`${today}T00:00:00Z`);
    chartStartDate.setUTCDate(chartStartDate.getUTCDate() - 29);
    const chartFrom = from < chartStartDate.toISOString().slice(0, 10) ? from : chartStartDate.toISOString().slice(0, 10);

    const inventory = new InventoryReportRepository(reportScope).dashboardSummary(shopId);

    const salespersonList = (
      prepare(
          `SELECT DISTINCT COALESCE(NULLIF(TRIM(salesperson), ''), 'Unassigned') AS name
           FROM SalesOrder WHERE shopId = ?
           UNION SELECT 'Unassigned' FROM SalesInvoice i WHERE i.shopId = ? AND i.status = 'POSTED'
             AND NOT EXISTS (SELECT 1 FROM SalesOrder o WHERE o.invoiceId = i.id)
           ORDER BY name ASC`,
        )
        .all(shopId, shopId) as { name: string }[]
    ).map((r) => r.name);

    const spFilterSql = salesperson
      ? `AND COALESCE((SELECT NULLIF(TRIM(so.salesperson), '') FROM SalesOrder so WHERE so.invoiceId = i.id AND so.branchId=i.branchId AND so.shopId=i.shopId), 'Unassigned') = ?`
      : '';
    const spArgs = salesperson ? [salesperson] : [];

    const orderSpSql = salesperson
      ? `AND COALESCE(NULLIF(TRIM(salesperson), ''), 'Unassigned') = ?`
      : '';

    const sales = scalar(
      `SELECT COALESCE(SUM(i.grandTotal), 0) AS value
       FROM SalesInvoice i
       WHERE i.shopId = ? AND i.status = 'POSTED' AND i.invoiceDate BETWEEN ? AND ? ${spFilterSql}`,
      shopId,
      from,
      to,
      ...spArgs,
    );

    const salesCount = scalar(
      `SELECT COUNT(*) AS value
       FROM SalesInvoice i
       WHERE i.shopId = ? AND i.status = 'POSTED' AND i.invoiceDate BETWEEN ? AND ? ${spFilterSql}`,
      shopId,
      from,
      to,
      ...spArgs,
    );

    const purchases = scalar(
      `SELECT COALESCE(SUM(grandTotal), 0) AS value
       FROM PurchaseInvoice
       WHERE shopId = ? AND status = 'POSTED' AND invoiceDate BETWEEN ? AND ?`,
      shopId,
      from,
      to,
    );

    const purchaseCount = scalar(
      `SELECT COUNT(*) AS value
       FROM PurchaseInvoice
       WHERE shopId = ? AND status = 'POSTED' AND invoiceDate BETWEEN ? AND ?`,
      shopId,
      from,
      to,
    );

    const orders = scalar(
      `SELECT COUNT(*) AS value
       FROM SalesOrder
       WHERE shopId = ? AND orderDate BETWEEN ? AND ? AND status <> 'CANCELLED' ${orderSpSql}`,
      shopId,
      from,
      to,
      ...spArgs,
    );

    const draftOrders = scalar(
      `SELECT COUNT(*) AS value FROM SalesOrder WHERE shopId = ? AND status = 'DRAFT' ${orderSpSql}`,
      shopId,
      ...spArgs,
    );

    const reportParams={shop:shopId,purchaseBranches:branches,locations:locIds,today,dateFrom:from,dateTo:to,search:'',productId:null,party:'',salesperson:'',paymentMode:'',documentId:null};
    const stockParams={...reportParams,dateFrom:null,dateTo:null};
    const valuationRows=db.prepare('SELECT branch,location, SUM(value) value FROM ('+stockReport('location').sql+') GROUP BY branch,location').all(stockParams) as {branch:string;location:string;value:number|null}[];
    const inventoryValue=valuationRows.reduce((n,r)=>n+Math.round((r.value??0)*100),0)/100;
    const transferSummary=db.prepare('SELECT COUNT(DISTINCT reference) pending, COALESCE(SUM(ROUND(transitValue*100)),0)/100.0 value FROM ('+transferReport('transit').sql+')').get(stockParams) as {pending:number;value:number};
    // Account receipts lack a warehouse allocation. Branch-level financial totals are intentionally independent of the warehouse filter.
    const collectionRows=db.prepare(collectionReport('payment').sql).all({...reportParams,salesperson:''}) as {amount:number;mode:string|null;salesperson:string}[];
    const filteredCollections=collectionRows.filter(r=>!salesperson||r.salesperson===salesperson);
    const collection=filteredCollections.reduce((n,r)=>n+Math.round(r.amount*100),0)/100;
    const modes=new Map<string,number>();for(const row of filteredCollections){const key=row.mode||'Not recorded';modes.set(key,(modes.get(key)??0)+Math.round(row.amount*100));}
    // Sales vs Purchases daily series
    const salesDailyRows = prepare(
        `SELECT i.invoiceDate AS date, COALESCE(SUM(i.grandTotal), 0) AS value
         FROM SalesInvoice i
         WHERE i.shopId = ? AND i.status = 'POSTED' AND i.invoiceDate BETWEEN ? AND ? ${spFilterSql}
         GROUP BY i.invoiceDate ORDER BY i.invoiceDate ASC`,
      )
      .all(shopId, chartFrom, to, ...spArgs) as { date: string; value: number }[];

    const purchaseDailyRows = prepare(
        `SELECT invoiceDate AS date, COALESCE(SUM(grandTotal), 0) AS value
         FROM PurchaseInvoice
         WHERE shopId = ? AND status = 'POSTED' AND invoiceDate BETWEEN ? AND ?
         GROUP BY invoiceDate ORDER BY invoiceDate ASC`,
      )
      .all(shopId, chartFrom, to) as { date: string; value: number }[];

    const dailyMap = new Map<string, { sales: number; purchases: number }>();
    salesDailyRows.forEach((r) => {
      dailyMap.set(r.date, { sales: r.value, purchases: 0 });
    });
    purchaseDailyRows.forEach((r) => {
      const prev = dailyMap.get(r.date) ?? { sales: 0, purchases: 0 };
      dailyMap.set(r.date, { ...prev, purchases: r.value });
    });
    const salesVsPurchases: SalesVsPurchasePoint[] = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, vals]) => {
        const d = new Date(`${date}T00:00:00Z`);
        const label = Number.isFinite(d.getTime())
          ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
          : date;
        return { date, label, sales: vals.sales, purchases: vals.purchases };
      });

    const postedReturns = `FROM SalesReturn r JOIN SalesInvoice i ON i.id = r.salesInvoiceId AND i.shopId=r.shopId AND i.branchId=r.branchId
      LEFT JOIN SalesOrder o ON o.invoiceId = i.id AND o.shopId=i.shopId AND o.branchId=i.branchId
      WHERE r.shopId = ? AND r.status = 'POSTED' AND r.returnDate BETWEEN ? AND ? ${spFilterSql}`;
    const { salesReturns, salesReturnCount } = prepare(`
      SELECT COALESCE(SUM(ROUND(r.grandTotal * 100)), 0) / 100.0 AS salesReturns, COUNT(*) AS salesReturnCount
      ${postedReturns}`).get(shopId, from, to, ...spArgs) as { salesReturns: number; salesReturnCount: number };

    // Recognize posted invoices and credits on their respective document dates.
    const rawSpPerf = prepare(
        `WITH entries AS (
          SELECT COALESCE(NULLIF(TRIM(o.salesperson), ''), 'Unassigned') AS salesperson,
                 1 AS orders, ROUND(i.grandTotal * 100) AS paise
          FROM SalesInvoice i LEFT JOIN SalesOrder o ON o.invoiceId = i.id AND o.shopId=i.shopId AND o.branchId=i.branchId
          WHERE i.shopId = ? AND i.status = 'POSTED' AND i.invoiceDate BETWEEN ? AND ? ${spFilterSql}
          UNION ALL
          SELECT COALESCE(NULLIF(TRIM(o.salesperson), ''), 'Unassigned'), 0, -ROUND(r.grandTotal * 100)
          ${postedReturns}
        )
        SELECT salesperson, SUM(orders) AS orders, SUM(paise) / 100.0 AS salesAmount
        FROM entries GROUP BY salesperson ORDER BY salesAmount DESC, salesperson`,
      )
      .all(shopId, from, to, ...spArgs, shopId, from, to, ...spArgs) as { salesperson: string; orders: number; salesAmount: number }[];

    const salespersonPerformance: SalespersonPerformanceRow[] = rawSpPerf.map((row, idx) => ({
      rank: idx + 1,
      salesperson: row.salesperson,
      orders: row.orders,
      salesAmount: row.salesAmount,
      targetAmount: null,
      achievementPct: null,
    }));

    const recentOrders = prepare(
        `SELECT o.id, o.reference, c.name AS customerName,
                COALESCE(NULLIF(TRIM(o.salesperson), ''), 'Unassigned') AS salesperson,
                o.totalPaise, o.status, o.orderDate
         FROM SalesOrder o
         JOIN Customer c ON c.id = o.customerId
         WHERE o.shopId = ? ${orderSpSql}
         ORDER BY o.createdAt DESC, o.rowid DESC LIMIT 8`,
      )
      .all(shopId, ...spArgs) as RecentOrderRow[];

    const overdueRow = prepare(
        `SELECT COALESCE(SUM(outstandingAmount), 0) AS amount,
                COUNT(DISTINCT customerId) AS customerCount
         FROM SalesInvoice
         WHERE shopId = ? AND status = 'POSTED' AND outstandingAmount > 0
           AND julianday(?) - julianday(COALESCE(dueDate, invoiceDate)) > 0`,
      )
      .get(shopId, today) as { amount: number; customerCount: number } | undefined;

    return {
      today,
      periodFrom: from,
      periodTo: to,
      sales,
      salesCount,
      purchases,
      purchaseCount,
      orders,
      draftOrders,
      inventoryValue,
      pendingTransferReceipts:transferSummary.pending,
      transitStockValue:transferSummary.value,
      activeProducts: scalar(`SELECT COUNT(*) AS value FROM Product WHERE isActive = 1`),
      receivables: scalar(
        `SELECT COALESCE(SUM(balance), 0) AS value FROM (
           SELECT SUM(debitAmount - creditAmount) balance FROM CustomerLedgerEntry WHERE shopId = ?
           GROUP BY customerId HAVING balance > 0
         )`,
        shopId,
      ),
      payables: scalar(
        `SELECT COALESCE(SUM(balance), 0) AS value FROM (
           SELECT SUM(creditAmount - debitAmount) balance FROM SupplierLedgerEntry WHERE shopId = ?
           GROUP BY supplierId HAVING balance > 0
         )`,
        shopId,
      ),
      collection,
      overdueAmount: overdueRow?.amount ?? 0,
      overdueCustomerCount: overdueRow?.customerCount ?? 0,
      pendingDispatch: scalar("SELECT COUNT(*) AS value FROM SalesOrder WHERE shopId = ? AND status = 'INVOICED'", shopId),
      pendingOrders: scalar("SELECT COUNT(*) AS value FROM SalesOrder WHERE shopId = ? AND status IN ('DRAFT', 'CONFIRMED')", shopId),
      cashBalance: scalar(
        `SELECT COALESCE(SUM(m.amountPaise), 0) / 100.0 AS value FROM BankMovement m
         JOIN BankAccount a ON a.id = m.accountId WHERE a.shopId = ? AND a.kind = 'CASH'`,
        shopId,
      ),
      bankBalance: scalar(
        `SELECT COALESCE(SUM(m.amountPaise), 0) / 100.0 AS value FROM BankMovement m
         JOIN BankAccount a ON a.id = m.accountId WHERE a.shopId = ? AND a.kind = 'BANK'`,
        shopId,
      ),
      lowStock: inventory.lowStockProducts,
      activeRetailers: scalar('SELECT COUNT(*) AS value FROM Customer WHERE shopId = ? AND isActive = 1 AND isWalkIn = 0', shopId),
      salespersons: salespersonList,
      dailySales: salesDailyRows.map((r) => ({ label: r.date, value: r.value })),
      salesVsPurchases,
      monthlySales: series(
        `SELECT substr(invoiceDate,1,7) label, SUM(grandTotal) value FROM SalesInvoice
         WHERE shopId = ? AND status = 'POSTED' GROUP BY label ORDER BY label DESC LIMIT 12`,
        shopId,
      ),
      monthlyPurchases: series(
        `SELECT substr(invoiceDate,1,7) label, SUM(grandTotal) value FROM PurchaseInvoice
         WHERE shopId = ? AND status = 'POSTED' GROUP BY label ORDER BY label DESC LIMIT 12`,
        shopId,
      ),
      topProducts: series(
        `SELECT MAX(l.productNameSnapshot) label, SUM(l.lineTotal) value
         FROM SalesInvoiceLine l JOIN SalesInvoice i ON i.id = l.salesInvoiceId
         WHERE i.shopId = ? AND i.status = 'POSTED' AND i.invoiceDate BETWEEN ? AND ? ${spFilterSql}
         GROUP BY l.productId ORDER BY value DESC LIMIT 10`,
        shopId,
        from,
        to,
        ...spArgs,
      ),
      topRetailers: series(
        `SELECT MAX(c.name) label, SUM(i.grandTotal) value
         FROM SalesInvoice i JOIN Customer c ON c.id = i.customerId
         WHERE i.shopId = ? AND i.status = 'POSTED' AND c.isWalkIn = 0 AND i.invoiceDate BETWEEN ? AND ? ${spFilterSql}
         GROUP BY c.id ORDER BY value DESC LIMIT 10`,
        shopId,from,to,...spArgs,
      ),
      salespersonSales: salespersonPerformance.map((s) => ({ label: s.salesperson, value: s.salesAmount })),
      salespersonPerformance,
      salesReturns,
      salesReturnCount,
      recentOrders,
      supplierSales: series(
        `SELECT COALESCE(s.name, 'Untagged Supplier') label, SUM(l.lineTotal) value
         FROM SalesInvoiceLine l
         JOIN SalesInvoice i ON i.id = l.salesInvoiceId
         JOIN Product p ON p.id = l.productId
         LEFT JOIN Supplier s ON s.id = p.defaultSupplierId
         WHERE i.shopId = ? AND i.status = 'POSTED' AND i.invoiceDate BETWEEN ? AND ? ${spFilterSql}
         GROUP BY COALESCE(s.id, 'UNTAGGED') ORDER BY value DESC LIMIT 25`,
        shopId,from,to,...spArgs,
      ),
      supplierProductSales: prepare(
          `SELECT COALESCE(s.id, 'UNTAGGED') AS supplierId,
                  COALESCE(s.name, 'Untagged Supplier') AS supplierName,
                  p.id AS productId,
                  p.productCode AS productCode,
                  MAX(l.productNameSnapshot) AS productName,
                  SUM(l.quantity) AS quantity,
                  SUM(l.lineTotal) AS salesAmount
           FROM SalesInvoiceLine l
           JOIN SalesInvoice i ON i.id = l.salesInvoiceId
           JOIN Product p ON p.id = l.productId
           LEFT JOIN Supplier s ON s.id = p.defaultSupplierId
           WHERE i.shopId = ? AND i.status = 'POSTED' AND i.invoiceDate BETWEEN ? AND ? ${spFilterSql}
           GROUP BY COALESCE(s.id, 'UNTAGGED'), p.id
           ORDER BY salesAmount DESC LIMIT 200`,
        )
        .all(shopId,from,to,...spArgs) as SupplierProductSaleRow[],
      aging: series(
        `SELECT CASE
           WHEN days <= 0 THEN 'Current'
           WHEN days <= 30 THEN '1–30 days'
           WHEN days <= 60 THEN '31–60 days'
           ELSE '61+ days' END label, SUM(outstandingAmount) value
         FROM (SELECT julianday(?) - julianday(COALESCE(dueDate, invoiceDate)) days, outstandingAmount
           FROM SalesInvoice WHERE shopId = ? AND status = 'POSTED' AND outstandingAmount > 0)
         GROUP BY label ORDER BY MIN(days)`,
        today,
        shopId,
      ),
      paymentModes:Array.from(modes,([label,paise])=>({label,value:paise/100})).sort((a,b)=>b.value-a.value),
      ...(() => {
        const directory=db.prepare('SELECT l.id,l.name,b.name branchName FROM StockLocation l JOIN Branch b ON b.id=l.branchId WHERE l.shopId=? AND l.id IN (SELECT value FROM json_each(?)) ORDER BY b.name,l.name').all(shopId,JSON.stringify(allowedLocations)) as {id:string;name:string;branchName:string}[];
        const breakdown = db.prepare(`
          SELECT
            l.id AS locationId,
            l.code AS locationCode,
            l.name AS locationName,
            b.name AS branchName,
            l.locationType,
            CASE WHEN l.isActive=1 AND l.allowSales = 1 AND l.locationType NOT IN ('DAMAGED_LOCATION', 'QUARANTINE_LOCATION', 'DAMAGED', 'TRANSIT') THEN 1 ELSE 0 END AS isSellable,
            COALESCE(SUM(prod.qty), 0) AS stockQuantity,
            ROUND(COALESCE(SUM(prod.qty * prod.unitCostAvg), 0), 2) AS stockValue
          FROM StockLocation l
          JOIN Branch b ON b.id = l.branchId
          LEFT JOIN (
            SELECT
              t.stockLocationId,
              t.productId,
              SUM(t.quantity) AS qty,
              CASE
                WHEN SUM(CASE WHEN t.quantity > 0 THEN t.quantity ELSE 0 END) > 0
                  THEN SUM(CASE WHEN t.quantity > 0 THEN COALESCE(t.totalCost, t.quantity * t.unitCost) ELSE 0 END)
                       / SUM(CASE WHEN t.quantity > 0 THEN t.quantity ELSE 0 END)
                ELSE COALESCE((SELECT p2.cachedPurchasePrice FROM Product p2 WHERE p2.id = t.productId), 0)
              END AS unitCostAvg
            FROM InventoryTransaction t
            WHERE t.shopId = ? AND t.branchId IN (SELECT value FROM json_each(?))
              AND t.stockLocationId IN (SELECT value FROM json_each(?))
            GROUP BY t.stockLocationId, t.productId
          ) prod ON prod.stockLocationId = l.id
          WHERE l.shopId = ? AND l.branchId IN (SELECT value FROM json_each(?))
            AND l.id IN (SELECT value FROM json_each(?))
          GROUP BY l.id
          ORDER BY b.name ASC, l.isDefault DESC, l.name ASC
        `).all(shopId, branches, locIds, shopId, branches, locIds) as {
          locationId: string;
          locationCode: string;
          locationName: string;
          branchName: string;
          locationType: string;
          isSellable: number;
          stockQuantity: number;
          stockValue: number;
        }[];
        const locCounts = db.prepare(`
          SELECT COUNT(*) AS total, SUM(CASE WHEN isActive = 1 THEN 1 ELSE 0 END) AS active
          FROM StockLocation
          WHERE shopId = ? AND branchId IN (SELECT value FROM json_each(?))
            AND id IN (SELECT value FROM json_each(?))
        `).get(shopId, branches, locIds) as { total: number; active: number };
        for(const row of breakdown)row.stockValue=valuationRows.find(v=>v.branch===row.branchName&&v.location===row.locationName)?.value??0;
        const sellableStockValue = breakdown
          .filter((r) => Boolean(r.isSellable))
          .reduce((acc, r) => acc + Number(r.stockValue || 0), 0);
        const nonSellableStockValue = breakdown
          .filter((r) => !r.isSellable)
          .reduce((acc, r) => acc + Number(r.stockValue || 0), 0);
        return {
          authorizedLocations:directory,
          totalStockLocations: Number(locCounts?.total ?? 0),
          activeStockLocations: Number(locCounts?.active ?? 0),
          sellableStockValue: Math.round(sellableStockValue * 100) / 100,
          nonSellableStockValue: Math.round(nonSellableStockValue * 100) / 100,
          locationStockBreakdown: breakdown.map((r) => ({ ...r, isSellable: Boolean(r.isSellable) })),
        };
      })(),
    };
  }
}

import { inventoryReadBranchIds } from '../database/repositories/inventory-branch-scope';
import { authorizeWorkbookExport } from './workbook-export-access.service';
import * as XLSX from 'xlsx';
import fs from 'fs';
import { getDatabaseConnection } from '../database/database-connection';
import { ShopRepository } from '../database/repositories/shop.repository';

/**
 * Canonical export sheet manifest — single source of truth.
 * Tests and export logic both reference FULL_EXPORT_SHEETS.
 * Sheets are written in this exact order into the workbook.
 */
export const FULL_EXPORT_SHEETS = [
  'METADATA',
  'IMPORT_GUIDE',
  'UOMS',
  'CATEGORIES',
  'BRANDS',
  'TAX_CODES',
  'PRODUCTS',
  'PRODUCT_UOMS',
  'PRODUCT_PRICES',
  'PRODUCT_BARCODES',
  'CUSTOMERS',
  'SUPPLIERS',
  'OPENING_STOCK',
  'STOCK_SNAPSHOT',
  'STOCK_ADJUSTMENTS',
  'PURCHASES',
  'PURCHASE_LINES',
  'SALES',
  'SALE_LINES',
  'PAYMENTS',
  'CUSTOMER_LEDGER',
  'SUPPLIER_LEDGER',
  'INVENTORY_TRANSACTIONS',
] as const;

export type ExportSheetName = typeof FULL_EXPORT_SHEETS[number];

/** Import Guide rows for each exported sheet */
const IMPORT_GUIDE_ROWS = [
  { Sheet: 'UOMS',                   Policy: 'EDITABLE',           Description: 'Unit of Measure master. Import creates new UOMs.' },
  { Sheet: 'CATEGORIES',             Policy: 'EDITABLE',           Description: 'Product category master.' },
  { Sheet: 'BRANDS',                 Policy: 'EDITABLE',           Description: 'Product brand master.' },
  { Sheet: 'TAX_CODES',              Policy: 'EDITABLE',           Description: 'GST tax rate master.' },
  { Sheet: 'PRODUCTS',               Policy: 'EDITABLE',           Description: 'Product master. Base UOM locked once inventory exists.' },
  { Sheet: 'PRODUCT_UOMS',           Policy: 'EDITABLE',           Description: 'Alternate UOM mappings. Subject to Base UOM lock.' },
  { Sheet: 'PRODUCT_PRICES',         Policy: 'EDITABLE',           Description: 'Per-UOM price records.' },
  { Sheet: 'PRODUCT_BARCODES',       Policy: 'EDITABLE',           Description: 'Product barcode mappings.' },
  { Sheet: 'CUSTOMERS',              Policy: 'EDITABLE',           Description: 'Customer master.' },
  { Sheet: 'SUPPLIERS',              Policy: 'EDITABLE',           Description: 'Supplier master.' },
  { Sheet: 'OPENING_STOCK',          Policy: 'CONTROLLED_CREATE',  Description: 'Opening stock records. Existing opening cannot be overwritten through generic import.' },
  { Sheet: 'STOCK_SNAPSHOT',         Policy: 'READ_ONLY',          Description: 'Computed current stock positions. Reporting only — not imported.' },
  { Sheet: 'STOCK_ADJUSTMENTS',      Policy: 'READ_ONLY',          Description: 'Historical stock adjustment records. Cannot be re-posted through import.' },
  { Sheet: 'PURCHASES',              Policy: 'READ_ONLY',          Description: 'Historical purchase invoices. Financial history is immutable.' },
  { Sheet: 'PURCHASE_LINES',         Policy: 'READ_ONLY',          Description: 'Historical purchase line items.' },
  { Sheet: 'SALES',                  Policy: 'READ_ONLY',          Description: 'Historical sales invoices.' },
  { Sheet: 'SALE_LINES',             Policy: 'READ_ONLY',          Description: 'Historical sale line items.' },
  { Sheet: 'PAYMENTS',               Policy: 'READ_ONLY',          Description: 'Payment records. Cannot be re-posted.' },
  { Sheet: 'CUSTOMER_LEDGER',        Policy: 'READ_ONLY',          Description: 'Complete customer accounting ledger.' },
  { Sheet: 'SUPPLIER_LEDGER',        Policy: 'READ_ONLY',          Description: 'Complete supplier accounting ledger.' },
  { Sheet: 'INVENTORY_TRANSACTIONS', Policy: 'READ_ONLY',          Description: 'Complete inventory movement ledger.' },
];

export class DataExportService {
  private shopRepo = new ShopRepository();

  public async exportBusinessData(destinationPath: string, scope: unknown, senderId: number): Promise<boolean> {
    const { scope: normalizedScope, branchScope } = authorizeWorkbookExport(senderId, scope);
    const db = getDatabaseConnection();
    const wb = XLSX.utils.book_new();

    const shop = this.shopRepo.getShop();
    const nowStr = new Date().toISOString();
    if (!shop) throw new Error('Company profile is required.');
    const branchIds = JSON.stringify(inventoryReadBranchIds(shop.id, branchScope));

    // ── Scope resolution ─────────────────────────────────────────────────
    // UI sends: 'FULL', 'PRODUCTS', 'CUSTOMERS', 'SUPPLIERS', 'INVENTORY'
    // Normalise to boolean flags so each sheet's inclusion is explicit.
    const isFull     = normalizedScope === 'FULL' || normalizedScope === 'COMPLETE' || normalizedScope === 'ALL';
    const isProd     = isFull || normalizedScope === 'PRODUCTS';
    const isCust     = isFull || normalizedScope === 'CUSTOMERS';
    const isSupp     = isFull || normalizedScope === 'SUPPLIERS';
    const isInv      = isFull || normalizedScope === 'INVENTORY';
    const isPurch    = isFull || normalizedScope === 'PURCHASES';
    const isSales    = isFull || normalizedScope === 'SALES';

    // ── Helper: safely query and append sheet ─────────────────────────────
    // Always appends the sheet even when rows = 0 (headers-only per spec).
    type ExportRows = { rows: Record<string, unknown>[]; headers: string[] };
    const addSheet = (sheetName: string, data: Record<string, unknown>[] | ExportRows) => {
      const sheet = Array.isArray(data)
        ? XLSX.utils.json_to_sheet(data)
        : XLSX.utils.json_to_sheet(data.rows, { header: data.headers });
      XLSX.utils.book_append_sheet(wb, sheet, sheetName);
    };

    const query = (sql: string, ...params: string[]): ExportRows => {
      const statement = db.prepare(sql);
      return {
        rows: statement.all(...params) as Record<string, unknown>[],
        headers: statement.columns().map((column) => column.name),
      };
    };

    // ── 1. METADATA ───────────────────────────────────────────────────────
    addSheet('METADATA', [
      { Key: 'Export Version',   Value: '1' },
      { Key: 'Application',      Value: 'Smart Vyapar' },
      { Key: 'App Version',      Value: '0.1.1' },
      { Key: 'Exported At',      Value: nowStr },
      { Key: 'Scope',            Value: normalizedScope },
      { Key: 'Purchase Branch IDs', Value: branchIds },
      { Key: 'Shop Name',        Value: shop?.name ?? '' },
      { Key: 'Shop GST',         Value: shop?.gstNumber ?? '' },
    ]);

    // ── 2. IMPORT_GUIDE ───────────────────────────────────────────────────
    if (isFull) {
      addSheet('IMPORT_GUIDE', IMPORT_GUIDE_ROWS);
    }

    // ── 3. UOMS ───────────────────────────────────────────────────────────
    if (isFull || isProd) {
      addSheet('UOMS', query(`
        SELECT
          shortName         AS "UOM Code",
          name              AS "UOM Name",
          CASE WHEN decimalAllowed = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Decimal Allowed",
          decimalPlaces     AS "Decimal Precision",
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM UnitOfMeasure
        ORDER BY shortName
      `));
    }

    // ── 4. CATEGORIES ─────────────────────────────────────────────────────
    if (isFull || isProd) {
      addSheet('CATEGORIES', query(`
        SELECT
          c.name            AS "Category Name",
          p.name            AS "Parent Category",
          c.description     AS "Description",
          CASE WHEN c.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM ProductCategory c
        LEFT JOIN ProductCategory p ON c.parentCategoryId = p.id
        ORDER BY c.name
      `));
    }

    // ── 5. BRANDS ─────────────────────────────────────────────────────────
    if (isFull || isProd) {
      addSheet('BRANDS', query(`
        SELECT
          name              AS "Brand Name",
          description       AS "Description",
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM Brand
        ORDER BY name
      `));
    }

    // ── 6. TAX_CODES ──────────────────────────────────────────────────────
    if (isFull || isProd) {
      addSheet('TAX_CODES', query(`
        SELECT
          name              AS "Tax Code",
          name              AS "Tax Name",
          taxType           AS "Tax Category",
          rate              AS "GST Rate",
          cgstRate          AS "CGST Rate",
          sgstRate          AS "SGST Rate",
          igstRate          AS "IGST Rate",
          cessRate          AS "Cess Rate",
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM TaxRate
        ORDER BY name
      `));
    }

    // ── 7. PRODUCTS ───────────────────────────────────────────────────────
    if (isFull || isProd) {
      addSheet('PRODUCTS', query(`
        SELECT
          p.productCode     AS "Product Code",
          p.name            AS "Product Name",
          p.productType     AS "Product Type",
          p.sku             AS "SKU",
          p.weight          AS "Weight",
          p.weightUnit      AS "Weight Unit",
          p.description     AS "Description",
          p.hsnSacCode      AS "HSN/SAC Code",
          s.supplierCode    AS "Tagged Supplier Code",
          u.shortName       AS "Base UOM Code",
          t.name         AS "Tax Code",
          b.name            AS "Brand",
          c.name            AS "Category",
          CASE WHEN p.trackInventory = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Track Inventory",
          p.allowNegativeStock                AS "Allow Negative Stock",
          p.negativeStockPolicy              AS "Negative Stock Policy",
          p.minimumStockLevel                AS "Minimum Stock",
          p.maximumStockLevel                AS "Maximum Stock",
          p.reorderLevel                     AS "Reorder Level",
          CASE WHEN p.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM Product p
        LEFT JOIN UnitOfMeasure u   ON p.primaryUnitId = u.id
        LEFT JOIN TaxRate t         ON p.taxRateId     = t.id
        LEFT JOIN Brand b           ON p.brandId       = b.id
        LEFT JOIN ProductCategory c ON p.categoryId    = c.id
        LEFT JOIN Supplier s ON p.defaultSupplierId = s.id
        ORDER BY p.productCode
      `));
    }

    // ── 8. PRODUCT_UOMS ───────────────────────────────────────────────────
    if (isFull || isProd) {
      addSheet('PRODUCT_UOMS', query(`
        SELECT
          p.productCode     AS "Product Code",
          u.shortName       AS "UOM Code",
          pu.conversionFactor                 AS "Conversion Factor",
          CASE WHEN pu.isBaseUOM = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Is Base UOM",
          CASE WHEN pu.salesAllowed = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Sales Allowed",
          CASE WHEN pu.purchaseAllowed = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Purchase Allowed",
          CASE WHEN p.defaultSalesUomId = pu.id THEN 'TRUE' ELSE 'FALSE' END AS "Default Sales",
          CASE WHEN p.defaultPurchaseUomId = pu.id THEN 'TRUE' ELSE 'FALSE' END AS "Default Purchase",
          CASE WHEN pu.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM ProductUOM pu
        JOIN Product p        ON pu.productId = p.id
        JOIN UnitOfMeasure u  ON pu.uomId     = u.id
        ORDER BY p.productCode, pu.isBaseUOM DESC
      `));
    }

    // ── 9. PRODUCT_PRICES ─────────────────────────────────────────────────
    if (isFull || isProd) {
      addSheet('PRODUCT_PRICES', query(`
        SELECT
          p.productCode     AS "Product Code",
          u.shortName       AS "UOM Code",
          pp.sellingPrice          AS "Selling Price",
          pp.purchasePrice         AS "Purchase Price",
          pp.mrp                   AS "MRP",
          pp.wholesalePrice        AS "Wholesale Price",
          NULL                     AS "Minimum Selling Price",
          CASE WHEN pp.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM ProductPrice pp
        JOIN Product p        ON pp.productId    = p.id
        JOIN UnitOfMeasure u  ON u.id = COALESCE(pp.uomId, p.primaryUnitId)
        ORDER BY p.productCode, u.shortName
      `));
    }

    // ── 10. PRODUCT_BARCODES ──────────────────────────────────────────────
    if (isFull || isProd) {
      addSheet('PRODUCT_BARCODES', query(`
        SELECT
          p.productCode     AS "Product Code",
          pb.barcode        AS "Barcode",
          u.shortName       AS "UOM Code",
          pb.barcodeType    AS "Barcode Type",
          CASE WHEN pb.isPrimary = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Is Primary",
          CASE WHEN pb.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM ProductBarcode pb
        JOIN Product p           ON pb.productId    = p.id
        LEFT JOIN ProductUOM pu  ON pb.productUomId = pu.id
        LEFT JOIN UnitOfMeasure u ON pu.uomId       = u.id
        ORDER BY p.productCode, pb.isPrimary DESC
      `));
    }

    // ── 11. CUSTOMERS ─────────────────────────────────────────────────────
    if (isFull || isCust) {
      addSheet('CUSTOMERS', query(`
        SELECT
          customerCode           AS "Customer Code",
          c.name                 AS "Customer Name",
          c.customerType         AS "Customer Type",
          c.contactPerson        AS "Contact Person",
          phone                  AS "Phone",
          alternatePhone         AS "Alternate Phone",
          email                  AS "Email",
          gstNumber              AS "GST Number",
          panNumber              AS "PAN Number",
          billingAddressLine1    AS "Billing Address 1",
          billingAddressLine2    AS "Billing Address 2",
          shippingAddressLine1   AS "Shipping Address 1",
          shippingAddressLine2   AS "Shipping Address 2",
          city                   AS "City",
          state                  AS "State",
          postalCode             AS "Postal Code",
          country                AS "Country",
          paymentTermsDays       AS "Payment Terms Days",
          creditLimit            AS "Credit Limit",
          defaultDiscountPercent AS "Default Discount %",
          pb.code                AS "Price Book Code",
          c.notes                AS "Notes",
          CASE WHEN c.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM Customer c LEFT JOIN PriceBook pb ON pb.id=c.priceBookId
        ORDER BY customerCode
      `));
    }

    // ── 12. SUPPLIERS ─────────────────────────────────────────────────────
    // DB columns: supplierCode, name, contactPerson, phone, alternatePhone, email,
    //             gstNumber, panNumber, addressLine1, addressLine2, city, state,
    //             postalCode, country, paymentTermsDays, creditLimit, notes, isActive
    if (isFull || isSupp) {
      addSheet('SUPPLIERS', query(`
        SELECT
          supplierCode      AS "Supplier Code",
          name              AS "Supplier Name",
          contactPerson     AS "Contact Person",
          phone             AS "Phone",
          alternatePhone    AS "Alternate Phone",
          email             AS "Email",
          gstNumber         AS "GST Number",
          panNumber         AS "PAN Number",
          addressLine1      AS "Address Line 1",
          addressLine2      AS "Address Line 2",
          city              AS "City",
          state             AS "State",
          postalCode        AS "Postal Code",
          country           AS "Country",
          paymentTermsDays  AS "Payment Terms Days",
          creditLimit       AS "Credit Limit",
          notes             AS "Notes",
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active"
        FROM Supplier
        ORDER BY supplierCode
      `));
    }

    // ── 13. OPENING_STOCK ─────────────────────────────────────────────────
    if (isFull || isInv) {
      addSheet('OPENING_STOCK', query(`
        SELECT
          COALESCE(iob.reference, iob.id)   AS "Reference",
          iob.recordedAt       AS "Opening Date",
          p.productCode         AS "Product Code",
          COALESCE(iob.transactionQuantity, iob.quantity) AS "Transaction Quantity",
          u.shortName           AS "UOM Code",
          iob.conversionFactor  AS "Conversion Factor",
          iob.baseQuantity      AS "Base Quantity",
          iob.unitCost          AS "Unit Cost",
          NULL                  AS "Batch",
          NULL                  AS "Mfg Date",
          NULL                  AS "Expiry Date",
          NULL                  AS "Notes"
        FROM InventoryOpeningBalance iob
        JOIN Product p            ON iob.productId        = p.id
        LEFT JOIN UnitOfMeasure u ON iob.transactionUomId = u.id
        WHERE (SELECT legacyBranchId FROM Shop WHERE id=iob.shopId) IN (SELECT value FROM json_each(?))
        ORDER BY iob.recordedAt, p.productCode
      `, branchIds));
    }

    // ── 14. STOCK_SNAPSHOT (computed — Read-Only) ─────────────────────────
    if (isFull || isInv || isProd) {
      addSheet('STOCK_SNAPSHOT', query(`
        SELECT
          p.productCode     AS "Product Code",
          p.name            AS "Product Name",
          COALESCE(SUM(it.quantity), 0.0) AS "Current Stock",
          u.shortName       AS "Base UOM",
          p.minimumStockLevel AS "Minimum Stock",
          p.reorderLevel    AS "Reorder Level",
          CASE
            WHEN COALESCE(SUM(it.quantity), 0.0) < 0
              THEN 'NEGATIVE'
            WHEN COALESCE(SUM(it.quantity), 0.0) = 0
              THEN 'OUT_OF_STOCK'
            WHEN p.minimumStockLevel IS NOT NULL
              AND COALESCE(SUM(it.quantity), 0.0) <= p.minimumStockLevel
              THEN 'LOW'
            ELSE 'NORMAL'
          END AS "Stock Status"
        FROM Product p
        JOIN UnitOfMeasure u      ON p.primaryUnitId = u.id
        LEFT JOIN InventoryTransaction it ON p.id = it.productId
          AND it.shopId = (SELECT id FROM Shop LIMIT 1)
          AND it.branchId IN (SELECT value FROM json_each(?))
        GROUP BY p.id, p.productCode, p.name, u.shortName, p.minimumStockLevel, p.reorderLevel
        ORDER BY p.productCode
      `, branchIds));
    }

    // ── 15. STOCK_ADJUSTMENTS (Read-Only) ─────────────────────────────────
    if (isFull || isInv) {
      addSheet('STOCK_ADJUSTMENTS', query(`
        SELECT
          ia.adjustmentNumber  AS "Reference",
          ia.occurredAt   AS "Date",
          p.productCode       AS "Product Code",
          ABS(COALESCE(ial.transactionQuantity, ial.differenceQuantity)) AS "Quantity",
          u.shortName         AS "UOM Code",
          ia.adjustmentType   AS "Adjustment Type",
          ia.reasonCode       AS "Reason",
          ia.notes            AS "Notes"
        FROM InventoryAdjustmentLine ial
        JOIN InventoryAdjustment ia   ON ial.adjustmentId = ia.id
        JOIN Product p                ON ial.productId             = p.id
        LEFT JOIN UnitOfMeasure u     ON ial.transactionUomId      = u.id
        WHERE ia.branchId IN (SELECT value FROM json_each(?))
        ORDER BY ia.occurredAt DESC, p.productCode
      `, branchIds));
    }

    // ── 16. PURCHASES (Read-Only) ─────────────────────────────────────────
    if (isFull || isPurch) {
      addSheet('PURCHASES', query(`
        SELECT
          pi.purchaseNumber   AS "Purchase No",
          (SELECT code FROM Branch WHERE id=pi.branchId) AS "Branch Code",
          s.supplierCode      AS "Supplier Code",
          s.name              AS "Supplier Name",
          pi.invoiceDate      AS "Date",
          pi.status           AS "Status",
          pi.grandTotal       AS "Grand Total",
          pi.paidAmount       AS "Paid",
          pi.outstandingAmount AS "Outstanding"
        FROM PurchaseInvoice pi
        LEFT JOIN Supplier s ON pi.supplierId = s.id
        WHERE pi.branchId IN (SELECT value FROM json_each(?))
        ORDER BY pi.invoiceDate DESC, pi.purchaseNumber
      `, branchIds));
    }

    // ── 17. PURCHASE_LINES (Read-Only) ────────────────────────────────────
    if (isFull || isPurch) {
      addSheet('PURCHASE_LINES', query(`
        SELECT
          pi.purchaseNumber   AS "Purchase No",
          (SELECT code FROM Branch WHERE id=pi.branchId) AS "Branch Code",
          p.productCode       AS "Product Code",
          COALESCE(pil.transactionQuantity, pil.quantity) AS "Transaction Qty",
          u.shortName         AS "UOM",
          pil.conversionFactor AS "Historical Conversion Factor",
          pil.baseQuantity    AS "Base Qty",
          pil.unitPrice        AS "Unit Cost",
          pil.taxRateSnapshot AS "Tax",
          pil.discountAmount  AS "Discount",
          pil.lineTotal       AS "Line Total"
        FROM PurchaseInvoiceLine pil
        JOIN PurchaseInvoice pi  ON pil.purchaseInvoiceId = pi.id
        JOIN Product p           ON pil.productId         = p.id
        LEFT JOIN UnitOfMeasure u ON pil.unitId           = u.id
        WHERE pi.branchId IN (SELECT value FROM json_each(?))
        ORDER BY pi.invoiceDate DESC, pi.purchaseNumber, pil.id
      `, branchIds));
    }

    // ── 18. SALES (Read-Only) ─────────────────────────────────────────────
    if (isFull || isSales) {
      addSheet('SALES', query(`
        SELECT
          si.invoiceNumber        AS "Invoice No",
          si.invoiceDate          AS "Posted At",
          c.customerCode          AS "Customer Code",
          c.name AS "Customer Name",
          si.status               AS "Status",
          si.paymentStatus        AS "Payment Status",
          si.subtotal             AS "Subtotal",
          (si.lineDiscountTotal + si.invoiceDiscountTotal) AS "Discount",
          si.taxableAmount        AS "Taxable",
          si.cgstTotal           AS "CGST",
          si.sgstTotal           AS "SGST",
          si.igstTotal           AS "IGST",
          si.roundOff             AS "RoundOff",
          si.grandTotal           AS "GrandTotal",
          si.paidAmount           AS "Paid",
          si.outstandingAmount    AS "Outstanding",
          si.cancelledAt          AS "CancelledAt",
          si.cancellationReason   AS "CancellationReason"
        FROM SalesInvoice si
        LEFT JOIN Customer c ON si.customerId = c.id
        WHERE si.branchId IN (SELECT value FROM json_each(?))
        ORDER BY si.invoiceDate DESC, si.invoiceNumber
      `, branchIds));
    }

    // ── 19. SALE_LINES (Read-Only) ────────────────────────────────────────
    if (isFull || isSales) {
      addSheet('SALE_LINES', query(`
        SELECT
          si.invoiceNumber         AS "Invoice No",
          p.productCode            AS "Product Code",
          sil.productNameSnapshot  AS "Product Name Snapshot",
          COALESCE(sil.transactionQuantity, sil.quantity) AS "Transaction Qty",
          u.shortName              AS "UOM",
          sil.conversionFactor     AS "Historical Conversion Factor",
          sil.baseQuantity         AS "Base Qty",
          sil.unitPrice            AS "Unit Price",
          sil.discountAmount       AS "Discount",
          sil.taxRateSnapshot      AS "GST",
          sil.taxableAmount        AS "Taxable",
          sil.cgstAmount           AS "CGST",
          sil.sgstAmount           AS "SGST",
          sil.igstAmount           AS "IGST",
          sil.lineTotal            AS "Line Total"
        FROM SalesInvoiceLine sil
        JOIN SalesInvoice si     ON sil.salesInvoiceId = si.id
        JOIN Product p           ON sil.productId      = p.id
        LEFT JOIN UnitOfMeasure u ON sil.unitId        = u.id
        WHERE si.branchId IN (SELECT value FROM json_each(?))
        ORDER BY si.invoiceDate DESC, si.invoiceNumber, sil.id
      `, branchIds));
    }

    // ── 20. PAYMENTS (Read-Only) ──────────────────────────────────────────
    if (isFull || isSales) {
      addSheet('PAYMENTS', query(`
        SELECT
          si.invoiceNumber    AS "Invoice No",
          sp.paymentDate      AS "Payment Date",
          sp.amount           AS "Amount",
          sp.paymentMode      AS "Mode",
          sp.status           AS "Status",
          sp.paymentSource    AS "Payment Source",
          sp.referenceNumber  AS "Reference"
        FROM SalesPayment sp
        JOIN SalesInvoice si ON sp.salesInvoiceId = si.id
        WHERE si.branchId IN (SELECT value FROM json_each(?))
        ORDER BY sp.paymentDate DESC, si.invoiceNumber
      `, branchIds));
    }

    // ── 21. CUSTOMER_LEDGER (Read-Only) ───────────────────────────────────
    if (isFull || isCust || isSales) {
      addSheet('CUSTOMER_LEDGER', query(`
        SELECT
          c.customerCode      AS "Customer Code",
          cle.occurredAt       AS "Date",
          cle.entryType       AS "Entry Type",
          cle.referenceNumber  AS "Invoice Reference",
          cle.debitAmount     AS "Debit",
          cle.creditAmount    AS "Credit",
          cle.referenceNumber AS "Reference",
          cle.notes     AS "Description"
        FROM CustomerLedgerEntry cle
        JOIN Customer c ON cle.customerId = c.id
        WHERE cle.branchId IN (SELECT value FROM json_each(?))
        ORDER BY cle.occurredAt DESC, c.customerCode
      `, branchIds));
    }

    // ── 22. SUPPLIER_LEDGER (Read-Only) ───────────────────────────────────
    // DB columns: supplierId, shopId, entryType, referenceType, referenceId,
    //             referenceNumber, debitAmount, creditAmount, occurredAt, notes, createdAt
    if (isFull || isSupp || isPurch) {
      addSheet('SUPPLIER_LEDGER', query(`
        SELECT
          s.supplierCode      AS "Supplier Code",
          sle.occurredAt      AS "Date",
          sle.entryType       AS "Entry Type",
          sle.referenceNumber AS "Reference Number",
          sle.debitAmount     AS "Debit",
          sle.creditAmount    AS "Credit",
          sle.notes           AS "Description"
        FROM SupplierLedgerEntry sle
        JOIN Supplier s ON sle.supplierId = s.id
        WHERE sle.branchId IN (SELECT value FROM json_each(?))
        ORDER BY sle.occurredAt DESC, s.supplierCode
      `, branchIds));
    }

    // ── 23. INVENTORY_TRANSACTIONS (Read-Only) ────────────────────────────
    // DB columns: id, shopId, productId, transactionType, quantity, unitCost,
    //             referenceType, referenceId, referenceNumber, reasonCode,
    //             occurredAt, postedAt, createdAt, updatedAt, version
    if (isFull || isInv) {
      addSheet('INVENTORY_TRANSACTIONS', query(`
        SELECT
          it.occurredAt       AS "Date",
          p.productCode       AS "Product Code",
          it.transactionType  AS "Transaction Type",
          it.referenceType    AS "Reference Type",
          it.referenceNumber  AS "Reference",
          it.quantity         AS "Base Quantity",
          u.shortName         AS "Base UOM",
          it.unitCost         AS "Unit Cost",
          it.reasonCode       AS "Reason Code"
        FROM InventoryTransaction it
        JOIN Product p           ON it.productId      = p.id
        LEFT JOIN UnitOfMeasure u ON p.primaryUnitId  = u.id
        WHERE it.shopId = (SELECT id FROM Shop LIMIT 1)
          AND it.branchId IN (SELECT value FROM json_each(?))
        ORDER BY it.occurredAt DESC, p.productCode
      `, branchIds));
    }

    // ── Write workbook to disk ─────────────────────────────────────────────
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    fs.writeFileSync(destinationPath, buf);
    return true;
  }
}

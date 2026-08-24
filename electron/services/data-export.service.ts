import * as XLSX from 'xlsx';
import fs from 'fs';
import { getDatabaseConnection } from '../database/database-connection';
import { ShopRepository } from '../database/repositories/shop.repository';

export class DataExportService {
  private shopRepo = new ShopRepository();

  public async exportBusinessData(destinationPath: string, scope: string): Promise<boolean> {
    const db = getDatabaseConnection();
    const wb = XLSX.utils.book_new();

    const shop = this.shopRepo.getShop();
    const nowStr = new Date().toISOString();

    // 1. METADATA
    const metadataRows = [
      { Key: 'Export Version', Value: '1' },
      { Key: 'Application Version', Value: '0.1.1' },
      { Key: 'Exported At', Value: nowStr },
      { Key: 'Workbook Type', Value: 'Smart Vyapar Business Data Export' },
      { Key: 'Scope', Value: scope },
      { Key: 'Shop Name', Value: shop?.name || 'Smart Vyapar Shop' },
      { Key: 'Shop GST', Value: shop?.gstNumber || 'N/A' }
    ];
    const wsMeta = XLSX.utils.json_to_sheet(metadataRows);
    XLSX.utils.book_append_sheet(wb, wsMeta, 'METADATA');

    // Helper to run query safely and append sheet if it has rows or columns structure
    const addQuerySheet = (sheetName: string, query: string) => {
      try {
        const rows = db.prepare(query).all();
        const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{}]);
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
      } catch (err: any) {
        console.error(`Failed to export sheet ${sheetName}:`, err);
      }
    };

    // Scoped sheets inclusion check
    const isComplete = scope === 'COMPLETE';
    const isProd = isComplete || scope === 'PRODUCTS';
    const isCust = isComplete || scope === 'CUSTOMERS';
    const isSupp = isComplete || scope === 'SUPPLIERS';
    const isInv = isComplete || scope === 'INVENTORY';
    const isPurch = isComplete || scope === 'PURCHASES';
    const isSales = isComplete || scope === 'SALES';

    // 2. UOMS
    if (isComplete || isProd) {
      addQuerySheet('UOMS', `
        SELECT 
          shortName AS "UOM Code", 
          name AS "UOM Name", 
          CASE WHEN decimalAllowed = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Decimal Allowed", 
          decimalPlaces AS "Decimal Precision", 
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM UnitOfMeasure
      `);
    }

    // 3. CATEGORIES
    if (isComplete || isProd) {
      addQuerySheet('CATEGORIES', `
        SELECT 
          c.name AS "Category Name", 
          p.name AS "Parent Category", 
          c.description AS "Description", 
          CASE WHEN c.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM ProductCategory c 
        LEFT JOIN ProductCategory p ON c.parentCategoryId = p.id
      `);
    }

    // 4. BRANDS
    if (isComplete || isProd) {
      addQuerySheet('BRANDS', `
        SELECT 
          name AS "Brand Name", 
          description AS "Description", 
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM Brand
      `);
    }

    // 5. TAX_CODES
    if (isComplete || isProd) {
      addQuerySheet('TAX_CODES', `
        SELECT 
          taxCode AS "Tax Code", 
          name AS "Tax Name", 
          taxCategory AS "Tax Category", 
          rate AS "GST Rate", 
          cgstRate AS "CGST Rate", 
          sgstRate AS "SGST Rate", 
          igstRate AS "IGST Rate", 
          cessRate AS "Cess Rate", 
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM TaxRate
      `);
    }

    // 6. PRODUCTS
    if (isComplete || isProd) {
      addQuerySheet('PRODUCTS', `
        SELECT 
          p.productCode AS "Product Code", 
          p.name AS "Product Name", 
          p.productType AS "Product Type", 
          p.sku AS "SKU", 
          p.description AS "Description", 
          p.hsnSacCode AS "HSN/SAC", 
          u.shortName AS "Base UOM Code", 
          t.taxCode AS "Tax Code", 
          b.name AS "Brand", 
          c.name AS "Category", 
          CASE WHEN p.trackInventory = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Track Inventory", 
          p.allowNegativeStock AS "Allow Negative Stock",
          p.negativeStockPolicy AS "Negative Stock Policy", 
          p.minimumStockLevel AS "Minimum Stock", 
          p.maximumStockLevel AS "Maximum Stock", 
          p.reorderLevel AS "Reorder Level", 
          CASE WHEN p.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM Product p 
        LEFT JOIN UnitOfMeasure u ON p.primaryUnitId = u.id 
        LEFT JOIN TaxRate t ON p.taxRateId = t.id 
        LEFT JOIN Brand b ON p.brandId = b.id 
        LEFT JOIN ProductCategory c ON p.categoryId = c.id
      `);
    }

    // 7. PRODUCT_UOMS
    if (isComplete || isProd) {
      addQuerySheet('PRODUCT_UOMS', `
        SELECT 
          p.productCode AS "Product Code", 
          u.shortName AS "UOM Code", 
          pu.conversionFactor AS "Conversion Factor", 
          CASE WHEN pu.isBaseUOM = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Is Base UOM", 
          CASE WHEN pu.salesAllowed = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Sales Allowed", 
          CASE WHEN pu.purchaseAllowed = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Purchase Allowed", 
          CASE WHEN p.defaultSalesUomId = pu.id THEN 'TRUE' ELSE 'FALSE' END AS "Default Sales", 
          CASE WHEN p.defaultPurchaseUomId = pu.id THEN 'TRUE' ELSE 'FALSE' END AS "Default Purchase", 
          CASE WHEN pu.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM ProductUOM pu 
        JOIN Product p ON pu.productId = p.id 
        JOIN UnitOfMeasure u ON pu.uomId = u.id
      `);
    }

    // 8. PRODUCT_PRICES
    if (isComplete || isProd) {
      addQuerySheet('PRODUCT_PRICES', `
        SELECT 
          p.productCode AS "Product Code", 
          u.shortName AS "UOM Code", 
          pp.sellingPrice AS "Selling Price", 
          pp.purchasePrice AS "Purchase Price", 
          pp.mrp AS "MRP", 
          pp.wholesalePrice AS "Wholesale Price", 
          pp.minimumSellingPrice AS "Minimum Selling Price", 
          CASE WHEN pp.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM ProductPrice pp 
        JOIN Product p ON pp.productId = p.id 
        JOIN ProductUOM pu ON pp.productUomId = pu.id 
        JOIN UnitOfMeasure u ON pu.uomId = u.id
      `);
    }

    // 9. PRODUCT_BARCODES
    if (isComplete || isProd) {
      addQuerySheet('PRODUCT_BARCODES', `
        SELECT 
          p.productCode AS "Product Code", 
          pb.barcode AS "Barcode", 
          u.shortName AS "UOM Code", 
          pb.barcodeType AS "Barcode Type", 
          CASE WHEN pb.isPrimary = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Is Primary", 
          CASE WHEN pb.isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM ProductBarcode pb 
        JOIN Product p ON pb.productId = p.id 
        LEFT JOIN ProductUOM pu ON pb.productUomId = pu.id 
        LEFT JOIN UnitOfMeasure u ON pu.uomId = u.id
      `);
    }

    // 10. CUSTOMERS
    if (isComplete || isCust) {
      addQuerySheet('CUSTOMERS', `
        SELECT 
          customerCode AS "Customer Code", 
          name AS "Customer Name", 
          phone AS "Phone", 
          alternatePhone AS "Alternate Phone", 
          email AS "Email", 
          gstNumber AS "GST Number", 
          panNumber AS "PAN Number", 
          billingAddressLine1 AS "Billing Address 1", 
          billingAddressLine2 AS "Billing Address 2", 
          city AS "City", 
          state AS "State", 
          postalCode AS "Postal Code", 
          country AS "Country", 
          paymentTermsDays AS "Payment Terms Days", 
          creditLimit AS "Credit Limit", 
          notes AS "Notes", 
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM Customer
      `);
    }

    // 11. SUPPLIERS
    if (isComplete || isSupp) {
      addQuerySheet('SUPPLIERS', `
        SELECT 
          supplierCode AS "Supplier Code", 
          supplierName AS "Supplier Name", 
          contactPerson AS "Contact Person", 
          phone AS "Phone", 
          alternatePhone AS "Alternate Phone", 
          email AS "Email", 
          gstNumber AS "GST Number", 
          panNumber AS "PAN Number", 
          billingAddressLine1 AS "Billing Address 1", 
          billingAddressLine2 AS "Billing Address 2", 
          city AS "City", 
          state AS "State", 
          postalCode AS "Postal Code", 
          country AS "Country", 
          paymentTermsDays AS "Payment Terms Days", 
          creditLimit AS "Credit Limit", 
          notes AS "Notes", 
          CASE WHEN isActive = 1 THEN 'TRUE' ELSE 'FALSE' END AS "Active" 
        FROM Supplier
      `);
    }

    // 12. OPENING_STOCK
    if (isComplete || isInv) {
      addQuerySheet('OPENING_STOCK', `
        SELECT 
          iob.referenceNumber AS "Reference", 
          iob.openingDate AS "Opening Date", 
          p.productCode AS "Product Code", 
          iob.quantity AS "Transaction Quantity", 
          u.shortName AS "UOM Code", 
          iob.unitCost AS "Unit Cost", 
          iob.batchNumber AS "Batch", 
          iob.manufacturingDate AS "Mfg Date", 
          iob.expiryDate AS "Expiry Date", 
          iob.notes AS "Notes" 
        FROM InventoryOpeningBalance iob 
        JOIN Product p ON iob.productId = p.id 
        LEFT JOIN UnitOfMeasure u ON iob.transactionUomId = u.id
      `);
    }

    // 13. STOCK_ADJUSTMENTS
    if (isComplete || isInv) {
      addQuerySheet('STOCK_ADJUSTMENTS', `
        SELECT 
          ia.referenceNumber AS "Reference", 
          ia.adjustmentDate AS "Date", 
          p.productCode AS "Product Code", 
          ial.quantity AS "Quantity", 
          u.shortName AS "UOM Code", 
          ial.adjustmentType AS "Adjustment Type", 
          ial.reason AS "Reason", 
          ia.notes AS "Notes" 
        FROM InventoryAdjustmentLine ial 
        JOIN InventoryAdjustment ia ON ial.inventoryAdjustmentId = ia.id 
        JOIN Product p ON ial.productId = p.id 
        LEFT JOIN UnitOfMeasure u ON ial.transactionUomId = u.id
      `);
    }

    // 14. STOCK_SNAPSHOT (Read-Only)
    if (isComplete || isProd || isInv) {
      addQuerySheet('STOCK_SNAPSHOT', `
        SELECT 
          p.productCode AS "Product Code", 
          p.name AS "Product Name", 
          COALESCE(SUM(it.quantity), 0.0) AS "Current Stock", 
          u.shortName AS "Base UOM", 
          p.minimumStockLevel AS "Minimum Stock", 
          p.reorderLevel AS "Reorder Level", 
          CASE WHEN COALESCE(SUM(it.quantity), 0.0) <= COALESCE(p.minimumStockLevel, 0.0) THEN 'LOW' ELSE 'NORMAL' END AS "Stock Status" 
        FROM Product p 
        JOIN UnitOfMeasure u ON p.primaryUnitId = u.id 
        LEFT JOIN InventoryTransaction it ON p.id = it.productId 
        GROUP BY p.id
      `);
    }

    // 15. PURCHASES (Read-Only)
    if (isComplete || isPurch) {
      addQuerySheet('PURCHASES', `
        SELECT 
          pi.purchaseNumber AS "Purchase No", 
          s.supplierCode AS "Supplier Code", 
          pi.invoiceDate AS "Date", 
          pi.status AS "Status", 
          pi.grandTotal AS "Grand Total", 
          pi.paidAmount AS "Paid", 
          pi.outstandingAmount AS "Outstanding" 
        FROM PurchaseInvoice pi 
        LEFT JOIN Supplier s ON pi.supplierId = s.id
      `);
    }

    // 16. PURCHASE_LINES (Read-Only)
    if (isComplete || isPurch) {
      addQuerySheet('PURCHASE_LINES', `
        SELECT 
          pi.purchaseNumber AS "Purchase No", 
          p.productCode AS "Product Code", 
          pil.quantity AS "Transaction Qty", 
          u.shortName AS "UOM", 
          pil.conversionFactor AS "Historical Conversion Factor", 
          pil.baseQuantity AS "Base Qty", 
          pil.unitCost AS "Unit Cost", 
          pil.taxRate AS "Tax", 
          pil.discountAmount AS "Discount", 
          pil.lineTotal AS "Line Total" 
        FROM PurchaseInvoiceLine pil 
        JOIN PurchaseInvoice pi ON pil.purchaseInvoiceId = pi.id 
        JOIN Product p ON pil.productId = p.id 
        LEFT JOIN UnitOfMeasure u ON pil.unitId = u.id
      `);
    }

    // 17. SALES (Read-Only)
    if (isComplete || isSales) {
      addQuerySheet('SALES', `
        SELECT 
          si.invoiceNumber AS "Invoice No", 
          si.invoiceDate AS "Posted At", 
          c.customerCode AS "Customer Code", 
          si.customerNameSnapshot AS "Customer Name", 
          si.status AS "Status", 
          si.paymentStatus AS "Payment Status", 
          si.subTotal AS "Subtotal", 
          si.discountAmount AS "Discount", 
          si.taxableAmount AS "Taxable", 
          si.cgstAmount AS "CGST", 
          si.sgstAmount AS "SGST", 
          si.roundOff AS "RoundOff", 
          si.grandTotal AS "GrandTotal", 
          si.paidAmount AS "Paid", 
          si.outstandingAmount AS "Outstanding", 
          si.cancelledAt AS "CancelledAt", 
          si.cancellationReason AS "CancellationReason" 
        FROM SalesInvoice si 
        LEFT JOIN Customer c ON si.customerId = c.id
      `);
    }

    // 18. SALE_LINES (Read-Only)
    if (isComplete || isSales) {
      addQuerySheet('SALE_LINES', `
        SELECT 
          si.invoiceNumber AS "Invoice No", 
          p.productCode AS "Product Code", 
          sil.productNameSnapshot AS "Product Name snapshot", 
          sil.quantity AS "Transaction Qty", 
          u.shortName AS "UOM", 
          sil.conversionFactor AS "Historical Conversion Factor", 
          sil.baseQuantity AS "Base Qty", 
          sil.unitPrice AS "Unit Price", 
          sil.discountAmount AS "Discount", 
          sil.taxRate AS "GST", 
          sil.taxableAmount AS "Taxable", 
          sil.cgstAmount AS "CGST", 
          sil.sgstAmount AS "SGST", 
          sil.lineTotal AS "Line Total" 
        FROM SalesInvoiceLine sil 
        JOIN SalesInvoice si ON sil.salesInvoiceId = si.id 
        JOIN Product p ON sil.productId = p.id 
        LEFT JOIN UnitOfMeasure u ON sil.unitId = u.id
      `);
    }

    // 19. PAYMENTS (Read-Only)
    if (isComplete || isSales) {
      addQuerySheet('PAYMENTS', `
        SELECT 
          si.invoiceNumber AS "Invoice No", 
          sp.paymentDate AS "Payment Date", 
          sp.amount AS "Amount", 
          sp.paymentMode AS "Mode", 
          sp.status AS "Status", 
          sp.paymentSource AS "Payment Source", 
          sp.referenceNumber AS "Reference" 
        FROM SalesPayment sp 
        JOIN SalesInvoice si ON sp.salesInvoiceId = si.id
      `);
    }

    // 20. CUSTOMER_LEDGER (Read-Only)
    if (isComplete || isCust || isSales) {
      addQuerySheet('CUSTOMER_LEDGER', `
        SELECT 
          c.customerCode AS "Customer Code", 
          cle.entryDate AS "Date", 
          cle.entryType AS "Entry Type", 
          cle.documentNumber AS "Invoice Reference", 
          cle.debitAmount AS "Debit", 
          cle.creditAmount AS "Credit", 
          cle.referenceNumber AS "Reference", 
          cle.description AS "Description" 
        FROM CustomerLedgerEntry cle 
        JOIN Customer c ON cle.customerId = c.id
      `);
    }

    // 21. SUPPLIER_LEDGER (Read-Only)
    if (isComplete || isSupp || isPurch) {
      addQuerySheet('SUPPLIER_LEDGER', `
        SELECT 
          s.supplierCode AS "Supplier Code", 
          sle.entryDate AS "Date", 
          sle.entryType AS "Entry Type", 
          sle.documentNumber AS "Reference Number", 
          sle.debitAmount AS "Debit", 
          sle.creditAmount AS "Credit", 
          sle.notes AS "Description" 
        FROM SupplierLedgerEntry sle 
        JOIN Supplier s ON sle.supplierId = s.id
      `);
    }

    // 22. INVENTORY_TRANSACTIONS (Read-Only)
    if (isComplete || isInv) {
      addQuerySheet('INVENTORY_TRANSACTIONS', `
        SELECT 
          it.transactionDate AS "Date", 
          p.productCode AS "Product Code", 
          it.transactionType AS "Transaction Type", 
          it.referenceNumber AS "Reference", 
          it.quantity AS "Base Quantity", 
          u.shortName AS "Base UOM" 
        FROM InventoryTransaction it 
        JOIN Product p ON it.productId = p.id 
        LEFT JOIN UnitOfMeasure u ON p.primaryUnitId = u.id
      `);
    }

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    fs.writeFileSync(destinationPath, buf);
    return true;
  }
}

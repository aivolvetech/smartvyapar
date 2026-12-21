import {SupplierSchemes} from './components/accounts/DistributorRules';
import type { Capability, FeatureId } from '../shared/models/feature-control';
import { COMPANY_PROFILE_FIELDS, type CompanyProfileField } from '../shared/models/shop';
import React, { useState, useEffect } from 'react';

import {
  AppInfo, ShopData, IPCResponse, ShopCreateInput,
  UnitOfMeasureData, CreateUnitInput, UpdateUnitInput,
  ProductCategoryData, CreateCategoryInput, UpdateCategoryInput,
  BrandData, CreateBrandInput, UpdateBrandInput,
  TaxRateData, ProductData, ProductListFilter, ProductListResult,
  CreateProductRequest, UpdateProductRequest, CreateBarcodeInput,
  InventoryDashboardSummary, InventorySummaryFilter, InventorySummaryResult,
  InventoryMovementFilter, InventoryMovementResult, InventoryStockSummary,
  CreateInventoryAdjustmentInput, PostDamageInput, PostExpiryInput, PostLossInput,
  PostOpeningStockInput, ReverseInventoryTransactionInput,
  PurchaseDashboardSummary,
} from '../shared/types/ipc';
import { ImportType } from '../shared/types/import';

declare global {
  interface Window {
    smartVyapar: import('./types/electron').SalesReturnElectronApi & import('./types/electron').ReportWorkspaceElectronApi & import('./types/electron').BranchElectronApi & {
      getAppInfo(): Promise<IPCResponse<AppInfo>>;
      getShop(): Promise<IPCResponse<ShopData | null>>;
      createShop(input: ShopCreateInput): Promise<IPCResponse<ShopData>>;
      listLocalShops(): Promise<IPCResponse<import('../shared/models/shop-workspace').LocalShopWorkspace>>;
      createLocalShop(input: import('../shared/models/shop-workspace').LocalShopCreateInput): Promise<IPCResponse<import('../shared/models/shop-workspace').LocalShopWorkspace>>;
      switchLocalShop(id: string): Promise<IPCResponse<{ restarting: boolean }>>;
      getDatabaseStatus(): Promise<IPCResponse<{ state: 'CONNECTED' | 'MIGRATING' | 'ERROR'; encrypted: boolean; offline: boolean }>>;

      listUnits(activeOnly?: boolean): Promise<IPCResponse<UnitOfMeasureData[]>>;
      createUnit(input: CreateUnitInput): Promise<IPCResponse<UnitOfMeasureData>>;
      updateUnit(id: string, input: UpdateUnitInput): Promise<IPCResponse<UnitOfMeasureData>>;

      listCategories(activeOnly?: boolean): Promise<IPCResponse<ProductCategoryData[]>>;
      createCategory(input: CreateCategoryInput): Promise<IPCResponse<ProductCategoryData>>;
      updateCategory(id: string, input: UpdateCategoryInput): Promise<IPCResponse<ProductCategoryData>>;

      listBrands(activeOnly?: boolean): Promise<IPCResponse<BrandData[]>>;
      createBrand(input: CreateBrandInput): Promise<IPCResponse<BrandData>>;
      updateBrand(id: string, input: UpdateBrandInput): Promise<IPCResponse<BrandData>>;

      listTaxRates(activeOnly?: boolean): Promise<IPCResponse<TaxRateData[]>>;

      listProducts(filter: ProductListFilter): Promise<IPCResponse<ProductListResult>>;
      getProductById(id: string): Promise<IPCResponse<ProductData | null>>;
      getProductByBarcode(barcode: string): Promise<IPCResponse<ProductData | null>>;
      createProduct(request: CreateProductRequest): Promise<IPCResponse<ProductData>>;
      updateProduct(id: string, request: UpdateProductRequest): Promise<IPCResponse<ProductData>>;
      setProductActive(id: string, isActive: boolean): Promise<IPCResponse<ProductData>>;
      deleteProducts(ids: string[]): Promise<IPCResponse<import('../shared/models/product-delete').ProductDeleteResult>>;

      getInventorySummary(filter: InventorySummaryFilter): Promise<IPCResponse<InventorySummaryResult>>;
      getProductStock(productId: string): Promise<IPCResponse<InventoryStockSummary>>;
      getInventoryMovements(filter: InventoryMovementFilter): Promise<IPCResponse<InventoryMovementResult>>;
      postOpeningStock(input: PostOpeningStockInput): Promise<IPCResponse<any>>;
      postStockAdjustment(input: CreateInventoryAdjustmentInput): Promise<IPCResponse<any>>;
      postDamageStock(input: PostDamageInput): Promise<IPCResponse<any>>;
      postExpiredStock(input: PostExpiryInput): Promise<IPCResponse<any>>;
      postLostStock(input: PostLossInput): Promise<IPCResponse<any>>;
      reverseInventoryTransaction(input: ReverseInventoryTransactionInput): Promise<IPCResponse<any>>;
      getInventoryDashboardSummary(): Promise<IPCResponse<InventoryDashboardSummary>>;
      getPurchaseDashboardSummary(): Promise<IPCResponse<PurchaseDashboardSummary>>;

      getSuppliers(filter: import('../shared/models/supplier-purchase').SupplierFilter): Promise<IPCResponse<import('../shared/models/supplier-purchase').SupplierListResult>>;
      setSupplierActive(id: string, isActive: boolean): Promise<IPCResponse<unknown>>;
      getCustomers(filter: any): Promise<IPCResponse<any>>;
      getCustomerById(id: string): Promise<IPCResponse<any>>;
      createCustomer(input: any): Promise<IPCResponse<any>>;
      updateCustomer(id: string, input: any): Promise<IPCResponse<any>>;
      setCustomerActive(id: string, isActive: boolean): Promise<IPCResponse<any>>;
      getCustomerRelated(customerId:string,kind:import('../shared/models/customer').CustomerRelatedKind,page:number):Promise<IPCResponse<import('../shared/models/customer').CustomerRelatedResult>>;
      bulkCustomerStatus(ids:string[],isActive:boolean):Promise<IPCResponse<import('../shared/models/customer').CustomerBulkStatusResult>>;
      getCustomerOutstanding(customerId: string): Promise<IPCResponse<any>>;
      getCustomerLedger(customerId: string, filter: any): Promise<IPCResponse<any>>;
      postCustomerOpeningBalance(input: any): Promise<IPCResponse<any>>;

      // Sales Draft (Phase 6.3)
      createDraftSalesInvoice(shopId: string, customerId: string): Promise<IPCResponse<any>>;
      getDraftSalesInvoice(id: string): Promise<IPCResponse<any>>;
      listDraftSalesInvoices(shopId: string): Promise<IPCResponse<any>>;
      saveDraftSalesInvoice(id: string, input: any): Promise<IPCResponse<any>>;
      holdSalesInvoice(id: string): Promise<IPCResponse<any>>;
      resumeSalesInvoice(id: string): Promise<IPCResponse<any>>;
      deleteDraftSalesInvoice(id: string): Promise<IPCResponse<any>>;
      getSalesHistory(filter: any): Promise<IPCResponse<any>>;
      searchPOSProducts(input: import('../shared/types/pos').POSProductSearchInput): Promise<IPCResponse<import('../shared/types/pos').POSProductSearchResult>>;
      receiveCustomerPayment(input: import('../shared/types/ipc').ReceiveCustomerPaymentInput): Promise<IPCResponse<import('../shared/models/sales').SalesInvoiceDetail>>;
      recordCustomerPayment(input: import('../shared/types/ipc').RecordCustomerPaymentInput): Promise<IPCResponse<import('../shared/models/customer').CustomerLedgerEntry>>;
      getCustomerPaymentOptions(id: string): Promise<IPCResponse<import('../shared/types/ipc').CustomerPaymentOptions>>;
      savePriceBookItem(input:import('../shared/models/price-book').PriceBookItemInput):Promise<IPCResponse<boolean>>;
      exportPriceBook(id:string):Promise<IPCResponse<string>>;
      createPriceBook(input:import('../shared/models/price-book').NewPriceBookInput):Promise<IPCResponse<import('../shared/models/price-book').PriceBook>>;
      importPriceBook(input:{id:string;csv:string;commit:boolean}):Promise<IPCResponse<import('../shared/models/price-book').PriceBookImportResult>>;
      listPriceBooks(): Promise<IPCResponse<import('../shared/models/price-book').PriceBook[]>>;
      listPriceBookPrices(id: string, search: string, page: number): Promise<IPCResponse<import('../shared/models/price-book').PriceBookPricePage>>;
      cancelSale(input: any): Promise<IPCResponse<any>>;
      getSalesDashboardSummary(input: any): Promise<IPCResponse<any>>;
      printWindow(payload: { html: string }): Promise<IPCResponse<any>>;
      getDocumentSettings(scope: import('../shared/models/document-template').DocumentSettingsScope): Promise<IPCResponse<import('../shared/models/document-template').DocumentSettingsState>>;
      saveDocumentSettings(scope: import('../shared/models/document-template').DocumentSettingsScope, settings: import('../shared/models/document-template').DocumentTemplateSettings): Promise<IPCResponse<import('../shared/models/document-template').DocumentSettingsState>>;
      outputSalesOrder(id: string, mode: import('../shared/models/document-template').DocumentOutputMode): Promise<IPCResponse<{completed: boolean}>>;
      outputLedgerStatement(request:import('../shared/models/accounts').LedgerStatementRequest,mode:'download'|'print'):Promise<IPCResponse<{completed:boolean}>>;
      outputSalesInvoice(id:string,mode:import('../shared/models/document-template').DocumentOutputMode):Promise<IPCResponse<{completed:boolean}>>;
      resetBranchDocumentSettings():Promise<IPCResponse<import('../shared/models/document-template').DocumentSettingsState>>;

      // Data Management (Phase 6.6.2)
      exportBusinessData(scope: string): Promise<IPCResponse<any>>;
      validateImportFile(mode: string, skipUnchanged: boolean): Promise<IPCResponse<any>>;
      executeImportPlan(jobId: string): Promise<IPCResponse<any>>;
      downloadImportErrors(jobId: string): Promise<IPCResponse<any>>;
      purchaseCsv(request: import('../shared/types/transaction-csv').TransactionCsvRequest):
        Promise<IPCResponse<import('../shared/types/transaction-csv').TransactionCsvResult>>;
      salesOrderCsv(request: import('../shared/types/transaction-csv').TransactionCsvRequest):
        Promise<IPCResponse<import('../shared/types/transaction-csv').TransactionCsvResult>>;
      salesOrders(request: import('../shared/models/sales-order').SalesOrderRequest): Promise<IPCResponse<unknown>>;
      dmsSession(): Promise<IPCResponse<import('../shared/models/dms-session').DmsSession>>;
      dmsChangePassword(password: string, newPassword: string): Promise<IPCResponse<import('../shared/models/dms-session').DmsSession>>;
      dmsCustomRoles(request: import('../shared/models/feature-control').CustomRoleRequest): Promise<IPCResponse<import('../shared/models/feature-control').CustomDmsRole[]>>;
      dmsFeatureControl(request: import('../shared/models/feature-control').FeatureControlRequest): Promise<IPCResponse<import('../shared/models/feature-control').FeatureControlState>>;
      dmsSetupAdministrator(username: string, password: string): Promise<IPCResponse<import('../shared/models/dms-session').DmsSession>>;
      dmsLogin(username: string, password: string): Promise<IPCResponse<import('../shared/models/dms-session').DmsSession>>;
      dmsLogout(): Promise<IPCResponse<void>>;
      accounts(request: import('../shared/models/accounts').AccountsRequest):
        Promise<IPCResponse<import('../shared/models/accounts').AccountsResult>>;
      commercialNotes(request: import('../shared/models/commercial-note').CommercialNoteRequest):
        Promise<IPCResponse<import('../shared/models/commercial-note').CommercialNote[]>>;
      standardDashboard(): Promise<IPCResponse<import('../shared/models/live-access').DashboardFacts>>;
      standardAccess(request: import('../shared/models/live-access').AccessRequest): Promise<IPCResponse<import('../shared/models/live-access').AccessReview>>;
      dmsUsers(request: import('../shared/models/dms-session').DmsUserRequest):
        Promise<IPCResponse<import('../shared/models/dms-session').DmsUserSummary[]>>;
      stockTransfer(request: import('../shared/models/stock-transfer').TransferRequest): Promise<IPCResponse<import('../shared/models/stock-transfer').TransferResponse>>;
      banking(request: import('../shared/models/dms-banking').BankingRequest):
        Promise<IPCResponse<import('../shared/models/dms-banking').BankingWorkspace>>;
      distributorReport(filter?: import('../shared/models/dms-report').DmsReportFilter): Promise<IPCResponse<import('../shared/models/dms-report').DmsReport>>;
    };
  }
}

import ProductModule from './components/products/ProductModule';
import InventoryModule from './components/inventory/InventoryModule';
import { allowedMasterImport, overviewPermissions } from '../shared/models/feature-control';
import { WorkspaceAccess } from './navigation/workspaceAccess';
import StockTransferModule from './components/inventory/StockTransferModule';
import SupplierModule from './components/suppliers/SupplierModule';
import PurchaseModule from './components/purchases/PurchaseModule';
import BulkImportModule from './components/import/BulkImportModule';
import CustomerModule from './components/customers/CustomerModule';
import BillingModule from './components/pos/BillingModule';
import SalesHistoryModule from './components/sales/SalesHistoryModule';
import {
  BarChart3, BookOpen, Boxes, Database, Landmark, LayoutDashboard, Settings, ShoppingBag, TrendingUp,
} from 'lucide-react';
import SalesOrderModule from './components/sales/SalesOrderModule';
import BankingModule from './components/banking/BankingModule';
import LocalShopManager, { ShopAddressFields } from './components/workspace/LocalShopManager';
import BranchManagementView from './components/workspace/BranchManagementView';
import type { BranchContextState } from '../shared/models/branch';
import HistoryShortcut from './components/products/HistoryShortcut';
import FinancialWorkspace from './components/accounts/FinancialWorkspace';
import ReportLayout from './components/reports/ReportLayout';
import { REPORT_IDS } from '../shared/models/report-workspace';
import DmsDashboard from './components/reports/DmsDashboard';
import DmsUsersModule from './components/settings/DmsUsersModule';
import StockLocationsView from './components/settings/StockLocationsView';
import NumberSeriesSettings from './components/settings/NumberSeriesSettings';
import InvoiceSettingsView from './components/settings/InvoiceSettingsView';
import DocumentSettingsView from './components/settings/DocumentSettingsView';
import AccountsModule from './components/accounts/AccountsModule';
import CommercialNotesModule from './components/accounts/CommercialNotesModule';
import { WorkspaceHeader, WorkspacePage } from './components/workspace/Workspace';
import { AppShell, Button, EmptyState, FormActionFooter, FormField, FormGrid, FormSection, Input, Select, PageHeader, Sidebar, SidebarGroup, SidebarItem, TopHeader } from './components/ui';
import { DMS_NAV_GROUPS, DMS_ROUTE_META, workspaceRoutes, routeFeature, DmsRouteId } from './navigation/dmsNavigation';
import { PendingModuleView } from './components/workspace/PendingModuleView';
import BrandManager from './components/products/masters/BrandManager';
import CategoryManager from './components/products/masters/CategoryManager';
import UnitManager from './components/products/masters/UnitManager';
import TaxRateManager from './components/products/masters/TaxRateManager';
import PriceBooksView from './components/products/PriceBooksView';
import SalesReturnView from './components/sales/SalesReturnView';
import PrintableReceipt from './components/sales/PrintableReceipt';
import TransactionResetSection from './components/data-management/TransactionResetSection';
import DataManagementModule from './components/data-management/DataManagementModule';
import ExportCenterModule from './components/data-management/ExportCenterModule';

if (typeof window !== 'undefined' && !window.smartVyapar) {
  // Setup simple in-memory storage for the web-mode/browser mocks
  const mockStorage: {
    units: UnitOfMeasureData[];
    categories: ProductCategoryData[];
    brands: BrandData[];
    products: ProductData[];
    movements: any[];
    customers: any[];
    suppliers: any[];
    purchases: any[];
    sales: any[];
  } = {
    units: [
      { id: 'uom-pcs', name: 'Piece', shortName: 'PCS', decimalAllowed: false, decimalPlaces: 0, isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'uom-kg', name: 'Kilogram', shortName: 'KG', decimalAllowed: true, decimalPlaces: 3, isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
    ],
    categories: [
      { id: 'cat-1', name: 'Grocery', description: 'Grocery items', parentCategoryId: null, displayOrder: 1, isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
    ],
    brands: [
      { id: 'brand-1', name: 'Tata', description: 'Tata products', isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
    ],
    products: [],
    movements: [],
    customers: [
      { id: 'cust-walkin', shopId: 'mock-id-1234', customerCode: 'WALKIN', normalizedCustomerCode: 'walkin', name: 'Walk-In Customer', normalizedName: 'walk-in customer', customerType: 'WALK_IN', isActive: true, creditLimit: null, isWalkIn: true, outstanding: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 1 }
    ],
    suppliers: [
      { id: 'sup-1', shopId: 'mock-id-1234', supplierCode: 'SUP-001', name: 'Tata Wholesale', contactPerson: 'Mr. Tata', phone: '9999999999', email: 'tata@wholesale.com', gstNumber: null, outstanding: 1200, isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
    ],
    purchases: [],
    sales: []
  };

  const mockStock = (productId: string) => mockStorage.movements
    .filter(m => m.productId === productId)
    .reduce((sum, m) => sum + m.quantity, 0);

  const mockStockSummary = (p: ProductData): InventoryStockSummary => {
    const quantityOnHand = mockStock(p.id);
    const stockStatus = quantityOnHand < 0
      ? 'NEGATIVE_STOCK'
      : quantityOnHand <= 0
        ? 'OUT_OF_STOCK'
        : p.maximumStockLevel !== null && quantityOnHand > p.maximumStockLevel
          ? 'OVER_STOCK'
          : p.minimumStockLevel !== null && quantityOnHand <= p.minimumStockLevel
            ? 'LOW_STOCK'
            : 'IN_STOCK';
    return {
      productId: p.id,
      productCode: p.productCode,
      productName: p.name,
      categoryName: p.categoryName,
      primaryBarcode: p.barcodes.find(b => b.isPrimary)?.barcode || null,
      primaryUnit: p.unitShortName || '',
      quantityOnHand,
      averageCost: p.purchasePrice,
      minimumStockLevel: p.minimumStockLevel,
      reorderLevel: p.reorderLevel,
      maximumStockLevel: p.maximumStockLevel,
      stockStatus,
      lastMovementAt: mockStorage.movements.filter(m => m.productId === p.id).at(-1)?.occurredAt || null,
      productType: p.productType,
      trackInventory: p.trackInventory,
      allowNegativeStock: p.allowNegativeStock,
      isActive: p.isActive,
    };
  };

  const mockPostMovement = (productId: string, transactionType: string, quantity: number, unitCost = 0, reasonCode = 'MOCK') => {
    const p = mockStorage.products.find(item => item.id === productId);
    if (!p) return { success: false, error: 'Product not found' };
    if (p.productType !== 'GOODS' || !p.trackInventory) return { success: false, error: 'Inventory tracking is disabled for this product.' };
    if (quantity < 0 && !p.allowNegativeStock && mockStock(productId) + quantity < 0) {
      return { success: false, error: `Insufficient stock. Available: ${mockStock(productId)}, requested: ${Math.abs(quantity)}.` };
    }
    const movement = {
      id: 'inv-' + Date.now(),
      productId,
      productCode: p.productCode,
      productName: p.name,
      transactionType,
      quantity,
      quantityIn: quantity > 0 ? quantity : null,
      quantityOut: quantity < 0 ? Math.abs(quantity) : null,
      unitCost,
      totalCost: Math.abs(quantity) * unitCost,
      referenceType: 'MOCK',
      referenceId: null,
      referenceNumber: null,
      reasonCode,
      notes: null,
      occurredAt: new Date().toISOString(),
      postedAt: new Date().toISOString(),
      isReversal: false,
      isReversed: false,
    };
    mockStorage.movements.push(movement);
    return { success: true, data: movement };
  };

  window.smartVyapar = {
    getAppInfo: async () => ({
      success: true,
      data: {
        appName: 'Smart Vyapar [Mock]',
        appVersion: '0.1.0',
        platform: 'win32',
        dbStatus: 'CONNECTED',
        diagnosticInfo: {
          electronVersion: '30.0.9',
          nodeVersion: '20.11.1',
          nodeAbi: '123',
          prismaVersion: 'disabled',
          prismaEnginePath: 'disabled',
          betterSqlite3Path: 'better-sqlite3-multiple-ciphers'
        }
      }
    }),
    getShop: async () => {
      const stored = localStorage.getItem('mock_shop');
      return { success: true, data: stored ? JSON.parse(stored) : null };
    },
    createShop: async (input: ShopCreateInput) => {
      const shop = {
        id: 'mock-id-1234',
        name: input.name,
        phone: input.phone || null,
        address: input.billingAddress ?? input.address ?? null,
        billingAddress: input.billingAddress ?? input.address ?? null,
        shippingAddress: input.shippingAddress ?? null,
        gstNumber: input.gstNumber || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem('mock_shop', JSON.stringify(shop));
      return { success: true, data: shop };
    },
    getDatabaseStatus: async () => ({
      success: true,
      data: { state: 'CONNECTED', encrypted: true, offline: true }
    }),

    // Units
    listUnits: async () => ({ success: true, data: mockStorage.units }),
    createUnit: async (input: CreateUnitInput) => {
      const u: UnitOfMeasureData = {
        id: 'uom-' + Date.now(),
        name: input.name,
        shortName: input.shortName,
        decimalAllowed: input.decimalAllowed ?? false,
        decimalPlaces: input.decimalPlaces ?? 0,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      mockStorage.units.push(u);
      return { success: true, data: u };
    },
    updateUnit: async (id: string, input: UpdateUnitInput) => {
      const u = mockStorage.units.find(item => item.id === id);
      if (!u) return { success: false, error: 'Not found' };
      if (input.name !== undefined) u.name = input.name;
      if (input.shortName !== undefined) u.shortName = input.shortName;
      if (input.decimalAllowed !== undefined) u.decimalAllowed = input.decimalAllowed;
      if (input.decimalPlaces !== undefined) u.decimalPlaces = input.decimalPlaces;
      if (input.isActive !== undefined) u.isActive = input.isActive;
      u.updatedAt = new Date().toISOString();
      return { success: true, data: u };
    },

    // Categories
    listCategories: async () => ({ success: true, data: mockStorage.categories }),
    createCategory: async (input: CreateCategoryInput) => {
      const c: ProductCategoryData = {
        id: 'cat-' + Date.now(),
        name: input.name,
        description: input.description ?? null,
        parentCategoryId: input.parentCategoryId ?? null,
        displayOrder: input.displayOrder ?? 0,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      mockStorage.categories.push(c);
      return { success: true, data: c };
    },
    updateCategory: async (id: string, input: UpdateCategoryInput) => {
      const c = mockStorage.categories.find(item => item.id === id);
      if (!c) return { success: false, error: 'Not found' };
      if (input.name !== undefined) c.name = input.name;
      if (input.description !== undefined) c.description = input.description;
      if (input.parentCategoryId !== undefined) c.parentCategoryId = input.parentCategoryId;
      if (input.displayOrder !== undefined) c.displayOrder = input.displayOrder;
      if (input.isActive !== undefined) c.isActive = input.isActive;
      c.updatedAt = new Date().toISOString();
      return { success: true, data: c };
    },

    // Brands
    listBrands: async () => ({ success: true, data: mockStorage.brands }),
    createBrand: async (input: CreateBrandInput) => {
      const b: BrandData = {
        id: 'brand-' + Date.now(),
        name: input.name,
        description: input.description ?? null,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      mockStorage.brands.push(b);
      return { success: true, data: b };
    },
    updateBrand: async (id: string, input: UpdateBrandInput) => {
      const b = mockStorage.brands.find(item => item.id === id);
      if (!b) return { success: false, error: 'Not found' };
      if (input.name !== undefined) b.name = input.name;
      if (input.description !== undefined) b.description = input.description;
      if (input.isActive !== undefined) b.isActive = input.isActive;
      b.updatedAt = new Date().toISOString();
      return { success: true, data: b };
    },

    // Tax Rates
    listTaxRates: async () => ({
      success: true,
      data: [
        { id: 'tax-exempt', name: 'Exempt', rate: 0, taxType: 'EXEMPT', cgstRate: 0, sgstRate: 0, igstRate: 0, cessRate: 0, effectiveFrom: '2017-07-01', effectiveTo: null, isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { id: 'tax-gst-18', name: 'GST 18%', rate: 18, taxType: 'GST', cgstRate: 9, sgstRate: 9, igstRate: 18, cessRate: 0, effectiveFrom: '2017-07-01', effectiveTo: null, isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
      ]
    }),

    // Products
    listProducts: async (filter: ProductListFilter) => {
      let filtered = [...mockStorage.products];
      if (filter.search) {
        const q = filter.search.toLowerCase();
        filtered = filtered.filter(p => p.name.toLowerCase().includes(q) || p.productCode.toLowerCase().includes(q));
      }
      if (filter.isActive !== undefined) {
        filtered = filtered.filter(p => p.isActive === filter.isActive);
      }
      const totalItems = filtered.length;
      const totalPages = Math.max(1, Math.ceil(totalItems / filter.pageSize));
      const pageItems = filtered.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize);
      const items = pageItems.map(p => ({
        id: p.id,
        productCode: p.productCode,
        name: p.name,
        categoryName: p.categoryId ? (mockStorage.categories.find(c=>c.id===p.categoryId)?.name || null) : null,
        brandName: p.brandId ? (mockStorage.brands.find(b=>b.id===p.brandId)?.name || null) : null,
        unitShortName: p.primaryUnitId ? (mockStorage.units.find(u=>u.id===p.primaryUnitId)?.shortName || null) : null,
        hsnSacCode: p.hsnSacCode,
        taxRateName: p.taxRateId ? 'GST 18%' : null,
        taxRate: p.taxRateId ? 18 : null,
        sellingPrice: p.sellingPrice,
        mrp: p.mrp,
        primaryBarcode: p.barcodes.find(b=>b.isPrimary)?.barcode || null,
        productType: p.productType,
        isActive: p.isActive,
        updatedAt: p.updatedAt
      }));
      return {
        success: true,
        data: {
          items,
          pagination: { page: filter.page, pageSize: filter.pageSize, totalItems, totalPages }
        }
      };
    },
    getProductById: async (id: string) => {
      const p = mockStorage.products.find(item => item.id === id);
      return { success: true, data: p || null };
    },
    getProductByBarcode: async (barcode: string) => {
      const p = mockStorage.products.find(item => item.barcodes.some(b => b.barcode === barcode));
      return { success: true, data: p || null };
    },
    searchPOSProducts: async (input: any) => {
      const q = (input.query || '').trim().toLowerCase();
      let filtered = mockStorage.products.filter(p => p.isActive);
      if (q) {
        filtered = filtered.filter(p => p.name.toLowerCase().includes(q) || p.productCode.toLowerCase().includes(q) || p.barcodes.some(b => b.barcode.toLowerCase().includes(q)));
      }
      const items = filtered.map(p => ({
        productId: p.id,
        productCode: p.productCode,
        productName: p.name,
        productType: p.productType,
        barcode: p.barcodes.find(b => b.isPrimary)?.barcode || p.barcodes[0]?.barcode || null,
        unitId: p.primaryUnitId,
        unitName: p.unitShortName,
        allowsDecimalQuantity: p.primaryUnitId ? (mockStorage.units.find(u => u.id === p.primaryUnitId)?.decimalAllowed ?? false) : false,
        decimalPlaces: p.primaryUnitId ? (mockStorage.units.find(u => u.id === p.primaryUnitId)?.decimalPlaces ?? 0) : 0,
        taxRateId: p.taxRateId,
        taxCategory: p.taxRateId ? 'GST' : 'EXEMPT',
        taxRate: p.taxRateId ? 18 : 0,
        hsnSacCode: p.hsnSacCode,
        sellingPrice: p.sellingPrice,
        mrp: p.mrp,
        minimumSellingPrice: null,
        minimumSellingPriceConfigured: false,
        priceSource: 'STANDARD_PRICE_BOOK' as any,
        currentStock: 100,
        stockAsOf: new Date().toISOString(),
        trackInventory: p.trackInventory,
        allowNegativeStock: p.allowNegativeStock,
        warnings: []
      }));
      return {
        success: true,
        data: {
          items,
          totalItems: items.length,
          page: 1,
          pageSize: 50,
          totalPages: 1
        }
      };
    },
    resolvePOSProductByBarcode: async (input: any) => {
      const p = mockStorage.products.find(item => item.isActive && item.barcodes.some(b => b.barcode === input.barcode));
      if (!p) return { success: false, error: 'Product not found' };
      const resolved = {
        productId: p.id,
        productCode: p.productCode,
        productName: p.name,
        productType: p.productType,
        barcode: input.barcode,
        unitId: p.primaryUnitId,
        unitName: p.unitShortName,
        allowsDecimalQuantity: p.primaryUnitId ? (mockStorage.units.find(u => u.id === p.primaryUnitId)?.decimalAllowed ?? false) : false,
        decimalPlaces: p.primaryUnitId ? (mockStorage.units.find(u => u.id === p.primaryUnitId)?.decimalPlaces ?? 0) : 0,
        taxRateId: p.taxRateId,
        taxCategory: p.taxRateId ? 'GST' : 'EXEMPT',
        taxRate: p.taxRateId ? 18 : 0,
        hsnSacCode: p.hsnSacCode,
        sellingPrice: p.sellingPrice,
        mrp: p.mrp,
        minimumSellingPrice: null,
        minimumSellingPriceConfigured: false,
        priceSource: 'STANDARD_PRICE_BOOK' as any,
        currentStock: 100,
        stockAsOf: new Date().toISOString(),
        trackInventory: p.trackInventory,
        allowNegativeStock: p.allowNegativeStock,
        warnings: []
      };
      return { success: true, data: resolved };
    },
    createProduct: async (req: CreateProductRequest) => {
      const normalizedCode = req.product.productCode.trim().toLowerCase();
      if (mockStorage.products.some(p => p.productCode.trim().toLowerCase() === normalizedCode)) {
        return { success: false, error: `Product code "${req.product.productCode.trim()}" already exists.` };
      }
      const requestedBarcodes = req.barcodes.map((b: CreateBarcodeInput) => b.barcode.trim()).filter(Boolean);
      const duplicateBarcode = requestedBarcodes.find((barcode: string) =>
        mockStorage.products.some(p => p.barcodes.some(existing => existing.barcode === barcode))
      );
      if (duplicateBarcode) {
        return { success: false, error: `Barcode "${duplicateBarcode}" already assigned to another product.` };
      }
      const id = 'prod-' + Date.now();
      const p: ProductData = {
        id,
        productCode: req.product.productCode,
        name: req.product.name,
        printName: req.product.printName || null,
        description: req.product.description || null,
        categoryId: req.product.categoryId || null,
        categoryName: req.product.categoryId ? (mockStorage.categories.find(c=>c.id===req.product.categoryId)?.name || null) : null,
        brandId: req.product.brandId || null,
        brandName: req.product.brandId ? (mockStorage.brands.find(b=>b.id===req.product.brandId)?.name || null) : null,
        primaryUnitId: req.product.primaryUnitId,
        unitName: mockStorage.units.find(u=>u.id===req.product.primaryUnitId)?.name || null,
        unitShortName: mockStorage.units.find(u=>u.id===req.product.primaryUnitId)?.shortName || null,
        hsnSacCode: req.product.hsnSacCode || null,
        taxRateId: req.product.taxRateId || null,
        taxRateName: req.product.taxRateId ? 'GST 18%' : null,
        taxRate: req.product.taxRateId ? 18 : null,
        productType: req.product.productType || 'GOODS',
        trackInventory: req.product.trackInventory ?? true,
        allowNegativeStock: req.product.allowNegativeStock ?? false,
        minimumStockLevel: req.product.minimumStockLevel ?? null,
        reorderLevel: req.product.reorderLevel ?? null,
        maximumStockLevel: req.product.maximumStockLevel ?? null,
        sku: req.product.sku || null,
        barcodes: req.barcodes.map((b: CreateBarcodeInput, i: number) => ({
          id: 'bc-' + i + '-' + Date.now(),
          productId: id,
          barcode: b.barcode,
          barcodeType: b.barcodeType || 'EAN13',
          isPrimary: b.isPrimary ?? false,
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        })),
        purchasePrice: req.defaultPrice.purchasePrice,
        sellingPrice: req.defaultPrice.sellingPrice,
        mrp: req.defaultPrice.mrp,
        wholesalePrice: req.defaultPrice.wholesalePrice ?? null,
        isActive: true,
        version: 1,
        allowedUoms: [
          {
            id: 'puom-base-' + Date.now(),
            productId: id,
            uomId: req.product.primaryUnitId,
            uomCode: mockStorage.units.find(u=>u.id===req.product.primaryUnitId)?.shortName || 'Base',
            uomName: mockStorage.units.find(u=>u.id===req.product.primaryUnitId)?.name || 'Base',
            conversionFactor: 1,
            isBaseUOM: true,
            purchaseAllowed: true,
            salesAllowed: true,
            isActive: true,
          },
          ...(req.allowedUoms || []).map((u: any, i: number) => ({
            id: 'puom-' + i + '-' + Date.now(),
            productId: id,
            uomId: u.uomId,
            uomCode: mockStorage.units.find(item=>item.id===u.uomId)?.shortName || 'Alt',
            uomName: mockStorage.units.find(item=>item.id===u.uomId)?.name || 'Alt',
            conversionFactor: u.conversionFactor,
            isBaseUOM: false,
            purchaseAllowed: u.purchaseAllowed,
            salesAllowed: u.salesAllowed,
            isActive: true,
          }))
        ],
        defaultSalesUomId: req.product.defaultSalesUomId || 'puom-base-' + Date.now(),
        defaultPurchaseUomId: req.product.defaultPurchaseUomId || 'puom-base-' + Date.now(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      mockStorage.products.push(p);
      if (req.openingBalance && req.openingBalance.quantity > 0 && p.productType === 'GOODS' && p.trackInventory) {
        mockPostMovement(p.id, 'OPENING', req.openingBalance.quantity, req.openingBalance.unitCost ?? 0, 'PRODUCT_OPENING_BALANCE');
      }
      return { success: true, data: p };
    },
    updateProduct: async (id: string, req: UpdateProductRequest) => {
      const p = mockStorage.products.find(item => item.id === id);
      if (!p) return { success: false, error: 'Not found' };
      if (req.product.productCode !== undefined) p.productCode = req.product.productCode;
      if (req.product.name !== undefined) p.name = req.product.name;
      if (req.product.printName !== undefined) p.printName = req.product.printName;
      if (req.product.description !== undefined) p.description = req.product.description;
      if (req.product.categoryId !== undefined) p.categoryId = req.product.categoryId;
      if (req.product.brandId !== undefined) p.brandId = req.product.brandId;
      if (req.product.primaryUnitId !== undefined) p.primaryUnitId = req.product.primaryUnitId;
      if (req.product.hsnSacCode !== undefined) p.hsnSacCode = req.product.hsnSacCode;
      if (req.product.taxRateId !== undefined) p.taxRateId = req.product.taxRateId;
      if (req.product.productType !== undefined) p.productType = req.product.productType;
      if (req.product.trackInventory !== undefined) p.trackInventory = req.product.trackInventory;
      if (req.product.allowNegativeStock !== undefined) p.allowNegativeStock = req.product.allowNegativeStock;
      if (req.product.minimumStockLevel !== undefined) p.minimumStockLevel = req.product.minimumStockLevel;
      if (req.product.reorderLevel !== undefined) p.reorderLevel = req.product.reorderLevel;
      if (req.product.maximumStockLevel !== undefined) p.maximumStockLevel = req.product.maximumStockLevel;
      if (req.product.sku !== undefined) p.sku = req.product.sku;
      if (req.product.isActive !== undefined) p.isActive = req.product.isActive;
      if (req.barcodes !== undefined) {
        p.barcodes = req.barcodes.map((b: CreateBarcodeInput, i: number) => ({
          id: 'bc-' + i + '-' + Date.now(),
          productId: id,
          barcode: b.barcode,
          barcodeType: b.barcodeType || 'EAN13',
          isPrimary: b.isPrimary ?? false,
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }));
      }
      if (req.defaultPrice !== undefined) {
        p.purchasePrice = req.defaultPrice.purchasePrice;
        p.sellingPrice = req.defaultPrice.sellingPrice;
        p.mrp = req.defaultPrice.mrp;
        p.wholesalePrice = req.defaultPrice.wholesalePrice ?? null;
      }
      if (req.allowedUoms !== undefined) {
        p.allowedUoms = [
          {
            id: 'puom-base-' + Date.now(),
            productId: id,
            uomId: p.primaryUnitId,
            uomCode: mockStorage.units.find(u=>u.id===p.primaryUnitId)?.shortName || 'Base',
            uomName: mockStorage.units.find(u=>u.id===p.primaryUnitId)?.name || 'Base',
            conversionFactor: 1,
            isBaseUOM: true,
            purchaseAllowed: true,
            salesAllowed: true,
            isActive: true,
          },
          ...req.allowedUoms.map((u: any, i: number) => ({
            id: 'puom-' + i + '-' + Date.now(),
            productId: id,
            uomId: u.uomId,
            uomCode: mockStorage.units.find(item=>item.id===u.uomId)?.shortName || 'Alt',
            uomName: mockStorage.units.find(item=>item.id===u.uomId)?.name || 'Alt',
            conversionFactor: u.conversionFactor,
            isBaseUOM: false,
            purchaseAllowed: u.purchaseAllowed,
            salesAllowed: u.salesAllowed,
            isActive: true,
          }))
        ];
      }
      if (req.product.defaultSalesUomId !== undefined) p.defaultSalesUomId = req.product.defaultSalesUomId;
      if (req.product.defaultPurchaseUomId !== undefined) p.defaultPurchaseUomId = req.product.defaultPurchaseUomId;
      p.version++;
      p.updatedAt = new Date().toISOString();
      return { success: true, data: p };
    },
    deleteProducts: async (_ids: string[]) => ({success:false,error:'Product deletion requires the authenticated desktop application.'}),
    setProductActive: async (id: string, isActive: boolean) => {
      const p = mockStorage.products.find(item => item.id === id);
      if (!p) return { success: false, error: 'Not found' };
      p.isActive = isActive;
      p.version++;
      p.updatedAt = new Date().toISOString();
      return { success: true, data: p };
    },
    getInventorySummary: async (filter: InventorySummaryFilter) => {
      let summaries = mockStorage.products
        .filter(p => p.productType === 'GOODS' && p.trackInventory)
        .map(mockStockSummary);
      if (filter.search) {
        const q = filter.search.toLowerCase();
        summaries = summaries.filter(p => p.productCode.toLowerCase().includes(q) || p.productName.toLowerCase().includes(q) || (p.primaryBarcode || '').includes(filter.search!));
      }
      if (filter.stockStatus) summaries = summaries.filter(p => p.stockStatus === filter.stockStatus);
      const totalItems = summaries.length;
      const pageItems = summaries.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize);
      return { success: true, data: { items: pageItems, pagination: { page: filter.page, pageSize: filter.pageSize, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / filter.pageSize)) } } };
    },
    getProductStock: async (productId: string) => {
      const p = mockStorage.products.find(item => item.id === productId);
      return p ? { success: true, data: mockStockSummary(p) } : { success: false, error: 'Product not found' };
    },
    getInventoryMovements: async (filter: InventoryMovementFilter) => {
      let items = [...mockStorage.movements];
      if (filter.productId) items = items.filter(m => m.productId === filter.productId);
      if (filter.transactionType) items = items.filter(m => m.transactionType === filter.transactionType);
      const totalItems = items.length;
      const pageItems = items.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize);
      return { success: true, data: { items: pageItems, pagination: { page: filter.page, pageSize: filter.pageSize, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / filter.pageSize)) } } };
    },
    postOpeningStock: async (input: PostOpeningStockInput) => mockPostMovement(input.productId, 'OPENING', Math.abs(input.quantity), input.unitCost ?? 0, input.reason || 'OPENING'),
    postStockAdjustment: async (input: CreateInventoryAdjustmentInput) => mockPostMovement(input.productId, input.adjustmentType, input.adjustmentType === 'ADJUSTMENT_IN' ? Math.abs(input.quantity) : -Math.abs(input.quantity), input.unitCost ?? 0, input.reason),
    postDamageStock: async (input: PostDamageInput) => mockPostMovement(input.productId, 'DAMAGE_OUT', -Math.abs(input.quantity), 0, input.reason),
    postExpiredStock: async (input: PostExpiryInput) => mockPostMovement(input.productId, 'EXPIRY_OUT', -Math.abs(input.quantity), 0, input.reason),
    postLostStock: async (input: PostLossInput) => mockPostMovement(input.productId, 'LOSS_OUT', -Math.abs(input.quantity), 0, input.reason),
    reverseInventoryTransaction: async (input: ReverseInventoryTransactionInput) => {
      const original = mockStorage.movements.find(m => m.id === input.transactionId);
      if (!original) return { success: false, error: 'Inventory transaction not found.' };
      return mockPostMovement(original.productId, 'REVERSAL', -original.quantity, original.unitCost, input.reason);
    },
    getInventoryDashboardSummary: async () => {
      const summaries = mockStorage.products.filter(p => p.productType === 'GOODS' && p.trackInventory && p.isActive).map(mockStockSummary);
      const data: InventoryDashboardSummary = {
        totalTrackedProducts: summaries.length,
        totalStockQuantity: summaries.reduce((sum, p) => sum + p.quantityOnHand, 0),
        inStockProducts: summaries.filter(p => p.quantityOnHand > 0).length,
        lowStockProducts: summaries.filter(p => p.stockStatus === 'LOW_STOCK').length,
        outOfStockProducts: summaries.filter(p => p.stockStatus === 'OUT_OF_STOCK').length,
        reorderRequiredProducts: summaries.filter(p => p.reorderLevel !== null && p.quantityOnHand <= p.reorderLevel).length,
        negativeStockProducts: summaries.filter(p => p.stockStatus === 'NEGATIVE_STOCK').length,
        overStockProducts: summaries.filter(p => p.stockStatus === 'OVER_STOCK').length,
        damagePostedToday: mockStorage.movements.filter(m => m.transactionType === 'DAMAGE_OUT').reduce((sum, m) => sum + Math.abs(m.quantity), 0),
        expiryPostedToday: mockStorage.movements.filter(m => m.transactionType === 'EXPIRY_OUT').reduce((sum, m) => sum + Math.abs(m.quantity), 0),
      };
      return { success: true, data };
    },
    getPurchaseDashboardSummary: async () => ({ success: true, data: { purchasesToday: 0, purchaseAmountToday: 0, draftPurchases: 0, supplierOutstanding: 0, purchasesDue: 0 } }),

    // Customers
    getCustomers: async (filter: any) => {
      let filtered = [...mockStorage.customers];
      if (filter?.search) {
        const q = filter.search.toLowerCase();
        filtered = filtered.filter(c => c.name.toLowerCase().includes(q) || c.customerCode.toLowerCase().includes(q));
      }
      return { success: true, data: { items: filtered, pagination: { page: 1, pageSize: 50, totalItems: filtered.length, totalPages: 1 } } };
    },
    getCustomerById: async (id: string) => {
      const c = mockStorage.customers.find(item => item.id === id);
      return { success: true, data: c || null };
    },
    createCustomer: async (input: any) => {
      if (input.requireUniquePhone || input.isQuick) {
        if (!input.name || !input.name.trim()) {
          return { success: false, error: 'CUSTOMER_NAME_REQUIRED' };
        }
        if (!input.phone || !input.phone.trim() || !/^[0-9+\-\s()]{6,20}$/.test(input.phone.trim())) {
          return { success: false, error: 'INVALID_MOBILE' };
        }
        const clean = input.phone.trim().replace(/[^0-9]/g, '');
        const dup = mockStorage.customers.find(item => item.phone && item.phone.trim().replace(/[^0-9]/g, '') === clean);
        if (dup) {
          return { success: false, error: 'CUSTOMER_MOBILE_EXISTS' };
        }
      }
      const c = {
        id: 'cust-' + Date.now(),
        shopId: 'mock-id-1234',
        customerCode: input.customerCode || ('CUST-' + String(mockStorage.customers.length + 1).padStart(6, '0')),
        name: input.name,
        phone: input.phone || null,
        email: input.email || null,
        gstNumber: input.gstNumber || null,
        creditLimit: input.creditLimit || null,
        isActive: true,
        isWalkIn: false,
        outstanding: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      mockStorage.customers.push(c);
      return { success: true, data: c };
    },
    updateCustomer: async (id: string, input: any) => {
      const c = mockStorage.customers.find(item => item.id === id);
      if (!c) return { success: false, error: 'Customer not found' };
      Object.assign(c, input);
      c.updatedAt = new Date().toISOString();
      return { success: true, data: c };
    },
    getCustomerRelated:async()=>({success:false,error:'Related records require desktop database.'}),
    bulkCustomerStatus:async()=>({success:false,error:'Bulk status requires desktop database.'}),
    setCustomerActive: async (id: string, isActive: boolean) => {
      const c = mockStorage.customers.find(item => item.id === id);
      if (!c) return { success: false, error: 'Customer not found' };
      c.isActive = isActive;
      c.updatedAt = new Date().toISOString();
      return { success: true, data: c };
    },
    getCustomerOutstanding: async (_id: string) => ({ success: true, data: { outstandingBalance: 0 } }),
    getCustomerLedger: async (_customerId: string, _filter: any) => ({ success: true, data: { items: [], pagination: { page: 1, pageSize: 50, totalItems: 0, totalPages: 1 } } }),
    postCustomerOpeningBalance: async (_input: any) => ({ success: true }),

    // Suppliers
    getSuppliers: async (filter: any) => {
      let filtered = [...mockStorage.suppliers];
      if (filter?.search) {
        const q = filter.search.toLowerCase();
        filtered = filtered.filter(s => s.name.toLowerCase().includes(q) || s.supplierCode.toLowerCase().includes(q));
      }
      return { success: true, data: { items: filtered, pagination: { page: 1, pageSize: 50, totalItems: filtered.length, totalPages: 1 } } };
    },
    getSupplierById: async (id: string) => {
      const s = mockStorage.suppliers.find(item => item.id === id);
      return { success: true, data: s || null };
    },
    createSupplier: async (input: any) => {
      const s = {
        id: 'sup-' + Date.now(),
        shopId: 'mock-id-1234',
        supplierCode: input.supplierCode || ('SUP-' + Date.now()),
        name: input.name,
        contactPerson: input.contactPerson || null,
        phone: input.phone || null,
        email: input.email || null,
        gstNumber: input.gstNumber || null,
        outstanding: 0,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      mockStorage.suppliers.push(s);
      return { success: true, data: s };
    },
    updateSupplier: async (id: string, input: any) => {
      const s = mockStorage.suppliers.find(item => item.id === id);
      if (!s) return { success: false, error: 'Supplier not found' };
      Object.assign(s, input);
      s.updatedAt = new Date().toISOString();
      return { success: true, data: s };
    },
    setSupplierActive: async (id: string, isActive: boolean) => {
      const s = mockStorage.suppliers.find(item => item.id === id);
      if (!s) return { success: false, error: 'Supplier not found' };
      s.isActive = isActive;
      s.updatedAt = new Date().toISOString();
      return { success: true, data: s };
    },
    getSupplierOutstanding: async (id: string) => {
      const s = mockStorage.suppliers.find(item => item.id === id);
      return { success: true, data: { outstandingBalance: s ? s.outstandingBalance : 0 } };
    },

    // Purchases
    getPurchases: async (_filter: any) => ({ success: true, data: { items: mockStorage.purchases, pagination: { page: 1, pageSize: 50, totalItems: mockStorage.purchases.length, totalPages: 1 } } }),
    getPurchaseById: async (id: string) => ({ success: true, data: mockStorage.purchases.find(p => p.id === id) || null }),
    createPurchaseDraft: async (input: any) => {
      const p = { id: 'pur-' + Date.now(), invoiceNumber: null, status: 'DRAFT', ...input, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      mockStorage.purchases.push(p);
      return { success: true, data: p };
    },
    updatePurchaseDraft: async (id: string, input: any) => {
      const p = mockStorage.purchases.find(item => item.id === id);
      if (!p) return { success: false, error: 'Purchase not found' };
      Object.assign(p, input);
      p.updatedAt = new Date().toISOString();
      return { success: true, data: p };
    },
    deletePurchaseDraft: async (id: string) => {
      mockStorage.purchases = mockStorage.purchases.filter(p => p.id !== id);
      return { success: true };
    },
    calculatePurchase: async (_input: any) => ({ success: true, data: { subtotal: 0, taxTotal: 0, discountTotal: 0, grandTotal: 0 } }),
    postPurchase: async (id: string) => {
      const p = mockStorage.purchases.find(item => item.id === id);
      if (p) p.status = 'POSTED';
      return { success: true };
    },
    cancelPurchase: async (id: string, _reason: string) => {
      const p = mockStorage.purchases.find(item => item.id === id);
      if (p) p.status = 'CANCELLED';
      return { success: true };
    },

    // Data Import
    getImportHistory: async () => ({ success: true, data: [] }),
    getImportTemplates: async () => ({ success: true, data: [] }),
    getImportColumns: async () => ({ success: true, data: [] }),
    createImportJob: async () => ({ success: true, data: { id: 'job-mock' } }),
    parseImportJob: async () => ({ success: true, data: { status: 'PARSED' } }),
    getColumnMappingProfile: async () => ({ success: true, data: { mappings: [] } }),
    validateImport: async () => ({ success: true, data: { validRows: 0, errorRows: 0 } }),
    setImportDuplicatePolicy: async () => ({ success: true }),
    executeImport: async () => ({ success: true, data: { importedCount: 0 } }),
    cancelImportJob: async () => ({ success: true }),

    // Sales Drafts
    createDraftSalesInvoice: async (shopId: string, customerId: string) => {
      const s = { id: 'sale-' + Date.now(), shopId, customerId, status: 'DRAFT', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      mockStorage.sales.push(s);
      return { success: true, data: s };
    },
    getDraftSalesInvoice: async (id: string) => ({ success: true, data: mockStorage.sales.find(item => item.id === id) || null }),
    listDraftSalesInvoices: async (shopId: string) => ({ success: true, data: mockStorage.sales.filter(s => s.shopId === shopId) }),
    saveDraftSalesInvoice: async (id: string, input: any) => {
      const s = mockStorage.sales.find(item => item.id === id);
      if (s) Object.assign(s, input);
      return { success: true, data: s };
    },
    holdSalesInvoice: async (id: string) => {
      const s = mockStorage.sales.find(item => item.id === id);
      if (s) s.status = 'HELD';
      return { success: true };
    },
    resumeSalesInvoice: async (id: string) => {
      const s = mockStorage.sales.find(item => item.id === id);
      if (s) s.status = 'DRAFT';
      return { success: true };
    },
    deleteDraftSalesInvoice: async (id: string) => {
      mockStorage.sales = mockStorage.sales.filter(s => s.id !== id);
      return { success: true };
    },
    postPOSSale: async (id: string, _payments: any[], _version: number, _paymentContext?: any) => {
      const s = mockStorage.sales.find(item => item.id === id);
      if (s) {
        s.status = 'POSTED';
        s.invoiceNumber = 'INV-2026-' + String(Math.floor(Math.random() * 900000) + 100000);
        return { success: true, data: { invoice: s, lines: [] } };
      }
      return { success: false, error: 'Draft not found.' };
    },
    getSalesHistory: async (filter: any) => {
      let items = mockStorage.sales.filter(item => item.shopId === filter.shopId);
      if (filter.status) items = items.filter(item => item.status === filter.status);
      if (filter.paymentStatus) items = items.filter(item => item.paymentStatus === filter.paymentStatus);
      if (filter.customerId) items = items.filter(item => item.customerId === filter.customerId);
      if (filter.dateFrom) items = items.filter(item => item.invoiceDate >= filter.dateFrom);
      if (filter.dateTo) items = items.filter(item => item.invoiceDate <= filter.dateTo);
      if (filter.invoiceNumber) items = items.filter(item => `${item.invoiceNumber || ''} ${item.draftReference}`.toLowerCase().includes(filter.invoiceNumber.toLowerCase()));
      const mapped = items.map(item => {
        const customer = mockStorage.customers.find(c => c.id === item.customerId);
        return { ...item, customerName: customer?.name || 'Unknown', customerCode: customer?.customerCode || '', isWalkIn: Boolean(customer?.isWalkIn), paidAmount: item.paidAmount || 0, outstandingAmount: item.outstandingAmount || item.grandTotal || 0, version: item.version || 1 };
      });
      return { success: true, data: { items: mapped, totalItems: mapped.length, page: 1, pageSize: 25, totalPages: mapped.length ? 1 : 0 } };
    },

    // Data Management mocks (browser mode)
    exportBusinessData: async (_scope: string) => ({ success: false, error: 'Export cancelled' }),
    validateImportFile: async (_mode: string, _skipUnchanged: boolean) => ({ success: false, error: 'Import cancelled' }),
    executeImportPlan: async (_jobId: string) => ({ success: false, error: 'No job active' }),
    downloadImportErrors: async (_jobId: string) => ({ success: false, error: 'Download cancelled' }),
  } as any;
}
type StartupState =
  | 'APP_STARTING'
  | 'DATABASE_INITIALIZING'
  | 'SHOP_LOADING'
  | 'SETUP_REQUIRED'
  | 'READY'
  | 'RECOVERY_REQUIRED'
  | 'FATAL_ERROR';

type Tab =
  | 'dashboard'
  | 'billing'
  | 'sales'
  | 'sales-orders'
  | 'e-invoice'
  | 'users'
  | 'accounts'
  | 'credit-notes'
  | 'debit-notes'
  | 'products'
  | 'inventory'
  | 'purchases'
  | 'customers'
  | 'suppliers'
  | 'payments'
  | 'expenses'
  | 'reports'
  | 'import'
  | 'data-management'
  | 'settings';

const workspacePages: Partial<Record<Tab, [string | undefined, string, string]>> = {
  dashboard: [undefined, 'Dashboard', 'Track sales, purchases, stock and outstanding balances.'],
  purchases: ['Purchase', 'Purchases', 'Review supplier invoices, import purchases and submit stock movements.'],
  'sales-orders': ['Sales', 'Sales Orders', 'Create orders and track each order from draft through dispatch.'],
  sales: ['Sales', 'Sales Invoices', 'Review invoice details, payments and outstanding balances.'],
  billing: ['Sales', 'POS Billing', 'Find products, build a cart and record payment.'],
  inventory: ['Inventory', 'Stock Summary', 'Review stock balances, movements and adjustments.'],
  payments: ['Banking', 'Banking Workspace', 'Record payments and review book balances and reconciliation.'],
  accounts: [undefined, 'Accounts', 'Review customer and supplier balances with their source-linked ledgers.'],
  'credit-notes': ['Accounts', 'Credit Notes', 'Record commercial credits to customer accounts.'],
  'debit-notes': ['Accounts', 'Debit Notes', 'Record commercial debits to customer accounts.'],
  customers: ['Masters', 'Customers', 'Manage customer contact and billing information.'],
  suppliers: ['Masters', 'Suppliers', 'Manage suppliers and review purchase balances.'],
  products: ['Masters', 'Products', 'Manage products, units and tax settings.'],
  reports: [undefined, 'Business Reports', 'Review sales, purchases and outstanding balances.'],
  settings: ['Settings', 'Company Profile', 'Manage your distributor details.'],
  users: ['Settings', 'Users & Permissions', 'Manage local users, roles and account access.'],
  'data-management': ['Settings', 'Data Management', 'Export business data and review imports.'],
  import: ['Settings', 'Import Master Data', 'Validate and import master records.'],
  'e-invoice': ['Sales', 'E-Invoice', 'Online GST E-Invoice Integration will be available in a future release.'],
};

export default function App({ onLogout, username = '', roleLabel = 'Administrator', standardRole, capabilities, assignedBankAccountsOnly = false }: {
  onLogout?: () => void;
  username?: string;
  roleLabel?: string;
  standardRole?: import('../shared/models/standard-role-migration').StandardRoleId;
  capabilities?: Capability[];
  assignedBankAccountsOnly?: boolean;
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [startupState, setStartupState] = useState<StartupState>('APP_STARTING');
  const [dbStatus, setDbStatus] = useState<{ state: string; encrypted: boolean; offline: boolean } | null>(null);
  const [shop, setShop] = useState<ShopData | null>(null);
  const [inventoryDashboard, setInventoryDashboard] = useState<InventoryDashboardSummary | null>(null);
  const [purchaseDashboard, setPurchaseDashboard] = useState<PurchaseDashboardSummary | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [linkedInvoiceId, setLinkedInvoiceId] = useState<string>();
  const [returnInvoiceId, setReturnInvoiceId] = useState<string>();
  const has = (capability: Capability) => !capabilities || capabilities.includes(capability);
  const [requestedRoute, setDmsRoute] = useState<DmsRouteId>('dashboard');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({ Sales: true });
  const [resumeSalesInvoiceId, setResumeSalesInvoiceId] = useState<string | null>(null);
  const [branchContext, setBranchContext] = useState<BranchContextState | null>(null);
  const [branchBusy, setBranchBusy] = useState(false);
  const [branchSwitchKey, setBranchSwitchKey] = useState(0);

  const [draftLogo, setDraftLogo] = useState<string>();
  const [disabledFeatures, setDisabledFeatures] = useState<FeatureId[]>([]);
  const { allowed: canOpenRoute, first } = workspaceRoutes(capabilities, branchContext, disabledFeatures);
  const dmsRoute = canOpenRoute(requestedRoute) ? requestedRoute : first ?? 'dashboard';
  const workspaceShop = shop ?? (branchContext && { id: branchContext.shopId, name: branchContext.companyName });
  const [branchError, setBranchError] = useState(false);

  useEffect(() => {
    if (!onLogout || capabilities) return;
    void window.smartVyapar.dmsFeatureControl({ action: 'get' }).then(result => {
      if (result.success && result.data) setDisabledFeatures(result.data.disabled);
    }).catch(() => undefined);
  }, [username]);

  const refreshBranchContext = async () => {
    try {
      const res = await window.smartVyapar.getBranchContext();
      setBranchError(!res.success || !res.data);
      setBranchContext(res.success ? res.data ?? null : null);
    } catch {
      setBranchError(true);
      setBranchContext(null);
    }
  };

  const handleSelectBranch = async (branchId: string) => {
    if (!branchContext || branchId === branchContext.activeBranchId || branchBusy) return;
    if (!window.confirm('Switch active branch? Save any open work first. The current workspace view will reload.')) return;
    setBranchBusy(true);
    try {
      const res = await window.smartVyapar.selectBranchContext(branchId);
      if (!res.success || !res.data) {
        setToast({ type: 'error', message: res.error || 'Could not switch branch.' });
        return;
      }
      setBranchContext(res.data);
      setBranchSwitchKey((v) => v + 1);
      setReturnInvoiceId(undefined);
    setLinkedInvoiceId(undefined);
      setResumeSalesInvoiceId(null);
      setPrintData(null);
      setToast({
        type: 'success',
        message: res.data.isAllBranches
          ? 'Switched to All Branches (consolidated read-only reports and inventory).'
          : `Active branch switched to ${res.data.activeBranch?.name || 'Main Branch'}.`,
      });
    } catch (err) {
      setToast({ type: 'error', message: err instanceof Error ? err.message : 'Could not switch branch.' });
    } finally {
      setBranchBusy(false);
    }
  };

  const handleSelectLocation = async (locationId: string) => {
    if (!branchContext || locationId === branchContext.activeLocationId || branchBusy) return;
    setBranchBusy(true);
    try {
      const res = await window.smartVyapar.selectStockLocationContext(locationId);
      if (!res.success || !res.data) {
        setToast({ type: 'error', message: res.error || 'Could not switch stock location.' });
        return;
      }
      setBranchContext(res.data);
      setBranchSwitchKey((v) => v + 1);
      setToast({
        type: 'success',
        message: res.data.isAllLocations
          ? 'Switched to All Locations (Read-Only Inventory).'
          : `Active stock location switched to ${res.data.activeLocation?.name || 'Godown'}.`,
      });
    } catch (err) {
      setToast({ type: 'error', message: err instanceof Error ? err.message : 'Could not switch stock location.' });
    } finally {
      setBranchBusy(false);
    }
  };

  const navigateDms = (route: DmsRouteId) => {
    if (!canOpenRoute(route)) return;
    setReturnInvoiceId(undefined);
    setLinkedInvoiceId(undefined);
    setDmsRoute(route);
    const meta = DMS_ROUTE_META[route];
    if (meta && meta.group !== 'Overview') {
      setExpandedGroups((prev) => ({ ...prev, [meta.group]: true }));
    }
  };

  const openLinkedInvoice = (id: string) => {
    if (!canOpenRoute('sales-invoices')) return;
    navigateDms('sales-invoices');
    setLinkedInvoiceId(id);
  };

  const createSalesReturn = (invoiceId: string) => {
    navigateDms('sales-returns');
    setReturnInvoiceId(invoiceId);
  };

  const groupIcon = (key: string) => {
    switch (key) {
      case 'Purchase': return <ShoppingBag size={17} />;
      case 'Sales': return <TrendingUp size={17} />;
      case 'Inventory': return <Boxes size={17} />;
      case 'Banking': return <Landmark size={17} />;
      case 'Accounts': return <BookOpen size={17} />;
      case 'Masters': return <Database size={17} />;
      case 'Reports': return <BarChart3 size={17} />;
      case 'Settings': return <Settings size={17} />;
      default: return <LayoutDashboard size={17} />;
    }
  };
  const [preselectedImportType, setPreselectedImportType] = useState<ImportType | null>(null);
  const [printData, setPrintData] = useState<any>(null);

  // Run window print trigger via safe IPC
  useEffect(() => {
    if (printData) {
      const timer = setTimeout(async () => {
        try {
          const printElement = document.querySelector('.printable-receipt-wrapper');
          if (printElement) {
            const html = printElement.innerHTML;
            await window.smartVyapar.printWindow({ html });
          } else {
            console.error('Print container element not found');
          }
        } catch (err) {
          console.error('Failed to print document:', err);
        } finally {
          setPrintData(null);
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [printData]);

  // Sales Dashboard States
  const [salesDashboard, setSalesDashboard] = useState<any>(null);
  const [salesRangeType, setSalesRangeType] = useState<'today' | 'week' | 'month' | 'custom'>('month');
  const [salesDateFrom, setSalesDateFrom] = useState('');
  const [salesDateTo, setSalesDateTo] = useState('');
  
  // Form Fields (Setup & Settings)
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [merchantUpiId, setMerchantUpiId] = useState('');
  const [allowNegativeStockGlobally, setAllowNegativeStockGlobally] = useState(false);
  
  // UI States
  const [submitting, setSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<{ [key: string]: string }>({});
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Auto-dismiss toast
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Escape to close toast
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setToast(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (onLogout || startupState !== 'READY' || activeTab !== 'dashboard') return;
    window.smartVyapar.getInventoryDashboardSummary()
      .then((res) => {
        if (res.success && res.data) setInventoryDashboard(res.data);
      })
      .catch(() => setInventoryDashboard(null));
    window.smartVyapar.getPurchaseDashboardSummary()
      .then((res) => {
        if (res.success && res.data) setPurchaseDashboard(res.data);
      })
      .catch(() => setPurchaseDashboard(null));

    if (shop?.id) {
      window.smartVyapar.getSalesDashboardSummary({
        shopId: shop.id,
        rangeType: salesRangeType,
        dateFrom: salesRangeType === 'custom' ? salesDateFrom : undefined,
        dateTo: salesRangeType === 'custom' ? salesDateTo : undefined,
      })
        .then((res: any) => {
          if (res.success && res.data) setSalesDashboard(res.data);
        })
        .catch(() => setSalesDashboard(null));
    }
  }, [startupState, activeTab, salesRangeType, salesDateFrom, salesDateTo, shop?.id]);

  const runStartupSequence = async () => {
    try {
      if (capabilities) {
        setStartupState('READY');
        void refreshBranchContext();
        if (has('companyProfile.view')) {
          const profile = await window.smartVyapar.getShop();
          if (profile.success && profile.data) setShop(profile.data);
        }
        return;
      }
      setStartupState('APP_STARTING');
      setErrorMessage(null);

      // 1. Check secure database status
      const dbStatusRes = await window.smartVyapar.getDatabaseStatus();
      if (!dbStatusRes.success || !dbStatusRes.data) {
        setErrorMessage(dbStatusRes.error || 'Failed to initialize security key layers.');
        setStartupState('FATAL_ERROR');
        return;
      }

      setDbStatus(dbStatusRes.data);

      if (dbStatusRes.data.state === 'MIGRATING') {
        setStartupState('DATABASE_INITIALIZING');
        // Poll for completion
        let retries = 10;
        while (retries > 0) {
          await new Promise((r) => setTimeout(r, 1000));
          const pollRes = await window.smartVyapar.getDatabaseStatus();
          if (pollRes.success && pollRes.data && pollRes.data.state === 'CONNECTED') {
            setDbStatus(pollRes.data);
            break;
          }
          retries--;
        }
      }

      // If database status check indicates error or wrong keys
      const appInfoRes = await window.smartVyapar.getAppInfo();
      if (appInfoRes.success && appInfoRes.data) {

        const status = appInfoRes.data.dbStatus;
        if (status === 'WRONG_KEY') {
          setStartupState('RECOVERY_REQUIRED');
          return;
        } else if (status === 'CORRUPTED' || status === 'CONNECTION_FAILED' || status === 'MIGRATION_FAILED') {
          setErrorMessage(`Database Initialization Failure: State is ${status}`);
          setStartupState('FATAL_ERROR');
          return;
        }
      } else {
        setErrorMessage(appInfoRes.error || 'Diagnostic interface call failed.');
        setStartupState('FATAL_ERROR');
        return;
      }

      // 2. Fetch Shop Profile
      setStartupState('SHOP_LOADING');
      const shopRes = await window.smartVyapar.getShop();
      if (shopRes.success) {
        if (shopRes.data) {
          setShop(shopRes.data);
          setName(shopRes.data.name);
          setPhone(shopRes.data.phone || '');
          setAddress(shopRes.data.billingAddress ?? shopRes.data.address ?? '');
          setShippingAddress(shopRes.data.shippingAddress ?? '');
          setGstNumber(shopRes.data.gstNumber || '');
          setMerchantUpiId(shopRes.data.merchantUpiId || '');
          setAllowNegativeStockGlobally(shopRes.data.allowNegativeStockGlobally || false);
          void refreshBranchContext();
          setStartupState('READY');
        } else {
          setStartupState('SETUP_REQUIRED');
        }
      } else {
        setErrorMessage(shopRes.error || 'Could not fetch shop profile from connection handle.');
        setStartupState('FATAL_ERROR');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unknown communication error.');
      setStartupState('FATAL_ERROR');
    }
  };

  useEffect(() => {
    runStartupSequence();
  }, []);

  const validateForm = (): boolean => {
    const errors: { [key: string]: string } = {};

    if (!name.trim()) {
      errors.name = 'Shop name is required.';
    }

    if (phone.trim()) {
      const phoneRegex = /^[6-9]\d{9}$/;
      if (!phoneRegex.test(phone.trim())) {
        errors.phone = 'Enter a valid 10-digit contact number.';
      }
    }

    if (gstNumber.trim()) {
      const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstRegex.test(gstNumber.trim().toUpperCase())) {
        errors.gstNumber = 'Enter a valid 15-character GSTIN format (e.g. 07AAAAA1111A1Z1).';
      }
    }

    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveShopProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm() || submitting) return;

    try {
      setSubmitting(true);
      const profileForm = new FormData(e.currentTarget as HTMLFormElement);
      const companyProfile = profileForm.has('company-tradeName') ? {
        ...Object.fromEntries(Object.keys(COMPANY_PROFILE_FIELDS).map(key => [key, String(profileForm.get('company-' + key) ?? '')])),
        financialYearStartMonth: Number(profileForm.get('financial-year-month')),
        logoDataUrl: draftLogo ?? shop?.companyProfile?.logoDataUrl,
      } : undefined;
      const res = await window.smartVyapar.createShop({
        name: name.trim(),
        companyProfile,
        phone: phone.trim() || undefined,
        billingAddress: address.trim() || null,
        shippingAddress: shippingAddress.trim() || null,
        gstNumber: gstNumber.trim().toUpperCase() || undefined,
        merchantUpiId: merchantUpiId.trim() || undefined,
        allowNegativeStockGlobally,
      });

      if (res.success && res.data) {
        setShop(res.data);
        setDraftLogo(undefined);
        setName(res.data.name);
        setPhone(res.data.phone || '');
        setAddress(res.data.billingAddress ?? res.data.address ?? '');
        setShippingAddress(res.data.shippingAddress ?? '');
        setGstNumber(res.data.gstNumber || '');
        setMerchantUpiId(res.data.merchantUpiId || '');
        setAllowNegativeStockGlobally(res.data.allowNegativeStockGlobally || false);
        void refreshBranchContext();
        setToast({ type: 'success', message: 'Company profile saved securely.' });
        
        if (startupState === 'SETUP_REQUIRED') {
          setStartupState('READY');
        }
      } else {
        setToast({ type: 'error', message: res.error || 'Failed to save shop profile.' });
      }
    } catch (err) {
      setToast({ type: 'error', message: 'Unexpected communication boundary crash.' });
    } finally {
      setSubmitting(false);
    }
  };

  // Render Loader screen for startup
  if (startupState === 'APP_STARTING' || startupState === 'DATABASE_INITIALIZING' || startupState === 'SHOP_LOADING') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', flexDirection: 'column', gap: '1.5rem', background: 'var(--bg-app)' }}>
        <div style={{ width: '45px', height: '45px', border: '3px solid var(--border-color)', borderTopColor: 'var(--color-primary)', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
        <span style={{ color: 'var(--text-secondary)', fontWeight: 600, fontSize: '1.1rem' }}>
          {startupState === 'APP_STARTING' && 'Starting application...'}
          {startupState === 'DATABASE_INITIALIZING' && 'Checking secure database...'}
          {startupState === 'SHOP_LOADING' && 'Loading shop profile...'}
        </span>
        <style dangerouslySetInnerHTML={{ __html: `
          @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
        `}} />
      </div>
    );
  }

  // Render Disaster Recovery screen
  if (startupState === 'RECOVERY_REQUIRED') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', padding: '2rem', background: 'var(--bg-app)' }}>
        <div className="card-surface" style={{ maxWidth: '480px', width: '100%', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div style={{ fontSize: '2.5rem', color: '#f59e0b' }}>⚠️ Security Alert</div>
          <h2 style={{ margin: 0, fontSize: '1.4rem' }}>Recovery Package Required</h2>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            The Windows Data Protection API (DPAPI) local storage keys were cleared or modified. Access to your encrypted database is blocked.
          </p>
          <div style={{ padding: '1rem', background: 'var(--color-warning-bg)', borderRadius: '6px', borderLeft: '3px solid #f59e0b', color: '#f59e0b', fontSize: '0.9rem' }}>
            Please import your disaster recovery backup key package to restore local access.
          </div>
          <button type="button" className="app-btn btn-primary" disabled style={{ opacity: 0.6 }}>
            Import Key Package (Coming in next phase)
          </button>
        </div>
      </div>
    );
  }

  // Render Fatal Error Screen
  if (startupState === 'FATAL_ERROR') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', padding: '2rem', background: 'var(--bg-app)' }}>
        <div className="card-surface" style={{ maxWidth: '480px', width: '100%', display: 'flex', flexDirection: 'column', gap: '1.5rem', borderLeft: '4px solid var(--color-error)' }}>
          <div style={{ fontSize: '2.5rem', color: 'var(--color-error)' }}>❌ System Crash</div>
          <h2 style={{ margin: 0, fontSize: '1.4rem' }}>Application Load Failure</h2>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            Smart Vyapar failed to connect to the database engine runtime.
          </p>
          <pre style={{ background: 'var(--color-error-bg)', padding: '1rem', borderRadius: '6px', overflowX: 'auto', fontSize: '0.85rem', color: 'var(--color-error)', margin: 0 }}>
            {errorMessage}
          </pre>
          <button type="button" onClick={() => window.location.reload()} className="app-btn btn-primary">
            Retry Launch
          </button>
        </div>
      </div>
    );
  }

  // Render Setup Required Screen (First-Run)
  if (startupState === 'SETUP_REQUIRED') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', padding: '2rem', background: 'var(--bg-app)' }}>
        <div className="card-surface" style={{ maxWidth: '460px', width: '100%', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
            <div className="logo-box">V</div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.4rem' }}>Smart Vyapar Setup</h2>
              <span className="pill-badge badge-connected">🔒 Offline & Secure</span>
            </div>
          </div>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            Create your local shop profile to configure the SQLCipher database connection.
          </p>

          <form onSubmit={handleSaveShopProfile} className="form-layout">
            <div className="form-group">
              <label htmlFor="setup-name">Shop Name *</label>
              <input
                id="setup-name"
                type="text"
                className={`form-input ${validationErrors.name ? 'form-input-error' : ''}`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Abhijeet Store"
                disabled={submitting}
              />
              {validationErrors.name && <span className="form-error-msg" role="alert">{validationErrors.name}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="setup-phone">Contact Phone</label>
              <input
                id="setup-phone"
                type="text"
                className={`form-input ${validationErrors.phone ? 'form-input-error' : ''}`}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                disabled={submitting}
              />
              {validationErrors.phone && <span className="form-error-msg" role="alert">{validationErrors.phone}</span>}
            </div>

            <ShopAddressFields billing={address} shipping={shippingAddress} onBilling={setAddress}
                onShipping={setShippingAddress} disabled={submitting} />

            <div className="form-group">
              <label htmlFor="setup-gst">GST Number (Optional)</label>
              <input
                id="setup-gst"
                type="text"
                className={`form-input ${validationErrors.gstNumber ? 'form-input-error' : ''}`}
                value={gstNumber}
                onChange={(e) => setGstNumber(e.target.value)}
                placeholder="e.g. 07AAAAA1111A1Z1"
                disabled={submitting}
              />
              {validationErrors.gstNumber && <span className="form-error-msg" role="alert">{validationErrors.gstNumber}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="setup-upi">Merchant UPI ID (Optional)</label>
              <input
                id="setup-upi"
                type="text"
                className="form-input"
                value={merchantUpiId}
                onChange={(e) => setMerchantUpiId(e.target.value)}
                placeholder="e.g. merchant@upi"
                disabled={submitting}
              />
            </div>

            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={allowNegativeStockGlobally}
                  onChange={(e) => setAllowNegativeStockGlobally(e.target.checked)}
                  disabled={submitting}
                />
                <span>Allow Negative Stock Globally (ON/OFF)</span>
              </label>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '4px' }}>
                Products using Inherit Shop Setting can be sold below available stock when this is enabled.
              </span>
            </div>

            <button type="submit" className="app-btn btn-primary" style={{ width: '100%', marginTop: '0.5rem' }} disabled={submitting}>
              {submitting ? 'Persisting Profile...' : 'Initialize Local Database'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Helper for status classes
  const getDbStatusClass = () => {
    return dbStatus?.state === 'CONNECTED' ? 'pill-badge badge-connected' : 'pill-badge badge-offline';
  };

  // Render DMS Workspace Shell when authenticated via DesktopRoot
  if (onLogout) {
    const fullOverview = overviewPermissions.every(has);
    const feature = routeFeature(dmsRoute);
    const companyFeature = ['companyProfile', 'companyWorkspace', 'branches', 'users', 'documents'].includes(feature);
    const inventoryRoute = ['inventory-summary', 'inventory-add', 'inventory-transactions', 'inventory-adjustment'].includes(dmsRoute);
    const inventoryReadOnly = branchContext?.isAllBranches === true;
    const inventoryRouteAvailable = inventoryRoute && Boolean(branchContext) &&
      has('inventory.view') && has('inventory.viewValuation') &&
      (!inventoryReadOnly || dmsRoute === 'inventory-summary' || dmsRoute === 'inventory-transactions');
    const inventoryModuleProps = {
      canCorrectDates: has('inventory.post') && (!standardRole || ['COMPANY_ADMIN','COMPANY_OWNER'].includes(standardRole)),
      readOnly: inventoryReadOnly,
      canAdjust: has('stockAdjustments.post'),
      allowLegacyActions: branchContext?.supportsLegacyOperations === true,
      canReorder: has('inventory.view'),
      scopeLabel: inventoryReadOnly ? 'All Branches' : branchContext?.activeBranch?.name,
      onNavigateAdjustment: canOpenRoute('inventory-adjustment') ? () => navigateDms('inventory-adjustment') : undefined,
      onNavigateToImport: canOpenRoute('settings-import') ? () => navigateDms('settings-import') : undefined,
    };
    const purchaseRoute = ['purchases-all','purchases-draft','purchases-posted','purchases-cancelled'].includes(dmsRoute);
    const scopedPurchaseReadRoute = ['accounts-supplier-outstanding','accounts-supplier-ledger','settings-backup','settings-export-center','settings-gst-preparation','settings-transaction-reset'].includes(dmsRoute);
    const scopedReportRoute = dmsRoute === 'dashboard' || dmsRoute.startsWith('reports-');
    const scopedBankingRoute = dmsRoute.startsWith('banking-') && (!branchContext?.isAllBranches || dmsRoute !== 'banking-receive');
    const scopedSalesRoute = (route: DmsRouteId) => route.startsWith('sales-') || route === 'pos-billing' ||
      ['accounts-credit-notes', 'accounts-debit-notes', 'masters-customers', 'masters-products'].includes(route);
    const scopedCustomerAccounts = (route: DmsRouteId) => route === 'accounts-customer-ledger' || route === 'accounts-customer-outstanding';
    const bankingBranchProps = { readOnly: branchContext?.isAllBranches === true, scopeLabel: branchContext?.isAllBranches ? 'All Branches' : branchContext?.activeBranch?.name };
    const routeAvailable = canOpenRoute(dmsRoute) && !disabledFeatures.includes(feature) &&
      (dmsRoute==='inventory-transfer' ? Boolean(branchContext) && !disabledFeatures.includes('inventory') : inventoryRoute ? inventoryRouteAvailable : (purchaseRoute || scopedPurchaseReadRoute || scopedBankingRoute || scopedReportRoute || scopedCustomerAccounts(dmsRoute) || (!branchContext?.isAllBranches && scopedSalesRoute(dmsRoute))) ? Boolean(branchContext) : (branchContext?.supportsLegacyOperations !== false || companyFeature || dmsRoute === 'masters-stock-locations'));
    const routeMeta = DMS_ROUTE_META[dmsRoute];
    const selfHeaderRoutes: DmsRouteId[] = [
      'dashboard',
      'purchases-all',
      'purchases-draft',
      'purchases-posted',
      'purchases-cancelled',
      'sales-orders-all',
      'sales-orders-draft',
      'sales-orders-confirmed',
      'sales-orders-invoiced',
      'sales-orders-cancelled',
      'sales-invoices',
      'sales-invoices-cancelled',
      'sales-returns',
      'settings-branches',
      'settings-import',
    ];
    const hasOwnHeader = dmsRoute.startsWith('reports-finance-') || selfHeaderRoutes.includes(dmsRoute) || dmsRoute === 'masters-customers' || dmsRoute.startsWith('accounts-');

    return (
      <>
        <WorkspaceAccess.Provider value={capabilities}>
        <AppShell
          scrollKey={`${dmsRoute}:${branchContext?.activeBranchId || ''}`}
          collapsed={sidebarCollapsed}
          sidebar={
            <Sidebar
              collapsed={sidebarCollapsed}
              username={username || 'admin'}
              roleLabel={roleLabel}
              onLogout={onLogout}
            >
              {canOpenRoute('dashboard') && !disabledFeatures.includes('dashboard') && <SidebarItem
                icon={<LayoutDashboard size={17} />}
                label="Dashboard"
                collapsed={sidebarCollapsed}
                active={dmsRoute === 'dashboard'}
                onClick={() => navigateDms('dashboard')}
              />}
              {!branchBusy && branchContext && canOpenRoute('masters-products') &&
                !disabledFeatures.includes(routeFeature('masters-products')) &&
                <HistoryShortcut key={JSON.stringify([branchContext.activeBranchId, branchContext.activeLocationId, branchContext.isAllBranches])}
                  collapsed={sidebarCollapsed}
                  sales={canOpenRoute('reports-sales') && !disabledFeatures.includes(routeFeature('reports-sales'))}
                  purchase={canOpenRoute('reports-purchase') && !disabledFeatures.includes(routeFeature('reports-purchase'))} />}
              {DMS_NAV_GROUPS.map((group) => {
                const entries = group.entries.filter(entry => {
                  const entryFeature = routeFeature(entry.id);
                  if (capabilities) return canOpenRoute(entry.id);
                  if (!canOpenRoute(entry.id) || disabledFeatures.includes(entryFeature)) return false;
                  if(entry.id==='inventory-transfer')return Boolean(branchContext)&&!disabledFeatures.includes('inventory');
                  if (!branchContext || branchContext.supportsLegacyOperations !== false) return true;
                  if (entry.id.startsWith('reports-') || ['companyProfile','companyWorkspace','branches','users','documents'].includes(entryFeature)) return true;
                  if (['purchases-all','purchases-draft','purchases-posted','purchases-cancelled','accounts-supplier-outstanding','accounts-supplier-ledger','settings-backup','settings-export-center','settings-gst-preparation','settings-transaction-reset'].includes(entry.id)) return true;
                  if (entry.id.startsWith('banking-') && (!branchContext.isAllBranches || entry.id !== 'banking-receive')) return true;
                  if (scopedCustomerAccounts(entry.id) || (!branchContext.isAllBranches && scopedSalesRoute(entry.id))) return true;
                  return ['inventory-summary','inventory-transactions'].includes(entry.id) || (!branchContext.isAllBranches && ['inventory-add','inventory-adjustment'].includes(entry.id));
                });
                if (!entries.length) return null;
                const isGroupActive = group.entries.some((e) => e.id === dmsRoute);
                const isExpanded = Boolean(expandedGroups[group.key] || isGroupActive);
                return (
                  <SidebarGroup
                    key={group.key}
                    icon={groupIcon(group.key)}
                    label={group.label}
                    collapsed={sidebarCollapsed}
                    expanded={isExpanded}
                    activeGroup={isGroupActive}
                    onToggle={() => {
                      if (sidebarCollapsed) {
                        setSidebarCollapsed(false);
                        setExpandedGroups((prev) => ({ ...prev, [group.key]: true }));
                      } else {
                        setExpandedGroups((prev) => ({ ...prev, [group.key]: !isExpanded }));
                      }
                    }}
                  >
                    {entries.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        className={`sv-nav-child${dmsRoute === entry.id ? ' is-active' : ''}`}
                        onClick={() => navigateDms(entry.id)}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {entry.label}
                        </span>
                        {entry.statusTag && <span className="sv-nav-tag">{entry.statusTag}</span>}
                      </button>
                    ))}
                  </SidebarGroup>
                );
              })}
            </Sidebar>
          }
          header={
            <TopHeader
              distributor={workspaceShop?.name}
              username={username}
              collapsed={sidebarCollapsed}
              onToggle={() => setSidebarCollapsed((v) => !v)}
              onLogout={onLogout}
              dbConnected={capabilities ? Boolean(branchContext) : dbStatus?.state === 'CONNECTED'}
              branchContext={branchContext}
              onSelectBranch={(branchId) => void handleSelectBranch(branchId)}
              onSelectLocation={(locationId) => void handleSelectLocation(locationId)}
              branchBusy={branchBusy}
              financialYearStartMonth={shop?.companyProfile?.financialYearStartMonth}
            />
          }
        >
          <div key={branchSwitchKey}>
          {capabilities && !branchContext && dmsRoute !== 'settings-users' ? (branchError
            ? <div role="alert">Could not load your assigned branch. <button className="sv-btn" onClick={() => void refreshBranchContext()}>Retry</button></div>
            : <p>Loading branch...</p>) : !first ? <PageHeader title="No Access Assigned" description="Contact your company administrator to request access." />
          : branchBusy ? <PageHeader title="Switching business location" description="Please select transactions only after the new location has loaded." /> : !routeAvailable ? <PageHeader title="Workspace view unavailable"
            description={disabledFeatures.includes(feature) ? 'This feature is disabled for the company.'
              : !canOpenRoute(dmsRoute) ? 'This feature is outside your authorized workspace.'
              : inventoryRoute && inventoryReadOnly ? 'Select an individual branch before submitting stock movements.'
              : inventoryRoute && !branchContext ? 'Select an authorized branch to view stock.'
              : inventoryRoute ? 'Inventory and valuation access are required.'
              : 'This module is still Main Branch only. Select Main Branch to operate it.'} /> : <>
          {!hasOwnHeader && dmsRoute !== 'settings-users' && (
            <PageHeader
              group={routeMeta.group === 'Overview' ? undefined : routeMeta.group}
              title={routeMeta.label}
              description={routeMeta.description}
            />
          )}

          {dmsRoute === 'dashboard' && standardRole && <StandardDashboard key={JSON.stringify([branchContext?.activeBranchId,branchContext?.activeLocationId,standardRole])} role={standardRole} canOpen={canOpenRoute} open={navigateDms} />}
          {dmsRoute === 'dashboard' && !standardRole && !fullOverview && <section className="sv-card">
            <PageHeader title="Dashboard" description={branchContext?.activeBranch?.name ?? branchContext?.companyName ?? ''} />
            <div className="sv-master-list-actions">
              {canOpenRoute('sales-orders-all') && has('salesOrders.create') && <button className="sv-btn" onClick={() => navigateDms('sales-orders-all')}>Sales Orders</button>}
              {canOpenRoute('purchases-all') && has('purchase.create') && <button className="sv-btn" onClick={() => navigateDms('purchases-all')}>Purchases</button>}
              {canOpenRoute('banking-receive') && <button className="sv-btn" onClick={() => navigateDms('banking-receive')}>Receive Payment</button>}
              {canOpenRoute('inventory-adjustment') && <button className="sv-btn" onClick={() => navigateDms('inventory-adjustment')}>Stock Adjustment</button>}
            </div>
          </section>}
          {dmsRoute === 'dashboard' && !standardRole && fullOverview && <DmsDashboard canOpen={canOpenRoute} key={(branchContext?.activeBranchId??'')+':'+(branchContext?.activeLocationId??'')} onNavigate={navigateDms} />}

          {/* Purchase Routes */}
          {(dmsRoute === 'purchases-all' || dmsRoute === 'purchases-draft' || dmsRoute === 'purchases-posted' || dmsRoute === 'purchases-cancelled') && (
            <PurchaseModule key={branchContext?.activeBranchId}
              readOnly={branchContext?.isAllBranches === true}
              scopeLabel={branchContext?.isAllBranches ? 'All Branches' : branchContext?.activeBranch?.name}
              capabilities={capabilities}
              initialStatus={
                dmsRoute === 'purchases-draft'
                  ? 'DRAFT'
                  : dmsRoute === 'purchases-posted'
                    ? 'POSTED'
                    : dmsRoute === 'purchases-cancelled'
                      ? 'CANCELLED'
                      : ''
              }
              onCreateRoute={() => setDmsRoute('purchases-all')}
            />
          )}
          {dmsRoute === 'purchases-returns' && (
            <PendingModuleView title="Purchase Returns" description={routeMeta.description} onBackToDashboard={() => navigateDms('dashboard')} />
          )}

          {/* Sales Routes */}
          {dmsRoute === 'sales-orders-all' && (
            <SalesOrderModule capabilities={capabilities} initialStatus="" onInvoices={canOpenRoute('sales-invoices') ? openLinkedInvoice : undefined} onCreateReturn={canOpenRoute('sales-returns') && has('salesReturns.create') ? createSalesReturn : undefined} />
          )}
          {dmsRoute === 'sales-orders-draft' && (
            <SalesOrderModule capabilities={capabilities} initialStatus="DRAFT" onInvoices={canOpenRoute('sales-invoices') ? openLinkedInvoice : undefined} onCreateReturn={canOpenRoute('sales-returns') && has('salesReturns.create') ? createSalesReturn : undefined} />
          )}
          {dmsRoute === 'sales-orders-confirmed' && (
            <SalesOrderModule capabilities={capabilities} initialStatus="CONFIRMED" onInvoices={canOpenRoute('sales-invoices') ? openLinkedInvoice : undefined} onCreateReturn={canOpenRoute('sales-returns') && has('salesReturns.create') ? createSalesReturn : undefined} />
          )}
          {dmsRoute === 'sales-orders-invoiced' && (
            <SalesOrderModule capabilities={capabilities} initialStatus="INVOICED" onInvoices={canOpenRoute('sales-invoices') ? openLinkedInvoice : undefined} onCreateReturn={canOpenRoute('sales-returns') && has('salesReturns.create') ? createSalesReturn : undefined} />
          )}
          {dmsRoute === 'sales-orders-cancelled' && (
            <SalesOrderModule capabilities={capabilities} initialStatus="CANCELLED" onInvoices={canOpenRoute('sales-invoices') ? openLinkedInvoice : undefined} onCreateReturn={canOpenRoute('sales-returns') && has('salesReturns.create') ? createSalesReturn : undefined} />
          )}
          {dmsRoute === 'sales-invoices' && workspaceShop && (
            <SalesHistoryModule
              canExport={has('data.export')}
              shopId={workspaceShop.id}
              invoiceWorkspace
              initialStatus="POSTED"
              linkedInvoiceId={linkedInvoiceId} consumeLinkedInvoice={()=>setLinkedInvoiceId(undefined)}
              onPrint={has('documents.print') ? setPrintData : undefined}
              onCreateReturn={canOpenRoute('sales-returns') && has('salesReturns.create') ? createSalesReturn : undefined}
              onNavigateNote={(kind) => navigateDms(kind === 'CREDIT' ? 'accounts-credit-notes' : 'accounts-debit-notes')}
            />
          )}
          {dmsRoute === 'sales-invoices-cancelled' && workspaceShop && (
            <SalesHistoryModule
              canExport={has('data.export')}
              shopId={workspaceShop.id}
              invoiceWorkspace
              initialStatus="CANCELLED"
              onPrint={setPrintData}
            />
          )}
          {/* Standalone DMS POS screen temporarily suspended; shared billing services remain available to order conversion. */}
          {dmsRoute === 'sales-returns' && workspaceShop && (
            <SalesReturnView key={returnInvoiceId ?? 'list'} shop={workspaceShop} initialInvoiceId={returnInvoiceId} />
          )}
          {dmsRoute === 'e-invoice' && (
            <PendingModuleView title="E-Invoice" description={routeMeta.description} isSoon onBackToDashboard={() => navigateDms('dashboard')} />
          )}

          {/* Inventory Routes */}
          {dmsRoute === 'inventory-summary' && (
            <InventoryModule key={dmsRoute+'-'+branchContext?.activeBranchId+'-'+branchContext?.activeLocationId} initialPage="OVERVIEW" {...inventoryModuleProps} />
          )}
          {dmsRoute === 'inventory-add' && (
            <InventoryModule key={dmsRoute+'-'+branchContext?.activeBranchId+'-'+branchContext?.activeLocationId} initialPage="STOCK_LIST" {...inventoryModuleProps} />
          )}
          {dmsRoute === 'inventory-transactions' && (
            <InventoryModule key={dmsRoute+'-'+branchContext?.activeBranchId+'-'+branchContext?.activeLocationId} initialPage="MOVEMENTS" {...inventoryModuleProps} />
          )}
          {dmsRoute === 'inventory-adjustment' && (
            <InventoryModule key={dmsRoute+'-'+branchContext?.activeBranchId+'-'+branchContext?.activeLocationId} initialPage="ADJUSTMENT" {...inventoryModuleProps} />
          )}
          {dmsRoute==='inventory-transfer' && <StockTransferModule capabilities={capabilities} key={branchContext?.activeBranchId??'all'}/>}
          {dmsRoute === 'inventory-locations' && (
            <PendingModuleView title={routeMeta.label} description={routeMeta.description} onBackToDashboard={() => navigateDms('dashboard')} />
          )}

          {/* Banking Routes */}
          {dmsRoute === 'banking-accounts' && <BankingModule key={dmsRoute+'-'+branchContext?.activeBranchId} {...bankingBranchProps} capabilities={capabilities} assignedAccountsOnly={assignedBankAccountsOnly} initialTab="accounts" />}
          {dmsRoute === 'banking-cash' && <BankingModule key={dmsRoute+'-'+branchContext?.activeBranchId} {...bankingBranchProps} capabilities={capabilities} assignedAccountsOnly={assignedBankAccountsOnly} initialTab="accounts" />}
          {dmsRoute === 'banking-receive' && <BankingModule key={dmsRoute+'-'+branchContext?.activeBranchId} {...bankingBranchProps} capabilities={capabilities} initialTab="collections" initialParty="retailer" />}
          {dmsRoute === 'banking-make' && <BankingModule key={dmsRoute+'-'+branchContext?.activeBranchId} {...bankingBranchProps} capabilities={capabilities} initialTab="collections" initialParty="supplier" />}
          {dmsRoute === 'banking-transactions' && <BankingModule key={dmsRoute+'-'+branchContext?.activeBranchId} {...bankingBranchProps} capabilities={capabilities} assignedAccountsOnly={assignedBankAccountsOnly} initialTab="ledger" />}
          {dmsRoute === 'banking-reconciliation' && <BankingModule key={dmsRoute+'-'+branchContext?.activeBranchId} {...bankingBranchProps} capabilities={capabilities} assignedAccountsOnly={assignedBankAccountsOnly} initialTab="ledger" />}

          {/* Accounts Routes */}
          {(dmsRoute === 'accounts-customer-ledger' || dmsRoute === 'accounts-customer-outstanding') && (
            <AccountsModule key={JSON.stringify([dmsRoute,branchContext?.activeBranchId,branchContext?.activeLocationId])} mode={dmsRoute.endsWith('ledger')?'ledger':'outstanding'} initialParty="customer" parties={['customer']} canExport={has('data.export')} canPrint={has('documents.print')} />
          )}
          {(dmsRoute === 'accounts-supplier-ledger' || dmsRoute === 'accounts-supplier-outstanding') && (
            <AccountsModule key={JSON.stringify([dmsRoute,branchContext?.activeBranchId,branchContext?.activeLocationId])} mode={dmsRoute.endsWith('ledger')?'ledger':'outstanding'} initialParty="supplier" parties={['supplier']} canExport={has('data.export')} canPrint={has('documents.print')} />
          )}
          {dmsRoute === 'accounts-credit-notes' && <CommercialNotesModule key={JSON.stringify([dmsRoute,branchContext?.activeBranchId,branchContext?.activeLocationId])} kind="CREDIT" readOnly={Boolean(capabilities) || branchContext?.isAllBranches} canExport={has('data.export')} />}
          {dmsRoute === 'accounts-debit-notes' && <CommercialNotesModule key={JSON.stringify([dmsRoute,branchContext?.activeBranchId,branchContext?.activeLocationId])} kind="DEBIT" readOnly={Boolean(capabilities) || branchContext?.isAllBranches} canExport={has('data.export')} />}

          {/* Masters Routes */}
          {dmsRoute === 'masters-customers' && <CustomerModule ownHeader key={(branchContext?.activeBranchId??'')+':'+(branchContext?.activeLocationId??'')} canBulkStatus={!capabilities && has('customers.activate')} relatedKinds={(['orders','invoices','returns','credit','debit','payments'] as const).filter(kind=>has(({orders:'salesOrders.view',invoices:'salesInvoices.view',returns:'salesReturns.view',credit:'creditNotes.view',debit:'debitNotes.view',payments:'outstanding.customerBalance'} as const)[kind]))} onNavigateToImport={!capabilities&&has('import.import')&&has('customers.create')&&has('customers.editDraft')?()=>{setPreselectedImportType('CUSTOMER');navigateDms('settings-import');}:undefined} />}
          {dmsRoute === 'masters-suppliers' && (
            <SupplierModule
              onNavigateToImport={!canOpenRoute('settings-import') || (capabilities && !allowedMasterImport('SUPPLIER', has)) ? undefined : () => {
                setPreselectedImportType('SUPPLIER');
                navigateDms('settings-import');
              }}
            />
          )}
          {dmsRoute === 'masters-products' && (
            <ProductModule
              initialSection="LIST"
              hideTabs
              readOnly={Boolean(capabilities)}
              onNavigateToImport={!canOpenRoute('settings-import') || (capabilities && !allowedMasterImport('PRODUCT', has)) ? undefined : () => {
                setPreselectedImportType('PRODUCT');
                navigateDms('settings-import');
              }}
            />
          )}
          {dmsRoute === 'masters-price-books' && <PriceBooksView />}
          {dmsRoute === 'masters-stock-locations' && (
            <StockLocationsView
              canCreate={has('stockLocations.create')}
              canEdit={has('stockLocations.edit')}
              canActivate={has('stockLocations.activate')}
              canDeactivate={has('stockLocations.deactivate')}
              canSetDefault={has('stockLocations.setDefault')}
              canExport={has('stockLocations.export')}
              onLocationsChanged={() => void refreshBranchContext()}
            />
          )}
          {dmsRoute === 'masters-brands' && <BrandManager />}
          {dmsRoute === 'masters-categories' && <CategoryManager />}
          {dmsRoute === 'masters-units' && <UnitManager />}
          {dmsRoute === 'masters-tax' && <TaxRateManager />}
          {dmsRoute === 'masters-schemes' && <SupplierSchemes key={branchContext?.activeBranchId}/>}
          {dmsRoute === 'masters-states' && <EmptyState title="States master is pending" description="State records cannot be managed from this workspace yet." />}

          {/* Reports Routes */}
          {dmsRoute.startsWith('reports-finance-') && <FinancialWorkspace
            key={JSON.stringify([workspaceShop?.id,branchContext?.activeBranchId,branchContext?.activeLocationId,branchContext?.isAllBranches,username])}
            initial={dmsRoute==='reports-finance-expenses'?'expenses':dmsRoute==='reports-finance-profit'?'profit':dmsRoute==='reports-finance-balance'?'balance':'overview'}
            month={shop?.companyProfile?.financialYearStartMonth ?? 4}
            company={branchContext?.companyName || ''} />}
          {dmsRoute==='reports-item-sales'&&<ReportLayout key={'item-sales:'+branchContext?.activeBranchId+':'+branchContext?.activeLocationId} report="sales" initialView="product"/>}
          {dmsRoute==='reports-item-purchase'&&<ReportLayout key={'item-purchase:'+branchContext?.activeBranchId+':'+branchContext?.activeLocationId} report="purchase" initialView="product"/>}
          {dmsRoute==='reports-item-movement'&&<ReportLayout key={'item-movement:'+branchContext?.activeBranchId+':'+branchContext?.activeLocationId} report="stock" initialView="movement-summary" fixedView/>}
          {REPORT_IDS.map((report) => dmsRoute === `reports-${report}` && <ReportLayout key={report+':'+(branchContext?.activeBranchId??'')+':'+(branchContext?.activeLocationId??'')} report={report} />)}

          {/* Settings Routes */}
          {dmsRoute === 'settings-company-workspaces' && <LocalShopManager />}
          {dmsRoute === 'settings-company' && shop && (
            <div className="sv-local-shop-stack">
              <div className="sv-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h2 className="sv-section-title" style={{ margin: 0 }}>Company Profile</h2>
                </div>
                <form key={shop?.updatedAt} onSubmit={handleSaveShopProfile}>
                  <FormSection title="Business Information" description="Company identity, contact details, and tax/UPI registration.">
                    <FormGrid columns={2}>
                      <FormField label="Legal business name" required htmlFor="company-legal-name">
                        <Input id="company-legal-name" value={name} onChange={(e) => setName(e.target.value)} required disabled={submitting} />
                      </FormField>
                      {(Object.entries(COMPANY_PROFILE_FIELDS) as [CompanyProfileField, string][]).map(([key, label]) => (
                        <FormField key={key} label={label} htmlFor={'company-' + key}>
                          <Input id={'company-' + key} name={'company-' + key} type={key === 'email' ? 'email' : 'text'}
                            maxLength={key === 'registeredAddress' ? 1000 : 120}
                            defaultValue={shop?.companyProfile?.[key] ?? ''} disabled={submitting} />
                        </FormField>
                      ))}
                      <FormField label="Financial year starts in" htmlFor="financial-year-month">
                        <Select id="financial-year-month" name="financial-year-month" disabled={submitting}
                          defaultValue={shop?.companyProfile?.financialYearStartMonth ?? 4}>
                          {Array.from({ length: 12 }, (_, month) => <option key={month} value={month + 1}>
                            {new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, month, 1)))}
                          </option>)}
                        </Select>
                      </FormField>
                      <FormField label="Company logo" htmlFor="company-logo">
                        <Input id="company-logo" type="file" accept="image/png,image/jpeg,image/webp" disabled={submitting}
                          onChange={event => {
                            const file = event.target.files?.[0];
                            if (!file) return;
                            if (file.size > 256 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                              setToast({ type: 'error', message: 'Choose a PNG, JPEG or WebP logo up to 256 KB.' });
                              return;
                            }
                            const reader = new FileReader();
                            reader.onload = () => { if (typeof reader.result === 'string') setDraftLogo(reader.result); };
                            reader.readAsDataURL(file);
                          }} />
                        {(draftLogo ?? shop?.companyProfile?.logoDataUrl) && <>
                          <img src={draftLogo ?? shop?.companyProfile?.logoDataUrl} alt="Company logo" width={80} />
                          <Button onClick={() => setDraftLogo('')} disabled={submitting}>Remove logo</Button>
                        </>}
                      </FormField>
                      <FormField label="Phone" htmlFor="company-phone">
                        <Input id="company-phone" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={submitting} />
                      </FormField>
                      <FormField label="GSTIN" htmlFor="company-gstin">
                        <Input id="company-gstin" value={gstNumber} onChange={(e) => setGstNumber(e.target.value)} disabled={submitting} />
                      </FormField>
                      <FormField label="Merchant UPI ID" htmlFor="company-upi">
                        <Input id="company-upi" value={merchantUpiId} onChange={(e) => setMerchantUpiId(e.target.value)} disabled={submitting} />
                      </FormField>
                    </FormGrid>
                  </FormSection>
                  <FormSection title="Address Information" description="Separate billing and shipping addresses used on company documents.">
                    <FormGrid columns={2}>
                      <ShopAddressFields billing={address} shipping={shippingAddress} onBilling={setAddress}
                        onShipping={setShippingAddress} disabled={submitting} />
                    </FormGrid>
                  </FormSection>
                  <FormActionFooter>
                    <button type="submit" className="sv-btn sv-btn-primary" disabled={submitting}>
                      {submitting ? 'Saving…' : 'Save Profile'}
                    </button>
                  </FormActionFooter>
                </form>
              </div>
            </div>
          )}
          {dmsRoute === 'settings-branches' && (
            <BranchManagementView readOnly={!has('branches.editDraft')} onBranchesChanged={() => void refreshBranchContext()} />
          )}
          {dmsRoute === 'settings-users' && <DmsUsersModule standardRole={standardRole} onFeaturesSaved={setDisabledFeatures} currentUsername={username} onSessionInvalidated={onLogout} />}
          {dmsRoute === 'settings-number-series' && <NumberSeriesSettings />}
          {dmsRoute === 'settings-pdf' && <DocumentSettingsView key={branchContext?.activeBranch?.id ?? 'all'} readOnly={!has('documents.manageSettings')} />}
          {dmsRoute === 'settings-invoice' && shop && (
            <InvoiceSettingsView shop={shop} onSaved={(updated) => setShop(updated)} />
          )}
          {dmsRoute === 'settings-import' && (
            <BulkImportModule preselectedType={preselectedImportType} onClearPreselect={() => setPreselectedImportType(null)} />
          )}
          {dmsRoute === 'settings-export-center' && <ExportCenterModule key="business" capabilities={capabilities} branchContext={branchContext} />}
          {dmsRoute === 'settings-gst-preparation' && <ExportCenterModule key="gst" gst capabilities={capabilities} branchContext={branchContext} />}
          {dmsRoute === 'settings-transaction-reset' && <TransactionResetSection standalone />}
          {dmsRoute === 'settings-backup' && <DataManagementModule purchaseOnly={branchContext?.supportsLegacyOperations === false} />}
          </>}</div>
        </AppShell>
        </WorkspaceAccess.Provider>

        {toast && (
          <div className={`toast-msg ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`} role="alert">
            <span>{toast.type === 'success' ? '✅' : '❌'}</span>
            <span style={{ fontWeight: 600 }}>{toast.message}</span>
          </div>
        )}
        {printData && (
          <div className="printable-receipt-wrapper">
            <PrintableReceipt detail={printData.detail} shop={shop} customer={printData.customer} />
          </div>
        )}
      </>
    );
  }

  // Render Main Layout Shell (Retail / Legacy mode)
  return (
    <>
      <div className={`app-shell${onLogout ? ' dms-workspace' : ''}${onLogout && sidebarCollapsed ? ' is-collapsed' : ''}`}>
      {/* Sidebar Navigation */}
      <aside className="app-sidebar">
        <div className="sidebar-logo">
          <div className="logo-box">V</div>
          <span className="app-title-text">Smart Vyapar</span>
        </div>
        <nav className="sidebar-menu" id="workspace-navigation" aria-label="Main navigation">
          {onLogout ? <>
            <button type="button" className={`menu-item ${activeTab === 'dashboard' ? 'active' : ''}`}
              onClick={() => setActiveTab('dashboard')}>Dashboard</button>
            {([
              ['Purchase', [['purchases', 'All Purchases']]],
              ['Sales', [['sales-orders', 'All Orders'], ['sales', 'Sales Invoices'], ['billing', 'POS Billing'], ['e-invoice', 'E-Invoice · Coming Soon']]],
              ['Inventory', [['inventory', 'Stock']]],
              ['Banking', [['payments', 'Banking Workspace']]],
              ['Accounts', [['accounts', 'Ledgers & Outstanding'], ['credit-notes', 'Credit Notes'], ['debit-notes', 'Debit Notes']]],
              ['Masters', [['customers', 'Customers'], ['suppliers', 'Suppliers'], ['products', 'Products']]],
              ['Reports', [['reports', 'Business Reports']]],
              ['Settings', [['settings', 'Company Profile'], ['users', 'Users & Permissions'], ['data-management', 'Data Management'], ['import', 'Import Master Data']]],
            ] satisfies [string, [Tab, string][]][]).map(([group, entries]) => <details key={group}
              className="dms-nav-group" open={entries.some(([tab]) => tab === activeTab)}>
              <summary className="menu-item">{group}</summary>
              {entries.map(([tab, label]) => <button key={tab} type="button"
                className={`menu-item dms-nav-child ${activeTab === tab ? 'active' : ''}`}
                onClick={() => setActiveTab(tab)}>{label}</button>)}
            </details>)}
          </> : <>
          <button
            type="button"
            className={`menu-item ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('dashboard')}
          >
            📊 Dashboard
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'billing' ? 'active' : ''}`}
            onClick={() => setActiveTab('billing')}
          >
            🛒 Billing / POS
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'sales' ? 'active' : ''}`}
            onClick={() => setActiveTab('sales')}
          >
            🧾 Sales Invoices
          </button>
          <button type="button" className={`menu-item ${activeTab === 'sales-orders' ? 'active' : ''}`}
            onClick={() => setActiveTab('sales-orders')}>Sales Orders</button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'products' ? 'active' : ''}`}
            onClick={() => setActiveTab('products')}
          >
            📦 Products
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'inventory' ? 'active' : ''}`}
            onClick={() => setActiveTab('inventory')}
          >
            📉 Inventory
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'purchases' ? 'active' : ''}`}
            onClick={() => setActiveTab('purchases')}
          >
            💸 Purchases
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'customers' ? 'active' : ''}`}
            onClick={() => setActiveTab('customers')}
          >
            👥 Customers
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'suppliers' ? 'active' : ''}`}
            onClick={() => setActiveTab('suppliers')}
          >
            🏢 Suppliers
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'import' ? 'active' : ''}`}
            onClick={() => setActiveTab('import')}
          >
            📥 Data Import
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'data-management' ? 'active' : ''}`}
            onClick={() => setActiveTab('data-management')}
            id="nav-data-management"
          >
            🔄 Data Management
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'payments' ? 'active' : ''}`}
            onClick={() => setActiveTab('payments')}
          >
            💳 Banking
          </button>
          <button
            type="button"
            className={`menu-item coming-soon ${activeTab === 'expenses' ? 'active' : ''}`}
            onClick={() => setActiveTab('expenses')}
          >
            💰 Expenses <span className="menu-item-badge">Soon</span>
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'reports' ? 'active' : ''}`}
            onClick={() => setActiveTab('reports')}
          >
            📈 Reports
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            ⚙️ Shop Settings
          </button>
          </>}
        </nav>
      </aside>

      {/* Main Panel Content */}
      <div className="main-content">
        {onLogout ? <WorkspaceHeader distributor={workspaceShop?.name} username={username} onLogout={onLogout}
          collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(value => !value)} /> : <header className="app-header">
          <div className="header-left">
            <h2 className="header-title">
              {activeTab === 'dashboard' && 'Dashboard'}
              {activeTab === 'billing' && 'Billing / POS'}
              {activeTab === 'products' && 'Product Master'}
              {activeTab === 'sales' && 'Sales Invoices'}
              {activeTab === 'sales-orders' && 'Sales Orders'}
              {activeTab === 'e-invoice' && 'E-Invoice'}
              {activeTab === 'users' && 'Users & Permissions'}
              {activeTab === 'payments' && 'Banking'}
              {activeTab === 'inventory' && 'Inventory'}
              {activeTab === 'purchases' && 'Purchases'}
              {activeTab === 'suppliers' && 'Suppliers'}
              {activeTab === 'customers' && 'Customer Master'}
              {activeTab === 'settings' && 'Shop Profile Settings'}
              {activeTab === 'import' && 'Bulk Data Import'}
              {activeTab === 'data-management' && 'Data Management — Export & Import'}
              {activeTab === 'reports' && 'Reports'}
              {activeTab === 'expenses' && 'Coming Soon'}
            </h2>
            <span className="header-subtitle">{shop?.name}</span>
          </div>
          <div className="header-right">
            <span className="pill-badge badge-offline">🟢 Offline Mode</span>
            <span className={getDbStatusClass()}>
              {dbStatus?.state === 'CONNECTED' ? '🔒 SQLCipher Connected' : '⚠️ Offline'}
            </span>
          </div>
        </header>}

        {/* Tab Route Containers */}
        <main className="page-container">
          {onLogout && workspacePages[activeTab] && <WorkspacePage group={workspacePages[activeTab]?.[0]}
            title={workspacePages[activeTab]![1]} description={workspacePages[activeTab]?.[2]} />}
          {activeTab === 'dashboard' && onLogout && <DmsDashboard />}
          {activeTab === 'dashboard' && !onLogout && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
              {/* Sales Snapshot Section */}
              <div className="card-surface">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
                  <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>Sales Snapshot</h3>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {(['today', 'week', 'month', 'custom'] as const).map(value => (
                      <button
                        key={value}
                        type="button"
                        className={`app-btn ${salesRangeType === value ? 'btn-primary' : ''}`}
                        style={{ padding: '0.25rem 0.75rem', minHeight: 'auto', fontSize: '0.85rem' }}
                        onClick={() => setSalesRangeType(value)}
                      >
                        {value.toUpperCase()}
                      </button>
                    ))}
                    {salesRangeType === 'custom' && (
                      <div style={{ display: 'flex', gap: '0.25rem', alignItems: 'center', marginLeft: '0.5rem' }}>
                        <input
                          type="date"
                          className="form-input"
                          style={{ padding: '0.2rem 0.5rem', fontSize: '0.8rem', minHeight: 'auto', width: '130px' }}
                          value={salesDateFrom}
                          onChange={e => setSalesDateFrom(e.target.value)}
                        />
                        <span style={{ fontSize: '0.8rem' }}>to</span>
                        <input
                          type="date"
                          className="form-input"
                          style={{ padding: '0.2rem 0.5rem', fontSize: '0.8rem', minHeight: 'auto', width: '130px' }}
                          value={salesDateTo}
                          onChange={e => setSalesDateTo(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="dashboard-grid">
                  <div className="card-surface" style={{ background: 'var(--bg-app)', border: '1px solid var(--border-color)' }}>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Gross Sales</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, margin: '0.25rem 0', color: 'var(--text-primary)' }}>
                      Rs {salesDashboard?.grossSales?.toFixed(2) ?? '0.00'}
                    </div>
                  </div>
                  <div className="card-surface" style={{ background: 'var(--bg-app)', border: '1px solid var(--border-color)' }}>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Cancelled Sales</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, margin: '0.25rem 0', color: 'var(--text-muted)' }}>
                      Rs {salesDashboard?.cancelledSales?.toFixed(2) ?? '0.00'}
                    </div>
                  </div>
                  <div className="card-surface" style={{ background: 'var(--bg-app)', border: '1px solid var(--border-color)' }}>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Operational Net Sales</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, margin: '0.25rem 0', color: (salesDashboard?.operationalNetSales || 0) < 0 ? '#f87171' : 'var(--text-primary)' }}>
                      Rs {salesDashboard?.operationalNetSales?.toFixed(2) ?? '0.00'}
                    </div>
                  </div>
                  <div className="card-surface" style={{ background: 'var(--bg-app)', border: '1px solid var(--border-color)' }}>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Collections (Captured Cash/UPI/Card)</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, margin: '0.25rem 0', color: '#4ade80' }}>
                      Rs {salesDashboard?.collections?.toFixed(2) ?? '0.00'}
                    </div>
                  </div>
                  <div className="card-surface" style={{ background: 'var(--bg-app)', border: '1px solid var(--border-color)' }}>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Current Receivables (Ledger-Derived)</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, margin: '0.25rem 0', color: (salesDashboard?.currentReceivables || 0) > 0.001 ? '#f87171' : 'var(--text-primary)' }}>
                      Rs {salesDashboard?.currentReceivables?.toFixed(2) ?? '0.00'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Legacy Snapshot and Low Stock Section */}
              <div className="dashboard-grid">
                <div className="card-surface">
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Low Stock Products</div>
                  <div style={{ fontSize: '1.8rem', fontWeight: 700, margin: '0.5rem 0' }}>{inventoryDashboard?.lowStockProducts ?? 0}</div>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Inventory ledger</span>
                </div>
                <div className="card-surface">
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Total Product Items</div>
                  <div style={{ fontSize: '1.8rem', fontWeight: 700, margin: '0.5rem 0' }}>{inventoryDashboard?.totalTrackedProducts ?? 0}</div>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Registered active items</span>
                </div>
              </div>

              <div className="card-surface">
                <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.1rem' }}>Purchase Snapshot</h3>
                <div className="dashboard-grid">
                  <div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Purchases Today</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{purchaseDashboard?.purchasesToday ?? 0}</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Amount Today</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>Rs {(purchaseDashboard?.purchaseAmountToday ?? 0).toFixed(2)}</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Drafts</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{purchaseDashboard?.draftPurchases ?? 0}</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Supplier Outstanding</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>Rs {(purchaseDashboard?.supplierOutstanding ?? 0).toFixed(2)}</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Purchases Due</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{purchaseDashboard?.purchasesDue ?? 0}</div>
                  </div>
                </div>
              </div>

              {/* Actions Section */}
              <div className="card-surface">
                <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.1rem' }}>Quick Retail Actions</h3>
                <div className="action-grid">
                  <div className="action-btn-placeholder disabled">➕ New POS Bill (Upcoming)</div>
                  <div className="action-btn-placeholder disabled">📦 Add Product (Upcoming)</div>
                  <div className="action-btn-placeholder disabled">🏢 Add Purchase (Upcoming)</div>
                  <div className="action-btn-placeholder disabled">👥 Add Customer (Upcoming)</div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="dashboard-grid">
              <LocalShopManager />
              {/* Form Input Card */}
              <div className="card-surface">
                <h3 style={{ margin: '0 0 1.25rem 0', fontSize: '1.15rem' }}>Update Profile Details</h3>
                <form onSubmit={handleSaveShopProfile} className="form-layout">
                  <div className="form-group">
                    <label htmlFor="settings-name">Shop Name *</label>
                    <input
                      id="settings-name"
                      type="text"
                      className={`form-input ${validationErrors.name ? 'form-input-error' : ''}`}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={submitting}
                    />
                    {validationErrors.name && <span className="form-error-msg" role="alert">{validationErrors.name}</span>}
                  </div>

                  <div className="form-group">
                    <label htmlFor="settings-phone">Contact Phone</label>
                    <input
                      id="settings-phone"
                      type="text"
                      className={`form-input ${validationErrors.phone ? 'form-input-error' : ''}`}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      disabled={submitting}
                    />
                    {validationErrors.phone && <span className="form-error-msg" role="alert">{validationErrors.phone}</span>}
                  </div>

                  <ShopAddressFields billing={address} shipping={shippingAddress} onBilling={setAddress}
                onShipping={setShippingAddress} disabled={submitting} />

                  <div className="form-group">
                    <label htmlFor="settings-gst">GST Number (Optional)</label>
                    <input
                      id="settings-gst"
                      type="text"
                      className={`form-input ${validationErrors.gstNumber ? 'form-input-error' : ''}`}
                      value={gstNumber}
                      onChange={(e) => setGstNumber(e.target.value)}
                      disabled={submitting}
                    />
                    {validationErrors.gstNumber && <span className="form-error-msg" role="alert">{validationErrors.gstNumber}</span>}
                  </div>

                  <div className="form-group">
                    <label htmlFor="settings-upi">Merchant UPI ID (Optional)</label>
                    <input
                      id="settings-upi"
                      type="text"
                      className="form-input"
                      value={merchantUpiId}
                      onChange={(e) => setMerchantUpiId(e.target.value)}
                      disabled={submitting}
                    />
                  </div>

                  <div className="form-group">
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={allowNegativeStockGlobally}
                        onChange={(e) => setAllowNegativeStockGlobally(e.target.checked)}
                        disabled={submitting}
                      />
                      <span>Allow Negative Stock Globally (ON/OFF)</span>
                    </label>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '4px' }}>
                      Products using Inherit Shop Setting can be sold below available stock when this is enabled.
                    </span>
                  </div>

                  <button type="submit" className="app-btn btn-primary" disabled={submitting}>
                    {submitting ? 'Saving Changes...' : 'Save Profile Changes'}
                  </button>
                </form>
              </div>

              {/* Informational Details Card */}
              <div className="card-surface" style={{ display: 'flex', flexDirection: 'column', justifySelf: 'stretch' }}>
                <h3 style={{ margin: '0 0 1.25rem 0', fontSize: '1.15rem' }}>Active Database Record</h3>
                {shop && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', flex: 1 }}>
                    <div className="info-row">
                      <span className="info-key">Shop ID</span>
                      <span className="info-val" style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>{shop.id}</span>
                    </div>
                    <div className="info-row">
                      <span className="info-key">Registered Name</span>
                      <span className="info-val">{shop.name}</span>
                    </div>
                    <div className="info-row">
                      <span className="info-key">Phone</span>
                      <span className="info-val">{shop.phone || 'Not Set'}</span>
                    </div>
                    <div className="info-row">
                      <span className="info-key">Address</span>
                      <span className="info-val">{shop.address || 'Not Set'}</span>
                    </div>
                    <div className="info-row">
                      <span className="info-key">GSTIN</span>
                      <span className="info-val">{shop.gstNumber || 'Not Set'}</span>
                    </div>
                    <div className="info-row">
                      <span className="info-key">Merchant UPI ID</span>
                      <span className="info-val">{shop.merchantUpiId || 'Not Set'}</span>
                    </div>
                    <div className="info-row">
                      <span className="info-key">Created At</span>
                      <span className="info-val">{new Date(shop.createdAt).toLocaleString()}</span>
                    </div>
                    <div className="info-row">
                      <span className="info-key">Last Connection Sync</span>
                      <span className="info-val" style={{ color: 'var(--color-success)' }}>{new Date(shop.updatedAt).toLocaleString()}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'products' && (
            <ProductModule onNavigateToImport={() => {
              setPreselectedImportType('PRODUCT');
              setActiveTab('import');
            }} />
          )}

          {activeTab === 'inventory' && (
            <InventoryModule onNavigateToImport={() => {
              setPreselectedImportType('OPENING_STOCK');
              setActiveTab('import');
            }} />
          )}

          {activeTab === 'purchases' && (
            <PurchaseModule />
          )}

          {activeTab === 'suppliers' && (
            <SupplierModule onNavigateToImport={() => {
              setPreselectedImportType('SUPPLIER');
              setActiveTab('import');
            }} />
          )}

          {activeTab === 'customers' && (
            <CustomerModule onNavigateToImport={()=>{setPreselectedImportType('CUSTOMER');setActiveTab('import');}} />
          )}

          {activeTab === 'billing' && shop && (
            <BillingModule shopId={shop.id} initialInvoiceId={resumeSalesInvoiceId} onInitialInvoiceLoaded={() => setResumeSalesInvoiceId(null)} />
          )}

          {activeTab === 'sales' && shop && (
            <SalesHistoryModule linkedInvoiceId={linkedInvoiceId} consumeLinkedInvoice={()=>setLinkedInvoiceId(undefined)} shopId={shop.id} invoiceWorkspace={!!onLogout} onNewInvoice={() => setActiveTab('billing')}
              onResume={(invoiceId) => { setResumeSalesInvoiceId(invoiceId); setActiveTab('billing'); }} onPrint={setPrintData} />
          )}
          {activeTab === 'sales-orders' && <SalesOrderModule onPos={() => setActiveTab('billing')} onInvoices={id=>{setLinkedInvoiceId(id);setActiveTab('sales');}} />}
          {activeTab === 'e-invoice' && <section className="card-surface">
            <h2>Coming Soon</h2><p>Online GST E-Invoice Integration</p>
          </section>}
          {activeTab === 'users' && <DmsUsersModule />}
          {activeTab === 'accounts' && <AccountsModule />}
          {activeTab === 'credit-notes' && <CommercialNotesModule key="credit" kind="CREDIT" />}
          {activeTab === 'debit-notes' && <CommercialNotesModule key="debit" kind="DEBIT" />}
          {activeTab === 'payments' && <BankingModule />}
          {activeTab === 'reports' && <ReportLayout report="sales" />}

          {activeTab === 'import' && (
            <BulkImportModule preselectedType={preselectedImportType} onClearPreselect={() => setPreselectedImportType(null)} />
          )}

          {activeTab === 'data-management' && (
            <DataManagementModule />
          )}

          {activeTab === 'expenses' && (
            <div className="coming-soon-container">
              <div className="coming-soon-logo">📦</div>
              <h3 style={{ fontSize: '1.4rem', color: 'white', margin: 0 }}>
                {activeTab.toUpperCase()} Module
              </h3>
              <p style={{ margin: 0, maxWidth: '380px' }}>
                Business parameters and workflows for this module are coming in the next phase of development.
              </p>
              <button type="button" className="app-btn btn-primary" disabled style={{ opacity: 0.6, marginTop: '0.5rem' }}>
                Action Disabled (Upcoming)
              </button>
            </div>
          )}
        </main>
      </div>

      {/* Toast Alert Portal */}
      {toast && (
        <div className={`toast-msg ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`} role="alert">
          <span>{toast.type === 'success' ? '✅' : '❌'}</span>
          <span style={{ fontWeight: 600 }}>{toast.message}</span>
        </div>
      )}
    </div>

      {printData && (
        <div className="printable-receipt-wrapper">
          <PrintableReceipt detail={printData.detail} shop={shop} customer={printData.customer} />
        </div>
      )}
    </>
  );
}

import StandardDashboard from './components/StandardDashboard';

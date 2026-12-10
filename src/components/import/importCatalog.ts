import { ImportDuplicatePolicy, ImportType } from '../../../shared/types/import';

export interface ImportCatalogItem {
  type: ImportType;
  section: 'Product Data' | 'Business Data' | 'Inventory and Configuration';
  title: string;
  description: string;
  iconKey:
    | 'package'
    | 'barcode'
    | 'tag'
    | 'book'
    | 'truck'
    | 'wallet'
    | 'boxes'
    | 'ruler'
    | 'percent';
}

export const IMPORT_LIMITS = {
  supportedFiles: 'CSV (.csv), Excel (.xlsx)',
  maxFileSize: '25 MB',
  maxRecords: '50,000 rows',
};

export const IMPORT_CATALOG: ImportCatalogItem[] = [
  // Product Data
  {
    type: 'PRODUCT',
    section: 'Product Data',
    title: 'Products',
    description: 'Import inventory items, SKUs, HSN codes, units, and base pricing.',
    iconKey: 'package',
  },
  {
    type: 'PRODUCT_BARCODE',
    section: 'Product Data',
    title: 'Product Barcodes',
    description: 'Link multiple EAN/UPC or custom barcodes to existing products.',
    iconKey: 'barcode',
  },
  {
    type: 'PRODUCT_PRICE',
    section: 'Product Data',
    title: 'Product Prices',
    description: 'Import price book rates, selling prices, and effective dates.',
    iconKey: 'tag',
  },
  {
    type: 'PRICE_BOOK',
    section: 'Product Data',
    title: 'Price Books',
    description: 'Create custom pricing tiers such as Wholesale, Retail, or Distributor.',
    iconKey: 'book',
  },
  // Business Data
  {type:'CUSTOMER',section:'Business Data',title:'Customers / Retailers',description:'Import customer master, addresses, GST and price book assignments.',iconKey:'book'},
  {
    type: 'SUPPLIER',
    section: 'Business Data',
    title: 'Suppliers',
    description: 'Import supplier directory, GSTIN, contact numbers, and addresses.',
    iconKey: 'truck',
  },
  {
    type: 'SUPPLIER_OPENING_BALANCE',
    section: 'Business Data',
    title: 'Supplier Opening Balance',
    description: 'Post initial supplier payable or advance opening balances.',
    iconKey: 'wallet',
  },
  // Inventory and Configuration
  {
    type: 'OPENING_STOCK',
    section: 'Inventory and Configuration',
    title: 'Opening Stock',
    description: 'Post initial stock quantities and unit costs via inventory transactions.',
    iconKey: 'boxes',
  },
  {
    type: 'UNIT',
    section: 'Inventory and Configuration',
    title: 'Units',
    description: 'Configure packaging units of measure such as PCS, KG, and BOX.',
    iconKey: 'ruler',
  },
  {
    type: 'TAX_RATE',
    section: 'Inventory and Configuration',
    title: 'GST & Tax',
    description: 'Import active GST slabs and tax percentage configurations.',
    iconKey: 'percent',
  },
];

export const IMPORT_SECTIONS: ('Product Data' | 'Business Data' | 'Inventory and Configuration')[] = [
  'Product Data',
  'Business Data',
  'Inventory and Configuration',
];

export const DUPLICATE_POLICIES: {
  value: ImportDuplicatePolicy;
  label: string;
  description: string;
}[] = [
  {
    value: 'SKIP_DUPLICATES',
    label: 'Skip existing records',
    description: 'Existing records matching the same code or key are left unchanged and skipped.',
  },
  {
    value: 'UPDATE_EXISTING',
    label: 'Update existing records',
    description: 'Existing matching records are updated with values from the uploaded file where supported.',
  },
  {
    value: 'FAIL_ON_DUPLICATE',
    label: 'Reject duplicate records',
    description: 'Flag duplicate rows as errors so you can review and fix them before importing.',
  },
];

export function formatImportTypeLabel(type: ImportType): string {
  return IMPORT_CATALOG.find((item) => item.type === type)?.title ?? type.replaceAll('_', ' ');
}

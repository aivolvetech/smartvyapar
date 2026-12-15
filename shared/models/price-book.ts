export interface PriceBook {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isDefault: boolean;
  isActive: boolean;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PriceBookPricePage {
  hasNext: boolean;
  items: {
    id: string; productName: string; productCode: string; unit: string;
    sellingPrice: number; wholesalePrice: number | null; mrp: number;
    effectiveFrom: string; effectiveTo: string | null; status: 'ACTIVE' | 'INACTIVE' | 'SCHEDULED' | 'EXPIRED';
  }[];
}

export interface NewPriceBookInput {name:string;code:string;description?:string;effectiveFrom?:string;effectiveTo?:string}
export interface PriceBookImportResult {rows:{row:number;priceBookCode:string;productCode:string;sellingPrice:number|null;error?:string}[]; imported:number;valid:boolean}

export interface PriceBookItemInput {bookId:string;productCode:string;sellingPrice:number;mrp:number;wholesalePrice?:number;effectiveFrom:string;effectiveTo?:string;replaceId?:string}

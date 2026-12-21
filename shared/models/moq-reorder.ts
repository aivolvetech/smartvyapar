export interface MoqProduct {
  productId: string; productCode: string; productName: string; unit: string;
  supplierId: string | null; supplierCode: string | null; supplierName: string | null;
  supplierSource?: 'BRANCH' | 'DEFAULT';
  stock: number; minimum: number | null; moq: number | null;
  shortage: number; orderQty: number; below: boolean;
}
export interface MoqReport { branchId: string; branchName: string; products: MoqProduct[]; suppliers?: {id:string; name:string; code:string}[]; canMap?: boolean }
export function moqQuantity(stock: number, minimum: number | null, moq: number | null) {
  const below = minimum !== null && stock < minimum;
  const shortage = below ? Math.max(0, minimum! - stock) : 0;
  return { below, shortage, orderQty: below ? Math.max(shortage, moq ?? 0) : 0 };
}
export type MoqRequest = { action: 'read' } | { action: 'map'; branchId:string; productIds:string[]; mode:'BRANCH'|'DEFAULT'; supplierId:string|null } | { action: 'export'; supplierId: string | null; branchId: string; search: string };
export function matchingMoq(products: MoqProduct[], supplierId: string | null, search: string) {
  const q = search.trim().toLowerCase();
  return products.filter(p => p.below && (supplierId === null || (p.supplierId ?? '') === supplierId) &&
    (!q || (p.productName + ' ' + p.productCode).toLowerCase().includes(q)));
}

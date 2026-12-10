import { normalizeStr, ProductRepository } from '../../database/repositories/product.repository';
import { normalizeSupplierText, SupplierRepository } from '../../database/repositories/supplier.repository';
import { getDatabaseConnection } from '../../database/database-connection';
export const normalizeProductCode = (value: unknown) => normalizeStr(String(value ?? ''));
export const optionalImportText = (value: unknown): string | undefined => String(value ?? '').trim() || undefined;
export function productCodeCollisions(): Map<string, string[]> {
  const rows = getDatabaseConnection().prepare('SELECT productCode FROM Product').all() as {productCode:string}[];
  const groups = new Map<string,string[]>();
  for (const row of rows) {
    const key=normalizeProductCode(row.productCode);
    groups.set(key,[...(groups.get(key) ?? []),row.productCode]);
  }
  return new Map([...groups].filter(([,codes])=>codes.length>1));
}
export function assertNoProductCodeCollisions(): void {
  const collisions=productCodeCollisions();
  if(collisions.size) throw new Error('Existing product code collisions; resolve manually without merging history: '+[...collisions.values()].map(c=>c.join(' / ')).join('; '));
}
export function resolveImportedProduct(code: unknown) {
  const key=normalizeProductCode(code);
  const repo=new ProductRepository();
  const found=repo.findByNormalizedCode(key);
  // Legacy rows with a stale normalized value must not cause an accidental insert.
  const rows=getDatabaseConnection().prepare('SELECT id, productCode FROM Product').all() as {id:string;productCode:string}[];
  const matches=rows.filter(r=>normalizeProductCode(r.productCode)===key);
  if(matches.length>1) throw new Error('Ambiguous existing Product Code: '+matches.map(r=>r.productCode).join(' / '));
  if(matches.length===1) return repo.findById(matches[0].id);
  if(found) throw new Error('Existing normalized Product Code is inconsistent. Review master data.');
  return null;
}
export function importedProductFields(hsn: unknown, supplier: unknown) {
  const hsnSacCode=optionalImportText(hsn);
  if(hsnSacCode && hsnSacCode.length>20) throw new Error('HSN/SAC Code cannot exceed 20 characters.');
  const code=optionalImportText(supplier);
  const match=code?new SupplierRepository().findByNormalizedCode(normalizeSupplierText(code)):null;
  if(code&&!match)throw new Error('Tagged Supplier Code "'+code+'" does not exist in Supplier Master.');
  return {hsnSacCode,defaultSupplierId:match?.id};
}

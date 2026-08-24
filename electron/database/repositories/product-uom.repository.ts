import crypto from 'crypto';
import { getDatabaseConnection } from '../database-connection';
import { ProductUOM, CreateProductUOMInput, UpdateProductUOMInput } from '../../../shared/models/product-uom';
import { RepositoryError } from './repository-errors';

function mapRow(row: any): ProductUOM {
  return {
    id: row.id,
    productId: row.productId,
    uomId: row.uomId,
    conversionFactor: Number(row.conversionFactor),
    isBaseUOM: Boolean(row.isBaseUOM),
    purchaseAllowed: Boolean(row.purchaseAllowed),
    salesAllowed: Boolean(row.salesAllowed),
    isActive: Boolean(row.isActive),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export class ProductUOMRepository {
  public listByProduct(productId: string, activeOnly = false): ProductUOM[] {
    try {
      const db = getDatabaseConnection();
      const sql = activeOnly
        ? 'SELECT * FROM ProductUOM WHERE productId = ? AND isActive = 1 ORDER BY isBaseUOM DESC, conversionFactor ASC'
        : 'SELECT * FROM ProductUOM WHERE productId = ? ORDER BY isBaseUOM DESC, conversionFactor ASC';
      const rows = db.prepare(sql).all(productId) as any[];
      return rows.map(mapRow);
    } catch (err: any) {
      throw new RepositoryError(`Failed to list ProductUOMs: ${err.message}`);
    }
  }

  public findById(id: string): ProductUOM | null {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare('SELECT * FROM ProductUOM WHERE id = ?').get(id);
      return row ? mapRow(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to find ProductUOM by id: ${err.message}`);
    }
  }

  public findByProductAndUom(productId: string, uomId: string): ProductUOM | null {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare('SELECT * FROM ProductUOM WHERE productId = ? AND uomId = ?').get(productId, uomId);
      return row ? mapRow(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to find ProductUOM by product and uom: ${err.message}`);
    }
  }

  public create(input: CreateProductUOMInput): ProductUOM {
    try {
      const db = getDatabaseConnection();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO ProductUOM (
          id, productId, uomId, conversionFactor, isBaseUOM,
          purchaseAllowed, salesAllowed, isActive, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.productId,
        input.uomId,
        input.conversionFactor,
        input.isBaseUOM ? 1 : 0,
        input.purchaseAllowed !== false ? 1 : 0,
        input.salesAllowed !== false ? 1 : 0,
        input.isActive !== false ? 1 : 0,
        now,
        now
      );
      return this.findById(id)!;
    } catch (err: any) {
      throw new RepositoryError(`Failed to create ProductUOM: ${err.message}`);
    }
  }

  public update(id: string, input: UpdateProductUOMInput): ProductUOM {
    try {
      const db = getDatabaseConnection();
      const existing = this.findById(id);
      if (!existing) throw new RepositoryError(`ProductUOM not found: ${id}`);
      const now = new Date().toISOString();

      const conversionFactor = input.conversionFactor !== undefined ? input.conversionFactor : existing.conversionFactor;
      const isBaseUOM        = input.isBaseUOM !== undefined ? input.isBaseUOM : existing.isBaseUOM;
      const purchaseAllowed  = input.purchaseAllowed !== undefined ? input.purchaseAllowed : existing.purchaseAllowed;
      const salesAllowed     = input.salesAllowed !== undefined ? input.salesAllowed : existing.salesAllowed;
      const isActive         = input.isActive !== undefined ? input.isActive : existing.isActive;

      db.prepare(`
        UPDATE ProductUOM
        SET conversionFactor=?, isBaseUOM=?, purchaseAllowed=?, salesAllowed=?, isActive=?, updatedAt=?
        WHERE id=?
      `).run(
        conversionFactor,
        isBaseUOM ? 1 : 0,
        purchaseAllowed ? 1 : 0,
        salesAllowed ? 1 : 0,
        isActive ? 1 : 0,
        now,
        id
      );
      return this.findById(id)!;
    } catch (err: any) {
      throw new RepositoryError(`Failed to update ProductUOM: ${err.message}`);
    }
  }

  public deleteByProduct(productId: string): void {
    try {
      const db = getDatabaseConnection();
      db.prepare('DELETE FROM ProductUOM WHERE productId = ?').run(productId);
    } catch (err: any) {
      throw new RepositoryError(`Failed to delete ProductUOMs: ${err.message}`);
    }
  }

  public isUomUsed(uomId: string): boolean {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare('SELECT count(*) as c FROM ProductUOM WHERE uomId = ?').get(uomId) as { c: number };
      return row.c > 0;
    } catch (err: any) {
      throw new RepositoryError(`Failed to check ProductUOM references: ${err.message}`);
    }
  }
}

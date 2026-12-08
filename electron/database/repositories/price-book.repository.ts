import { getDatabaseConnection } from '../database-connection';
import { PriceBook, PriceBookPricePage } from '../../../shared/models/price-book';
import { mapRowToPriceBook } from './row-mappers/price-book.mapper';
import { RepositoryError } from './repository-errors';

export const DEFAULT_PRICE_BOOK_ID = 'pricebook-default';

export class PriceBookRepository {
  public list(): PriceBook[] {
    return getDatabaseConnection().prepare('SELECT * FROM PriceBook ORDER BY isDefault DESC, isActive DESC, name COLLATE NOCASE')
      .all().map(mapRowToPriceBook);
  }

  public prices(id: string, search: string, page: number): PriceBookPricePage {
    if (typeof id !== 'string' || typeof search !== 'string' || !Number.isInteger(page) || page < 1 || page > 1_000_000) {
      throw new Error('Invalid price book filter.');
    }
    const pageSize = 25;
    const today = new Date().toISOString().slice(0, 10);
    const items = getDatabaseConnection().prepare(`
      SELECT pp.id, p.name AS productName, p.productCode, u.shortName AS unit,
        pp.sellingPrice, pp.wholesalePrice, pp.mrp, pp.effectiveFrom, pp.effectiveTo,
        CASE WHEN pp.isActive = 0 OR p.isActive = 0 THEN 'INACTIVE'
          WHEN pp.effectiveFrom > @today THEN 'SCHEDULED'
          WHEN pp.effectiveTo < @today THEN 'EXPIRED' ELSE 'ACTIVE' END AS status
      FROM ProductPrice pp JOIN Product p ON p.id = pp.productId
      JOIN UnitOfMeasure u ON u.id = COALESCE(pp.uomId, p.primaryUnitId)
      WHERE pp.priceBookId = @id AND (p.name LIKE @search ESCAPE '!' OR p.productCode LIKE @search ESCAPE '!')
      ORDER BY p.name COLLATE NOCASE, p.productCode, u.shortName, pp.effectiveFrom DESC, pp.id
      LIMIT @limit OFFSET @offset`).all({
      id, today, search: '%' + search.trim().replace(/[!%_]/g, '!$&') + '%',
      limit: pageSize + 1, offset: (page - 1) * pageSize,
    }) as PriceBookPricePage['items'];
    return { items: items.slice(0, pageSize), hasNext: items.length > pageSize };
  }

  public getDefault(): PriceBook {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare('SELECT * FROM PriceBook WHERE isDefault = 1 AND isActive = 1 LIMIT 1').get();
      if (!row) throw new RepositoryError('Default PriceBook not found. Database may need seeding.');
      return mapRowToPriceBook(row);
    } catch (err: any) {
      throw new RepositoryError(`Failed to get default price book: ${err.message}`);
    }
  }

  public findById(id: string): PriceBook | null {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare('SELECT * FROM PriceBook WHERE id = ?').get(id);
      return row ? mapRowToPriceBook(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to find price book: ${err.message}`);
    }
  }
}

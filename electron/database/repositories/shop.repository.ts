import crypto from 'crypto';
import type Database from 'better-sqlite3-multiple-ciphers';
import { getDatabaseConnection } from '../database-connection';
import { Shop, CreateShopInput, UpdateShopInput } from '../../../shared/models/shop';
import { mapRowToShop } from './row-mappers/shop.mapper';
import { RepositoryError } from './repository-errors';
import { BranchRepository } from './branch.repository';

export class ShopRepository {
  constructor(private readonly database?: Database.Database) {}

  private get db() { return this.database ?? getDatabaseConnection(); }
  public getShop(): Shop | null {
    try {
      const db = this.db;
      const row = db.prepare('SELECT * FROM Shop ORDER BY rowid LIMIT 1').get();
      if (!row) return null;
      return mapRowToShop(row);
    } catch (err: any) {
      throw new RepositoryError(`Failed to fetch shop: ${err.message || String(err)}`);
    }
  }

  public shopExists(): boolean {
    try {
      const db = this.db;
      const row = db.prepare('SELECT count(*) as count FROM Shop').get() as { count: number };
      return row.count > 0;
    } catch (err: any) {
      throw new RepositoryError(`Failed to check shop existence: ${err.message || String(err)}`);
    }
  }

  public createShop(input: CreateShopInput): Shop {
    try {
      const db = this.db;
      const id = crypto.randomUUID();
      // SQLite store datetime as string or milliseconds. We will use ISO string formats.
      const nowStr = new Date().toISOString();

      const billingAddress = input.billingAddress !== undefined ? input.billingAddress : input.address;
      return db.transaction(() => {
        db.prepare(`
          INSERT INTO Shop (id, name, phone, address, billingAddress, shippingAddress, gstNumber, merchantUpiId, allowNegativeStockGlobally, createdAt, updatedAt, companyProfile)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          input.name,
          input.phone || null,
          billingAddress || null,
          billingAddress || null,
          input.shippingAddress || null,
          input.gstNumber || null,
          input.merchantUpiId || null,
          input.allowNegativeStockGlobally ? 1 : 0,
          nowStr,
          nowStr,
          input.companyProfile ? JSON.stringify(input.companyProfile) : null
        );

        new BranchRepository(db).ensureMainBranchForShop(id);
        const row = db.prepare('SELECT * FROM Shop WHERE id = ?').get(id);
        return mapRowToShop(row);
      })();
    } catch (err: any) {
      throw new RepositoryError(`Failed to create shop: ${err.message || String(err)}`);
    }
  }

  public updateShop(input: UpdateShopInput): Shop {
    try {
      const db = this.db;
      const existing = this.getShop();
      if (!existing) {
        throw new RepositoryError('No shop exists to update.');
      }

      const nowStr = new Date().toISOString();
      const name = input.name !== undefined ? input.name : existing.name;
      const phone = input.phone !== undefined ? input.phone : existing.phone;
      const billingAddress = input.billingAddress !== undefined ? input.billingAddress
        : input.address !== undefined ? input.address : existing.billingAddress;
      const shippingAddress = input.shippingAddress !== undefined ? input.shippingAddress : existing.shippingAddress;
      const gstNumber = input.gstNumber !== undefined ? input.gstNumber : existing.gstNumber;
      const merchantUpiId = input.merchantUpiId !== undefined ? input.merchantUpiId : existing.merchantUpiId;
      const allowNegativeStockGlobally = input.allowNegativeStockGlobally !== undefined ? input.allowNegativeStockGlobally : existing.allowNegativeStockGlobally;
      const freightEnabled = input.freightEnabled !== undefined ? input.freightEnabled : (existing.freightEnabled ?? true);
      const freightTaxTreatment = input.freightTaxTreatment !== undefined ? input.freightTaxTreatment : (existing.freightTaxTreatment ?? 'INCLUDED_IN_GOODS');
      const freightSacCode = input.freightSacCode !== undefined ? input.freightSacCode : (existing.freightSacCode ?? '996511');
      const freightUom = input.freightUom !== undefined ? input.freightUom : (existing.freightUom ?? 'SER');
      const freightGstRate = input.freightGstRate !== undefined ? input.freightGstRate : (existing.freightGstRate ?? 0);

      db.prepare(`
        UPDATE Shop
        SET name = ?, phone = ?, address = ?, billingAddress = ?, shippingAddress = ?, gstNumber = ?, merchantUpiId = ?, allowNegativeStockGlobally = ?,
            freightEnabled = ?, freightTaxTreatment = ?, freightSacCode = ?, freightUom = ?, freightGstRate = ?, updatedAt = ?, companyProfile = COALESCE(?, companyProfile)
        WHERE id = ?
      `).run(
        name,
        phone || null,
        billingAddress || null,
        billingAddress || null,
        shippingAddress || null,
        gstNumber || null,
        merchantUpiId || null,
        allowNegativeStockGlobally ? 1 : 0,
        freightEnabled ? 1 : 0,
        freightTaxTreatment,
        freightSacCode,
        freightUom,
        freightGstRate,
        nowStr,
        input.companyProfile ? JSON.stringify(input.companyProfile) : null,
        existing.id
      );

      const row = db.prepare('SELECT * FROM Shop WHERE id = ?').get(existing.id);
      return mapRowToShop(row);
    } catch (err: any) {
      throw new RepositoryError(`Failed to update shop: ${err.message || String(err)}`);
    }
  }
}

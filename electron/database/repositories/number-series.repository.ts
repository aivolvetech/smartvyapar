import crypto from 'crypto';
import { getDatabaseConnection } from '../database-connection';

export interface NumberSeriesConfig {
  id: string;
  shopId: string;
  documentType: string;
  prefix: string;
  separator: string;
  includeFy: boolean;
  fyOverride: string | null;
  paddingLength: number;
  nextNumber: number;
  preview: string;
  financialYearStartMonth?: number;
}

export function computeIndianFyCode(dateStr?: string, startMonth = 4): string {
  const date = dateStr ? new Date(dateStr) : new Date();
  const year = Number.isFinite(date.getTime()) ? date.getUTCFullYear() : new Date().getFullYear();
  const month = Number.isFinite(date.getTime()) ? date.getUTCMonth() + 1 : new Date().getMonth() + 1;
  const startYear = month >= startMonth ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
}

export function formatSeriesNumber(
  config: Pick<NumberSeriesConfig, 'prefix' | 'separator' | 'includeFy' | 'fyOverride' | 'paddingLength' | 'financialYearStartMonth'>,
  sequenceNumber: number,
  dateStr?: string,
): string {
  const parts: string[] = [];
  if (config.prefix) parts.push(config.prefix);
  if (config.includeFy) parts.push(config.fyOverride || computeIndianFyCode(dateStr, config.financialYearStartMonth));
  parts.push(String(Math.max(1, sequenceNumber)).padStart(config.paddingLength, '0'));
  return parts.join(config.separator);
}

export class NumberSeriesRepository {
  private financialYearStartMonth(shopId: string): number {
    const result = getDatabaseConnection().prepare('SELECT companyProfile FROM Shop WHERE id = ?')
      .get(shopId) as { companyProfile: string | null } | undefined;
    const month = result?.companyProfile ? JSON.parse(result.companyProfile).financialYearStartMonth : undefined;
    return Number.isInteger(month) && month >= 1 && month <= 12 ? month : 4;
  }

  public get(shopId: string, documentType = 'SALES_INVOICE'): NumberSeriesConfig {
    const db = getDatabaseConnection();
    const row = db
      .prepare('SELECT * FROM NumberSeriesConfig WHERE shopId = ? AND documentType = ?')
      .get(shopId, documentType) as any | undefined;

    if (!row) {
      const defaults: NumberSeriesConfig = {
        id: 'default',
        shopId,
        documentType,
        prefix: 'INPA',
        separator: '/',
        includeFy: true,
        fyOverride: null,
        paddingLength: 5,
        nextNumber: 1,
        preview: '',
        financialYearStartMonth: this.financialYearStartMonth(shopId),
      };
      defaults.preview = formatSeriesNumber(defaults, defaults.nextNumber);
      return defaults;
    }

    const cfg: NumberSeriesConfig = {
      id: row.id,
      shopId: row.shopId,
      documentType: row.documentType,
      prefix: row.prefix,
      separator: row.separator ?? '/',
      includeFy: Boolean(row.includeFy),
      fyOverride: row.fyOverride || null,
      paddingLength: Number(row.paddingLength) || 5,
      nextNumber: Number(row.nextNumber) || 1,
      preview: '',
      financialYearStartMonth: this.financialYearStartMonth(shopId),
    };
    cfg.preview = formatSeriesNumber(cfg, cfg.nextNumber);
    return cfg;
  }

  public save(
    shopId: string,
    input: {
      documentType?: string;
      prefix: string;
      separator: string;
      includeFy: boolean;
      fyOverride?: string | null;
      paddingLength: number;
      nextNumber: number;
    },
  ): NumberSeriesConfig {
    const documentType = input.documentType || 'SALES_INVOICE';
    const prefix = input.prefix.trim().toUpperCase();
    const separator = input.separator ?? '/';
    const fyOverride = input.fyOverride?.trim() || null;
    const paddingLength = Math.min(8, Math.max(3, Math.floor(Number(input.paddingLength) || 5)));
    const nextNumber = Math.max(1, Math.floor(Number(input.nextNumber) || 1));

    if (!prefix || !/^[A-Z0-9]{1,8}$/.test(prefix)) {
      throw new Error('Prefix must be 1 to 8 alphanumeric characters (e.g. INPA).');
    }
    if (separator.length > 1 || !/^[\/\-]?$/.test(separator)) {
      throw new Error('Separator must be "/", "-", or empty.');
    }
    if (fyOverride && !/^[A-Z0-9]{2,6}$/i.test(fyOverride)) {
      throw new Error('Financial year code must be 2 to 6 alphanumeric characters (e.g. 2526).');
    }

    const preview = formatSeriesNumber(
      { prefix, separator, includeFy: input.includeFy, fyOverride, paddingLength, financialYearStartMonth: this.financialYearStartMonth(shopId) },
      nextNumber,
    );
    if (preview.length > 18) {
      throw new Error(`Formatted invoice number "${preview}" exceeds 18 characters.`);
    }

    const db = getDatabaseConnection();
    const now = new Date().toISOString();
    const existing = db
      .prepare('SELECT id FROM NumberSeriesConfig WHERE shopId = ? AND documentType = ?')
      .get(shopId, documentType) as { id: string } | undefined;

    if (existing) {
      db.prepare(`
        UPDATE NumberSeriesConfig
        SET prefix = ?, separator = ?, includeFy = ?, fyOverride = ?, paddingLength = ?, nextNumber = ?, updatedAt = ?
        WHERE id = ?
      `).run(prefix, separator, input.includeFy ? 1 : 0, fyOverride, paddingLength, nextNumber, now, existing.id);
    } else {
      db.prepare(`
        INSERT INTO NumberSeriesConfig (id, shopId, documentType, prefix, separator, includeFy, fyOverride, paddingLength, nextNumber, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), shopId, documentType, prefix, separator, input.includeFy ? 1 : 0, fyOverride, paddingLength, nextNumber, now);
    }
    return this.get(shopId, documentType);
  }

  public nextFormattedNumber(shopId: string, documentType = 'SALES_INVOICE', dateStr?: string): string {
    const db = getDatabaseConnection();
    const current = this.get(shopId, documentType);
    const now = new Date().toISOString();
    const seq = current.nextNumber;
    const formatted = formatSeriesNumber(current, seq, dateStr);

    const existing = db
      .prepare('SELECT id FROM NumberSeriesConfig WHERE shopId = ? AND documentType = ?')
      .get(shopId, documentType) as { id: string } | undefined;

    if (existing) {
      db.prepare('UPDATE NumberSeriesConfig SET nextNumber = nextNumber + 1, updatedAt = ? WHERE id = ?').run(now, existing.id);
    } else {
      db.prepare(`
        INSERT INTO NumberSeriesConfig (id, shopId, documentType, prefix, separator, includeFy, fyOverride, paddingLength, nextNumber, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        shopId,
        documentType,
        current.prefix,
        current.separator,
        current.includeFy ? 1 : 0,
        current.fyOverride,
        current.paddingLength,
        seq + 1,
        now,
      );
    }

    return formatted;
  }
}

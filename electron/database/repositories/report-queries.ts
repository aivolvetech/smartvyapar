import type { ReportColumn, ReportMetric } from '../../../shared/models/report-workspace';

export interface ReportQuery {
  sql: string;
  columns: ReportColumn[];
  defaultSort: string;
  note?: string;
  totalPredicate?: string;
  metrics?: { sql: string; fields: { key: string; label: string; format: ReportMetric['format'] }[] };
}

export const column = (key: string, label: string): ReportColumn => ({ key, label });
export const money = (key: string, label: string, total = true): ReportColumn => ({ key, label, format: 'money', total });
export const qty = (key: string, label: string, total = false): ReportColumn => ({ key, label, format: 'quantity', total });
export const document = (label: string): ReportColumn => ({ key: 'document', label, document: true });
export const status: ReportColumn = { key: 'status', label: 'Status', format: 'status' };
export const cashMetric = (key: string, label: string) => ({ key, label, format: 'money' as const });
export const countMetric = (key: string, label: string) => ({ key, label, format: 'quantity' as const });
export const sum = (field: string) => `ROUND(SUM(ROUND((${field}) * 100)), 0) / 100.0`;
export const dateRange = (field: string) => `(@dateFrom IS NULL OR ${field} >= @dateFrom)
  AND (@dateTo IS NULL OR ${field} < date(@dateTo, '+1 day'))`;
export const search = (...fields: string[]) =>
  `(@search = '' OR instr(lower(${fields.map((field) => `COALESCE(${field}, '')`).join(" || ' ' || ")}), lower(@search)) > 0)`;
export const matches = (field: string, param: 'party' | 'salesperson' | 'paymentMode') =>
  `(@${param} = '' OR instr(lower(COALESCE(${field}, '')),lower(@${param})) > 0)`;
export const salesperson = "COALESCE(NULLIF(TRIM(o.salesperson), ''), 'Unassigned')";


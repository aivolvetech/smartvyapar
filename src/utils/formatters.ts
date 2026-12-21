const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * Formats an amount in Indian Rupees using consistent locale grouping.
 */
export function formatINR(amount: number | null | undefined): string {
  const num = Number(amount ?? 0);
  return num.toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
}

/**
 * Parses a SQLite UTC timestamp or ISO string into a Date without double timezone conversion.
 * SQLite datetime('now') / CURRENT_TIMESTAMP produces 'YYYY-MM-DD HH:MM:SS' (UTC without 'Z').
 */
export function parseUtcTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Date-only values must not be shifted across timezones.
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  // SQLite UTC format: 'YYYY-MM-DD HH:MM:SS' (optional fractional seconds, no timezone suffix)
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
    const isoUtc = `${trimmed.replace(' ', 'T')}Z`;
    const dt = new Date(isoUtc);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  // ISO with explicit 'Z' or '+HH:MM' / '-HH:MM' offset
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Formats a date or timestamp as 'DD MMM YYYY' (e.g. '09 Dec 2026').
 * Date-only business fields ('YYYY-MM-DD') are never timezone-shifted.
 */
export function formatDateDisplay(value: string | null | undefined, timeZone?: string): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const month = MONTHS[m - 1];
    if (!month) return trimmed;
    return `${String(d).padStart(2, '0')} ${month} ${y}`;
  }

  const dt = parseUtcTimestamp(trimmed);
  if (!dt) return trimmed;

  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(dt);

  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  return day && month && year ? `${day} ${month} ${year}` : trimmed;
}

/**
 * Formats a UTC/ISO timestamp into the user's local timezone (or configured company timezone)
 * as 'DD MMM YYYY, hh:mm:ss A' (e.g. '09 Dec 2026, 09:41:26 AM').
 */
export function formatDateTimeDisplay(value: string | null | undefined, timeZone?: string): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return formatDateDisplay(trimmed, timeZone);
  }

  const dt = parseUtcTimestamp(trimmed);
  if (!dt) return trimmed;

  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(dt);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = get('day');
  const month = get('month');
  const year = get('year');
  const hour = get('hour');
  const minute = get('minute');
  const second = get('second');
  const dayPeriod = get('dayPeriod').toUpperCase();
  if (!day || !month || !year || !hour || !minute) return trimmed;
  return `${day} ${month} ${year}, ${hour}:${minute}:${second || '00'} ${dayPeriod}`.trim();
}

/** Compact INR for dashboard tiles/axes; retain exact formatINR for details and exports. */
export function formatCompactINR(amount:number):string {
  const n=Math.abs(amount);
  if(n>=1e7)return (amount/1e7).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2})+' Cr';
  if(n>=1e5)return (amount/1e5).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2})+' L';
  if(n>=1e3)return (amount/1e3).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2})+' K';
  return formatINR(amount);
}

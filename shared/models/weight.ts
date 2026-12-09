export const WEIGHT_UNITS = ['KG', 'G', 'L', 'ML'] as const;
export type WeightUnit = typeof WEIGHT_UNITS[number];

export interface LineWeight {
  weight?: number | null;
  weightUnit?: WeightUnit | null;
}

export function validateWeight(weight: unknown, unit: unknown): void {
  if (weight != null && (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0)) {
    throw new Error('Weight must be a non-negative number.');
  }
  if (unit != null && !WEIGHT_UNITS.some((value) => unit === value)) {
    throw new Error('Weight Unit must be KG, G, L or ML.');
  }
}

export function parseImportedWeight(weight: unknown, unit: unknown) {
  const value = weight == null || (typeof weight === 'string' && !weight.trim()) ? undefined
    : typeof weight === 'number' || typeof weight === 'string' ? Number(weight) : NaN;
  const weightUnit = unit == null ? undefined : String(unit).trim().toUpperCase() || undefined;
  validateWeight(value, weightUnit);
  return { weight: value, weightUnit: weightUnit as WeightUnit | undefined };
}

export function calculateLineWeight(product: LineWeight, baseQuantity: number): LineWeight {
  const weight = (product.weight ?? 0) * baseQuantity;
  return Number.isFinite(weight) && weight > 0
    ? { weight, weightUnit: product.weightUnit ?? 'KG' }
    : { weight: null, weightUnit: null };
}

const weightNumber = new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 12 });

export function formatWeight(line: LineWeight): string {
  return line.weight && line.weightUnit ? `${weightNumber.format(line.weight)} ${line.weightUnit}` : '—';
}

export function formatTotalWeight(lines: LineWeight[]): string {
  const totals = new Map<WeightUnit, number>();
  for (const { weight, weightUnit } of lines) {
    if (!weight || !weightUnit) continue;
    const unit = weightUnit === 'G' ? 'KG' : weightUnit === 'ML' ? 'L' : weightUnit;
    const amount = unit === weightUnit ? weight : weight / 1000;
    totals.set(unit, (totals.get(unit) ?? 0) + amount);
  }
  return Array.from(totals, ([weightUnit, weight]) => formatWeight({ weight, weightUnit })).join(' + ');
}

export type FreightTaxTreatment = 'INCLUDED_IN_GOODS' | 'SEPARATE_SERVICE' | 'EXEMPT';

export interface FreightConfig {
  freightEnabled: boolean;
  freightTaxTreatment: FreightTaxTreatment;
  freightSacCode: string;
  freightUom: string;
  freightGstRate: number;
}

export const DEFAULT_FREIGHT_CONFIG: FreightConfig = {
  freightEnabled: true,
  freightTaxTreatment: 'INCLUDED_IN_GOODS',
  freightSacCode: '996511',
  freightUom: 'SER',
  freightGstRate: 0,
};

export interface HsnLineInput {
  hsnSac: string;
  gstRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount: number;
}

export interface HsnSummaryRow {
  hsnSac: string;
  gstRate: number;
  treatmentLabel: string;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface FreightAllocationResult {
  freightAmount: number;
  freightTaxTreatment: FreightTaxTreatment;
  freightSacCode: string | null;
  freightUom: string | null;
  freightGstRate: number;
  freightCgstAmount: number;
  freightSgstAmount: number;
  freightIgstAmount: number;
  freightTaxAmount: number;
  allocatedByGroupIndex: { taxableDelta: number; cgstDelta: number; sgstDelta: number; igstDelta: number }[];
}

const toPaise = (v: number) => Math.round((Number(v) || 0) * 100);
const fromPaise = (p: number) => Math.round(p) / 100;

/**
 * Single authoritative Freight & Tax calculation helper.
 * Supports:
 * 1. INCLUDED_IN_GOODS: Allocates freight proportionally across product tax groups and taxes at each group's GST rate.
 * 2. SEPARATE_SERVICE: Taxes freight separately using configured SAC, UOM, and GST rate.
 * 3. EXEMPT: Includes freight in total with 0% GST.
 */
export function calculateFreightAllocation(params: {
  freightAmount: number;
  config: FreightConfig;
  isInterstate: boolean;
  lines: HsnLineInput[];
}): FreightAllocationResult {
  const freightPaise = toPaise(params.freightAmount);
  if (freightPaise < 0) {
    throw new Error('Freight amount cannot be negative.');
  }
  if (freightPaise === 0) {
    return {
      freightAmount: 0,
      freightTaxTreatment: params.config.freightTaxTreatment,
      freightSacCode: params.config.freightSacCode || null,
      freightUom: params.config.freightUom || null,
      freightGstRate: params.config.freightGstRate || 0,
      freightCgstAmount: 0,
      freightSgstAmount: 0,
      freightIgstAmount: 0,
      freightTaxAmount: 0,
      allocatedByGroupIndex: params.lines.map(() => ({ taxableDelta: 0, cgstDelta: 0, sgstDelta: 0, igstDelta: 0 })),
    };
  }

  if (!params.config.freightEnabled) {
    throw new Error('Freight charges are currently disabled in Invoice Settings.');
  }

  const treatment = params.config.freightTaxTreatment;
  if (treatment === 'EXEMPT') {
    return {
      freightAmount: fromPaise(freightPaise),
      freightTaxTreatment: 'EXEMPT',
      freightSacCode: params.config.freightSacCode || null,
      freightUom: params.config.freightUom || null,
      freightGstRate: 0,
      freightCgstAmount: 0,
      freightSgstAmount: 0,
      freightIgstAmount: 0,
      freightTaxAmount: 0,
      allocatedByGroupIndex: params.lines.map(() => ({ taxableDelta: 0, cgstDelta: 0, sgstDelta: 0, igstDelta: 0 })),
    };
  }

  if (treatment === 'SEPARATE_SERVICE') {
    const sac = (params.config.freightSacCode || '').trim();
    const uom = (params.config.freightUom || '').trim();
    const rate = Number(params.config.freightGstRate);
    if (!sac || !uom || !Number.isFinite(rate) || rate < 0 || rate > 28) {
      throw new Error('Configure Freight SAC, UOM, and GST Rate in Invoice Settings before charging separate service freight.');
    }
    const taxPaise = Math.round((freightPaise * rate) / 100);
    const cgstPaise = params.isInterstate ? 0 : Math.round(taxPaise / 2);
    const sgstPaise = params.isInterstate ? 0 : taxPaise - cgstPaise;
    const igstPaise = params.isInterstate ? taxPaise : 0;
    return {
      freightAmount: fromPaise(freightPaise),
      freightTaxTreatment: 'SEPARATE_SERVICE',
      freightSacCode: sac,
      freightUom: uom,
      freightGstRate: rate,
      freightCgstAmount: fromPaise(cgstPaise),
      freightSgstAmount: fromPaise(sgstPaise),
      freightIgstAmount: fromPaise(igstPaise),
      freightTaxAmount: fromPaise(cgstPaise + sgstPaise + igstPaise),
      allocatedByGroupIndex: params.lines.map(() => ({ taxableDelta: 0, cgstDelta: 0, sgstDelta: 0, igstDelta: 0 })),
    };
  }

  // INCLUDED_IN_GOODS: proportional allocation across product lines
  if (params.lines.length === 0) {
    throw new Error('Add at least one product line before applying freight included in goods value.');
  }

  const totalTaxablePaise = params.lines.reduce((sum, l) => sum + toPaise(l.taxableAmount), 0);
  let remaining = freightPaise;
  let totalCgstPaise = 0;
  let totalSgstPaise = 0;
  let totalIgstPaise = 0;

  const allocatedByGroupIndex = params.lines.map((line, index) => {
    const isLast = index === params.lines.length - 1;
    const sharePaise = isLast
      ? remaining
      : totalTaxablePaise > 0
        ? Math.round((freightPaise * toPaise(line.taxableAmount)) / totalTaxablePaise)
        : Math.round(freightPaise / params.lines.length);
    remaining -= sharePaise;

    const rate = Number(line.gstRate || 0);
    const taxPaise = Math.round((sharePaise * rate) / 100);
    const cgstPaise = params.isInterstate ? 0 : Math.round(taxPaise / 2);
    const sgstPaise = params.isInterstate ? 0 : taxPaise - cgstPaise;
    const igstPaise = params.isInterstate ? taxPaise : 0;

    totalCgstPaise += cgstPaise;
    totalSgstPaise += sgstPaise;
    totalIgstPaise += igstPaise;

    return {
      taxableDelta: fromPaise(sharePaise),
      cgstDelta: fromPaise(cgstPaise),
      sgstDelta: fromPaise(sgstPaise),
      igstDelta: fromPaise(igstPaise),
    };
  });

  return {
    freightAmount: fromPaise(freightPaise),
    freightTaxTreatment: 'INCLUDED_IN_GOODS',
    freightSacCode: params.config.freightSacCode || null,
    freightUom: params.config.freightUom || null,
    freightGstRate: 0,
    freightCgstAmount: fromPaise(totalCgstPaise),
    freightSgstAmount: fromPaise(totalSgstPaise),
    freightIgstAmount: fromPaise(totalIgstPaise),
    freightTaxAmount: fromPaise(totalCgstPaise + totalSgstPaise + totalIgstPaise),
    allocatedByGroupIndex,
  };
}

/**
 * Builds an HSN/SAC-wise GST summary reconciled to the paise with saved transaction lines and freight.
 */
export function buildHsnGstSummary(params: {
  lines: HsnLineInput[];
  freight?: {
    freightAmount: number;
    freightTaxTreatment?: FreightTaxTreatment | null;
    freightSacCode?: string | null;
    freightGstRate?: number;
    freightCgstAmount?: number;
    freightSgstAmount?: number;
    freightIgstAmount?: number;
    isInterstate?: boolean;
  };
  config?: FreightConfig;
}): HsnSummaryRow[] {
  const map = new Map<string, HsnSummaryRow>();

  const upsert = (
    hsnSac: string,
    gstRate: number,
    treatmentLabel: string,
    taxableDelta: number,
    cgstDelta: number,
    sgstDelta: number,
    igstDelta: number,
    cessDelta: number,
  ) => {
    const key = `${hsnSac}::${gstRate}::${treatmentLabel}`;
    const existing = map.get(key) ?? {
      hsnSac,
      gstRate,
      treatmentLabel,
      taxableValue: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      cess: 0,
      totalTax: 0,
    };
    existing.taxableValue = fromPaise(toPaise(existing.taxableValue) + toPaise(taxableDelta));
    existing.cgst = fromPaise(toPaise(existing.cgst) + toPaise(cgstDelta));
    existing.sgst = fromPaise(toPaise(existing.sgst) + toPaise(sgstDelta));
    existing.igst = fromPaise(toPaise(existing.igst) + toPaise(igstDelta));
    existing.cess = fromPaise(toPaise(existing.cess) + toPaise(cessDelta));
    existing.totalTax = fromPaise(
      toPaise(existing.cgst) + toPaise(existing.sgst) + toPaise(existing.igst) + toPaise(existing.cess),
    );
    map.set(key, existing);
  };

  let allocation: FreightAllocationResult | null = null;
  if (params.freight && toPaise(params.freight.freightAmount) > 0) {
    const treatment = params.freight.freightTaxTreatment || params.config?.freightTaxTreatment || 'INCLUDED_IN_GOODS';
    if (treatment === 'INCLUDED_IN_GOODS' && params.lines.length > 0) {
      allocation = calculateFreightAllocation({
        freightAmount: params.freight.freightAmount,
        config: {
          freightEnabled: true,
          freightTaxTreatment: 'INCLUDED_IN_GOODS',
          freightSacCode: params.freight.freightSacCode || params.config?.freightSacCode || '996511',
          freightUom: params.config?.freightUom || 'SER',
          freightGstRate: params.freight.freightGstRate ?? params.config?.freightGstRate ?? 0,
        },
        isInterstate: Boolean(params.freight.isInterstate),
        lines: params.lines,
      });
    }
  }

  params.lines.forEach((line, idx) => {
    const delta = allocation?.allocatedByGroupIndex[idx];
    const hsn = (line.hsnSac || '').trim() || '—';
    upsert(
      hsn,
      Number(line.gstRate || 0),
      'Goods / Services',
      line.taxableAmount + (delta?.taxableDelta ?? 0),
      line.cgstAmount + (delta?.cgstDelta ?? 0),
      line.sgstAmount + (delta?.sgstDelta ?? 0),
      line.igstAmount + (delta?.igstDelta ?? 0),
      line.cessAmount,
    );
  });

  if (params.freight && toPaise(params.freight.freightAmount) > 0) {
    const treatment = params.freight.freightTaxTreatment || params.config?.freightTaxTreatment || 'INCLUDED_IN_GOODS';
    if (treatment === 'SEPARATE_SERVICE') {
      upsert(
        (params.freight.freightSacCode || params.config?.freightSacCode || '996511').trim(),
        Number(params.freight.freightGstRate ?? params.config?.freightGstRate ?? 0),
        'Freight Service',
        params.freight.freightAmount,
        params.freight.freightCgstAmount ?? 0,
        params.freight.freightSgstAmount ?? 0,
        params.freight.freightIgstAmount ?? 0,
        0,
      );
    } else if (treatment === 'EXEMPT') {
      upsert(
        (params.freight.freightSacCode || params.config?.freightSacCode || '996511').trim(),
        0,
        'Exempt Freight',
        params.freight.freightAmount,
        0,
        0,
        0,
        0,
      );
    }
  }

  return Array.from(map.values()).sort((a, b) => a.hsnSac.localeCompare(b.hsnSac) || a.gstRate - b.gstRate);
}

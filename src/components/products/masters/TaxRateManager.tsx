import { useState, useEffect } from 'react';
import type { TaxRateData } from '../../../../shared/types/ipc';
import MasterList from './MasterList';

export default function TaxRateManager() {
  const [rates, setRates] = useState<TaxRateData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadRates() {
    setLoading(true);
    setError(null);
    try {
      const result = await window.smartVyapar.listTaxRates(false);
      if (!result.success) throw new Error(result.error || 'Could not load tax rates.');
      setRates(result.data ?? []);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not load tax rates.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadRates(); }, []);

  return <MasterList<TaxRateData> rows={rates} label="Tax rate" loading={loading} error={error}
    onRetry={loadRates} columns={[
      { label: 'Name', value: (row) => row.name },
      { label: 'Type', value: (row) => row.taxType },
      { label: 'Total rate', value: (row) => row.rate, render: (row) => `${row.rate}%` },
      { label: 'CGST', value: (row) => row.cgstRate, render: (row) => `${row.cgstRate}%` },
      { label: 'SGST', value: (row) => row.sgstRate, render: (row) => `${row.sgstRate}%` },
      { label: 'IGST', value: (row) => row.igstRate, render: (row) => `${row.igstRate}%` },
      { label: 'Effective from', value: (row) => row.effectiveFrom },
    ]} />;
}

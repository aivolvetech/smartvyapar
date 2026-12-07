import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Hash, Save } from 'lucide-react';
import { Button, ErrorState, FormField, FormSection, Input, LoadingState, Select, SummaryCard, Toast } from '../ui';

function computeIndianFy(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(-2)}${String(start + 1).slice(-2)}`;
}

export default function NumberSeriesSettings() {
  const [prefix, setPrefix] = useState('INPA');
  const [separator, setSeparator] = useState('/');
  const [includeFy, setIncludeFy] = useState(true);
  const [fyOverride, setFyOverride] = useState('');
  const [paddingLength, setPaddingLength] = useState(5);
  const [nextNumber, setNextNumber] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const api = (window as any).smartVyapar;

  useEffect(() => {
    let active = true;
    void api.getNumberSeries('SALES_INVOICE').then((res: any) => {
      if (!active) return;
      if (res?.success && res.data) {
        setPrefix(res.data.prefix ?? 'INPA');
        setSeparator(res.data.separator ?? '/');
        setIncludeFy(Boolean(res.data.includeFy));
        setFyOverride(res.data.fyOverride ?? '');
        setPaddingLength(Number(res.data.paddingLength) || 5);
        setNextNumber(Number(res.data.nextNumber) || 1);
      } else if (res?.error) {
        setError(res.error);
      }
      setLoading(false);
    }).catch((e: any) => {
      if (active) {
        setError(e?.message || 'Could not load number series settings.');
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, []);

  const preview = useMemo(() => {
    const parts: string[] = [];
    if (prefix.trim()) parts.push(prefix.trim().toUpperCase());
    if (includeFy) parts.push(fyOverride.trim() || computeIndianFy());
    parts.push(String(Math.max(1, nextNumber || 1)).padStart(Math.min(8, Math.max(3, paddingLength || 5)), '0'));
    return parts.join(separator);
  }, [prefix, separator, includeFy, fyOverride, paddingLength, nextNumber]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await api.saveNumberSeries({
        documentType: 'SALES_INVOICE',
        prefix,
        separator,
        includeFy,
        fyOverride: fyOverride.trim() || null,
        paddingLength,
        nextNumber,
      });
      if (!res?.success) throw new Error(res?.error || 'Could not save number series.');
      setToast(`Saved! Next invoice number: ${res.data.preview}`);
    } catch (err: any) {
      setError(err?.message || 'Failed to save number series.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState message="Loading number series settings…" />;

  return (
    <section aria-label="Number Series Settings">
      <Toast message={toast} onDismiss={() => setToast('')} />
      <div className="sv-kpi-grid">
        <SummaryCard
          label="Next Invoice Number Preview"
          value={preview}
          hint={`${preview.length} characters (up to 18 supported)`}
          icon={<Hash size={18} />}
        />
        <SummaryCard label="Document Type" value="Sales Invoice" hint="Applied to POS & Credit Sales Orders" />
      </div>

      <ErrorState message={error} />

      <form onSubmit={handleSave}>
        <FormSection
          title="Sales Invoice Number Series"
          description="Configure prefix, financial year code, separator, and sequence length (e.g. INPA/2526/00001)."
        >
          <div className="sv-form-grid">
            <FormField label="Prefix" required hint="1–8 alphanumeric characters (e.g. INPA)">
              <Input
                required
                maxLength={8}
                value={prefix}
                onChange={(e) => setPrefix(e.target.value.toUpperCase())}
              />
            </FormField>

            <FormField label="Separator">
              <Select value={separator} onChange={(e) => setSeparator(e.target.value)}>
                <option value="/">Slash (/)</option>
                <option value="-">Hyphen (-)</option>
                <option value="">None</option>
              </Select>
            </FormField>

            <FormField label="Include Financial Year">
              <Select value={includeFy ? 'YES' : 'NO'} onChange={(e) => setIncludeFy(e.target.value === 'YES')}>
                <option value="YES">Yes (Recommended)</option>
                <option value="NO">No</option>
              </Select>
            </FormField>

            <FormField label="FY Code Override (Optional)" hint={`Leave blank for auto (${computeIndianFy()})`}>
              <Input
                maxLength={6}
                placeholder={computeIndianFy()}
                disabled={!includeFy}
                value={fyOverride}
                onChange={(e) => setFyOverride(e.target.value)}
              />
            </FormField>

            <FormField label="Sequence Digits (Padding)" hint="5 digits = 00001 (15 chars total with INPA/2526/)">
              <Select value={String(paddingLength)} onChange={(e) => setPaddingLength(Number(e.target.value))}>
                <option value="4">4 digits (0001)</option>
                <option value="5">5 digits (00001)</option>
                <option value="6">6 digits (000001)</option>
              </Select>
            </FormField>

            <FormField label="Next Sequence Number" required>
              <Input
                type="number"
                min={1}
                step={1}
                required
                value={nextNumber}
                onChange={(e) => setNextNumber(Math.max(1, Number(e.target.value) || 1))}
              />
            </FormField>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
            <Button type="submit" variant="primary" disabled={saving}>
              <Save size={15} />
              <span>{saving ? 'Saving…' : 'Save Number Series'}</span>
            </Button>
          </div>
        </FormSection>
      </form>
    </section>
  );
}

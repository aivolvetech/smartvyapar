import { FormEvent, useState } from 'react';
import type { ShopData } from '../../../shared/types/ipc';
import type { FreightTaxTreatment } from '../../../shared/models/freight';
import {
  Button,
  ErrorState,
  FormActionFooter,
  FormField,
  FormGrid,
  FormSection,
  Input,
  PageLayout,
  Select,
  Toast,
} from '../ui';

export default function InvoiceSettingsView({
  shop,
  onSaved,
}: {
  shop: ShopData;
  onSaved: (updated: ShopData) => void;
}) {
  const [freightEnabled, setFreightEnabled] = useState(shop.freightEnabled ?? true);
  const [freightTaxTreatment, setFreightTaxTreatment] = useState<FreightTaxTreatment>(
    shop.freightTaxTreatment ?? 'INCLUDED_IN_GOODS',
  );
  const [freightSacCode, setFreightSacCode] = useState(shop.freightSacCode || '996511');
  const [freightUom, setFreightUom] = useState(shop.freightUom || 'SER');
  const [freightGstRate, setFreightGstRate] = useState(Number(shop.freightGstRate ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError('');
    setToast('');

    if (freightTaxTreatment === 'SEPARATE_SERVICE') {
      if (!freightSacCode.trim()) {
        setError('Enter a valid SAC code (e.g. 996511) for separate freight service.');
        return;
      }
      if (!freightUom.trim()) {
        setError('Enter a standard UOM (e.g. SER or NOS) for separate freight service.');
        return;
      }
      if (!Number.isFinite(freightGstRate) || freightGstRate < 0 || freightGstRate > 28) {
        setError('Freight GST rate must be between 0% and 28%.');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await window.smartVyapar.createShop({
        name: shop.name,
        phone: shop.phone || undefined,
        billingAddress: shop.billingAddress ?? shop.address ?? null,
        shippingAddress: shop.shippingAddress ?? null,
        gstNumber: shop.gstNumber || undefined,
        merchantUpiId: shop.merchantUpiId || undefined,
        allowNegativeStockGlobally: shop.allowNegativeStockGlobally,
        freightEnabled,
        freightTaxTreatment,
        freightSacCode: freightSacCode.trim() || '996511',
        freightUom: freightUom.trim().toUpperCase() || 'SER',
        freightGstRate: freightTaxTreatment === 'SEPARATE_SERVICE' ? freightGstRate : 0,
      });
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Could not save invoice & freight settings.');
      }
      onSaved(res.data);
      setToast('Invoice & Freight configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageLayout>
      <form onSubmit={handleSubmit}>
        <ErrorState message={error} />
        <FormSection
          title="Freight Charge Configuration"
          description="Configure order-level and POS freight tax treatment, SAC classification, and UOM. Historical posted invoices remain unchanged."
        >
          <div style={{ marginBottom: 14 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={freightEnabled}
                onChange={(e) => setFreightEnabled(e.target.checked)}
                style={{ width: 16, height: 16 }}
              />
              Enable Freight Charges on Sales Orders, Sales Invoices &amp; POS Billing
            </label>
          </div>

          <FormGrid columns={2}>
            <FormField
              label="Freight Tax Treatment"
              required
              hint="Choose how GST applies to freight charges."
            >
              <Select
                value={freightTaxTreatment}
                disabled={!freightEnabled}
                onChange={(e) => setFreightTaxTreatment(e.target.value as FreightTaxTreatment)}
              >
                <option value="INCLUDED_IN_GOODS">Included in Taxable Value of Goods (Proportional GST)</option>
                <option value="SEPARATE_SERVICE">Separately Supplied Transportation Service (SAC &amp; Fixed GST)</option>
                <option value="EXEMPT">Exempt / Non-Taxable Freight (0%)</option>
              </Select>
            </FormField>

            <FormField
              label="Standard Freight UOM"
              required={freightTaxTreatment === 'SEPARATE_SERVICE'}
              hint="e.g. SER (Service), NOS, or TRIP"
            >
              <Select
                value={freightUom}
                disabled={!freightEnabled}
                onChange={(e) => setFreightUom(e.target.value)}
              >
                <option value="SER">SER (Service)</option>
                <option value="NOS">NOS (Numbers)</option>
                <option value="TRIP">TRIP (Per Trip)</option>
              </Select>
            </FormField>

            <FormField
              label="Freight SAC / HSN Code"
              required={freightTaxTreatment === 'SEPARATE_SERVICE'}
              hint="Use 996511 for goods transport agency / freight service where applicable."
            >
              <Input
                value={freightSacCode}
                disabled={!freightEnabled}
                maxLength={20}
                onChange={(e) => setFreightSacCode(e.target.value)}
              />
            </FormField>

            <FormField
              label="Freight GST Rate (%)"
              required={freightTaxTreatment === 'SEPARATE_SERVICE'}
              hint={
                freightTaxTreatment === 'INCLUDED_IN_GOODS'
                  ? 'Allocated proportionally across product GST slabs.'
                  : freightTaxTreatment === 'EXEMPT'
                    ? '0% for exempt freight.'
                    : 'Applied to separate freight service.'
              }
            >
              <Select
                value={String(freightTaxTreatment === 'SEPARATE_SERVICE' ? freightGstRate : 0)}
                disabled={!freightEnabled || freightTaxTreatment !== 'SEPARATE_SERVICE'}
                onChange={(e) => setFreightGstRate(Number(e.target.value))}
              >
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
                <option value="28">28%</option>
              </Select>
            </FormField>
          </FormGrid>

          <FormActionFooter>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save Invoice Settings'}
            </Button>
          </FormActionFooter>
        </FormSection>
      </form>
      <Toast message={toast} onDismiss={() => setToast('')} />
    </PageLayout>
  );
}

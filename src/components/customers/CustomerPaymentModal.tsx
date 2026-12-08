import { useEffect, useState, type FormEvent } from 'react';
import type { CustomerPaymentOptions, RecordCustomerPaymentInput, ShopData } from '../../../shared/types/ipc';
import type { CustomerListItem } from '../../../shared/models/customer';
import { Button, FormField, Input, Modal, SearchableSelect, Select } from '../ui';
import UPIQRCode from '../pos/UPIQRCode';

export type PaymentTabMode = 'DUE' | 'ADVANCE';
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const ACCOUNT = 'account';

interface Props {
  customer: Pick<CustomerListItem, 'id' | 'name' | 'customerCode'>;
  initialMode: PaymentTabMode;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export default function CustomerPaymentModal({ customer, initialMode, onClose, onSuccess }: Props) {
  const due = initialMode === 'DUE';
  const [options, setOptions] = useState<CustomerPaymentOptions>();
  const [target, setTarget] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<RecordCustomerPaymentInput['paymentMode']>('CASH');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [shop, setShop] = useState<ShopData | null>(null);
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(due);

  useEffect(() => {
    if (!due) return;
    let active = true;
    setLoading(true);
    setError('');
    window.smartVyapar.getCustomerPaymentOptions(customer.id).then((result) => {
      if (!active) return;
      if (!result.success || !result.data) throw new Error(result.error || 'Could not load payment options.');
      const { invoices, accountDue } = result.data;
      setOptions(result.data);
      setTarget(invoices[0]?.id ?? (accountDue > 0 ? ACCOUNT : ''));
      setAmount(invoices[0]?.outstandingAmount.toFixed(2) ?? (accountDue > 0 ? accountDue.toFixed(2) : ''));
    }).catch((problem: Error) => {
      if (active) setError(problem.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [customer.id, due, retry]);

  useEffect(() => {
    if (method !== 'UPI') return;
    let active = true;
    window.smartVyapar.getShop().then((result) => {
      if (active && result.success) setShop(result.data ?? null);
    }).catch(() => { if (active) setError('Could not load merchant UPI settings.'); });
    return () => { active = false; };
  }, [method]);

  const payment = Number(amount);
  const maximum = target === ACCOUNT ? options?.accountDue : options?.invoices.find((item) => item.id === target)?.outstandingAmount;
  const upi = method === 'UPI';
  const validAmount = /^\d+(\.\d{1,2})?$/.test(amount) && Number.isSafeInteger(Math.round(payment * 100)) && payment > 0;
  const uri = upi && shop?.merchantUpiId && validAmount
    ? `upi://pay?${new URLSearchParams({ pa: shop.merchantUpiId, pn: shop.name, am: payment.toFixed(2), cu: 'INR' })}`
    : '';
  const canSave = validAmount && (!due || (!!target && payment <= (maximum ?? 0))) && (!upi || (!!uri && upiConfirmed));
  const changeTarget = (id: string) => {
    setTarget(id);
    const balance = id === ACCOUNT ? options?.accountDue : options?.invoices.find((item) => item.id === id)?.outstandingAmount;
    setAmount(balance?.toFixed(2) ?? '');
    setUpiConfirmed(false);
    setError('');
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave || saving) return;
    setSaving(true);
    setError('');
    try {
      const paymentData = {
        amount: payment, paymentMode: method, referenceNumber: reference.trim() || null,
        paymentContext: upi ? { upiConfirmed, confirmedUpiAmount: payment } : undefined,
      };
      const result = due && target !== ACCOUNT
        ? await window.smartVyapar.receiveCustomerPayment({ ...paymentData, invoiceId: target })
        : await window.smartVyapar.recordCustomerPayment({
          ...paymentData, customerId: customer.id, notes: notes.trim() || null, isAdvance: !due,
        });
      if (!result.success) throw new Error(result.error || 'Could not record the payment.');
      onSuccess(`${due ? 'Payment' : 'Advance'} of ${rupees.format(payment)} recorded.`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not record the payment.');
    } finally {
      setSaving(false);
    }
  }

  return <Modal open title={due ? 'Receive Due Payment' : 'Record Advance'} maxWidth={480} onClose={() => { if (!saving) onClose(); }}>
    <p style={{ marginTop: 0 }}><strong>{customer.name}</strong> · {customer.customerCode}</p>
    {error && <p className="sv-field-error" role="alert">{error}</p>}
    {loading && <p role="status">Loading outstanding balances…</p>}
    {due && !loading && !options && <Button onClick={() => setRetry((value) => value + 1)}>Retry</Button>}
    {due && options && !target && <p>No outstanding balance is available to collect.</p>}
    {(!due || !!target) && <form onSubmit={submit} className="sv-master-form">
      <fieldset disabled={saving} style={{ display: 'grid', gap: 12, border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {due && <FormField label="Apply payment to">
          <SearchableSelect ariaLabel="Apply payment to" value={target} onChange={changeTarget} disabled={saving}
            options={[
              ...(options?.invoices ?? []).map((invoice) => ({
                value: invoice.id, label: invoice.invoiceNumber, sublabel: `${rupees.format(invoice.outstandingAmount)} due`,
              })),
              ...(options?.accountDue ? [{
                value: ACCOUNT, label: 'Account balance', sublabel: `${rupees.format(options.accountDue)} due`,
              }] : []),
            ]} />
        </FormField>}
        <FormField label="Amount (INR)" htmlFor="customer-payment-amount" required
          error={due && payment > (maximum ?? 0) ? 'Amount exceeds the selected balance.' : undefined}>
          <Input id="customer-payment-amount" type="number" min="0.01" max={due ? maximum : undefined} step="0.01"
            required value={amount} onChange={(event) => { setAmount(event.target.value); setUpiConfirmed(false); }} />
        </FormField>
        <FormField label="Payment method" htmlFor="customer-payment-method">
          <Select id="customer-payment-method" value={method} onChange={(event) => {
            setMethod(event.target.value as typeof method); setUpiConfirmed(false); setError('');
          }}>
            <option value="CASH">Cash</option><option value="UPI">UPI</option>
            <option value="CARD">Card</option><option value="BANK_TRANSFER">Bank transfer</option>
          </Select>
        </FormField>
        {upi && (shop?.merchantUpiId ? (uri && <div>
          <UPIQRCode value={uri} size={128} />
          <label><input type="checkbox" checked={upiConfirmed} onChange={(event) => setUpiConfirmed(event.target.checked)} />
            Payment received in merchant account</label>
        </div>) : <p>Configure the merchant UPI ID in company settings to receive UPI payments.</p>)}
        <FormField label="Reference (optional)" htmlFor="customer-payment-ref">
          <Input id="customer-payment-ref" maxLength={100} value={reference} onChange={(event) => setReference(event.target.value)} />
        </FormField>
        {(!due || target === ACCOUNT) && <FormField label="Notes (optional)" htmlFor="customer-payment-notes">
          <Input id="customer-payment-notes" maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </FormField>}
        <div className="sv-master-footer">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!canSave}>{saving ? 'Saving…' : 'Record Payment'}</Button>
        </div>
      </fieldset>
    </form>}
  </Modal>;
}

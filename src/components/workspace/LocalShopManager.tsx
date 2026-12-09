import { useEffect, useId, useState, type FormEvent } from 'react';
import { ArrowRightLeft, Plus, Store } from 'lucide-react';
import type { LocalShopWorkspace } from '../../../shared/models/shop-workspace';
import { Button, FormField, Input, Modal, Select, StatusBadge, Textarea } from '../ui';

export function ShopAddressFields({ billing, shipping, onBilling, onShipping, disabled }: {
  billing: string;
  shipping: string;
  onBilling: (value: string) => void;
  onShipping: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return <>
        <FormField label="Billing Address" htmlFor={id + '-billing'}>
      <Textarea id={id + '-billing'} value={billing} onChange={(event) => onBilling(event.target.value)}
        maxLength={1000} rows={3} disabled={disabled} />
    </FormField>
    <FormField label="Shipping Address" htmlFor={id + '-shipping'}
      hint={billing && !shipping ? 'Use the billing address or enter a different delivery address.' : undefined}>
      <Textarea id={id + '-shipping'} value={shipping} onChange={(event) => onShipping(event.target.value)}
        maxLength={1000} rows={3} disabled={disabled} />
      {billing && shipping !== billing && (
        <div style={{ display: 'flex', justifyContent: 'flex-start', marginTop: 4 }}>
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => onShipping(billing)}>
            Copy Billing Address
          </Button>
        </div>
      )}
    </FormField>
  </>;
}

export default function LocalShopManager({ switchOnly = false, disabled = false }: { switchOnly?: boolean; disabled?: boolean }) {
  const [data, setData] = useState<LocalShopWorkspace>();
  const [target, setTarget] = useState('');
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [billing, setBilling] = useState('');
  const [shipping, setShipping] = useState('');
  const id = useId();

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => window.smartVyapar.listLocalShops()).then((response) => {
      if (!active) return;
      if (!response.success || !response.data) throw new Error(response.error || 'Could not load local shops.');
      setData(response.data);
      setTarget(response.data.activeId);
    }).catch((problem: Error) => { if (active && !switchOnly) setError(problem.message); });
    return () => { active = false; };
  }, [switchOnly]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? '');
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await window.smartVyapar.createLocalShop({
        name: value('name'), phone: value('phone'), gstNumber: value('gst'),
        billingAddress: billing, shippingAddress: shipping,
        administrator: data?.requiresSignIn ? { username: value('username'), password: value('password') } : undefined,
      });
      if (!response.success || !response.data) throw new Error(response.error || 'Could not create the company.');
      const added = response.data.shops.find((shop) => !data?.shops.some((item) => item.id === shop.id));
      setData(response.data);
      setTarget(added?.id ?? response.data.activeId);
      setDialog(false);
      setNotice('Company workspace created. Select Switch Company to open it.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not create the company.');
    } finally {
      setBusy(false);
    }
  }

  async function switchShop() {
    if (!data || !target || target === data.activeId || busy) return;
    if (!switchOnly && !window.confirm('Switch company workspace? Save any open work first. Smart Vyapar will restart.')) return;
    setBusy(true);
    setError('');
    try {
      const response = await window.smartVyapar.switchLocalShop(target);
      if (!response.success) throw new Error(response.error || 'Could not switch companies.');
      setRestarting(Boolean(response.data?.restarting));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not switch companies.');
    } finally {
      setBusy(false);
    }
  }

  if (switchOnly && (!data || data.shops.length < 2)) return null;
  const current = data?.shops.find((shop) => shop.id === data.activeId);
  return <section className={switchOnly ? 'sv-local-shop-picker' : 'sv-card sv-local-shop-picker'}>
    {!switchOnly && <header className="sv-local-shop-header">
      <div><h2 className="sv-section-title"><Store size={17} /> Company Workspaces</h2>
        <p>Each company uses an isolated encrypted SQLite database, stock ledger, and documents.</p></div>
      <Button variant="primary" disabled={!current || busy || restarting} onClick={() => {
        setError(''); setBilling(''); setShipping(''); setDialog(true);
      }}><Plus size={16} /> Create Company</Button>
    </header>}
    {!dialog && error && <p className="sv-field-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {data && data.shops.length > 0 && <div className="sv-local-shop-controls">
      <FormField label={switchOnly ? 'Sign in to company' : 'Company workspace'} htmlFor={id + '-shop'}>
        <Select id={id + '-shop'} value={target} onChange={(event) => setTarget(event.target.value)}
          disabled={busy || restarting || disabled}>
          {data.shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}{shop.id === data.activeId ? ' (Current)' : ''}</option>)}
        </Select>
      </FormField>
      <Button onClick={() => void switchShop()} disabled={busy || restarting || disabled || target === data.activeId}>
        <ArrowRightLeft size={16} /> {restarting ? 'Restarting…' : 'Switch Company'}
      </Button>
      {!switchOnly && current && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <StatusBadge status="Active Company" tone="info" />
          <StatusBadge status="Encrypted DB" tone="success" />
          {data.requiresSignIn && <StatusBadge status="Sign-in Required" tone="neutral" />}
        </div>
      )}
    </div>}
    {dialog && <Modal open title="Create Company Workspace" maxWidth={720} onClose={() => { if (!busy) setDialog(false); }}>
      <form className="sv-master-form" onSubmit={create}>
        {error && <p className="sv-field-error" role="alert">{error}</p>}
        <fieldset disabled={busy} className="sv-local-shop-fields">
          <FormField label="Company Name" required htmlFor={id + '-name'}>
            <Input name="name" id={id + '-name'} required maxLength={120} autoFocus />
          </FormField>
          <FormField label="Phone" htmlFor={id + '-phone'}>
            <Input name="phone" id={id + '-phone'} type="tel" maxLength={40} />
          </FormField>
          <FormField label="GSTIN" htmlFor={id + '-gst'}>
            <Input name="gst" id={id + '-gst'} maxLength={30} />
          </FormField>
          <ShopAddressFields billing={billing} shipping={shipping} onBilling={setBilling} onShipping={setShipping} disabled={busy} />
          {data?.requiresSignIn && <>
            <FormField label="Administrator Username" required htmlFor={id + '-admin'}>
              <Input name="username" id={id + '-admin'} autoComplete="username" required minLength={2} maxLength={40} />
            </FormField>
            <FormField label="Administrator Password" required htmlFor={id + '-new-password'} hint="Use at least 12 characters.">
              <Input name="password" id={id + '-new-password'} autoComplete="new-password" type="password"
                required minLength={12} maxLength={200} />
            </FormField>
          </>}
        </fieldset>
        <div className="sv-master-footer">
          <Button disabled={busy} onClick={() => setDialog(false)}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create Company'}</Button>
        </div>
      </form>
    </Modal>}
  </section>;
}

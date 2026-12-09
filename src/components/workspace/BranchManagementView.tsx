import { useEscapeLayer } from '../../utils/escapeNavigation';
import type { DmsUserSummary } from '../../../shared/models/dms-session';
import type { StockLocation } from '../../../shared/models/branch';
import { INDIAN_STATES } from '../../../shared/models/indian-states';
import type { BranchProfile } from '../../../shared/models/branch';
import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, Edit2, Layers, Plus, Power, ShieldCheck, Star, Warehouse } from 'lucide-react';
import type { Branch, BranchType } from '../../../shared/models/branch';
import {
  BackToListButton,
  RecordDetailsCard,
  RecordHeader,
  formatDateTimeDisplay,
  Button,
  EmptyState,
  ErrorState,
  FilterToolbar,
  FormActionFooter,
  FormField,
  FormGrid,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  PageLayout,
  PageSection,
  Select,
  StatusBadge,
  SummaryCard,
  SummaryGrid,
} from '../ui';
import { ShopAddressFields } from './LocalShopManager';

const BRANCH_TYPE_LABELS: Record<BranchType, string> = {
  MAIN: 'Main Branch',
  BRANCH: 'Sales Branch',
  WAREHOUSE: 'Warehouse',
  DEPOT: 'Depot',
  RETAIL: 'Retail Store',
};

export default function BranchManagementView({
  onBranchesChanged,
  readOnly = false,
}: {
  onBranchesChanged?: () => void;
  readOnly?: boolean;
}) {
  const [detailId, setDetailId] = useState<string>();
  const [locations, setLocations] = useState<StockLocation[]>([]);
  const [assignedUsers, setAssignedUsers] = useState<DmsUserSummary[]>([]);
  const [detailError, setDetailError] = useState('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [branchType, setBranchType] = useState<BranchType>('BRANCH');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [profile, setProfile] = useState<BranchProfile>({});
  const [billingAddress, setBillingAddress] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [toggleTarget, setToggleTarget] = useState<Branch | null>(null);
  const [toggling, setToggling] = useState(false);

  useEscapeLayer('detail', Boolean(detailId), () => setDetailId(undefined));
  useEffect(() => {
    if (!detailId) return;
    let active = true;
    setLocations([]);
    setAssignedUsers([]);
    setDetailError('');
    void Promise.all([
      window.smartVyapar.listStockLocations(detailId),
      readOnly ? Promise.resolve(null) : window.smartVyapar.dmsUsers({ action: 'list' }),
    ]).then(([stock, users]) => {
      if (!active) return;
      if (!stock.success || (users && !users.success)) throw new Error(stock.error || users?.error || 'Could not load branch relationships.');
      setLocations(stock.data ?? []);
      setAssignedUsers((users?.data ?? []).filter(user => user.branchIds.includes(detailId)));
    }).catch((failure: Error) => { if (active) setDetailError(failure.message); });
    return () => { active = false; };
  }, [detailId, readOnly]);

  const formId = useId();

  const loadBranches = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await window.smartVyapar.listBranches();
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Could not load branches.');
      }
      setBranches(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load branches.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return branches.filter((b) => {
      if (statusFilter === 'ACTIVE' && !b.isActive) return false;
      if (statusFilter === 'INACTIVE' && b.isActive) return false;
      if (!q) return true;
      return (
        b.code.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        (b.phone || '').toLowerCase().includes(q) ||
        (b.billingAddress || '').toLowerCase().includes(q)
      );
    });
  }, [branches, search, statusFilter]);

  const summary = useMemo(() => {
    const active = branches.filter((b) => b.isActive).length;
    const defaultBranch = branches.find((b) => b.isDefault);
    const locations = branches.reduce((sum, b) => sum + (b.locationCount ?? 0), 0);
    return { total: branches.length, active, defaultBranch, locations };
  }, [branches]);

  function openCreate() {
    setEditing(null);
    setCode('');
    setName('');
    setBranchType('BRANCH');
    setPhone('');
    setEmail('');
    setProfile({});
    setBillingAddress('');
    setShippingAddress('');
    setIsDefault(false);
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(branch: Branch) {
    setEditing(branch);
    setCode(branch.code);
    setName(branch.name);
    setBranchType(branch.branchType);
    setPhone(branch.phone || '');
    setEmail(branch.email || '');
    setProfile(branch.profile ?? {});
    setBillingAddress(branch.billingAddress || '');
    setShippingAddress(branch.shippingAddress || '');
    setIsDefault(branch.isDefault);
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        branchType,
        profile,
        phone: phone.trim() || null,
        email: email.trim() || null,
        billingAddress: billingAddress.trim() || null,
        shippingAddress: shippingAddress.trim() || null,
        isDefault,
      };
      const res = editing
        ? await window.smartVyapar.updateBranch(editing.id, payload)
        : await window.smartVyapar.createBranch(payload);
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Could not save branch.');
      }
      setModalOpen(false);
      await loadBranches();
      onBranchesChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save branch.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmToggle() {
    if (!toggleTarget || toggling) return;
    setToggling(true);
    setError('');
    try {
      const res = await window.smartVyapar.toggleBranchActive(toggleTarget.id, !toggleTarget.isActive);
      if (!res.success) {
        throw new Error(res.error || 'Could not update branch status.');
      }
      setToggleTarget(null);
      await loadBranches();
      onBranchesChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update branch status.');
      setToggleTarget(null);
    } finally {
      setToggling(false);
    }
  }

  const selected = branches.find(branch => branch.id === detailId);
  if (selected) {
    return <PageLayout>
      <RecordHeader title={selected.name} subtitle={selected.code}
        status={selected.isActive ? 'Active' : 'Inactive'}
        actions={<BackToListButton label="Back to Branches" onClick={() => setDetailId(undefined)} />} />
      <ErrorState message={detailError} />
      <RecordDetailsCard title="Branch profile" items={[
        { label: 'Type', value: BRANCH_TYPE_LABELS[selected.branchType] },
        { label: 'Default branch', value: selected.isDefault ? 'Yes' : 'No' },
        { label: 'Manager', value: selected.profile?.manager },
        { label: 'Phone', value: selected.phone },
        { label: 'Email', value: selected.email },
        { label: 'GSTIN', value: selected.profile?.gstNumber },
        { label: 'State and code', value: INDIAN_STATES.find(state => state.code === selected.profile?.stateCode)?.label },
        { label: 'PIN code', value: selected.profile?.pinCode },
        { label: 'Country', value: selected.profile?.country },
        { label: 'Billing address', value: selected.billingAddress },
        { label: 'Shipping address', value: selected.shippingAddress },
      ]} />
      <RecordDetailsCard title="Stock locations" items={locations.map(location => ({
        label: location.name, value: `${location.code} ? ${location.isActive ? 'Active' : 'Inactive'}`,
      }))} />
      {!readOnly && <RecordDetailsCard title="Assigned users" items={assignedUsers.map(user => ({
        label: user.profile.fullName ?? user.username, value: user.isActive ? 'Active' : 'Inactive',
      }))} />}
      <RecordDetailsCard title="System information" items={[
        { label: 'Created', value: formatDateTimeDisplay(selected.createdAt) },
        { label: 'Updated', value: formatDateTimeDisplay(selected.updatedAt) },
      ]} />
    </PageLayout>;
  }

  return (
    <PageLayout>
      <PageHeader
        group="Settings"
        title="Branch Management"
        description="Create and manage branches, stock locations, and branch addresses within this company."
        actions={
          !readOnly && <Button variant="primary" onClick={openCreate}>
            <Plus size={16} /> Create Branch
          </Button>
        }
      />

      <SummaryGrid>
        <SummaryCard
          label="Total Branches"
          value={summary.total}
          hint="Configured in this company"
          icon={<Building2 size={17} />}
        />
        <SummaryCard
          label="Active Branches"
          value={summary.active}
          hint="Selectable in header context"
          icon={<CheckCircle2 size={17} />}
        />
        <SummaryCard
          label="Default Branch"
          value={summary.defaultBranch ? summary.defaultBranch.name : '—'}
          hint={summary.defaultBranch ? `Code: ${summary.defaultBranch.code}` : undefined}
          icon={<Star size={17} />}
        />
        <SummaryCard
          label="Active Stock Locations"
          value={summary.locations}
          hint="Godowns & stores across branches"
          icon={<Layers size={17} />}
        />
      </SummaryGrid>

      <PageSection>
        <FilterToolbar>
          <FormField label="Search Branches" htmlFor={`${formId}-search`}>
            <Input
              id={`${formId}-search`}
              type="search"
              placeholder="Search by code, name, phone, or address..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ minWidth: 260 }}
            />
          </FormField>
          <FormField label="Status" htmlFor={`${formId}-status`}>
            <Select
              id={`${formId}-status`}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
              style={{ minWidth: 160 }}
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active Only</option>
              <option value="INACTIVE">Inactive Only</option>
            </Select>
          </FormField>
        </FilterToolbar>

        {error && <ErrorState message={error} onRetry={() => void loadBranches()} />}

        {loading ? (
          <LoadingState message="Loading branches…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            title={branches.length === 0 ? 'No branches found' : 'No matching branches'}
            description={
              branches.length === 0
                ? 'Create a branch within this company to organize stock locations and billing.'
                : 'Adjust your search query or status filter.'
            }
          />
        ) : (
          <div className="sv-table-wrap">
            <table className="sv-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Branch Name</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Default</th>
                  <th>Locations</th>
                  <th>Contact</th>
                  <th className="sv-num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((branch) => (
                  <tr key={branch.id}>
                    <td>
                      <code style={{ fontWeight: 700, fontSize: 12.5 }}>{branch.code}</code>
                    </td>
                    <td><button className="sv-doc-link" type="button" onClick={() => setDetailId(branch.id)}>{branch.name}</button></td>
                    <td>{BRANCH_TYPE_LABELS[branch.branchType] || branch.branchType}</td>
                    <td>
                      <StatusBadge
                        status={branch.isActive ? 'ACTIVE' : 'INACTIVE'}
                        tone={branch.isActive ? 'success' : 'neutral'}
                      />
                    </td>
                    <td>
                      {branch.isDefault ? (
                        <StatusBadge status="Default" tone="info" />
                      ) : (
                        <span style={{ color: '#94A3B8' }}>—</span>
                      )}
                    </td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13 }}>
                        <Warehouse size={14} color="#64748B" />
                        {branch.locationCount ?? 1}
                      </span>
                    </td>
                    <td style={{ fontSize: 13, color: '#475569' }}>
                      {branch.phone || branch.email || '—'}
                    </td>
                    <td className="sv-num">
                      {!readOnly && <div style={{ display: 'inline-flex', gap: 6 }}>
                        <Button size="sm" onClick={() => openEdit(branch)}>
                          <Edit2 size={13} /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant={branch.isActive ? 'danger' : 'secondary'}
                          disabled={branch.isDefault && branch.isActive}
                          title={
                            branch.isDefault && branch.isActive
                              ? 'Assign another default branch before deactivating'
                              : branch.isActive
                                ? 'Deactivate branch'
                                : 'Activate branch'
                          }
                          onClick={() => setToggleTarget(branch)}
                        >
                          <Power size={13} /> {branch.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="sv-pagination">
          <span>
            Showing <strong>{filtered.length}</strong> of <strong>{branches.length}</strong>{' '}
            {branches.length === 1 ? 'branch' : 'branches'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#64748B', fontSize: 12 }}>
            <ShieldCheck size={14} /> Company-level masters remain shared across branches.
          </span>
        </div>
      </PageSection>

      {modalOpen && (
        <Modal
          open
          title={editing ? `Edit Branch — ${editing.code}` : 'Create Branch'}
          maxWidth={720}
          onClose={() => { if (!saving) setModalOpen(false); }}
        >
          <form onSubmit={handleSave}>
            {formError && <ErrorState message={formError} />}
            <fieldset disabled={saving}>
              <FormGrid columns={2}>
                <FormField label="Branch Code" required htmlFor={`${formId}-code`} hint="2–20 chars (e.g. MAIN, PUNE-01)">
                  <Input
                    id={`${formId}-code`}
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    required
                    maxLength={20}
                    autoFocus
                  />
                </FormField>
                <FormField label="Branch Name" required htmlFor={`${formId}-name`}>
                  <Input
                    id={`${formId}-name`}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    maxLength={100}
                  />
                </FormField>
                <FormField label="Branch Type" required htmlFor={`${formId}-type`}>
                  <Select
                    id={`${formId}-type`}
                    value={branchType}
                    onChange={(e) => setBranchType(e.target.value as BranchType)}
                  >
                    {Object.entries(BRANCH_TYPE_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>{label}</option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Phone" htmlFor={`${formId}-phone`}>
                  <Input id={`${formId}-phone`} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
                </FormField>
                <FormField label="Email" htmlFor={`${formId}-email`}>
                  <Input id={`${formId}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />
                </FormField>
                <div style={{ display: 'flex', alignItems: 'center', paddingTop: 22 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13.5, fontWeight: 500 }}>
                    <input
                      type="checkbox"
                      checked={isDefault}
                      disabled={editing?.isDefault || (editing ? !editing.isActive : false)}
                      onChange={(e) => setIsDefault(e.target.checked)}
                      style={{ width: 16, height: 16 }}
                    />
                    Set as Default Branch
                  </label>
                </div>
                <FormField label="State" htmlFor={`${formId}-state`}>
                  <Select id={`${formId}-state`} value={profile.stateCode ?? ''}
                    onChange={event => setProfile({ ...profile, stateCode: event.target.value })}>
                    <option value="">Select a state</option>
                    {INDIAN_STATES.map(state => <option key={state.code} value={state.code}>{state.label}</option>)}
                  </Select>
                </FormField>
                {([['manager', 'Branch manager'], ['gstNumber', 'Branch GSTIN'],
                  ['pinCode', 'PIN code'], ['country', 'Country']] as const).map(([key, label]) => (
                  <FormField key={key} label={label} htmlFor={`${formId}-${key}`}>
                    <Input id={`${formId}-${key}`} value={profile[key] ?? ''} maxLength={120}
                      onChange={event => setProfile({ ...profile, [key]: event.target.value })} />
                  </FormField>
                ))}
                <ShopAddressFields
                  billing={billingAddress}
                  shipping={shippingAddress}
                  onBilling={setBillingAddress}
                  onShipping={setShippingAddress}
                  disabled={saving}
                />
              </FormGrid>
            </fieldset>
            <FormActionFooter>
              <Button type="button" disabled={saving} onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save Branch' : 'Create Branch'}
              </Button>
            </FormActionFooter>
          </form>
        </Modal>
      )}

      {toggleTarget && (
        <Modal
          open
          title={toggleTarget.isActive ? `Deactivate ${toggleTarget.name}?` : `Activate ${toggleTarget.name}?`}
          maxWidth={480}
          onClose={() => { if (!toggling) setToggleTarget(null); }}
        >
          <p style={{ margin: '0 0 18px', color: '#334155', lineHeight: 1.5 }}>
            {toggleTarget.isActive
              ? 'Inactive branches cannot be selected in the active branch context. Historical records remain preserved.'
              : 'Activating this branch makes it selectable in the branch switcher and future branch operations.'}
          </p>
          <FormActionFooter>
            <Button type="button" disabled={toggling} onClick={() => setToggleTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={toggleTarget.isActive ? 'danger' : 'primary'}
              disabled={toggling}
              onClick={() => void handleConfirmToggle()}
            >
              {toggling ? 'Updating…' : toggleTarget.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          </FormActionFooter>
        </Modal>
      )}
    </PageLayout>
  );
}

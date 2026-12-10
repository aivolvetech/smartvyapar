import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  Plus,
  Search,
  Star,
  Warehouse,
} from 'lucide-react';
import {
  STOCK_LOCATION_TYPES,
  type Branch,
  type StockLocation,
  type StockLocationCreateInput,
  type StockLocationDetail,
  type StockLocationType,
} from '../../../shared/models/branch';
import {
  ActivityTimeline,
  BackToListButton,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  FilterToolbar,
  FormActionFooter,
  FormField,
  FormGrid,
  FormSection,
  Input,
  Modal,
  PageHeader,
  PageLayout,
  PageSection,
  RecordDetailsCard,
  RecordHeader,
  Select,
  StatusBadge,
  SummaryCard,
  SummaryGrid,
  Textarea,
  formatDateTimeDisplay,
  formatINR,
} from '../ui';
import { useEscapeLayer } from '../../utils/escapeNavigation';

function formatTypeLabel(type: StockLocationType): string {
  return STOCK_LOCATION_TYPES.find((t) => t.value === type)?.label ?? type;
}

export default function StockLocationsView({
  canCreate = true,
  canEdit = true,
  canActivate = true,
  canDeactivate = true,
  canSetDefault = true,
  canExport = true,
  onLocationsChanged,
}: {
  canCreate?: boolean;
  canEdit?: boolean;
  canActivate?: boolean;
  canDeactivate?: boolean;
  canSetDefault?: boolean;
  canExport?: boolean;
  onLocationsChanged?: () => void;
}) {
  const [locations, setLocations] = useState<StockLocation[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  const [detail, setDetail] = useState<StockLocationDetail | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StockLocation | null>(null);

  const [formBranchId, setFormBranchId] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState<StockLocationType>('GODOWN');
  const [formDescription, setFormDescription] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formContactPerson, setFormContactPerson] = useState('');
  const [formContactNumber, setFormContactNumber] = useState('');
  const [formIsDefault, setFormIsDefault] = useState(false);
  const [formAllowSales, setFormAllowSales] = useState(true);
  const [formAllowPurchaseReceipt, setFormAllowPurchaseReceipt] = useState(true);
  const [formAllowSalesReturn, setFormAllowSalesReturn] = useState(true);
  const [formAllowStockAdjustment, setFormAllowStockAdjustment] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEscapeLayer('detail', Boolean(detail) && !formOpen, () => setDetail(null));

  async function loadAll() {
    setError('');
    try {
      const [locRes, branchRes] = await Promise.all([
        window.smartVyapar.listStockLocations({ status: 'ALL', branchId: 'ALL', locationType: 'ALL' }),
        window.smartVyapar.listBranches({ status: 'ACTIVE' }),
      ]);
      if (!locRes.success) throw new Error(locRes.error || 'Could not load stock locations.');
      setLocations(locRes.data ?? []);
      if (branchRes.success) setBranches(branchRes.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load stock locations.');
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const summary = useMemo(() => {
    const active = locations.filter((l) => l.isActive).length;
    const godowns = locations.filter((l) => l.locationType === 'GODOWN' || l.locationType === 'WAREHOUSE').length;
    const holdingStock = locations.filter((l) => Math.abs(l.stockQuantity ?? 0) > 0.000001).length;
    return { total: locations.length, active, godowns, holdingStock };
  }, [locations]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return locations.filter((l) => {
      if (branchFilter !== 'ALL' && l.branchId !== branchFilter) return false;
      if (typeFilter !== 'ALL' && l.locationType !== typeFilter) return false;
      if (statusFilter === 'ACTIVE' && !l.isActive) return false;
      if (statusFilter === 'INACTIVE' && l.isActive) return false;
      if (!q) return true;
      return (
        l.code.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q) ||
        (l.branchName ?? '').toLowerCase().includes(q) ||
        (l.address ?? '').toLowerCase().includes(q)
      );
    });
  }, [locations, search, branchFilter, typeFilter, statusFilter]);

  function applyTypeDefaults(nextType: StockLocationType) {
    setFormType(nextType);
    const def = STOCK_LOCATION_TYPES.find((t) => t.value === nextType);
    if (def) {
      setFormAllowSales(def.defaultCapabilities.allowSales);
      setFormAllowPurchaseReceipt(def.defaultCapabilities.allowPurchaseReceipt);
      setFormAllowSalesReturn(def.defaultCapabilities.allowSalesReturn);
      setFormAllowStockAdjustment(def.defaultCapabilities.allowStockAdjustment);
    }
  }

  function openCreate() {
    setError('');
    setEditing(null);
    setFormBranchId(branches[0]?.id ?? '');
    setFormCode('');
    setFormName('');
    applyTypeDefaults('GODOWN');
    setFormDescription('');
    setFormAddress('');
    setFormContactPerson('');
    setFormContactNumber('');
    setFormIsDefault(false);
    setFormOpen(true);
  }

  function openEdit(loc: StockLocation) {
    setError('');
    setEditing(loc);
    setFormBranchId(loc.branchId);
    setFormCode(loc.code);
    setFormName(loc.name);
    setFormType(loc.locationType);
    setFormDescription(loc.description ?? '');
    setFormAddress(loc.address ?? '');
    setFormContactPerson(loc.contactPerson ?? '');
    setFormContactNumber(loc.contactNumber ?? '');
    setFormIsDefault(loc.isDefault);
    setFormAllowSales(loc.allowSales);
    setFormAllowPurchaseReceipt(loc.allowPurchaseReceipt);
    setFormAllowSalesReturn(loc.allowSalesReturn);
    setFormAllowStockAdjustment(loc.allowStockAdjustment);
    setFormOpen(true);
  }

  async function openDetail(id: string) {
    setBusy(true);
    setError('');
    try {
      const res = await window.smartVyapar.getStockLocationDetail(id);
      if (!res.success || !res.data) throw new Error(res.error || 'Could not load location details.');
      setDetail(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load location details.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload: StockLocationCreateInput = {
        branchId: formBranchId,
        code: formCode,
        name: formName,
        locationType: formType,
        description: formDescription || null,
        address: formAddress || null,
        contactPerson: formContactPerson || null,
        contactNumber: formContactNumber || null,
        isDefault: formIsDefault,
        allowSales: formAllowSales,
        allowPurchaseReceipt: formAllowPurchaseReceipt,
        allowSalesReturn: formAllowSalesReturn,
        allowStockAdjustment: formAllowStockAdjustment,
      };
      const res = editing
        ? await window.smartVyapar.updateStockLocation(editing.id, {
            code: payload.code,
            name: payload.name,
            locationType: payload.locationType,
            description: payload.description,
            address: payload.address,
            contactPerson: payload.contactPerson,
            contactNumber: payload.contactNumber,
            isDefault: payload.isDefault,
            allowSales: payload.allowSales,
            allowPurchaseReceipt: payload.allowPurchaseReceipt,
            allowSalesReturn: payload.allowSalesReturn,
            allowStockAdjustment: payload.allowStockAdjustment,
            version: editing.version,
          })
        : await window.smartVyapar.createStockLocation(payload);
      if (!res.success) throw new Error(res.error || 'Could not save stock location.');
      setFormOpen(false);
      setNotice(editing ? `Stock location "${formName}" updated.` : `Stock location "${formName}" created.`);
      await loadAll();
      if (detail && editing?.id === detail.location.id) {
        await openDetail(editing.id);
      }
      onLocationsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save stock location.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSetDefault(loc: StockLocation) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await window.smartVyapar.setDefaultStockLocation(loc.id);
      if (!res.success) throw new Error(res.error || 'Could not set default stock location.');
      setNotice(`"${loc.name}" is now the default location for ${loc.branchName ?? 'this branch'}.`);
      await loadAll();
      if (detail?.location.id === loc.id) await openDetail(loc.id);
      onLocationsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set default stock location.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(loc: StockLocation) {
    const nextActive = !loc.isActive;
    if (!nextActive && !window.confirm(`Deactivate stock location "${loc.name}"?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await window.smartVyapar.toggleStockLocationActive(loc.id, nextActive);
      if (!res.success) throw new Error(res.error || 'Could not update location status.');
      setNotice(`Stock location "${loc.name}" ${nextActive ? 'activated' : 'deactivated'}.`);
      await loadAll();
      if (detail?.location.id === loc.id) await openDetail(loc.id);
      onLocationsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update location status.');
    } finally {
      setBusy(false);
    }
  }

  function handleExportCsv() {
    const header = ['Code', 'Name', 'Branch', 'Type', 'Default', 'Status', 'StockQty', 'StockValue', 'AllowSales', 'AllowPurchase', 'AllowReturn', 'AllowAdjustment'];
    const rows = filtered.map((l) => [
      l.code,
      l.name,
      l.branchName ?? '',
      formatTypeLabel(l.locationType),
      l.isDefault ? 'Yes' : 'No',
      l.isActive ? 'Active' : 'Inactive',
      String(l.stockQuantity ?? 0),
      String(l.stockValue ?? 0),
      l.allowSales ? 'Yes' : 'No',
      l.allowPurchaseReceipt ? 'Yes' : 'No',
      l.allowSalesReturn ? 'Yes' : 'No',
      l.allowStockAdjustment ? 'Yes' : 'No',
    ]);
    const csv = [header, ...rows]
      .map((cols) => cols.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stock-locations-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const isNonSellableType = formType === 'DAMAGED_LOCATION' || formType === 'QUARANTINE_LOCATION' || formType === 'DAMAGED' || formType === 'TRANSIT';

  if (detail) {
    const loc = detail.location;
    return (
      <PageLayout>
        <RecordHeader
          title={loc.name}
          subtitle={`Code: ${loc.code} · Branch: ${loc.branchName ?? '—'} · ${formatTypeLabel(loc.locationType)}`}
          status={loc.isActive ? 'ACTIVE' : 'INACTIVE'}
          statusTone={loc.isActive ? 'success' : 'danger'}
          actions={
            <>
              <BackToListButton label="Back to Stock Locations" onClick={() => setDetail(null)} />
              {canSetDefault && loc.isActive && !loc.isDefault && (
                <Button variant="secondary" disabled={busy} onClick={() => void handleSetDefault(loc)}>
                  <Star size={14} /> Set Default
                </Button>
              )}
              {canEdit && (
                <Button variant="primary" disabled={busy} onClick={() => openEdit(loc)}>
                  <Edit3 size={14} /> Edit Location
                </Button>
              )}
            </>
          }
        />

        <ErrorState message={error} />

        <div className="sv-grid-2">
          <RecordDetailsCard
            title="Location Details"
            items={[
              { label: 'Location Code', value: loc.code },
              { label: 'Location Name', value: loc.name },
              { label: 'Branch', value: `${loc.branchName ?? '—'} (${loc.branchCode ?? '—'})` },
              { label: 'Location Type', value: formatTypeLabel(loc.locationType) },
              { label: 'Default for Branch', value: loc.isDefault ? 'Yes' : 'No' },
              { label: 'Address', value: loc.address || '—' },
              { label: 'Contact Person', value: loc.contactPerson || '—' },
              { label: 'Contact Number', value: loc.contactNumber || '—' },
              { label: 'Description', value: loc.description || '—' },
            ]}
          />
          <RecordDetailsCard
            title="Operational Capabilities & Stock"
            items={[
              { label: 'Allow Sales / POS', value: loc.allowSales ? 'Enabled' : 'Disabled' },
              { label: 'Allow Purchase Receipt', value: loc.allowPurchaseReceipt ? 'Enabled' : 'Disabled' },
              { label: 'Allow Sales Return', value: loc.allowSalesReturn ? 'Enabled' : 'Disabled' },
              { label: 'Allow Stock Adjustment', value: loc.allowStockAdjustment ? 'Enabled' : 'Disabled' },
              { label: 'Total Stock Qty', value: String(loc.stockQuantity ?? 0) },
              { label: 'Stock Valuation', value: formatINR(loc.stockValue ?? 0) },
              { label: 'Created By', value: `${loc.createdBy || 'System'} · ${formatDateTimeDisplay(loc.createdAt)}` },
              { label: 'Last Modified By', value: `${loc.modifiedBy || 'System'} · ${formatDateTimeDisplay(loc.updatedAt)}` },
            ]}
          />
        </div>

        <PageSection title={`Location Inventory (${detail.inventorySummary.length} products)`}>
          {detail.inventorySummary.length === 0 ? (
            <EmptyState title="No stock in this location" description="Post purchases, opening stock, or adjustments to hold stock here." />
          ) : (
            <DataTable
              columns={[
                { key: 'code', header: 'Product Code', render: (r) => r.productCode },
                { key: 'name', header: 'Product Name', render: (r) => r.productName },
                { key: 'unit', header: 'Base Unit', render: (r) => r.unitShortName },
                { key: 'qty', header: 'On Hand Qty', align: 'right', render: (r) => r.onHandQuantity },
                { key: 'val', header: 'Stock Value', align: 'right', render: (r) => formatINR(r.stockValue) },
                { key: 'last', header: 'Last Movement', render: (r) => formatDateTimeDisplay(r.lastMovementAt) },
              ]}
              rows={detail.inventorySummary}
              rowKey={(r) => r.productId}
            />
          )}
        </PageSection>

        <PageSection title={`Assigned Users (${detail.assignedUsers.length})`}>
          {detail.assignedUsers.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13.5, color: '#64748B' }}>
              No location-restricted users are explicitly pinned to this location.
            </p>
          ) : (
            <DataTable
              columns={[
                { key: 'username', header: 'Username', render: (u) => u.username },
                { key: 'fullName', header: 'Full Name', render: (u) => u.fullName || '—' },
                { key: 'role', header: 'Role', render: (u) => u.role },
                { key: 'status', header: 'Status', render: (u) => <StatusBadge status={u.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
              ]}
              rows={detail.assignedUsers}
              rowKey={(u) => u.userId}
            />
          )}
        </PageSection>

        <PageSection title="Location Lifecycle Audit">
          <ActivityTimeline
            items={detail.auditEvents.map((e) => ({
              id: String(e.id),
              action: e.action.replaceAll('_', ' '),
              actor: e.actor || 'System',
              timestamp: e.occurredAt,
            }))}
          />
        </PageSection>

        {renderModal()}
      </PageLayout>
    );
  }

  function renderModal() {
    return (
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Stock Location · ${editing.name}` : 'Create Stock Location'}
        maxWidth={780}
      >
        <form onSubmit={(e) => void handleSave(e)}>
          <FormSection title="1. Basic Information">
            <FormGrid columns={2}>
              <FormField label="Location Code" required htmlFor="sl-code" hint="Unique within the company (e.g. PUNE-G2).">
                <Input
                  id="sl-code"
                  required
                  maxLength={24}
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                  placeholder="e.g. MAIN-G2"
                  disabled={busy}
                />
              </FormField>
              <FormField label="Location Name" required htmlFor="sl-name">
                <Input
                  id="sl-name"
                  required
                  maxLength={80}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Secondary Godown"
                  disabled={busy}
                />
              </FormField>
            </FormGrid>
            <FormField label="Description" htmlFor="sl-desc">
              <Textarea
                id="sl-desc"
                rows={2}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                disabled={busy}
              />
            </FormField>
          </FormSection>

          <FormSection title="2. Branch & Location Type">
            <FormGrid columns={2}>
              <FormField label="Branch" required htmlFor="sl-branch" hint={editing ? 'Locations cannot be moved to another branch.' : undefined}>
                <Select
                  id="sl-branch"
                  required
                  value={formBranchId}
                  disabled={Boolean(editing) || busy}
                  onChange={(e) => setFormBranchId(e.target.value)}
                >
                  <option value="">Select branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name} ({b.code})</option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Location Type" required htmlFor="sl-type">
                <Select
                  id="sl-type"
                  value={formType}
                  disabled={busy}
                  onChange={(e) => applyTypeDefaults(e.target.value as StockLocationType)}
                >
                  {STOCK_LOCATION_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </Select>
              </FormField>
            </FormGrid>
          </FormSection>

          <FormSection title="3. Address & Contact Information">
            <FormGrid columns={2}>
              <FormField label="Contact Person" htmlFor="sl-contact-person">
                <Input id="sl-contact-person" value={formContactPerson} onChange={(e) => setFormContactPerson(e.target.value)} disabled={busy} />
              </FormField>
              <FormField label="Contact Number" htmlFor="sl-contact-number">
                <Input id="sl-contact-number" value={formContactNumber} onChange={(e) => setFormContactNumber(e.target.value)} disabled={busy} />
              </FormField>
            </FormGrid>
            <FormField label="Address" htmlFor="sl-address">
              <Textarea id="sl-address" rows={2} value={formAddress} onChange={(e) => setFormAddress(e.target.value)} disabled={busy} />
            </FormField>
          </FormSection>

          <FormSection title="4. Transaction Capabilities">
            <FormGrid columns={2}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={isNonSellableType ? false : formAllowSales}
                  disabled={busy || isNonSellableType}
                  onChange={(e) => setFormAllowSales(e.target.checked)}
                />
                <span>Allow Sales &amp; POS Fulfillment</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={formAllowPurchaseReceipt}
                  disabled={busy}
                  onChange={(e) => setFormAllowPurchaseReceipt(e.target.checked)}
                />
                <span>Allow Purchase Receipt</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={formAllowSalesReturn}
                  disabled={busy}
                  onChange={(e) => setFormAllowSalesReturn(e.target.checked)}
                />
                <span>Allow Sales Return Receipt</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={formAllowStockAdjustment}
                  disabled={busy}
                  onChange={(e) => setFormAllowStockAdjustment(e.target.checked)}
                />
                <span>Allow Stock Adjustment</span>
              </label>
            </FormGrid>
          </FormSection>

          <FormSection title="5. Default Location">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
              <input
                type="checkbox"
                checked={formIsDefault}
                disabled={busy || isNonSellableType}
                onChange={(e) => setFormIsDefault(e.target.checked)}
              />
              <span>Set as default active location for this branch</span>
            </label>
          </FormSection>

          <FormActionFooter>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Saving…' : editing ? 'Save Changes' : 'Create Location'}
            </Button>
          </FormActionFooter>
        </form>
      </Modal>
    );
  }

  return (
    <PageLayout>
      <PageHeader
        group="Masters"
        title="Stock Locations"
        description="Manage godowns, warehouses, retail outlets, return locations, and damaged/quarantine stock locations per branch."
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            {canExport && (
              <Button variant="secondary" onClick={handleExportCsv}>
                <Download size={15} /> Export CSV
              </Button>
            )}
            {canCreate && (
              <Button variant="primary" onClick={openCreate}>
                <Plus size={15} /> Create Location
              </Button>
            )}
          </div>
        }
      />

      <ErrorState message={error} />
      {notice && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 14px',
            borderRadius: 8,
            background: '#ECFDF5',
            border: '1px solid #A7F3D0',
            color: '#065F46',
            fontSize: 13.5,
            fontWeight: 500,
          }}
        >
          <CheckCircle2 size={16} />
          <span>{notice}</span>
        </div>
      )}

      <SummaryGrid>
        <SummaryCard label="Total Locations" value={summary.total} icon={<Warehouse size={18} />} />
        <SummaryCard label="Active Locations" value={summary.active} icon={<CheckCircle2 size={18} />} />
        <SummaryCard label="Godowns & Warehouses" value={summary.godowns} icon={<Building2 size={18} />} />
        <SummaryCard label="Locations Holding Stock" value={summary.holdingStock} icon={<Warehouse size={18} />} />
      </SummaryGrid>

      <PageSection title="Stock Location Directory">
        <FilterToolbar>
          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 200 }}>
            <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
            <Input
              aria-label="Search stock locations"
              placeholder="Search by code, name, branch, or address..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ paddingLeft: 34 }}
            />
          </div>
          <Select aria-label="Filter by branch" value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} style={{ width: 180 }}>
            <option value="ALL">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </Select>
          <Select aria-label="Filter by type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ width: 190 }}>
            <option value="ALL">All Types</option>
            {STOCK_LOCATION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </Select>
          <Select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')} style={{ width: 140 }}>
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </Select>
        </FilterToolbar>

        {filtered.length === 0 ? (
          <EmptyState
            title="No stock locations found"
            description="Adjust filters or create a new stock location for an active branch."
          />
        ) : (
          <DataTable
            columns={[
              { key: 'code', header: 'Location Code', render: (l) => <strong>{l.code}</strong> },
              { key: 'name', header: 'Location Name', render: (l) => l.name },
              { key: 'branch', header: 'Branch', render: (l) => l.branchName || '—' },
              { key: 'type', header: 'Location Type', render: (l) => formatTypeLabel(l.locationType) },
              {
                key: 'default',
                header: 'Default',
                render: (l) => (l.isDefault ? <StatusBadge status="Default" tone="info" /> : <span style={{ color: '#94A3B8' }}>—</span>),
              },
              { key: 'qty', header: 'Stock Qty', align: 'right', render: (l) => l.stockQuantity ?? 0 },
              {
                key: 'status',
                header: 'Status',
                render: (l) => <StatusBadge status={l.isActive ? 'ACTIVE' : 'INACTIVE'} tone={l.isActive ? 'success' : 'danger'} />,
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (l) => (
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    <Button size="sm" variant="secondary" onClick={() => void openDetail(l.id)}>
                      <Eye size={14} /> View
                    </Button>
                    {canEdit && (
                      <Button size="sm" variant="secondary" onClick={() => openEdit(l)}>
                        <Edit3 size={14} /> Edit
                      </Button>
                    )}
                    {canSetDefault && l.isActive && !l.isDefault && (
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleSetDefault(l)}>
                        Set Default
                      </Button>
                    )}
                    {(l.isActive ? canDeactivate : canActivate) && (
                      <Button
                        size="sm"
                        variant={l.isActive ? 'danger' : 'secondary'}
                        disabled={busy || l.isDefault}
                        onClick={() => void handleToggleActive(l)}
                      >
                        {l.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
            rows={filtered}
            rowKey={(l) => l.id}
          />
        )}
      </PageSection>

      {renderModal()}
    </PageLayout>
  );
}

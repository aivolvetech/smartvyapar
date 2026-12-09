import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Edit3,
  Layers,
  Lock,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import {
  ACTION_LABELS,
  DELEGATABLE_CAPABILITIES,
  FEATURE_CAPABILITIES,
  FEATURE_REGISTRY,
  MATRIX_CAPABILITIES,
  permissionMatrixCell,
  ROLE_TEMPLATES,
  templateCapabilities,
  type Capability,
  type CustomDmsRole,
  type FeatureControlState,
  type FeatureId,
  type RoleTemplateId,
} from '../../../shared/models/feature-control';
import type { DmsUserSummary } from '../../../shared/models/dms-session';
import {
  Button,
  DataTable,
  ErrorState,
  FilterToolbar,
  FormActionFooter,
  FormField,
  FormGrid,
  Input,
  Modal,
  PageSection,
  Select,
  StatusBadge,
  SummaryCard,
  SummaryGrid,
} from '../ui';

const PROTECTED_FEATURES = new Set<FeatureId>([
  'users',
  'companyWorkspace',
  'companyProfile',
  'branches',
  'application',
]);

const PRIMARY_MATRIX_ACTIONS = [
  'view',
  'create',
  'editDraft',
  'post',
  'cancel',
  'reverse',
  'export',
  'print',
] as const;

const MATRIX_COLUMN_HEADERS: { label: string; align?: 'center' }[] = [
  { label: 'Module' },
  { label: 'Company Status' },
  ...PRIMARY_MATRIX_ACTIONS.map((key) => ({ label: ACTION_LABELS[key], align: 'center' as const })),
  { label: 'Additional & Sensitive Actions' },
];

export default function FeatureControlPanel({
  onSaved,
  customRoles,
  onRolesChanged,
  users = [],
}: {
  onSaved?: (disabled: FeatureId[]) => void;
  customRoles: CustomDmsRole[];
  onRolesChanged: (roles: CustomDmsRole[]) => void;
  users?: DmsUserSummary[];
}) {
  const [state, setState] = useState<FeatureControlState>();
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');
  const [role, setRole] = useState<RoleTemplateId>('ORDER_CREATION');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Custom role modal state
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [custom, setCustom] = useState<CustomDmsRole | null>(null);
  const [customSearch, setCustomSearch] = useState('');

  useEffect(() => {
    void window.smartVyapar
      .dmsFeatureControl({ action: 'get' })
      .then((result) => {
        if (result.success && result.data) {
          setState(result.data);
          setSavedSnapshot(
            JSON.stringify({
              disabled: result.data.disabled,
              roleDenied: result.data.roleDenied,
              templateDenied: result.data.templateDenied,
            }),
          );
        } else {
          setError(result.error || 'Could not load feature settings.');
        }
      })
      .catch(() => setError('Could not load feature settings.'));
  }, []);

  const isDirty = useMemo(() => {
    if (!state || !savedSnapshot) return false;
    return (
      JSON.stringify({
        disabled: state.disabled,
        roleDenied: state.roleDenied,
        templateDenied: state.templateDenied,
      }) !== savedSnapshot
    );
  }, [state, savedSnapshot]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  async function savePolicy() {
    if (!state || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await window.smartVyapar.dmsFeatureControl({
        action: 'save',
        disabled: state.disabled,
        roleDenied: state.roleDenied,
        templateDenied: state.templateDenied,
      });
      if (!result.success || !result.data) throw new Error(result.error || 'Could not save feature settings.');
      setState(result.data);
      setSavedSnapshot(
        JSON.stringify({
          disabled: result.data.disabled,
          roleDenied: result.data.roleDenied,
          templateDenied: result.data.templateDenied,
        }),
      );
      onSaved?.(result.data.disabled);
      setNotice('Company feature availability and role permissions saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save feature settings.');
    } finally {
      setBusy(false);
    }
  }

  function setDenied(denied: Capability[]) {
    if (ROLE_TEMPLATES[role].baseRole === 'ADMIN') return;
    setState((current) => {
      if (!current) return current;
      return role === 'BANKING' || role === 'ORDER_CREATION'
        ? { ...current, roleDenied: { ...current.roleDenied, [role]: denied } }
        : { ...current, templateDenied: { ...current.templateDenied, [role]: denied } };
    });
  }

  function handleRoleChange(nextRole: RoleTemplateId) {
    if (nextRole === role) return;
    if (isDirty && !window.confirm('You have unsaved permission changes. Continue switching role preview?')) {
      return;
    }
    setRole(nextRole);
  }

  async function saveCustomRole() {
    if (!custom || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await window.smartVyapar.dmsCustomRoles({
        action: 'save',
        id: custom.id || undefined,
        name: custom.name,
        baseRole: custom.baseRole,
        templateId: custom.templateId,
        permissions: custom.permissions,
        isActive: custom.isActive,
      });
      if (!result.success || !result.data) throw new Error(result.error || 'Could not save the custom role.');
      onRolesChanged(result.data);
      setCustomModalOpen(false);
      setCustom(null);
      setNotice(`Custom role "${custom.name}" saved.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the custom role.');
    } finally {
      setBusy(false);
    }
  }

  const roleActions = useMemo(() => templateCapabilities(role), [role]);
  const selectedBase = ROLE_TEMPLATES[role].baseRole;
  const isAdminPreview = selectedBase === 'ADMIN';
  const selectedDenied =
    (role === 'BANKING' || role === 'ORDER_CREATION' ? state?.roleDenied[role] : state?.templateDenied[role]) ?? [];

  const assignedUsersCount = useMemo(
    () =>
      users.filter((u) => {
        const tmpl = u.profile.roleTemplate ?? (u.role === 'ADMIN' ? 'COMPANY_ADMIN' : u.role);
        return tmpl === role;
      }).length,
    [users, role],
  );

  const effectiveRoleActionsCount = useMemo(() => {
    if (!state) return 0;
    return MATRIX_CAPABILITIES.filter(cap => permissionMatrixCell(role, cap, state).checked).length;
  }, [state, role]);

  const filteredFeatures = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (Object.entries(FEATURE_REGISTRY) as [FeatureId, string][]).filter(
      ([feature, label]) =>
        !q || label.toLowerCase().includes(q) || feature.toLowerCase().includes(q),
    );
  }, [search]);

  function openNewCrossModuleRole() {
    const template = isAdminPreview ? 'ORDER_CREATION' : role;
    const base = ROLE_TEMPLATES[template].baseRole;
    if (base === 'ADMIN') return;
    setCustom({
      id: '',
      name: '',
      baseRole: base,
      templateId: template,
      permissions: state ? templateCapabilities(template).filter(action => permissionMatrixCell(template, action, state).checked) : [],
      isActive: true,
      assignedUsers: [],
    });
    setCustomSearch('');
    setCustomModalOpen(true);
  }

  if (!state) {
    return (
      <PageSection title="Feature Control Panel">
        <ErrorState message={error} />
        {!error && <p style={{ fontSize: 13.5, color: '#64748B', margin: 0 }}>Loading feature access policy…</p>}
      </PageSection>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <PageSection
        title="Feature Control Panel"
        description="Manage company-wide module availability, role permission matrices, and cross-module custom roles."
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isDirty && <StatusBadge status="Unsaved Changes" tone="warning" />}
            <Button variant="primary" disabled={busy || !isDirty} onClick={() => void savePolicy()}>
              <Save size={15} /> {busy ? 'Saving…' : 'Save Policy Changes'}
            </Button>
          </div>
        }
      >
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
              marginBottom: 14,
            }}
          >
            <CheckCircle2 size={16} />
            <span>{notice}</span>
          </div>
        )}

        <SummaryGrid>
          <SummaryCard
            label="Enabled Company Modules"
            value={state.implemented.length - state.disabled.length}
            icon={<Layers size={18} />}
          />
          <SummaryCard
            label="Disabled Company Modules"
            value={state.disabled.length}
            icon={<Lock size={18} />}
          />
          <SummaryCard
            label={`Allowed Template Actions (${ROLE_TEMPLATES[role].label})`}
            value={effectiveRoleActionsCount}
            icon={<ShieldCheck size={18} />}
          />
          <SummaryCard
            label="Assigned Users on Role"
            value={assignedUsersCount}
            icon={<Sliders size={18} />}
          />
        </SummaryGrid>
      </PageSection>

      {/* 1. Company Feature Availability */}
      <PageSection
        title="1. Company Feature Availability"
        description="Enable or disable modules across the entire company. Mandatory core system modules cannot be disabled."
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
          {filteredFeatures.map(([feature, label]) => {
            const implemented = state.implemented.includes(feature);
            const enabled = !state.disabled.includes(feature);
            const isMandatory = PROTECTED_FEATURES.has(feature);
            return (
              <label
                key={feature}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: `1px solid ${!implemented ? '#E2E8F0' : enabled ? '#CBD5E1' : '#FCD34D'}`,
                  background: !implemented ? '#F8FAFC' : enabled ? '#FFFFFF' : '#FFFBEB',
                  cursor: busy || !implemented || isMandatory ? 'default' : 'pointer',
                  fontSize: 13.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={implemented && enabled}
                    disabled={busy || !implemented || isMandatory}
                    onChange={() =>
                      setState({
                        ...state,
                        disabled: enabled
                          ? [...state.disabled, feature]
                          : state.disabled.filter((item) => item !== feature),
                      })
                    }
                  />
                  <span style={{ fontWeight: 500, color: implemented ? '#0F172A' : '#94A3B8' }}>{label}</span>
                </div>
                {!implemented ? (
                  <StatusBadge status="Pending" tone="neutral" />
                ) : isMandatory ? (
                  <StatusBadge status="Core" tone="info" />
                ) : enabled ? (
                  <StatusBadge status="Active" tone="success" />
                ) : (
                  <StatusBadge status="Disabled" tone="warning" />
                )}
              </label>
            );
          })}
        </div>
      </PageSection>

      {/* 2. Role Permission Matrix */}
      <PageSection
        title="2. Role Permission Matrix"
        description="Review registered actions and configure existing template restrictions. User-specific record, branch and sensitive-field scopes apply separately."
      >
        <FilterToolbar>
          <div style={{ minWidth: 230 }}>
            <FormField label="Role Template" htmlFor="feature-role">
              <Select
                id="feature-role"
                value={role}
                onChange={(event) => handleRoleChange(event.target.value as RoleTemplateId)}
              >
                {Object.entries(ROLE_TEMPLATES)
                  .map(([key, item]) => (
                    <option key={key} value={key}>
                      {item.label}
                    </option>
                  ))}
              </Select>
            </FormField>
          </div>

          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 200 }}>
            <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
            <Input
              aria-label="Search modules"
              placeholder="Filter modules in matrix..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              style={{ paddingLeft: 34 }}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <Button size="sm" variant="secondary" disabled={busy || isAdminPreview} onClick={() => setDenied([])}>
              <RotateCcw size={14} /> Reset Defaults
            </Button>
            <Button size="sm" variant="secondary" disabled={busy || isAdminPreview} onClick={() => setDenied([])}>
              Select All
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || isAdminPreview}
              onClick={() => setDenied(roleActions.filter((action) => action !== 'branches.view'))}
            >
              Clear All
            </Button>
            <Button size="sm" variant="primary" disabled={busy || isAdminPreview} onClick={openNewCrossModuleRole}>
              <Copy size={14} /> Clone / Create Custom Role
            </Button>
          </div>
        </FilterToolbar>

        {isAdminPreview && (
          <p role="note" style={{ fontSize: 13, color: '#475569', margin: '0 0 12px' }}>
            Company Owner and Company Admin currently share the administrator authorization model.
            This is a read-only preview of registered actions; independent administrator policies are not implemented yet.
          </p>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 12, fontSize: 12, color: '#475569' }}>
          <span>Legend:</span>
          <span style={{ color: '#065F46', fontWeight: 600 }}>Checked = Allowed by Template</span>
          <span style={{ color: '#991B1B', fontWeight: 600 }}>Unchecked = Not Granted or Denied</span>
          <span style={{ color: '#92400E', fontWeight: 600 }}>Locked = Protected, Not Granted, Inherited Restriction or Company Disabled</span>
          <span style={{ color: '#94A3B8' }}>N/A = Action not registered; — = Module unavailable</span>
        </div>

        <div className="sv-table-wrap">
          <table className="sv-table">
            <thead>
              <tr>
                {MATRIX_COLUMN_HEADERS.map((col) => (
                  <th key={col.label} style={col.align === 'center' ? { textAlign: 'center' } : undefined}>
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
          {filteredFeatures.map(([feature, label]) => {
            const implemented = state.implemented.includes(feature);
            const companyEnabled = !state.disabled.includes(feature);
            const featureCaps = MATRIX_CAPABILITIES.filter((a) => a.startsWith(`${feature}.`));
            const extraCaps = featureCaps.filter(
              (a) => !PRIMARY_MATRIX_ACTIONS.includes(a.split('.')[1] as typeof PRIMARY_MATRIX_ACTIONS[number]),
            );

            return (
              <tr key={feature} style={!companyEnabled ? { background: '#FFFBEB' } : undefined}>
                <td style={{ fontWeight: 600, color: '#0F172A', whiteSpace: 'nowrap' }}>{label}</td>
                <td>
                  {!implemented ? (
                    <StatusBadge status="Unavailable" tone="neutral" />
                  ) : companyEnabled ? (
                    <StatusBadge status="Enabled" tone="success" />
                  ) : (
                    <StatusBadge status="Company Disabled" tone="warning" />
                  )}
                </td>
                {PRIMARY_MATRIX_ACTIONS.map((actionKey) => {
                  const cap = `${feature}.${actionKey}` as Capability;
                  const cell = permissionMatrixCell(role, cap, state);
                  if (cell.state === 'NOT_APPLICABLE' || cell.state === 'UNAVAILABLE') {
                    return (
                      <td key={actionKey} title={cell.reason} style={{ textAlign: 'center', color: '#94A3B8', fontSize: 12 }}>
                        {cell.state === 'UNAVAILABLE' ? '—' : 'N/A'}
                      </td>
                    );
                  }
                  const denied = selectedDenied.includes(cap);
                  const isLocked = busy || !cell.editable;
                  const isChecked = cell.checked;

                  return (
                    <td key={actionKey} style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        aria-label={`${label} ${ACTION_LABELS[actionKey]}: ${cell.reason}`}
                        checked={isChecked}
                        disabled={isLocked}
                        title={cell.reason}
                        onChange={() =>
                          setDenied(
                            denied ? selectedDenied.filter((item) => item !== cap) : [...selectedDenied, cap],
                          )
                        }
                      />
                    </td>
                  );
                })}
                <td>
                  {!implemented || extraCaps.length === 0 ? (
                    <span style={{ color: '#94A3B8', fontSize: 12 }}>{!implemented ? '—' : 'N/A'}</span>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                      {extraCaps.map((cap) => {
                        const actionKey = cap.slice(feature.length + 1);
                        const denied = selectedDenied.includes(cap);
                        const cell = permissionMatrixCell(role, cap, state);
                        const isLocked = busy || !cell.editable;
                        const isChecked = cell.checked;
                        return (
                          <label
                            key={cap}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: 12,
                              color: !companyEnabled ? '#92400E' : !cell.editable ? '#64748B' : '#0F172A',
                              cursor: isLocked ? 'default' : 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={isLocked}
                              title={cell.reason}
                              aria-label={`${label} ${ACTION_LABELS[actionKey] ?? actionKey}: ${cell.reason}`}
                              onChange={() =>
                                setDenied(
                                  denied ? selectedDenied.filter((item) => item !== cap) : [...selectedDenied, cap],
                                )
                              }
                            />
                            <span>{ACTION_LABELS[actionKey] ?? actionKey}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
            </tbody>
          </table>
        </div>

        {isDirty && (
          <div
            style={{
              marginTop: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 14px',
              borderRadius: 8,
              background: '#FFFBEB',
              border: '1px solid #FCD34D',
              fontSize: 13,
              color: '#92400E',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={16} />
              You have unsaved company feature or role permission changes.
            </span>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void savePolicy()}>
              <Save size={14} /> Save Changes
            </Button>
          </div>
        )}
      </PageSection>

      {/* 3. Custom Roles (Cross-Module) */}
      <PageSection
        title="3. Custom Roles (Cross-Module Capabilities)"
        description="Create tailored cross-module roles (e.g., Purchase & Banking Operator) using supported delegatable actions without exposing admin-only system controls."
        actions={
          <Button size="sm" variant="primary" disabled={busy} onClick={openNewCrossModuleRole}>
            <Copy size={14} /> New Custom Role
          </Button>
        }
      >
        {customRoles.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13.5, color: '#64748B' }}>
            No custom roles created yet. Click <strong>New Custom Role</strong> or clone any role template above.
          </p>
        ) : (
          <DataTable
            columns={[
              { key: 'name', header: 'Custom Role Name', render: (item) => <span style={{ fontWeight: 600, color: '#0F172A' }}>{item.name}</span> },
              { key: 'template', header: 'Base Template', render: (item) => ROLE_TEMPLATES[item.templateId ?? item.baseRole]?.label ?? item.baseRole },
              { key: 'permissions', header: 'Permissions', align: 'right', render: (item) => item.permissions.length },
              { key: 'assignedUsers', header: 'Assigned Users', align: 'right', render: (item) => item.assignedUsers.length },
              { key: 'status', header: 'Status', render: (item) => <StatusBadge status={item.isActive ? 'ACTIVE' : 'INACTIVE'} tone={item.isActive ? 'success' : 'danger'} /> },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (item) => (
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        setCustom(item);
                        setCustomSearch('');
                        setCustomModalOpen(true);
                      }}
                    >
                      <Edit3 size={14} /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        setCustom({
                          ...item,
                          id: '',
                          name: `${item.name} Copy`,
                          assignedUsers: [],
                        });
                        setCustomSearch('');
                        setCustomModalOpen(true);
                      }}
                    >
                      <Copy size={14} /> Clone
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={customRoles}
            rowKey={(item) => item.id}
          />
        )}
      </PageSection>

      <Modal
        open={customModalOpen && Boolean(custom)}
        onClose={() => {
          setCustomModalOpen(false);
          setCustom(null);
        }}
        title={custom?.id ? `Edit Custom Role · ${custom.name}` : 'Create Custom Role'}
        maxWidth={960}
      >
        {custom && (
          <div>
            <FormGrid columns={3}>
              <FormField label="Custom Role Name" required htmlFor="custom-role-name">
                <Input
                  id="custom-role-name"
                  value={custom.name}
                  maxLength={80}
                  placeholder="e.g. Purchase and Banking Operator"
                  onChange={(event) => setCustom({ ...custom, name: event.target.value })}
                />
              </FormField>
              <FormField label="Base Template" htmlFor="custom-role-template">
                <Select
                  id="custom-role-template"
                  disabled={Boolean(custom.id)}
                  value={custom.templateId ?? custom.baseRole}
                  onChange={(e) => {
                    const tmpl = e.target.value as RoleTemplateId;
                    setCustom({
                      ...custom,
                      templateId: tmpl,
                      baseRole: ROLE_TEMPLATES[tmpl].baseRole as 'BANKING' | 'ORDER_CREATION',
                    });
                  }}
                >
                  {Object.entries(ROLE_TEMPLATES)
                    .filter(([, def]) => def.baseRole !== 'ADMIN')
                    .map(([key, def]) => (
                      <option key={key} value={key}>{def.label}</option>
                    ))}
                </Select>
              </FormField>
              <FormField label="Role Status" htmlFor="custom-role-active">
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 38, fontSize: 14, cursor: 'pointer' }}>
                  <input
                    id="custom-role-active"
                    type="checkbox"
                    checked={custom.isActive}
                    onChange={(event) => setCustom({ ...custom, isActive: event.target.checked })}
                  />
                  <span>{custom.isActive ? 'Active' : 'Inactive'}</span>
                </label>
              </FormField>
            </FormGrid>

            <FilterToolbar>
              <div style={{ position: 'relative', flex: '1 1 220px' }}>
                <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
                <Input
                  aria-label="Filter custom role modules"
                  placeholder="Search module..."
                  value={customSearch}
                  onChange={(e) => setCustomSearch(e.target.value)}
                  style={{ paddingLeft: 34 }}
                />
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setCustom({ ...custom, permissions: [...DELEGATABLE_CAPABILITIES] })}
              >
                Select All Delegatable
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setCustom({ ...custom, permissions: ['branches.view'] })}
              >
                Clear All
              </Button>
            </FilterToolbar>

            <div className="sv-table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
              <table className="sv-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    {PRIMARY_MATRIX_ACTIONS.map((key) => (
                      <th key={key} style={{ textAlign: 'center' }}>{ACTION_LABELS[key]}</th>
                    ))}
                    <th>Additional Actions</th>
                  </tr>
                </thead>
                <tbody>
                {(Object.entries(FEATURE_CAPABILITIES) as [FeatureId, Capability[]][])
                  .filter(([feat]) => {
                    const q = customSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      (FEATURE_REGISTRY[feat] ?? feat).toLowerCase().includes(q) ||
                      feat.toLowerCase().includes(q)
                    );
                  })
                  .map(([feature, caps]) => {
                    const extraCaps = caps.filter(
                      (c) => !PRIMARY_MATRIX_ACTIONS.includes(c.split('.')[1] as typeof PRIMARY_MATRIX_ACTIONS[number]),
                    );
                    return (
                      <tr key={feature}>
                        <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{FEATURE_REGISTRY[feature] ?? feature}</td>
                        {PRIMARY_MATRIX_ACTIONS.map((actionKey) => {
                          const cap = `${feature}.${actionKey}` as Capability;
                          if (!caps.includes(cap)) {
                            return (
                              <td key={actionKey} style={{ textAlign: 'center', color: '#94A3B8', fontSize: 12 }}>
                                N/A
                              </td>
                            );
                          }
                          const checked = custom.permissions.includes(cap);
                          const locked = cap === 'branches.view';
                          return (
                            <td key={actionKey} style={{ textAlign: 'center' }}>
                              <input
                                type="checkbox"
                                checked={checked || locked}
                                disabled={locked}
                                onChange={(e) =>
                                  setCustom({
                                    ...custom,
                                    permissions: e.target.checked
                                      ? [...custom.permissions, cap]
                                      : custom.permissions.filter((p) => p !== cap),
                                  })
                                }
                              />
                            </td>
                          );
                        })}
                        <td>
                          {extraCaps.length === 0 ? (
                            <span style={{ color: '#94A3B8', fontSize: 12 }}>N/A</span>
                          ) : (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                              {extraCaps.map((cap) => {
                                const actionKey = cap.slice(feature.length + 1);
                                return (
                                  <label key={cap} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                                    <input
                                      type="checkbox"
                                      checked={custom.permissions.includes(cap)}
                                      onChange={(e) =>
                                        setCustom({
                                          ...custom,
                                          permissions: e.target.checked
                                            ? [...custom.permissions, cap]
                                            : custom.permissions.filter((p) => p !== cap),
                                        })
                                      }
                                    />
                                    <span>{ACTION_LABELS[actionKey] ?? actionKey}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <FormActionFooter>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setCustomModalOpen(false);
                  setCustom(null);
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" disabled={busy || !custom.name.trim()} onClick={() => void saveCustomRole()}>
                <Save size={15} /> {busy ? 'Saving…' : 'Save Custom Role'}
              </Button>
            </FormActionFooter>
          </div>
        )}
      </Modal>
    </div>
  );
}

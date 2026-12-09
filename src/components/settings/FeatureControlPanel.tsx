import { useEffect, useState } from 'react';
import { FEATURE_REGISTRY, ROLE_TEMPLATES, templateCapabilities, type Capability, type CustomDmsRole, type FeatureControlState, type FeatureId, type RoleTemplateId } from '../../../shared/models/feature-control';
import { Button, ErrorState, FormField, FormGrid, FormSection, Input, Select } from '../ui';

const protectedFeatures: FeatureId[] = ['users', 'companyWorkspace', 'companyProfile', 'branches', 'application'];

export default function FeatureControlPanel({ onSaved, customRoles, onRolesChanged }: {
  onSaved?: (disabled: FeatureId[]) => void;
  customRoles: CustomDmsRole[];
  onRolesChanged: (roles: CustomDmsRole[]) => void;
}) {
  const [state, setState] = useState<FeatureControlState>();
  const [role, setRole] = useState<RoleTemplateId>('ORDER_CREATION');
  const [custom, setCustom] = useState<CustomDmsRole>();
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void window.smartVyapar.dmsFeatureControl({ action: 'get' }).then(result => {
      if (result.success && result.data) setState(result.data);
      else setError(result.error || 'Could not load feature settings.');
    }).catch(() => setError('Could not load feature settings.'));
  }, []);

  async function save() {
    if (!state || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await window.smartVyapar.dmsFeatureControl({
        action: 'save', disabled: state.disabled, roleDenied: state.roleDenied, templateDenied: state.templateDenied,
      });
      if (!result.success || !result.data) throw new Error(result.error || 'Could not save feature settings.');
      setState(result.data);
      onSaved?.(result.data.disabled);
      setNotice('Feature access saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save feature settings.');
    } finally {
      setBusy(false);
    }
  }

  function setDenied(denied: Capability[]) {
    setState(current => {
      if (!current) return current;
      return role === 'BANKING' || role === 'ORDER_CREATION'
        ? { ...current, roleDenied: { ...current.roleDenied, [role]: denied } }
        : { ...current, templateDenied: { ...current.templateDenied, [role]: denied } };
    });
  }

  async function saveCustom() {
    if (!custom || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.smartVyapar.dmsCustomRoles({ action: 'save',
        id: custom.id || undefined, name: custom.name, baseRole: custom.baseRole, templateId: custom.templateId,
        permissions: custom.permissions, isActive: custom.isActive });
      if (!result.success || !result.data) throw new Error(result.error || 'Could not save the custom role.');
      onRolesChanged(result.data);
      setCustom(undefined);
      setNotice('Custom role saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the custom role.');
    } finally {
      setBusy(false);
    }
  }

  const roleActions = templateCapabilities(role);
  const selectedBase = ROLE_TEMPLATES[role].baseRole;
  const selectedDenied = (role === 'BANKING' || role === 'ORDER_CREATION'
    ? state?.roleDenied[role] : state?.templateDenied[role]) ?? [];
  const inheritedRestrictions = selectedBase !== 'ADMIN' && role !== selectedBase ? state?.roleDenied[selectedBase] ?? [] : [];

  return <FormSection title="Feature Control Panel" description="Configure company availability and restrict the actions inherited by a role.">
    <ErrorState message={error} />
    {state && <>
      <FormGrid columns={2}>
        <FormField label="Role" htmlFor="feature-role">
          <Select id="feature-role" value={role} onChange={event => setRole(event.target.value as RoleTemplateId)}>
            {Object.entries(ROLE_TEMPLATES).filter(([, item]) => item.baseRole !== 'ADMIN')
              .map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
          </Select>
        </FormField>
        <FormField label="Module search" htmlFor="feature-search">
          <Input id="feature-search" value={search} onChange={event => setSearch(event.target.value)} />
        </FormField>
      </FormGrid>
      <Button onClick={() => setDenied([])} disabled={busy}>Reset to role defaults</Button>{' '}
      <Button onClick={() => setDenied(roleActions.filter(action => action !== 'branches.view'))} disabled={busy}>Clear eligible actions</Button>
      {(Object.entries(FEATURE_REGISTRY) as [FeatureId, string][])
        .filter(([, label]) => label.toLowerCase().includes(search.trim().toLowerCase()))
        .map(([feature, label]) => {
          const implemented = state.implemented.includes(feature);
          const enabled = !state.disabled.includes(feature);
          const actions = roleActions.filter(action => action.startsWith(feature + '.'));
          return <details className="sv-card" key={feature}>
            <summary>{label} ? {implemented ? enabled ? 'Available' : 'Disabled' : 'Unavailable'}</summary>
            {implemented && <label><input type="checkbox" checked={enabled}
              disabled={busy || protectedFeatures.includes(feature)}
              onChange={() => setState({ ...state, disabled: enabled ? [...state.disabled, feature]
                : state.disabled.filter(item => item !== feature) })} /> Enabled for company</label>}
            {actions.length > 0 && <ul>{actions.map(action => {
              const denied = selectedDenied.includes(action);
              const inherited = inheritedRestrictions.includes(action);
              return <li key={action}><label><input type="checkbox" checked={!denied && !inherited}
                disabled={busy || inherited || action === 'branches.view'}
                onChange={() => setDenied(denied ? selectedDenied.filter(item => item !== action)
                  : [...selectedDenied, action])} /> {action.slice(feature.length + 1)} ? {inherited ? 'Blocked by base role' : enabled && !denied ? 'Allowed' : 'Blocked'}</label></li>;
            })}</ul>}
          </details>;
        })}
      <FormSection title="Custom roles">
        <Button disabled={busy} onClick={() => {
          if (selectedBase === 'ADMIN') return;
          setCustom({ id: '', name: '', baseRole: selectedBase, templateId: role,
            permissions: roleActions.filter(action => !selectedDenied.includes(action) && !inheritedRestrictions.includes(action)),
            isActive: true, assignedUsers: [] });
        }}>Clone selected role</Button>
        {customRoles.map(item => <div className="sv-card" key={item.id}>
          <span>{item.name} ? {item.isActive ? 'Active' : 'Inactive'} ? {item.assignedUsers.length} assigned</span>{' '}
          <Button disabled={busy} onClick={() => setCustom(item)}>Edit role</Button>{' '}
          <Button disabled={busy} onClick={() => setCustom({ ...item, id: '', name: item.name + ' copy', assignedUsers: [] })}>Clone</Button>
        </div>)}
        {custom && <FormGrid columns={2}>
          <FormField label="Custom role name" htmlFor="custom-role-name">
            <Input id="custom-role-name" value={custom.name} maxLength={80}
              onChange={event => setCustom({ ...custom, name: event.target.value })} />
          </FormField>
          <label><input type="checkbox" checked={custom.isActive}
            onChange={event => setCustom({ ...custom, isActive: event.target.checked })} /> Active</label>
          {templateCapabilities(custom.templateId ?? custom.baseRole).map(action => <label key={action}>
            <input type="checkbox" checked={custom.permissions.includes(action)} disabled={action === 'branches.view'}
              onChange={event => setCustom({ ...custom, permissions: event.target.checked
                ? [...custom.permissions, action] : custom.permissions.filter(item => item !== action) })} /> {action}
          </label>)}
          <Button disabled={busy} onClick={() => void saveCustom()}>Save custom role</Button>
          <Button disabled={busy} onClick={() => setCustom(undefined)}>Cancel</Button>
        </FormGrid>}
      </FormSection>
      <Button variant="primary" disabled={busy} onClick={() => void save()}>Save Changes</Button>
      {notice && <p role="status">{notice}</p>}
    </>}
  </FormSection>;
}

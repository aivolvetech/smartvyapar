import type { BankingWorkspace } from '../../../shared/models/dms-banking';
import FeatureControlPanel from './FeatureControlPanel';
import { ROLE_TEMPLATES, templateCapabilities, type RoleTemplateId, type Capability, type CustomDmsRole, type FeatureId } from '../../../shared/models/feature-control';
import { FormEvent, useEffect, useState } from 'react';
import type { Branch, StockLocation } from '../../../shared/models/branch';
import { ActivityTimeline, FormField, FormSection, Input, Select, formatDateTimeDisplay } from '../ui';
import { USER_PROFILE_FIELDS, type DmsUserProfile, type DmsUserProfileField, type DmsRole, type DmsUserRequest, type DmsUserSummary, type DmsUserActivity, type SalesOrderVisibility } from '../../../shared/models/dms-session';

const roles: Record<DmsRole, string> = {
  ADMIN: 'Administrator',
  BANKING: 'Banking User',
  ORDER_CREATION: 'Order Creation User',
};

export default function DmsUsersModule({ onFeaturesSaved }: { onFeaturesSaved?: (disabled: FeatureId[]) => void }) {
  const [activity, setActivity] = useState<DmsUserActivity[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomDmsRole[]>([]);
  const [users, setUsers] = useState<DmsUserSummary[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankingWorkspace['accounts']>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [stockLocations, setStockLocations] = useState<StockLocation[] | null>(null);
  const [selected, setSelected] = useState('');
  const [editTemplate, setEditTemplate] = useState<RoleTemplateId>('ORDER_CREATION');
  const editRole = ROLE_TEMPLATES[editTemplate].baseRole;
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const user = users.find(item => item.username === selected);

  async function run(request: DmsUserRequest) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const result = await window.smartVyapar.dmsUsers(request);
      if (!result.success || !result.data) throw new Error(result.error || 'Could not save the user.');
      setUsers(result.data);
      if (request.action !== 'list') setMessage('User updated.');
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run({ action: 'list' });
    void window.smartVyapar.dmsCustomRoles({ action: 'list' }).then(result => {
      if (result.success) setCustomRoles(result.data ?? []);
    });
    void window.smartVyapar.listBranches({ status: 'ACTIVE' }).then(result => {
      if (result.success) setBranches(result.data ?? []);
    });
    void window.smartVyapar.listStockLocations().then(result => {
      if (result.success) setStockLocations((result.data ?? []).filter(location => location.isActive));
    });
  }, []);

  useEffect(() => {
    if (editRole !== 'BANKING') return;
    let active = true;
    void window.smartVyapar.banking({ action: 'list' }).then(result => {
      if (active && result.success) setBankAccounts(result.data?.accounts ?? []);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [editRole]);

  useEffect(() => {
    setActivity([]);
    if (!user?.userId) return;
    let active = true;
    const activityFor = user.userId;
    void window.smartVyapar.dmsUsers({ action: 'list', activityFor }).then(result => {
      if (active && result.success) setActivity(result.data?.find(item => item.userId === activityFor)?.activity ?? []);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [user, message]);

  function submit(event: FormEvent<HTMLFormElement>, action: 'create' | 'update' | 'reset') {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const username = action === 'create' ? String(values.get('username')) : selected;
    const requestedTemplate = String(values.get('role')) as RoleTemplateId;
    const role = ROLE_TEMPLATES[requestedTemplate]?.baseRole ?? editRole;
    const password = String(values.get('password'));
    const profile = Object.fromEntries(Object.keys(USER_PROFILE_FIELDS).map(key =>
      [key, String(values.get('user-' + key) ?? '')])) as DmsUserProfile;
    if (action !== 'reset') profile.roleTemplate = requestedTemplate;
    if (action === 'update' && role !== 'ADMIN') profile.assignedStockLocationsOnly = values.get('assignedStockLocationsOnly') === 'on';
    if (action === 'update' && role === 'BANKING') profile.assignedBankAccountsOnly = values.get('assignedBankAccountsOnly') === 'on';
    if (action === 'update' && role === 'ORDER_CREATION') profile.salesOrderVisibility = String(values.get('salesOrderVisibility')) as SalesOrderVisibility;
    if (action === 'create') void run({ action, username, role, password, profile }).then(ok => { if (ok) form.reset(); });
    if (action === 'update') void run({ action, username, role, profile, isActive: values.get('active') === 'on',
      branchIds: values.getAll('branch').map(String),
      defaultBranchId: String(values.get('defaultBranch') ?? '') || null,
      customRoleId: String(values.get('customRole') ?? '') || null,
      managerId: String(values.get('manager') ?? '') || null,
      deniedPermissions: values.getAll('deny').map(String) as Capability[],
      bankAccountIds: role === 'BANKING' && bankAccounts.length ? values.getAll('bankAccount').map(String) : undefined,
      stockLocationIds: role !== 'ADMIN' && stockLocations !== null ? values.getAll('stockLocation').map(String) : undefined,
      customerCodes: values.has('customerCodes')
        ? String(values.get('customerCodes')).split(',').map(code => code.trim()).filter(Boolean)
        : undefined });
    if (action === 'reset') void run({ action, username, password }).then(ok => { if (ok) form.reset(); });
  }

  const profileFields = (record?: DmsUserSummary) =>
    (Object.entries(USER_PROFILE_FIELDS) as [DmsUserProfileField, string][]).map(([key, label]) => (
      <FormField key={key} label={label} htmlFor={`${record?.userId ?? 'new'}-${key}`}>
        <Input id={`${record?.userId ?? 'new'}-${key}`} name={'user-' + key}
          type={key === 'email' ? 'email' : 'text'} defaultValue={record?.profile?.[key] ?? ''} maxLength={120} />
      </FormField>
    ));
  const roleOptions = Object.entries(ROLE_TEMPLATES).map(([value, definition]) => <option key={value} value={value}>{definition.label}</option>);
  return <section className="card-surface">
    <h2>Users &amp; Permissions</h2>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <form onSubmit={event => submit(event, 'create')} className="module-toolbar">
      {profileFields()}
      <label>Username <input className="form-input" name="username" required minLength={2} maxLength={40} /></label>
      <label>Role <select className="form-input" name="role" defaultValue="ORDER_CREATION">{roleOptions}</select></label>
      <label>Password <input className="form-input" name="password" type="password" autoComplete="new-password"
        required minLength={12} maxLength={200} /></label>
      <button className="app-btn btn-primary" disabled={busy}>Create User</button>
    </form>
    <label>User to manage <select className="form-input" value={selected} onChange={event => {
      const username = event.target.value;
      setSelected(username);
      const record = users.find(item => item.username === username);
      setEditTemplate(record?.profile.roleTemplate ?? (record?.role === 'ADMIN' ? 'COMPANY_ADMIN' : record?.role ?? 'ORDER_CREATION'));
    }}>
      <option value="">Select user</option>
      {users.map(item => <option key={item.username} value={item.username}>
        {item.username} · {ROLE_TEMPLATES[item.profile.roleTemplate ?? (item.role === 'ADMIN' ? 'COMPANY_ADMIN' : item.role)]?.label ?? roles[item.role]}{item.isActive ? '' : ' · Inactive'}
      </option>)}
    </select></label>
    {user && <div key={user.username}>
      <form className="module-toolbar" onSubmit={event => submit(event, 'update')}>
        {profileFields(user)}
        <FormField label="Custom role" htmlFor="user-custom-role">
          <Select id="user-custom-role" name="customRole" defaultValue={user.customRoleId ?? ''}>
            <option value="">Use base role</option>
            {customRoles.filter(role => (role.templateId ?? role.baseRole) === editTemplate && (role.isActive || role.id === user.customRoleId))
              .map(role => <option key={role.id} value={role.id}>{role.name} ({roles[role.baseRole]})</option>)}
          </Select>
        </FormField>
        <FormField label="Reporting manager" htmlFor="user-manager">
          <Select id="user-manager" name="manager" defaultValue={user.managerId ?? ''}>
            <option value="">No reporting manager</option>
            {users.filter(item => item.userId !== user.userId && item.isActive)
              .map(item => <option key={item.userId} value={item.userId}>{item.profile.fullName ?? item.username}</option>)}
          </Select>
        </FormField>
        {editRole === 'BANKING' && <fieldset>
          <legend>Bank and cash account visibility</legend>
          <label><input type="checkbox" name="assignedBankAccountsOnly" defaultChecked={user.profile.assignedBankAccountsOnly} />
            Limit to assigned accounts and their ledger movements</label>
          {bankAccounts.map(account => <label key={account.id}>
            <input type="checkbox" name="bankAccount" value={account.id} defaultChecked={user.bankAccountIds.includes(account.id)} />
            {account.name} ({account.kind})
          </label>)}
        </fieldset>}
        {editRole === 'ORDER_CREATION' && <>
          <FormField label="Sales order visibility" htmlFor="user-order-visibility">
            <Select key={editTemplate} id="user-order-visibility" name="salesOrderVisibility"
              defaultValue={user.profile.salesOrderVisibility ?? (user.profile.ownSalesOrdersOnly || editTemplate === 'SALESPERSON'
                ? 'OWN' : editTemplate === 'SALES_MANAGER' ? 'TEAM' : 'COMPANY')}>
              <option value="COMPANY">All company sales orders on the Main Branch</option>
              <option value="OWN">Own sales orders</option>
              <option value="CUSTOMERS">Orders for assigned customers</option>
              <option value="TEAM">Own and reporting team orders</option>
            </Select>
          </FormField>
          <FormField label="Assigned customer codes" htmlFor="user-customer-codes" hint="Separate customer codes with commas.">
            <Input id="user-customer-codes" name="customerCodes" defaultValue={user.customerCodes.join(', ')} />
          </FormField>
        </>}
        {editRole !== 'ADMIN' && <details>
          <summary>Explicit user restrictions</summary>
          <p>Checked actions are blocked for this user even when the role allows them.</p>
          {templateCapabilities(editTemplate).filter(action => action !== 'branches.view').map(action => <label key={action}>
            <input type="checkbox" name="deny" value={action} defaultChecked={user.deniedPermissions.includes(action)} /> {action}
          </label>)}
        </details>}
        <fieldset>
          <legend>Assigned branches</legend>
          {branches.map(branch => <label key={branch.id}>
            <input type="checkbox" name="branch" value={branch.id} defaultChecked={user.branchIds.includes(branch.id)} /> {branch.name}
          </label>)}
          <FormField label="Default branch" htmlFor="user-default-branch">
            <Select id="user-default-branch" name="defaultBranch" defaultValue={user.defaultBranchId ?? ''}>
              <option value="">Company default</option>
              {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </Select>
          </FormField>
        </fieldset>
        {editRole !== 'ADMIN' && <fieldset>
          <legend>Assigned stock locations</legend>
          <label><input type="checkbox" name="assignedStockLocationsOnly" defaultChecked={user.profile.assignedStockLocationsOnly} />
            Limit visibility to assigned locations</label>
          {stockLocations?.map(location => <label key={location.id}>
            <input type="checkbox" name="stockLocation" value={location.id} defaultChecked={user.stockLocationIds.includes(location.id)} />
            {location.name}
          </label>)}
        </fieldset>}
        <label>Role <select className="form-input" name="role" value={editTemplate} onChange={event => setEditTemplate(event.target.value as RoleTemplateId)}>{roleOptions}</select></label>
        <label><input type="checkbox" name="active" defaultChecked={user.isActive} /> Active</label>
        <button className="app-btn" disabled={busy}>Save User</button>
      </form>
      <form className="module-toolbar" onSubmit={event => submit(event, 'reset')}>
        <label>New password <input className="form-input" name="password" type="password" autoComplete="new-password"
          required minLength={12} maxLength={200} /></label>
        <button className="app-btn" disabled={busy}>Reset Password</button>
      </form>
      <FormSection title="User activity">
        <p>Created {formatDateTimeDisplay(user.createdAt)} ? Updated {formatDateTimeDisplay(user.updatedAt)}</p>
        <ActivityTimeline items={activity.map(item => ({
          id: String(item.id),
          action: { CREATED: 'User created', UPDATED: 'User updated', PASSWORD_RESET: 'Password changed' }[item.action],
          actor: item.actor,
          timestamp: item.occurredAt,
        }))} />
      </FormSection>
    </div>}
    <FeatureControlPanel onSaved={onFeaturesSaved} customRoles={customRoles} onRolesChanged={setCustomRoles} />
  </section>;
}

import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  KeyRound,
  Plus,
  Search,
  Shield,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type { BankingWorkspace } from '../../../shared/models/dms-banking';
import type { CustomerListResult } from '../../../shared/models/customer';
import type { Branch, StockLocation } from '../../../shared/models/branch';
import {
  ACTION_LABELS,
  DELEGATABLE_CAPABILITIES,
  FEATURE_REGISTRY,
  ROLE_TEMPLATES,
  templateCapabilities,
  type Capability,
  type CustomDmsRole,
  type FeatureId,
  type RoleTemplateId,
} from '../../../shared/models/feature-control';
import {
  USER_PROFILE_FIELDS,
  type DmsRole,
  type DmsUserActivity,
  type DmsUserProfile,
  type DmsUserProfileField,
  type DmsUserRequest,
  type DmsUserSummary,
  type SalesOrderVisibility,
} from '../../../shared/models/dms-session';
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
  formatDateTimeDisplay,
} from '../ui';
import { useEscapeLayer } from '../../utils/escapeNavigation';
import { STANDARD_ROLES, type StandardRoleId } from '../../../shared/models/standard-role-migration';
import { storageTemplate, supportedFor } from '../../../shared/models/live-access';
import StandardAccessPanel from './StandardAccessPanel';
// Legacy role settings are deliberately not offered in the five-role migration workspace.

interface CustomerOption {
  id: string;
  customerCode: string;
  name: string;
  city?: string | null;
}

const ROLE_LABELS: Record<DmsRole, string> = {
  ADMIN: 'Administrator',
  BANKING: 'Banking User',
  ORDER_CREATION: 'Order Creation User',
};

function formatCapabilityLabel(cap: Capability): string {
  const [feature, action] = cap.split('.');
  const featureLabel = FEATURE_REGISTRY[feature as FeatureId] ?? feature;
  const actionLabel = ACTION_LABELS[action] ?? action;
  return `${featureLabel}: ${actionLabel}`;
}

function getTemplateForUser(user: DmsUserSummary): RoleTemplateId {
  return user.profile.roleTemplate ?? (user.role === 'ADMIN' ? 'COMPANY_ADMIN' : user.role);
}

export default function DmsUsersModule({
  currentUsername, standardRole,
  onSessionInvalidated,
}: {
  standardRole?: StandardRoleId;
  onFeaturesSaved?: (disabled: FeatureId[]) => void;
  currentUsername?: string;
  onSessionInvalidated?: () => void;
}) {
  const roleFor = (template:RoleTemplateId) => (Object.keys(storageTemplate) as StandardRoleId[]).find(r=>storageTemplate[r]===template);
  const labelFor = (template:RoleTemplateId) => roleFor(template) ? STANDARD_ROLES[roleFor(template)!] : ROLE_TEMPLATES[template]?.label;
  const templates = Object.entries(ROLE_TEMPLATES).filter(([id])=>roleFor(id as RoleTemplateId));
  const [users, setUsers] = useState<DmsUserSummary[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomDmsRole[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [stockLocations, setStockLocations] = useState<StockLocation[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankingWorkspace['accounts']>([]);
  const [selectedCustomers, setSelectedCustomers] = useState<CustomerOption[]>([]);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerResult, setCustomerResult] = useState<{
    search: string; page: number; options: CustomerOption[]; totalPages: number; error?: string;
  } | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  const [detailUsername, setDetailUsername] = useState<string | null>(null);
  const [activity, setActivity] = useState<DmsUserActivity[]>([]);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [accessTab,setAccessTab]=useState<'users'|'roles'|'modules'>('users');
  const [editingUser, setEditingUser] = useState<DmsUserSummary | null>(null);
  const [formTemplate, setFormTemplate] = useState<RoleTemplateId>('ORDER_CREATION');
  const [formCustomRoleId, setFormCustomRoleId] = useState<string>('');
  const [formManagerId, setFormManagerId] = useState<string>('');
  const [formBranchIds, setFormBranchIds] = useState<string[]>([]);
  const [formDefaultBranchId, setFormDefaultBranchId] = useState<string>('');
  const [formStockLocationIds, setFormStockLocationIds] = useState<string[]>([]);
  const [formAssignedLocationsOnly, setFormAssignedLocationsOnly] = useState(false);
  const [formBankAccountIds, setFormBankAccountIds] = useState<string[]>([]);
  const [formAssignedAccountsOnly, setFormAssignedAccountsOnly] = useState(false);
  const [formOrderVisibility, setFormOrderVisibility] = useState<SalesOrderVisibility>('COMPANY');
  const [formCustomerCodes, setFormCustomerCodes] = useState<string[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [formDeniedPermissions, setFormDeniedPermissions] = useState<Capability[]>([]);
  const [formActive, setFormActive] = useState(true);
  const [formProfile, setFormProfile] = useState<Record<DmsUserProfileField, string>>({
    fullName: '',
    employeeCode: '',
    email: '',
    mobile: '',
  });
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');

  // Reset password modal state
  const [resetTarget, setResetTarget] = useState<DmsUserSummary | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetVisible, setResetVisible] = useState(false);
  const [resetError, setResetError] = useState('');

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [review,setReview]=useState<'add'|'remove'|null>(null);
  const [mapping,setMapping]=useState(false);
  const [picked,pick]=useState<string[]>([]);
  const [retailers,selectRetailers]=useState<string[]>([]);
  const [dsrSearch,setDsrSearch]=useState('');
  const [busy, setBusy] = useState(false);

  const formBaseRole = ROLE_TEMPLATES[formTemplate]?.baseRole ?? 'ORDER_CREATION';
  const detailUser = useMemo(
    () => (detailUsername ? users.find((u) => u.username === detailUsername) ?? null : null),
    [detailUsername, users],
  );

  useEscapeLayer('detail', Boolean(detailUser) && !formOpen && !resetTarget, () => setDetailUsername(null));

  async function runUserRequest(request: DmsUserRequest, successMessage?: string) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const result = await window.smartVyapar.dmsUsers(request);
      if (!result.success || !result.data) throw new Error(result.error || 'Could not save user changes.');
      setUsers(result.data);
      if (successMessage) setMessage(successMessage);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void runUserRequest({ action: 'list' });
    if (!standardRole) void window.smartVyapar.dmsCustomRoles({ action: 'list' }).then((res) => {
      if (res.success) setCustomRoles(res.data ?? []);
    });
    void window.smartVyapar.listBranches({ status: 'ACTIVE' }).then((res) => {
      if (res.success) setBranches(res.data ?? []);
    });
    void window.smartVyapar.listStockLocations().then((res) => {
      if (res.success) setStockLocations((res.data ?? []).filter((l) => l.isActive));
    });
    void window.smartVyapar.banking({ action: 'list' }).then((res) => {
      if (res.success) setBankAccounts(res.data?.accounts ?? []);
    }).catch(() => undefined);

  }, []);

  useEffect(() => {
    if (!mapping && (!formOpen || !customerSearch.trim())) return;
    const search = customerSearch.trim();
    const page = customerPage;
    let active = true;
    setCustomerResult(null);
    const timer = window.setTimeout(() => {
      void window.smartVyapar.getCustomers({ search, page, pageSize: 40, isActive: true, excludeWalkIn: true })
        .then(res => {
          if (!active) return;
          if (!res.success || !res.data) throw new Error(res.error || 'Could not search customers.');
          const result: CustomerListResult = res.data;
          setCustomerResult({
            search, page, totalPages: result.pagination.totalPages,
            options: result.items.filter(c => !c.isWalkIn).map(c => ({
              id: c.id, customerCode: c.customerCode, name: c.name, city: c.city,
            })),
          });
        })
        .catch(failure => {
          if (active) setCustomerResult({
            search, page, totalPages: 1, options: [],
            error: failure instanceof Error ? failure.message : 'Could not search customers.',
          });
        });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [mapping, formOpen, customerSearch, customerPage]);

  useEffect(() => {
    setActivity([]);
    if (!detailUser?.userId) return;
    let active = true;
    const targetId = detailUser.userId;
    void window.smartVyapar.dmsUsers({ action: 'list', activityFor: targetId }).then((res) => {
      if (active && res.success) {
        setActivity(res.data?.find((u) => u.userId === targetId)?.activity ?? []);
      }
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [detailUser?.userId, message]);

  const branchNameMap = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const locationMap = useMemo(() => new Map(stockLocations.map((l) => [l.id, l])), [stockLocations]);
  const accountMap = useMemo(() => new Map(bankAccounts.map((a) => [a.id, a])), [bankAccounts]);
  const customerMap = useMemo(() => new Map(selectedCustomers.map(c => [c.customerCode, c])), [selectedCustomers]);
  const customRoleMap = useMemo(() => new Map(customRoles.map((r) => [r.id, r])), [customRoles]);

  const summary = useMemo(() => {
    const activeCount = users.filter((u) => u.isActive).length;
    return {
      total: users.length,
      active: activeCount,
      inactive: users.length - activeCount,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'ACTIVE' && !u.isActive) return false;
      if (statusFilter === 'INACTIVE' && u.isActive) return false;
      if (roleFilter !== 'ALL' && getTemplateForUser(u) !== roleFilter && u.role !== roleFilter) return false;
      if (branchFilter !== 'ALL' && !u.branchIds.includes(branchFilter)) return false;
      if (!q) return true;
      return [
        u.username,
        u.profile.fullName,
        u.profile.employeeCode,
        u.profile.email,
        u.profile.mobile,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
    });
  }, [users, search, statusFilter, roleFilter, branchFilter]);

  function openCreateModal() {
    setError('');
    setEditingUser(null);
    setFormUsername('');
    setFormPassword('');
    setFormTemplate('SALESPERSON');
    setFormCustomRoleId('');
    setFormManagerId('');
    setFormBranchIds([]);
    setFormDefaultBranchId('');
    setFormStockLocationIds([]);
    setFormAssignedLocationsOnly(false);
    setFormBankAccountIds([]);
    setFormAssignedAccountsOnly(false);
    setFormOrderVisibility('CUSTOMERS');
    setFormCustomerCodes([]);
    setCustomerSearch('');
    setCustomerPage(1);
    setCustomerResult(null);
    setSelectedCustomers([]);
    setFormDeniedPermissions([]);
    setFormActive(true);
    setFormProfile({ fullName: '', employeeCode: '', email: '', mobile: '' });
    setFormOpen(true);
  }

  function openEditModal(target: DmsUserSummary, mapping=false) {
    setError('');
    const template = getTemplateForUser(target);
    setEditingUser(target);
    setFormUsername(target.username);
    setFormPassword('');
    setFormTemplate(template);
    setFormCustomRoleId(target.customRoleId ?? '');
    setFormManagerId(target.managerId ?? '');
    setFormBranchIds(target.branchIds);
    setFormDefaultBranchId(target.defaultBranchId ?? '');
    setFormStockLocationIds(target.stockLocationIds);
    setFormAssignedLocationsOnly(Boolean(target.profile.assignedStockLocationsOnly));
    setFormBankAccountIds(target.bankAccountIds);
    setFormAssignedAccountsOnly(Boolean(target.profile.assignedBankAccountsOnly));
    setFormOrderVisibility(
      mapping ? 'CUSTOMERS' : target.profile.salesOrderVisibility ??
        (target.profile.ownSalesOrdersOnly || template === 'SALESPERSON'
          ? 'OWN'
          : template === 'SALES_MANAGER'
            ? 'TEAM'
            : target.role === 'BANKING' && target.customRoleId ? 'OWN' : 'COMPANY'),
    );
    setFormCustomerCodes(target.customerCodes);
    setCustomerSearch('');
    setCustomerPage(1);
    setCustomerResult(null);
    setSelectedCustomers(target.assignedRetailers ?? []);
    setFormDeniedPermissions(target.deniedPermissions);
    setFormActive(target.isActive);
    setFormProfile({
      fullName: target.profile.fullName ?? '',
      employeeCode: target.profile.employeeCode ?? '',
      email: target.profile.email ?? '',
      mobile: target.profile.mobile ?? '',
    });
    setFormOpen(true);
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(['SALESPERSON','ORDER_CREATION'].includes(formTemplate) && formOrderVisibility==='CUSTOMERS' && formActive && !formBranchIds.length){
      setError('Select at least one company branch for this DSR.');return;
    }
    const role = formBaseRole;
    if (formCustomRoleId) {
      const selected = customRoleMap.get(formCustomRoleId);
      if (!selected || !selected.isActive || selected.baseRole !== role || (selected.templateId ?? selected.baseRole) !== formTemplate) {
        setError('Select an active custom role with a matching base template.');
        return;
      }
    }
    const profile: DmsUserProfile = {
      ...formProfile,
      roleTemplate: formTemplate,
      ...(role !== 'ADMIN' ? { assignedStockLocationsOnly: formAssignedLocationsOnly } : {}),
      ...((standardRole && role !== 'ADMIN') || role === 'BANKING' || formCustomRoleId ? { assignedBankAccountsOnly: formAssignedAccountsOnly } : {}),
      ...(standardRole || role === 'ORDER_CREATION' || formCustomRoleId ? { salesOrderVisibility: role === 'ADMIN' ? 'COMPANY' : formOrderVisibility } : {}),
    };

    const validLocationIds = formStockLocationIds.filter((id) => {
      const loc = locationMap.get(id);
      return loc && formBranchIds.includes(loc.branchId);
    });

    const assignments = {
      branchIds: formBranchIds,
      defaultBranchId: formDefaultBranchId && formBranchIds.includes(formDefaultBranchId) ? formDefaultBranchId : null,
      customRoleId: formCustomRoleId || null,
      managerId: formManagerId || null,
      deniedPermissions: role !== 'ADMIN' ? formDeniedPermissions : [],
      customerCodes: standardRole || role === 'ORDER_CREATION' || formCustomRoleId ? formCustomerCodes : [],
      bankAccountIds: (standardRole && role !== 'ADMIN') || role === 'BANKING' || formCustomRoleId ? formBankAccountIds : [],
      stockLocationIds: role !== 'ADMIN' ? validLocationIds : [],
    };

    const ok = editingUser
      ? await runUserRequest(
          {
            action: 'update',
            username: editingUser.username,
            role,
            isActive: formActive,
            profile,
            ...assignments,
          },
          `User "${editingUser.username}" updated.`,
        )
      : await runUserRequest(
          {
            action: 'create',
            username: formUsername,
            role,
            password: formPassword,
            isActive: formActive,
            profile,
            ...assignments,
          },
          `User "${formUsername.trim().toLowerCase()}" created.`,
        );

    if (ok) { setFormPassword(''); setFormOpen(false); }
  }

  function openReset(target: DmsUserSummary) {
    setResetPassword(''); setResetConfirm(''); setResetVisible(false); setResetError(''); setError(''); setMessage(''); setResetTarget(target);
  }
  function closeReset() {
    if (busy) return;
    setResetTarget(null); setResetPassword(''); setResetConfirm(''); setResetVisible(false); setResetError('');
  }
  async function handleResetSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetTarget || busy) return;
    setResetError('');
    if (resetPassword.length < 12 || resetPassword.length > 200 || resetPassword !== resetConfirm) { setResetError('Enter matching passwords of 12 to 200 characters.'); return; }
    const self = resetTarget.username.toLowerCase() === currentUsername?.toLowerCase();
    const ok = await runUserRequest(
      { action: 'reset', username: resetTarget.username, password: resetPassword },
      `Temporary password updated for "${resetTarget.username}".`,
    );
    if (ok) {
      setResetTarget(null); setResetPassword(''); setResetConfirm(''); setResetVisible(false);
      if (self) onSessionInvalidated?.();
    }
  }

  async function handleToggleActive(target: DmsUserSummary) {
    if (currentUsername && target.username.toLowerCase() === currentUsername.toLowerCase()) {
      setError('You cannot deactivate your own active administrator account.');
      return;
    }
    const nextActive = !target.isActive;
    if (!nextActive && !window.confirm(`Deactivate user "${target.username}"? Their active session will be terminated immediately.`)) {
      return;
    }
    await runUserRequest(
      {
        action: 'update',
        username: target.username,
        role: target.role,
        isActive: nextActive,
        profile: target.profile,
        ...(standardRole ? {branchIds:target.branchIds,defaultBranchId:target.defaultBranchId,managerId:target.managerId,
          deniedPermissions:target.deniedPermissions,customerCodes:target.customerCodes,stockLocationIds:target.stockLocationIds,
          bankAccountIds:target.bankAccountIds}:{}),
      },
      `User "${target.username}" ${nextActive ? 'activated' : 'deactivated'}.`,
    );
  }

  const eligibleRestrictableCapabilities = useMemo(() => {
    if (formBaseRole === 'ADMIN') return [];
    if (formCustomRoleId) {
      const cr = customRoleMap.get(formCustomRoleId);
      if (cr) return cr.permissions.filter((a) => a !== 'branches.view');
      return DELEGATABLE_CAPABILITIES.filter((a) => a !== 'branches.view');
    }
    if (standardRole && roleFor(formTemplate)) return supportedFor(roleFor(formTemplate)!);
    return templateCapabilities(formTemplate).filter((a) => a !== 'branches.view');
  }, [standardRole, formBaseRole, formCustomRoleId, formTemplate, customRoleMap]);

  const currentCustomerResult = customerResult?.search === customerSearch.trim() &&
    customerResult.page === customerPage ? customerResult : null;
  const dsrs=users.filter(u=>u.isActive && !u.customRoleId && u.role==='ORDER_CREATION' &&
    ['SALESPERSON','ORDER_CREATION'].includes(getTemplateForUser(u)));
  const rows=currentCustomerResult?.options ?? [];
  const all=rows.length>0 && rows.every(c=>retailers.includes(c.id));
  const toggle=(list:string[],id:string)=>list.includes(id)?list.filter(x=>x!==id):[...list,id];
  const blocked=busy || !picked.length || !retailers.length || retailers.length>250 || picked.length>250;
  async function applyMapping(operation:'add'|'remove'){
    if(blocked || review!==operation || busy)return;
    if(await runUserRequest({action:'mapRetailers',operation,userIds:picked,customerIds:retailers},'DSR mapping saved.')) setMapping(false);
  }
  const filteredCustomerOptions = (currentCustomerResult?.options ?? [])
    .filter(c => !formCustomerCodes.includes(c.customerCode));

  // Include every persisted form field, not transient search or pagination state.
  const formFingerprint = JSON.stringify([
    formUsername, Boolean(formPassword), formProfile, formTemplate, formCustomRoleId, formManagerId,
    formBranchIds, formDefaultBranchId, formStockLocationIds, formAssignedLocationsOnly,
    formBankAccountIds, formAssignedAccountsOnly, formOrderVisibility, formCustomerCodes,
    formDeniedPermissions, formActive,
  ]);
  const [initialFormFingerprint, setInitialFormFingerprint] = useState<string | null>(null);
  useEffect(() => {
    setInitialFormFingerprint(formOpen ? formFingerprint : null);
    // Capture only the initial state of each newly opened form.
  }, [formOpen]);
  const formDirty = formOpen && initialFormFingerprint !== null && initialFormFingerprint !== formFingerprint;
  useEffect(() => {
    if (!formDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [formDirty]);

  function closeUserForm() {
    if (busy) return;
    if (formDirty && !window.confirm('Discard unsaved user changes?')) return;
    setFormPassword('');
    setFormOpen(false);
  }

  const availableLocationsForForm = useMemo(
    () => stockLocations.filter((l) => formBranchIds.includes(l.branchId)),
    [stockLocations, formBranchIds],
  );

  // ==================== DETAIL VIEW ====================
  if (detailUser) {
    const templateId = getTemplateForUser(detailUser);
    const templateLabel = labelFor(templateId) ?? ROLE_LABELS[detailUser.role];
    const assignedCustomRole = detailUser.customRoleId ? customRoleMap.get(detailUser.customRoleId) : undefined;
    const managerUser = detailUser.managerId ? users.find((u) => u.userId === detailUser.userId) : undefined;
    const managerDisplay = detailUser.managerId
      ? users.find((u) => u.userId === detailUser.managerId)?.profile.fullName ||
        users.find((u) => u.userId === detailUser.managerId)?.username ||
        detailUser.managerId
      : '—';

    return (
      <PageLayout>
        <RecordHeader
          title={detailUser.profile.fullName || detailUser.username}
          subtitle={`Username: ${detailUser.username} · ${templateLabel}`}
          status={detailUser.isActive ? 'ACTIVE' : 'INACTIVE'}
          statusTone={detailUser.isActive ? 'success' : 'danger'}
          actions={
            <>
              <BackToListButton label="Back to Users" onClick={() => setDetailUsername(null)} />
              <Button variant="secondary" onClick={() => openReset(detailUser)}>
                <KeyRound size={15} /> Reset Password
              </Button>
              <Button variant="primary" onClick={() => openEditModal(detailUser)}>
                <Edit3 size={15} /> Edit User
              </Button>
            </>
          }
        />

        <ErrorState message={error} />
        {message && <p role="status">{message}</p>}

        <div className="sv-grid-2">
          <RecordDetailsCard
            title="Profile & Identity"
            items={[
              { label: 'Username', value: detailUser.username },
              { label: 'Full Name', value: detailUser.profile.fullName || '—' },
              { label: 'Employee Code', value: detailUser.profile.employeeCode || '—' },
              { label: 'Email', value: detailUser.profile.email || '—' },
              { label: 'Mobile', value: detailUser.profile.mobile || '—' },
              { label: 'Reporting Manager', value: managerUser ? managerDisplay : managerDisplay },
            ]}
          />
          <RecordDetailsCard
            title="Role & Access Scope"
            items={[
              { label: 'Base Role', value: ROLE_LABELS[detailUser.role] },
              { label: 'Role Template', value: templateLabel },
              { label: 'Custom Role', value: assignedCustomRole ? assignedCustomRole.name : 'Standard template permissions' },
              { label: 'Sales Order Scope', value: detailUser.role === 'ORDER_CREATION' ? (detailUser.profile.salesOrderVisibility==='CUSTOMERS'?'Mapped retailers only':detailUser.profile.salesOrderVisibility ?? 'COMPANY') : '—' },
              { label: 'Account Scope', value: detailUser.profile.assignedBankAccountsOnly ? 'Assigned accounts only' : 'All authorized accounts' },
              { label: 'Location Scope', value: detailUser.profile.assignedStockLocationsOnly ? 'Assigned locations only' : 'All authorized locations' },
            ]}
          />
          <RecordDetailsCard
            title="Branch & Location Assignments"
            items={[
              {
                label: 'Assigned Branches',
                value: detailUser.branchIds.length
                  ? detailUser.branchIds.map((id) => branchNameMap.get(id) ?? id).join(', ')
                  : detailUser.role === 'ADMIN'
                    ? 'All Company Branches (Admin)'
                    : 'None assigned (Default Deny)',
              },
              {
                label: 'Default Branch',
                value: detailUser.defaultBranchId ? (branchNameMap.get(detailUser.defaultBranchId) ?? detailUser.defaultBranchId) : 'Company Default',
              },
              {
                label: 'Assigned Stock Locations',
                value: detailUser.stockLocationIds.length
                  ? detailUser.stockLocationIds.map((id) => locationMap.get(id)?.name ?? id).join(', ')
                  : 'None explicitly assigned',
              },
            ]}
          />
          <RecordDetailsCard
            title="Customer & Banking Assignments"
            items={[
              {
                label: 'Assigned Customers',
                value: detailUser.customerCodes.length ? detailUser.customerCodes.length+' retailers' : 'None assigned',
              },
              {
                label: 'Assigned Bank / Cash Accounts',
                value: detailUser.bankAccountIds.length
                  ? detailUser.bankAccountIds.map((id) => accountMap.get(id)?.name ?? id).join(', ')
                  : 'None assigned',
              },
              {
                label: 'Explicitly Denied Actions',
                value: detailUser.deniedPermissions.length
                  ? detailUser.deniedPermissions.map(formatCapabilityLabel).join(', ')
                  : 'None',
              },
            ]}
          />
        </div>

        {!!detailUser.customerCodes.length && <AssignedRetailers key={detailUser.userId} user={detailUser}/>}
        <PageSection title="Account Activity & Audit">
          <div style={{ display: 'flex', gap: 24, marginBottom: 14, fontSize: 13, color: '#64748B', flexWrap: 'wrap' }}>
            <span>Created: <strong style={{ color: '#0F172A' }}>{formatDateTimeDisplay(detailUser.createdAt)}</strong></span>
            <span>Last Updated: <strong style={{ color: '#0F172A' }}>{formatDateTimeDisplay(detailUser.updatedAt)}</strong></span>
          </div>
          <ActivityTimeline
            items={activity.map((item) => ({
              id: String(item.id),
              action: { CREATED: 'User created', UPDATED: 'User updated', PASSWORD_RESET: 'Password changed' }[item.action],
              actor: item.actor,
              timestamp: item.occurredAt,
            }))}
          />
        </PageSection>

        {/* Modals remain available when editing from detail */}
        {renderModals()}
      </PageLayout>
    );
  }

  function renderModals() {
    return (
      <>
        <Modal
          open={formOpen}
          onClose={closeUserForm}
          title={editingUser ? `Edit User · ${editingUser.username}` : 'Create New User'}
          maxWidth={820}
        >
          <form onSubmit={(e) => void handleFormSubmit(e)}>
            <FormSection title="Account & Profile">
              <FormGrid columns={2}>
                <FormField label="Username" required htmlFor="modal-user-username">
                  <Input
                    id="modal-user-username"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    disabled={Boolean(editingUser) || busy}
                    required
                    minLength={2}
                    maxLength={40}
                    placeholder="e.g. rahul.sales"
                  />
                </FormField>
                {!editingUser && (
                  <FormField label="Temporary Password" required htmlFor="modal-user-password" hint="Minimum 12 characters. User must change on first login.">
                    <Input
                      id="modal-user-password"
                      type="password"
                      autoComplete="new-password"
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      disabled={busy}
                      required
                      minLength={12}
                      maxLength={200}
                    />
                  </FormField>
                )}
                {(Object.entries(USER_PROFILE_FIELDS) as [DmsUserProfileField, string][]).map(([key, label]) => (
                  <FormField key={key} label={label} htmlFor={`modal-user-${key}`}>
                    <Input
                      id={`modal-user-${key}`}
                      type={key === 'email' ? 'email' : 'text'}
                      value={formProfile[key]}
                      onChange={(e) => setFormProfile((prev) => ({ ...prev, [key]: e.target.value }))}
                      maxLength={120}
                      disabled={busy}
                    />
                  </FormField>
                ))}
                <FormField label="Account Status" htmlFor="modal-user-active">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 38, fontSize: 14, cursor: 'pointer' }}>
                    <input
                      id="modal-user-active"
                      type="checkbox"
                      checked={formActive}
                      disabled={busy || Boolean(editingUser && currentUsername && editingUser.username.toLowerCase() === currentUsername.toLowerCase())}
                      onChange={(e) => setFormActive(e.target.checked)}
                    />
                    <span>{formActive ? 'Active (can sign in)' : 'Inactive (sign-in blocked)'}</span>
                  </label>
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title="Role assignment">
              <FormGrid columns={2}>
                <FormField label="Role Template" required htmlFor="modal-user-role" hint="Choose the role for this user.">
                  <Select
                    id="modal-user-role"
                    value={formCustomRoleId ? 'custom:' + formCustomRoleId : 'standard:' + formTemplate}
                    disabled={busy || Boolean(editingUser && currentUsername && editingUser.username.toLowerCase() === currentUsername.toLowerCase())}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (value.startsWith('custom:')) {
                        const role = customRoleMap.get(value.slice(7));
                        if (!role || !role.isActive) return;
                        const template = role.templateId ?? role.baseRole;
                        if (ROLE_TEMPLATES[template]?.baseRole !== role.baseRole) return;
                        setFormTemplate(template);
                        setFormCustomRoleId(role.id);
                      } else if (value.startsWith('standard:')) {
                        const template = value.slice(9) as RoleTemplateId;
                        if (!Object.hasOwn(ROLE_TEMPLATES, template)) return;
                        setFormTemplate(template);
                        if(template==='SALESPERSON') setFormOrderVisibility('CUSTOMERS');
                        setFormCustomRoleId('');
                      }
                    }}
                  >
                    <optgroup label="Standard Role Templates">
                      {templates.map(([key]) => (
                        <option key={key} value={'standard:' + key}>{labelFor(key as RoleTemplateId)}</option>
                      ))}
                      {!standardRole && editingUser && !formCustomRoleId && !roleFor(formTemplate) && <option value={'standard:'+formTemplate}>{ROLE_TEMPLATES[formTemplate].label} (existing legacy assignment)</option>}
                    </optgroup>
                    {!standardRole && editingUser && formCustomRoleId && <optgroup label="Existing legacy assignment (migration pending)">
                      {customRoles.filter(r => r.id===formCustomRoleId && r.isActive && ROLE_TEMPLATES[r.templateId ?? r.baseRole]?.baseRole === r.baseRole).map(r => (
                        <option key={r.id} value={'custom:' + r.id}>{r.name} — {ROLE_TEMPLATES[r.templateId ?? r.baseRole].label}</option>
                      ))}
                      {formCustomRoleId && !customRoles.some(r => r.id === formCustomRoleId && r.isActive && ROLE_TEMPLATES[r.templateId ?? r.baseRole]?.baseRole === r.baseRole) &&
                        <option value={'custom:' + formCustomRoleId} disabled>{customRoleMap.get(formCustomRoleId)?.name ?? 'Assigned custom role'} (unavailable — select an active role)</option>}
                    </optgroup>}
                  </Select>
                </FormField>
                <FormField label="Base Role">
                  <div className="sv-section-sub">{labelFor(formTemplate)} · {ROLE_LABELS[formBaseRole]}</div>
                </FormField>
                <FormField label="Reporting Manager" htmlFor="modal-user-manager">
                  <Select
                    id="modal-user-manager"
                    value={formManagerId}
                    disabled={busy}
                    onChange={(e) => setFormManagerId(e.target.value)}
                  >
                    <option value="">No reporting manager</option>
                    {users
                      .filter((u) => u.userId !== editingUser?.userId && u.isActive)
                      .map((u) => (
                        <option key={u.userId} value={u.userId}>{u.profile.fullName || u.username}</option>
                      ))}
                  </Select>
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection
              title="Branch & Stock Location Access"
              description={formBaseRole === 'ADMIN'
                ? 'Administrators have access to all active company branches.'
                : 'Restricted users have default-deny access until explicitly assigned to one or more branches.'}
            >
              <FormGrid columns={2}>
                <FormField label={['SALESPERSON','ORDER_CREATION'].includes(formTemplate)?'DSR • Assigned companies (branches)':'Assigned Branches'}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, border: '1px solid #E2E8F0', borderRadius: 8, background: '#F8FAFC' }}>
                    {branches.length === 0 ? (
                      <span style={{ fontSize: 13, color: '#64748B' }}>No active branches found.</span>
                    ) : (
                      branches.map((branch) => {
                        const checked = formBranchIds.includes(branch.id);
                        return (
                          <label key={branch.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={busy}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...formBranchIds, branch.id]
                                  : formBranchIds.filter((id) => id !== branch.id);
                                setFormBranchIds(next);
                                if (!next.includes(formDefaultBranchId)) setFormDefaultBranchId('');
                              }}
                            />
                            <span>{branch.name} ({branch.code})</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </FormField>

                <FormField label="Default Branch" htmlFor="modal-user-default-branch">
                  <Select
                    id="modal-user-default-branch"
                    value={formDefaultBranchId}
                    disabled={busy || formBranchIds.length === 0}
                    onChange={(e) => setFormDefaultBranchId(e.target.value)}
                  >
                    <option value="">Company default</option>
                    {branches
                      .filter((b) => formBranchIds.includes(b.id))
                      .map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                  </Select>
                </FormField>
              </FormGrid>

              {formBaseRole !== 'ADMIN' && (
                <div style={{ marginTop: 12 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 500, marginBottom: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={formAssignedLocationsOnly}
                      disabled={busy}
                      onChange={(e) => setFormAssignedLocationsOnly(e.target.checked)}
                    />
                    <span>Limit user visibility to assigned stock locations only</span>
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: 10, border: '1px solid #E2E8F0', borderRadius: 8, background: '#F8FAFC' }}>
                    {availableLocationsForForm.length === 0 ? (
                      <span style={{ fontSize: 13, color: '#64748B' }}>Assign a branch above to select its active stock locations.</span>
                    ) : (
                      availableLocationsForForm.map((loc) => (
                        <label key={loc.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={formStockLocationIds.includes(loc.id)}
                            disabled={busy}
                            onChange={(e) => {
                              setFormStockLocationIds((prev) =>
                                e.target.checked ? [...prev, loc.id] : prev.filter((id) => id !== loc.id),
                              );
                            }}
                          />
                          <span>{loc.name}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>
              )}
            </FormSection>

            {((standardRole && formBaseRole !== 'ADMIN') || formBaseRole === 'ORDER_CREATION' || formCustomRoleId) && (
              <FormSection title={['SALESPERSON','ORDER_CREATION'].includes(formTemplate)?'DSR • Retailer mapping':'Sales & Customer Visibility'}>
                {['SALESPERSON','ORDER_CREATION'].includes(formTemplate) && <div style={{padding:10,background:'#eef6ff',borderRadius:8}}>
                  <strong>{formBranchIds.length} branches · {formCustomerCodes.length} mapped retailers</strong>
                  <p>One retailer list applies across assigned branches. With mapped access, an empty list gives no retailer access.</p>
                  {formOrderVisibility!=='CUSTOMERS' && <button type="button" disabled={busy} onClick={()=>setFormOrderVisibility('CUSTOMERS')}>Restrict to mapped retailers</button>}
                </div>}
                <FormGrid columns="auto">
                  {((standardRole && formBaseRole !== 'ADMIN') || formBaseRole === 'ORDER_CREATION' || formCustomRoleId) && (
                    <FormField label="Sales Order Visibility Scope" htmlFor="modal-user-order-scope">
                      <Select
                        id="modal-user-order-scope"
                        value={formOrderVisibility}
                        disabled={busy}
                        onChange={(e) => setFormOrderVisibility(e.target.value as SalesOrderVisibility)}
                      >
                        <option value="COMPANY">All company sales orders on the Main Branch</option>
                        <option value="OWN">Own sales orders only</option>
                        <option value="CUSTOMERS">Mapped retailers only (DSR)</option>
                        <option value="TEAM">Own and reporting team orders</option>
                      </Select>
                    </FormField>
                  )}

                  <FormField label="Assigned retailers • Search by code or name">
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                      {formCustomerCodes.length === 0 ? (
                        <span style={{ fontSize: 12.5, color: '#64748B' }}>No customers assigned yet.</span>
                      ) : (
                        formCustomerCodes.map((code) => {
                          const cust = customerMap.get(code);
                          return (
                            <span
                              key={code}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '4px 10px',
                                borderRadius: 999,
                                background: '#EFF6FF',
                                color: '#1E40AF',
                                border: '1px solid #BFDBFE',
                                fontSize: 12.5,
                                fontWeight: 500,
                              }}
                            >
                              <span>{cust ? `${cust.name} (${code})` : code}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${code}`}
                                onClick={() => setFormCustomerCodes((prev) => prev.filter((c) => c !== code))}
                                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#1E40AF', display: 'flex' }}
                              >
                                <X size={13} />
                              </button>
                            </span>
                          );
                        })
                      )}
                    </div>
                    <Input
                      placeholder="Search customer by name, code, city, phone or GSTIN..."
                      value={customerSearch}
                      disabled={busy}
                      onChange={(e) => { setCustomerSearch(e.target.value); setCustomerPage(1); setCustomerResult(null); }}
                    />
                    {customerSearch.trim() && (
                      <div style={{ marginTop: 6, maxHeight: 160, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 8, background: '#FFFFFF' }}>
                        {!currentCustomerResult ? (
                          <div role="status" style={{ padding: '8px 12px', fontSize: 13 }}>Searching customers…</div>
                        ) : currentCustomerResult.error ? (
                          <ErrorState message={currentCustomerResult.error} />
                        ) : filteredCustomerOptions.length === 0 ? (
                          <div style={{ padding: '8px 12px', fontSize: 13, color: '#64748B' }}>No unassigned matching customers on this page.</div>
                        ) : (
                          filteredCustomerOptions.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                if(['SALESPERSON','ORDER_CREATION'].includes(formTemplate)) setFormOrderVisibility('CUSTOMERS');
                                setFormCustomerCodes(prev => prev.includes(c.customerCode) ? prev : [...prev, c.customerCode]);
                                setSelectedCustomers(prev => [...prev.filter(item => item.customerCode !== c.customerCode), c]);
                                setCustomerSearch('');
                                setCustomerPage(1);
                                setCustomerResult(null);
                              }}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                width: '100%',
                                textAlign: 'left',
                                padding: '8px 12px',
                                border: 'none',
                                borderBottom: '1px solid #F1F5F9',
                                background: 'transparent',
                                cursor: 'pointer',
                                fontSize: 13,
                              }}
                            >
                              <span style={{ fontWeight: 500, color: '#0F172A' }}>{c.name}</span>
                              <span style={{ color: '#64748B' }}>{c.customerCode}{c.city ? ` · ${c.city}` : ''}</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                    {customerSearch.trim() && currentCustomerResult && !currentCustomerResult.error && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                        <Button type="button" size="sm" variant="secondary" disabled={busy || customerPage <= 1}
                          onClick={() => setCustomerPage(page => page - 1)}>Previous</Button>
                        <span aria-live="polite">Page {customerPage} of {currentCustomerResult.totalPages}</span>
                        <Button type="button" size="sm" variant="secondary"
                          disabled={busy || customerPage >= currentCustomerResult.totalPages}
                          onClick={() => setCustomerPage(page => page + 1)}>Next</Button>
                      </div>
                    )}
                  </FormField>
                </FormGrid>
              </FormSection>
            )}

            {((standardRole && formBaseRole !== 'ADMIN') || formBaseRole === 'BANKING' || formCustomRoleId) && (
              <FormSection title="Bank & Cash Account Access">
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 500, marginBottom: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={formAssignedAccountsOnly}
                    disabled={busy}
                    onChange={(e) => setFormAssignedAccountsOnly(e.target.checked)}
                  />
                  <span>Limit visibility to assigned accounts and their ledger movements</span>
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: 10, border: '1px solid #E2E8F0', borderRadius: 8, background: '#F8FAFC' }}>
                  {bankAccounts.length === 0 ? (
                    <span style={{ fontSize: 13, color: '#64748B' }}>No bank or cash accounts configured.</span>
                  ) : (
                    bankAccounts.map((acc) => (
                      <label key={acc.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={formBankAccountIds.includes(acc.id)}
                          disabled={busy}
                          onChange={(e) => {
                            setFormBankAccountIds((prev) =>
                              e.target.checked ? [...prev, acc.id] : prev.filter((id) => id !== acc.id),
                            );
                          }}
                        />
                        <span>{acc.name} ({acc.kind})</span>
                      </label>
                    ))
                  )}
                </div>
              </FormSection>
            )}

            {formBaseRole !== 'ADMIN' && eligibleRestrictableCapabilities.length > 0 && (
              <FormSection
                title="Explicit User Restrictions"
                description="Checked actions are explicitly blocked for this user even if their role allows them."
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8, padding: 10, border: '1px solid #E2E8F0', borderRadius: 8, background: '#F8FAFC', maxHeight: 200, overflowY: 'auto' }}>
                  {eligibleRestrictableCapabilities.map((cap) => (
                    <label key={cap} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={formDeniedPermissions.includes(cap)}
                        disabled={busy}
                        onChange={(e) => {
                          setFormDeniedPermissions((prev) =>
                            e.target.checked ? [...prev, cap] : prev.filter((c) => c !== cap),
                          );
                        }}
                      />
                      <span>{formatCapabilityLabel(cap)}</span>
                    </label>
                  ))}
                </div>
              </FormSection>
            )}

            <FormActionFooter>
              <Button variant="secondary" onClick={closeUserForm} disabled={busy}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Saving…' : editingUser ? 'Save Changes' : 'Create User'}
              </Button>
            </FormActionFooter>
          </form>
        </Modal>

        <Modal
          open={Boolean(resetTarget)}
          onClose={closeReset}
          dismissible={!busy}
          title={`Reset Password · ${resetTarget?.username ?? ''}`}
          maxWidth={440}
        >
          <form onSubmit={(e) => void handleResetSubmit(e)}>
            <ErrorState message={resetError || error} />
            <p className="sv-section-sub">Existing sessions for this user will be signed out. Sign in with the temporary password and choose a different permanent password.</p>
            <FormField label="New Temporary Password" required htmlFor="modal-reset-password" hint="12 to 200 characters.">
              <Input
                id="modal-reset-password"
                type={resetVisible ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={200}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                disabled={busy}
              />
            </FormField>
            <FormField label="Confirm Temporary Password" required htmlFor="modal-reset-confirm"><Input id="modal-reset-confirm" type={resetVisible ? 'text' : 'password'} autoComplete="new-password" required minLength={12} maxLength={200} value={resetConfirm} disabled={busy} onChange={e => setResetConfirm(e.target.value)} /></FormField>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setResetVisible(v => !v)}>{resetVisible ? 'Hide passwords' : 'Show passwords'}</Button>
            <FormActionFooter>
              <Button variant="secondary" onClick={closeReset} disabled={busy}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy || resetPassword.length < 12 || resetPassword !== resetConfirm}>
                {busy ? 'Updating…' : 'Reset Password'}
              </Button>
            </FormActionFooter>
          </form>
        </Modal>
      </>
    );
  }

  // ==================== LIST-FIRST WORKSPACE ====================
  return (
    <PageLayout>
      <PageHeader
        group="Settings"
        title="Users & Permissions"
        description="Manage company users, role templates, branch/location scope, and module access controls."
        actions={
          <Button variant="primary" onClick={openCreateModal}>
            <Plus size={16} /> New User
          </Button>
        }
      />

      <ErrorState message={error} />
      {message && (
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
          <span>{message}</span>
        </div>
      )}

      <div role="group" aria-label="User settings sections" style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        <Button variant={accessTab==='users'?'primary':'secondary'} onClick={()=>setAccessTab('users')}>Users</Button>
        <Button variant={accessTab==='roles'?'primary':'secondary'} onClick={()=>setAccessTab('roles')}>Role Permissions</Button>
        <Button variant={accessTab==='modules'?'primary':'secondary'} onClick={()=>setAccessTab('modules')}>Module Access</Button>
        {(!standardRole || ['COMPANY_OWNER','COMPANY_ADMIN'].includes(standardRole)) && <Button disabled={busy} onClick={()=>{
          setError('');pick([]);selectRetailers([]);setCustomerPage(1);setCustomerSearch('');setCustomerResult(null);setDsrSearch('');setReview(null);setMapping(true);
        }}>DSR Mapping</Button>}
      </div>
      {mapping && <Modal open title="DSR Mapping" maxWidth={1140} onClose={()=>{
        if(review){if(!busy)setReview(null);return}
        if(!busy && (!retailers.length || window.confirm('Discard retailer selection?'))) setMapping(false);
      }}>
        {review ? <section style={{padding:12}}>
          <h3>{review==='add'?'Confirm retailer assignment':'Confirm removal'}</h3>
          <p><strong>{retailers.length} retailers · {picked.length} DSRs</strong> · All assigned branches</p>
          <div style={{maxHeight:'25vh',overflow:'auto',padding:12,background:'#eff6ff',borderRadius:8}}>
            {dsrs.filter(u=>picked.includes(u.userId)).map(u=><div key={u.userId} style={{padding:5}}>
              <strong>{u.username}</strong> {u.profile.fullName} · {u.branchIds.map(id=>branchNameMap.get(id)||id).join(', ')}
            </div>)}
          </div>
          <p>{review==='add'?'Each DSR will see only mapped retailers. Existing retailer assignments will be kept.':'Only selected links will be removed. A DSR with mapped-only access and no remaining retailers will see none.'}</p>
          <p>Users whose access changes must sign in again.</p>
          {error&&<ErrorState message={error}/>}
          <div style={{display:'flex',justifyContent:'flex-end',gap:10}}>
            <Button variant="secondary" disabled={busy} onClick={()=>{setError('');setReview(null)}}>Back to selection</Button>
            <Button variant="primary" disabled={blocked} onClick={()=>void applyMapping(review)}>{busy?'Saving…':review==='add'?'Confirm mapping':'Confirm removal'}</Button>
          </div>
        </section> : <>
        <p>Each selected retailer applies to every selected DSR across all their assigned branches.</p>
        <div style={{display:'grid',gridTemplateColumns:'30% 1fr',gap:16,fontSize:13}}>
          <section>
            <strong>DSRs · {picked.length} selected</strong>
            <Input placeholder="Find DSR" value={dsrSearch} onChange={e=>setDsrSearch(e.target.value)}/>
            <div style={{maxHeight:'46vh',overflow:'auto'}}>
              {!dsrs.length && <p>No active DSRs available.</p>}
              {dsrs.filter(u=>(u.username+' '+(u.profile.fullName||'')).toLowerCase().includes(dsrSearch.toLowerCase())).map(u=>
                <label key={u.userId} style={{display:'block',padding:10,borderBottom:'1px solid #e2e8f0',background:picked.includes(u.userId)?'#eff6ff':'white'}}>
                  <input type="checkbox" checked={picked.includes(u.userId)} disabled={busy||!u.branchIds.length} onChange={()=>pick(toggle(picked,u.userId))}/>
                  <b> {u.username}</b> {u.profile.fullName}
                  <div>{u.branchIds.map(id=>branchNameMap.get(id)||id).join(', ') || 'Assign a branch first'}</div>
                  <small>{u.customerCodes.length} retailers · {u.profile.salesOrderVisibility==='CUSTOMERS'?'Mapped only':'Other visibility'}</small>
                </label>)}
            </div>
          </section>
          <section style={{minWidth:0}}>
            <strong>Retailers · {retailers.length} selected across pages</strong>
            <Input placeholder="Search retailer by code, name, city or phone" value={customerSearch} onChange={e=>{setCustomerSearch(e.target.value);setCustomerPage(1)}}/>
            <div style={{height:'41vh',overflow:'auto'}}>
              <table style={{width:'100%',textAlign:'left',borderCollapse:'collapse'}}>
                <thead style={{position:'sticky',top:0,background:'#eaf2ff'}}><tr>
                  <th style={{padding:10}}><input aria-label="Select page" type="checkbox" checked={all} disabled={busy||!rows.length}
                    onChange={()=>selectRetailers(all?retailers.filter(id=>!rows.some(c=>c.id===id)):[...new Set([...retailers,...rows.map(c=>c.id)])])}/></th>
                  <th>Code</th><th>Retailer</th><th>City</th><th>Mapped DSRs</th>
                </tr></thead>
                <tbody>{rows.map(c=><tr key={c.id} style={{borderBottom:'1px solid #e2e8f0',background:retailers.includes(c.id)?'#ecfdf5':'white'}}>
                  <td style={{padding:10}}><input aria-label={c.name} type="checkbox" checked={retailers.includes(c.id)} disabled={busy} onChange={()=>selectRetailers(toggle(retailers,c.id))}/></td>
                  <td>{c.customerCode}</td><td>{c.name}</td><td>{c.city || '—'}</td>
                  <td>{dsrs.filter(u=>u.customerCodes.includes(c.customerCode)).map(u=>u.username).join(', ') || '—'}</td>
                </tr>)}</tbody>
              </table>
              {!rows.length && <p>{currentCustomerResult?.error || (currentCustomerResult?'No retailers found.':'Loading…')}</p>}
            </div>
            <Button variant="secondary" disabled={customerPage<=1} onClick={()=>setCustomerPage(customerPage-1)}>Previous</Button>
            {' '}Page {customerPage} / {currentCustomerResult?.totalPages || 1}{' '}
            <Button variant="secondary" disabled={!currentCustomerResult||customerPage>=currentCustomerResult.totalPages} onClick={()=>setCustomerPage(customerPage+1)}>Next</Button>
          </section>
        </div>
        {error && <ErrorState message={error}/>}
        <div style={{display:'flex',gap:10,alignItems:'center',marginTop:16}}>
          <span style={{marginRight:'auto'}}>Limit 250 retailers per DSR. Add enables mapped-only access.</span>
          <Button variant="secondary" disabled={busy} onClick={()=>{pick([]);selectRetailers([])}}>Clear selection</Button>
          <Button variant="secondary" disabled={blocked} onClick={()=>setReview('remove')}>Remove mapping</Button>
          <Button variant="primary" disabled={blocked} onClick={()=>setReview('add')}>Add mapping</Button>
        </div></>}
      </Modal>}
      {!standardRole && <p className="sv-section-sub">Five-role policy is not active yet. Existing permissions remain in effect. Complete the review in Role Permissions to activate the new templates.</p>}
      {accessTab!=='users' && <StandardAccessPanel key={accessTab} mode={accessTab} logout={onSessionInvalidated}/>}
      {accessTab==='users' && <>
      <SummaryGrid>
        <SummaryCard label="Total Users" value={summary.total} icon={<Users size={18} />} />
        <SummaryCard label="Active Users" value={summary.active} icon={<UserCheck size={18} />} />
        <SummaryCard label="Inactive Users" value={summary.inactive} icon={<UserMinus size={18} />} />
        <SummaryCard label="Standard Roles" value={5} icon={<Shield size={18} />} />
      </SummaryGrid>

      <PageSection title="Company Users">
        <FilterToolbar>
          <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 220 }}>
            <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
            <Input
              aria-label="Search users"
              placeholder="Search username, full name, employee code, email, or mobile..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ paddingLeft: 34 }}
            />
          </div>
          <Select aria-label="Filter by role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} style={{ width: 200 }}>
            <option value="ALL">All Roles</option>
            {templates.map(([key]) => (
              <option key={key} value={key}>{labelFor(key as RoleTemplateId)}</option>
            ))}
          </Select>
          <Select aria-label="Filter by branch" value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} style={{ width: 190 }}>
            <option value="ALL">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </Select>
          <Select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')} style={{ width: 150 }}>
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </Select>
        </FilterToolbar>

        {filteredUsers.length === 0 ? (
          <EmptyState
            title="No users match your filters"
            description="Adjust your search criteria or click New User to create an account."
          />
        ) : (
          <DataTable
            columns={[
              {
                key: 'user',
                header: 'User',
                render: (u) => (
                  <>
                    <div style={{ fontWeight: 600, color: '#0F172A' }}>{u.profile.fullName || u.username}</div>
                    <div style={{ fontSize: 12, color: '#64748B' }}>
                      @{u.username}
                      {u.profile.employeeCode ? ` · ${u.profile.employeeCode}` : ''}
                    </div>
                  </>
                ),
              },
              {
                key: 'role',
                header: 'Role',
                render: (u) => {
                  const templateId = getTemplateForUser(u);
                  const roleLabel = labelFor(templateId) ?? ROLE_LABELS[u.role];
                  const cr = u.customRoleId ? customRoleMap.get(u.customRoleId) : undefined;
                  return (
                    <>
                      <div style={{ fontWeight: 500 }}>{roleLabel}</div>
                      {cr && <div style={{ fontSize: 12, color: '#2563EB' }}>Custom: {cr.name}</div>}
                    </>
                  );
                },
              },
              {
                key: 'branches',
                header: 'Branches',
                render: (u) =>
                  u.role === 'ADMIN' ? (
                    <span style={{ fontSize: 12.5, color: '#475569' }}>All Branches</span>
                  ) : u.branchIds.length > 0 ? (
                    <span style={{ fontSize: 12.5 }}>
                      {u.branchIds.map((id) => branchNameMap.get(id) ?? id).join(', ')}
                    </span>
                  ) : (
                    <StatusBadge status="None (Default Deny)" tone="warning" />
                  ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (u) => (
                  <StatusBadge status={u.isActive ? 'ACTIVE' : 'INACTIVE'} tone={u.isActive ? 'success' : 'danger'} />
                ),
              },
              {
                key: 'updated',
                header: 'Last Updated',
                render: (u) => (
                  <span style={{ fontSize: 12.5, color: '#64748B' }}>
                    {formatDateTimeDisplay(u.updatedAt || u.createdAt)}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (u) => {
                  const isSelf = Boolean(currentUsername && u.username.toLowerCase() === currentUsername.toLowerCase());
                  return (
                    <div style={{ display: 'inline-flex', gap: 6, justifyContent: 'flex-end' }}>
                      <Button size="sm" variant="secondary" onClick={() => setDetailUsername(u.username)} title="View user details">
                        <Eye size={14} /> View
                      </Button>
                      {['SALESPERSON','ORDER_CREATION'].includes(getTemplateForUser(u)) && <Button size="sm" variant="secondary" onClick={()=>openEditModal(u,true)}>Map DSR</Button>}
                      <Button size="sm" variant="secondary" onClick={() => openEditModal(u)} title="Edit user">
                        <Edit3 size={14} /> Edit
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => openReset(u)} title="Reset password">
                        <KeyRound size={14} />
                      </Button>
                      <Button
                        size="sm"
                        variant={u.isActive ? 'danger' : 'secondary'}
                        disabled={busy || isSelf}
                        onClick={() => void handleToggleActive(u)}
                        title={isSelf ? 'Cannot deactivate your own account' : u.isActive ? 'Deactivate user' : 'Activate user'}
                      >
                        {u.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  );
                },
              },
            ]}
            rows={filteredUsers}
            rowKey={(u) => u.userId}
          />
        )}
        <div style={{ marginTop: 10, fontSize: 12.5, color: '#64748B' }}>
          Showing {filteredUsers.length} of {users.length} users
        </div>
      </PageSection>

      </>}

      {renderModals()}
    </PageLayout>
  );
}

function AssignedRetailers({user}:{user:DmsUserSummary}){
  const [query,search]=useState('');
  const rows:CustomerOption[]=user.assignedRetailers ?? user.customerCodes.map(customerCode=>({id:customerCode,customerCode,name:''}));
  const filtered=rows.filter(r=>[r.customerCode,r.name,r.city].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <PageSection title={'Assigned retailers · '+rows.length}>
    <Input placeholder="Search by retailer name, code or city" value={query} onChange={e=>search(e.target.value)}/>
    <div style={{maxHeight:290,overflow:'auto',marginTop:10,border:'1px solid #e2e8f0',borderRadius:8}}>
      <table style={{width:'100%',textAlign:'left',fontSize:13,borderSpacing:0}}>
        <thead style={{position:'sticky',top:0,background:'#eff6ff'}}><tr>
          {['Retailer code','Retailer name','City'].map(t=><th key={t} style={{padding:10}}>{t}</th>)}
        </tr></thead>
        <tbody>{filtered.map((r,i)=><tr key={r.id} style={{background:i%2?'#f8fafc':'white'}}>
          <td style={{padding:10}}>{r.customerCode}</td><td style={{padding:10}}>{r.name||'—'}</td><td style={{padding:10}}>{r.city||'—'}</td>
        </tr>)}</tbody>
      </table>
      {!filtered.length&&<p style={{padding:10}}>No matching retailers.</p>}
    </div>
  </PageSection>
}

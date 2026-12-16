import { ROLE_TEMPLATES } from '../shared/models/feature-control';
import type { AccountParty } from '../shared/models/accounts';
import type { BranchContextState } from '../shared/models/branch';
import { FormEvent, useEffect, useState } from 'react';
import SmartVyaparLogo from './components/ui/SmartVyaparLogo';
import { ArrowRight, BookOpen, Boxes, ChartNoAxesCombined, Database, Landmark, LockKeyhole, ShieldCheck, ShoppingCart, UserRound, Wallet, WifiOff } from 'lucide-react';
import App from './App';
import { DmsSession } from '../shared/models/dms-session';
import { IPCResponse } from '../shared/types/ipc';
import BankingModule from './components/banking/BankingModule';
import SalesOrderModule from './components/sales/SalesOrderModule';
import LocalShopManager from './components/workspace/LocalShopManager';
import AccountsModule from './components/accounts/AccountsModule';
import { AppShell, Button, FormField, Input, PageHeader, Sidebar, SidebarItem, TopHeader } from './components/ui';

export default function DesktopRoot() {
  const [session, setSession] = useState<DmsSession>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [branchContext, setBranchContext] = useState<BranchContextState | null>(null);
  const [branchBusy, setBranchBusy] = useState(false);
  const [bankingPage, setBankingPage] = useState<'banking' | 'accounts' | 'salesOrders'>('banking');
  const api = window.smartVyapar;
  useEffect(() => {
    if (!api?.dmsSession) {
      setSession({ enabled: false, user: null });
      return;
    }
    void api.dmsSession().then((result: IPCResponse<DmsSession>) => {
      if (result.success && result.data) setSession(result.data);
      else setError(result.error || 'Unable to load the local session.');
    }).catch(() => setError('Unable to load the local session.'));
  }, [api]);

  const signedIn = Boolean(session?.user);
  useEffect(() => {
    if (!signedIn) return;
    const timer = window.setInterval(async () => {
      try {
        const result = await api.dmsSession();
        if (result.success && result.data) setSession(result.data);
      } catch {
        // Backend authorization still governs every operation.
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [api, signedIn]);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    if (form.get('newPassword') !== form.get('confirmPassword')) { setError('New passwords do not match.'); return; }
    setBusy(true);
    try {
      const result = await api.dmsChangePassword(String(form.get('password')), String(form.get('newPassword')));
      if (!result.success || !result.data) throw new Error(result.error || 'Password change failed.');
      setSession(result.data);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Password change failed.');
    } finally {
      setBusy(false);
    }
  }

  const [branchError, setBranchError] = useState('');
  const [branchRetry, setBranchRetry] = useState(0);
  const useSharedShell = session?.user && (session.user.standardRole || session.user.customRoleId != null ||
    ROLE_TEMPLATES[session.user.roleTemplate].surface === 'WORKSPACE');
  const restrictedUsername = session?.user && !useSharedShell && session.user.role !== 'ADMIN' && !session.user.mustChangePassword
    ? session.user.username : undefined;
  useEffect(() => {
    setBranchContext(null);
    setBranchError('');
    if (!restrictedUsername) return;
    let active = true;
    void api.getBranchContext().then(result => {
      if (!active) return;
      if (result.success && result.data) setBranchContext(result.data);
      else setBranchError(result.error || 'Could not load branch context.');
    }).catch(() => {
      if (active) setBranchError('Could not load branch context.');
    });
    return () => { active = false; };
  }, [api, restrictedUsername, branchRetry]);

  async function selectBranch(id: string) {
    if (branchBusy || id === branchContext?.activeBranchId ||
        !window.confirm('Switch branch? Save any open work first. The current view will reload.')) return;
    setBranchBusy(true);
    setError('');
    try {
      const result = await api.selectBranchContext(id);
      if (!result.success || !result.data) throw new Error(result.error || 'Could not switch branch.');
      setBranchContext(result.data);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not switch branch.');
    } finally {
      setBranchBusy(false);
    }
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      const username = String(form.get('username'));
      const password = String(form.get('password'));
      const result = session?.needsAdministrator
        ? await api.dmsSetupAdministrator(username, password)
        : await api.dmsLogin(username, password);
      if (!result.success || !result.data) throw new Error(result.error || 'Sign-in failed.');
      setSession(result.data);
      setBankingPage('banking');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setBusy(false); }
  }

  if (!session) {
    return (
      <main className="dms-login-shell">
        <div className="dms-login-status" role={error ? 'alert' : 'status'}>
          {error || 'Loading Smart Vyapar…'}
        </div>
      </main>
    );
  }
  if (!session.enabled) return <App />;
  if (!session.user) {
    return (
      <main className="dms-login-shell dms-login-premium">
        <div className="dms-login-topline"><span>SMART VYAPAR BUSINESS SUITE</span><span>{session.demo ? "Desktop Edition · Demo environment" : "Desktop Edition"}</span></div>
        <div className="dms-login-center">
        <section className="dms-login-card" aria-label={session.needsAdministrator ? "Company administrator setup" : "Company sign in"}>
          <aside className="dms-login-brand">
            <div className="dms-brand-badge"><SmartVyaparLogo size={76}/><div><div className="dms-brand-name">Smart Vyapar</div><div className="dms-brand-sub">Distributor Management System</div></div></div>
            <div className="dms-brand-copy"><h2>Simplify. Manage. Grow.</h2><p>One workspace for your distribution and business operations.</p></div>
            <ul className="dms-brand-highlights">
              <li><ShoppingCart size={18}/>Sales &amp; Purchase</li><li><Boxes size={18}/>Smart Inventory</li>
              <li><Wallet size={18}/>Banking &amp; Accounts</li><li><ChartNoAxesCombined size={18}/>Business Analytics</li>
            </ul>
            <div className="dms-brand-trust"><ShieldCheck size={18}/> Your business. Your data. Your control.</div>
          </aside>

          <div className="dms-login-panel">
            <header className="dms-login-header">
              <span className="dms-login-pill">Distributor Management System</span>
              <h1>{session.needsAdministrator ? "Create company administrator" : "Welcome back!"}</h1>
              <p>{session.needsAdministrator ? "Choose an administrator username and a password of at least 12 characters." : "Sign in to continue to your business workspace."}</p>
            </header>

            <LocalShopManager switchOnly disabled={busy} />
            <form className="dms-login-form" onSubmit={login}>
              <fieldset className="dms-login-fieldset" disabled={busy}>
                <div className="dms-field">
                  <label htmlFor="dms-username">Username</label>
                  <div className="dms-input-icon"><UserRound size={17} aria-hidden="true"/><input
                    id="dms-username"
                    name="username"
                    autoComplete="username"
                    placeholder="Enter username"
                    required
                    autoFocus
                  /></div>
                </div>

                <div className="dms-field">
                  <label htmlFor="dms-password">Password</label>
                  <div className="dms-password-wrap dms-input-icon"><LockKeyhole size={17} aria-hidden="true"/>
                    <input
                      id="dms-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={session.needsAdministrator ? "new-password" : "current-password"}
                      placeholder="Enter password"
                      required
                    />
                    <button
                      type="button"
                      className="dms-password-toggle"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                {error && (
                  <p className="dms-login-error" role="alert">
                    {error}
                  </p>
                )}

                <button type="submit" className="dms-login-submit">
                  {busy ? 'Please wait…' : session.needsAdministrator ? 'Create administrator' : 'Sign in'} {!busy&&<ArrowRight size={16} aria-hidden="true"/>}
                </button>
              </fieldset>
            </form>

            <footer className="dms-login-footer">
              <ShieldCheck size={15} aria-hidden="true"/><span>Secure local authentication</span>
            </footer>
          </div>
        </section>
        <div className="dms-login-system" role="status">
          <span className={session.loginDiagnostics?.databaseState==='CONNECTED'?'is-ready':'is-neutral'}><Database size={16}/>{session.loginDiagnostics?.databaseState==='CONNECTED'?'Database Ready':session.loginDiagnostics?.databaseState==='MIGRATING'?'Updating Database':session.loginDiagnostics?.databaseState?'Database Not Ready':'Database Status Unavailable'}</span>
          {session.loginDiagnostics?.databaseState==='CONNECTED'&&<span className="is-ready"><ShieldCheck size={16}/>Encrypted Storage</span>}
          <span><WifiOff size={16}/>Offline Desktop Edition</span>
        </div></div>
        <footer className="dms-login-bottomline"><span>© {new Date().getFullYear()} Smart Vyapar</span><span>{session.loginDiagnostics?.version?'Version '+session.loginDiagnostics.version:'Secure Desktop Workspace'}</span></footer>
      </main>
    );
  }

  const { user } = session;
  const logout = async () => {
    const response = await api.dmsLogout();
    if (response.success) setSession({ ...session, user: null });
  };
  if (user.mustChangePassword) {
    return <main className="dms-login-shell">
      <form className="sv-card dms-login-form" onSubmit={changePassword}>
        <h1>Change your temporary password</h1>
        <FormField label="Current password" htmlFor="current-password">
          <Input id="current-password" name="password" type="password" autoComplete="current-password" required />
        </FormField>
        <FormField label="New password" htmlFor="new-password">
          <Input id="new-password" name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={200} required />
        </FormField>
        <FormField label="Confirm new password" htmlFor="confirm-password"><Input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={200} required /></FormField>
        {error && <p role="alert">{error}</p>}
        <Button type="submit" variant="primary" disabled={busy}>Change password</Button>
        <Button onClick={() => void logout()} disabled={busy}>Sign out</Button>
      </form>
    </main>;
  }
  if (!user.standardRole && user.role === 'ADMIN') return <App username={user.username} onLogout={() => void logout()} />;
  const effective = session.effectiveCapabilities ?? [];
  if (useSharedShell) {
    return <App key={JSON.stringify([user.userId, user.standardRole, user.policyRevision, user.customRoleId, effective])}
      username={user.username} standardRole={user.standardRole} roleLabel={user.standardRole ? STANDARD_ROLES[user.standardRole] : user.customRoleName ?? ROLE_TEMPLATES[user.roleTemplate].label}
      capabilities={effective} assignedBankAccountsOnly={user.assignedBankAccountsOnly} onLogout={() => void logout()} />;
  }
  const accountParties: AccountParty[] = [];
  if (effective.includes('outstanding.customerBalance')) accountParties.push('customer');
  if (effective.includes('outstanding.supplierBalance')) accountParties.push('supplier');
  const tabs = [
    { id: 'banking' as const, icon: <Landmark size={18} />, label: 'Banking', available: effective.includes('banking.view') },
    { id: 'accounts' as const, icon: <BookOpen size={18} />, label: 'Accounts', available: !user.assignedBankAccountsOnly && effective.includes('accounts.view') &&
        accountParties.length > 0 },
    { id: 'salesOrders' as const, icon: <ShoppingCart size={18} />, label: 'Sales Orders', available: effective.includes('salesOrders.view') },
  ].filter(tab => tab.available);
  const activeTab = tabs.find(tab => tab.id === bankingPage) ?? tabs[0];
  return (
    <AppShell
      collapsed={collapsed}
      sidebar={
        <Sidebar
          collapsed={collapsed}
          username={user.username}
          roleLabel={user.role === 'BANKING' ? 'Banking Operator' : 'Order Entry'}
          onLogout={() => void logout()}
        >
          {tabs.map(tab => <SidebarItem key={tab.id} icon={tab.icon} label={tab.label}
            collapsed={collapsed} active={activeTab?.id === tab.id}
            onClick={() => setBankingPage(tab.id)} />)}

        </Sidebar>
      }
      header={
        <TopHeader
          distributor="Smart Vyapar"
          username={user.username}
          collapsed={collapsed}
          onToggle={() => setCollapsed((v) => !v)}
          onLogout={() => void logout()}
          branchContext={branchContext}
          branchBusy={branchBusy}
          onSelectBranch={id => void selectBranch(id)}
        />
      }
    >
      {error && <p role="alert">{error}</p>}
      {branchError ? <div role="alert">{branchError} <button type="button" onClick={() => setBranchRetry(value => value + 1)}>Retry</button></div>
        : !branchContext ? <p>Loading branch…</p>
        : !activeTab
        ? <PageHeader title="Workspace view unavailable" description="No transaction workspace is available for this account or branch." />
        : <div key={branchContext.activeBranchId}>
          {activeTab.id === 'banking' && <BankingModule capabilities={effective} assignedAccountsOnly={user.assignedBankAccountsOnly} />}
          {activeTab.id === 'accounts' && <AccountsModule parties={accountParties} canExport={effective.includes('data.export')} canPrint={effective.includes('documents.print')} />}
          {activeTab.id === 'salesOrders' && <SalesOrderModule orderEntryOnly capabilities={effective} />}
        </div>}

    </AppShell>
  );
}

import { STANDARD_ROLES } from '../shared/models/standard-role-migration';

import { FormEvent, useEffect, useState } from 'react';
import { BookOpen, Landmark, ShoppingCart } from 'lucide-react';
import App from './App';
import { DmsSession } from '../shared/models/dms-session';
import { IPCResponse } from '../shared/types/ipc';
import BankingModule from './components/banking/BankingModule';
import SalesOrderModule from './components/sales/SalesOrderModule';
import LocalShopManager from './components/workspace/LocalShopManager';
import AccountsModule from './components/accounts/AccountsModule';
import { AppShell, Button, PageHeader, Sidebar, SidebarItem, TopHeader } from './components/ui';

export default function DesktopRoot() {
  const [session, setSession] = useState<DmsSession>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [bankingPage, setBankingPage] = useState<'banking' | 'accounts'>('banking');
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

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      const result = await api.dmsLogin(String(form.get('username')), String(form.get('password')));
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
      <main className="dms-login-shell">
        <section className="dms-login-card" aria-label="Distributor Demo Sign In">
          <aside className="dms-login-brand">
            <div className="dms-brand-badge">
              <span className="dms-brand-mark" aria-hidden="true">SV</span>
              <div>
                <div className="dms-brand-name">Smart Vyapar</div>
                <div className="dms-brand-sub">Distributor Management</div>
              </div>
            </div>

            <div className="dms-brand-copy">
              <h2>Offline-First Business Operations</h2>
              <p>
                Manage distributor sales orders, billing, inventory, and banking from one encrypted desktop workspace.
              </p>
            </div>

            <ul className="dms-brand-highlights">
              <li>Local SQLCipher encrypted storage</li>
              <li>Role-based Admin, Sales &amp; Banking access</li>
              <li>Works seamlessly without internet</li>
            </ul>
          </aside>

          <div className="dms-login-panel">
            <header className="dms-login-header">
              <span className="dms-login-pill">Distributor Demo</span>
              <h1>Smart Vyapar Distributor Demo</h1>
              <p>Sign in with your assigned username and password to continue.</p>
            </header>

            <LocalShopManager switchOnly disabled={busy} />
            <form className="dms-login-form" onSubmit={login}>
              <fieldset className="dms-login-fieldset" disabled={busy}>
                <div className="dms-field">
                  <label htmlFor="dms-username">Username</label>
                  <input
                    id="dms-username"
                    name="username"
                    autoComplete="username"
                    placeholder="Enter username"
                    required
                    autoFocus
                  />
                </div>

                <div className="dms-field">
                  <label htmlFor="dms-password">Password</label>
                  <div className="dms-password-wrap">
                    <input
                      id="dms-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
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
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>
              </fieldset>
            </form>

            <footer className="dms-login-footer">
              <span>Offline Desktop Workspace</span>
              <span>•</span>
              <span>Encrypted Local DB</span>
            </footer>
          </div>
        </section>
      </main>
    );
  }

  const { user } = session;
  const logout = async () => {
    const response = await api.dmsLogout();
    if (response.success) setSession({ enabled: true, user: null });
  };
  if (user.role === 'ADMIN') return <App username={user.username} onLogout={() => void logout()} />;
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
          {user.role === 'BANKING' ? (
            <>
              <SidebarItem
                icon={<Landmark size={18} />}
                label="Banking"
                collapsed={collapsed}
                active={bankingPage === 'banking'}
                onClick={() => setBankingPage('banking')}
              />
              <SidebarItem
                icon={<BookOpen size={18} />}
                label="Accounts"
                collapsed={collapsed}
                active={bankingPage === 'accounts'}
                onClick={() => setBankingPage('accounts')}
              />
            </>
          ) : (
            <SidebarItem
              icon={<ShoppingCart size={18} />}
              label="Sales Orders"
              collapsed={collapsed}
              active
              onClick={() => {}}
            />
          )}
        </Sidebar>
      }
      header={
        <TopHeader
          distributor="Smart Vyapar Distributor Demo"
          username={user.username}
          collapsed={collapsed}
          onToggle={() => setCollapsed((v) => !v)}
          onLogout={() => void logout()}
        />
      }
    >
      {user.role === 'BANKING' ? (
        <>
          <PageHeader
            group="Restricted Workspace"
            title={bankingPage === 'accounts' ? 'Accounts & Ledgers' : 'Banking Workspace'}
            description={
              bankingPage === 'accounts'
                ? 'Review customer and supplier ledgers and outstanding balances.'
                : 'Record payments, manage bank/cash books, and reconcile entries.'
            }
            actions={
              <>
                <Button variant={bankingPage === 'banking' ? 'primary' : 'secondary'} onClick={() => setBankingPage('banking')}>
                  Banking
                </Button>
                <Button variant={bankingPage === 'accounts' ? 'primary' : 'secondary'} onClick={() => setBankingPage('accounts')}>
                  Accounts
                </Button>
              </>
            }
          />
          {bankingPage === 'accounts' ? <AccountsModule /> : <BankingModule />}
        </>
      ) : (
        <SalesOrderModule orderEntryOnly />
      )}
    </AppShell>
  );
}

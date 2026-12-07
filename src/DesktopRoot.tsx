import { FormEvent, useEffect, useState } from 'react';
import App from './App';
import { DmsSession } from '../shared/models/dms-session';
import { IPCResponse } from '../shared/types/ipc';
import BankingModule from './components/banking/BankingModule';
import SalesOrderModule from './components/sales/SalesOrderModule';
import AccountsModule from './components/accounts/AccountsModule';
import { WorkspaceHeader, WorkspacePage } from './components/workspace/Workspace';

export default function DesktopRoot() {
  const [session, setSession] = useState<DmsSession>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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

  if (!session) return <p role={error ? 'alert' : 'status'}>{error || 'Loading Smart Vyapar…'}</p>;
  if (!session.enabled) return <App />;
  if (!session.user) return <main className="setup-container">
    <section className="setup-card">
      <h1>Smart Vyapar Distributor Demo</h1>
      <form onSubmit={login}>
        <fieldset disabled={busy}>
          <label>Username <input name="username" autoComplete="username" required autoFocus /></label>
          <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
          <button type="submit">{busy ? 'Signing in…' : 'Sign in'}</button>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>
  </main>;

  const { user } = session;
  const logout = async () => {
    const response = await api.dmsLogout();
    if (response.success) setSession({ enabled: true, user: null });
  };
  if (user.role === 'ADMIN') return <App username={user.username} onLogout={() => void logout()} />;
  return <main className="dms-workspace workspace-restricted">
    <WorkspaceHeader username={user.username} onLogout={() => void logout()} />
    <div className="page-container">
      <WorkspacePage title={user.role === 'BANKING' ? (bankingPage === 'accounts' ? 'Accounts' : 'Banking') : 'Sales Orders'}
        actions={user.role === 'BANKING' && <>
          <button className="app-btn" aria-pressed={bankingPage === 'banking'} onClick={() => setBankingPage('banking')}>Banking</button>
          <button className="app-btn" aria-pressed={bankingPage === 'accounts'} onClick={() => setBankingPage('accounts')}>Accounts</button>
        </>} />
      {user.role === 'BANKING' ? (bankingPage === 'accounts' ? <AccountsModule /> : <BankingModule />) : <SalesOrderModule orderEntryOnly />}
    </div>
  </main>;
}

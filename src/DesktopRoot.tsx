import { FormEvent, useEffect, useState } from 'react';
import App from './App';
import { DmsSession } from '../shared/models/dms-session';
import { IPCResponse } from '../shared/types/ipc';
import BankingModule from './components/banking/BankingModule';
import SalesOrderModule from './components/sales/SalesOrderModule';

export default function DesktopRoot() {
  const [session, setSession] = useState<DmsSession>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
  if (user.role === 'ADMIN') return <App onLogout={() => void logout()} />;
  return <main>
    <header className="module-body">
      <h1>{user.role === 'BANKING' ? 'Banking' : 'Sales Orders'}</h1>
      <span>{user.username} </span><button onClick={() => void logout()}>Sign out</button>
    </header>
    {user.role === 'BANKING' ? <BankingModule /> : <SalesOrderModule orderEntryOnly />}
  </main>;
}

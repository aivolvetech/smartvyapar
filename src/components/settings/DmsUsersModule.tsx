import { FormEvent, useEffect, useState } from 'react';
import type { DmsRole, DmsUserRequest, DmsUserSummary } from '../../../shared/models/dms-session';

const roles: Record<DmsRole, string> = {
  ADMIN: 'Administrator',
  BANKING: 'Banking User',
  ORDER_CREATION: 'Order Creation User',
};

export default function DmsUsersModule() {
  const [users, setUsers] = useState<DmsUserSummary[]>([]);
  const [selected, setSelected] = useState('');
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

  useEffect(() => { void run({ action: 'list' }); }, []);

  function submit(event: FormEvent<HTMLFormElement>, action: 'create' | 'update' | 'reset') {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const username = action === 'create' ? String(values.get('username')) : selected;
    const role = String(values.get('role')) as DmsRole;
    const password = String(values.get('password'));
    if (action === 'create') void run({ action, username, role, password }).then(ok => { if (ok) form.reset(); });
    if (action === 'update') void run({ action, username, role, isActive: values.get('active') === 'on' });
    if (action === 'reset') void run({ action, username, password }).then(ok => { if (ok) form.reset(); });
  }

  const roleOptions = Object.entries(roles).map(([value, label]) => <option key={value} value={value}>{label}</option>);
  return <section className="card-surface">
    <h2>Users &amp; Permissions</h2>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <form onSubmit={event => submit(event, 'create')} className="module-toolbar">
      <label>Username <input className="form-input" name="username" required minLength={2} maxLength={40} /></label>
      <label>Role <select className="form-input" name="role" defaultValue="ORDER_CREATION">{roleOptions}</select></label>
      <label>Password <input className="form-input" name="password" type="password" autoComplete="new-password"
        required minLength={12} maxLength={200} /></label>
      <button className="app-btn btn-primary" disabled={busy}>Create User</button>
    </form>
    <label>User to manage <select className="form-input" value={selected} onChange={event => setSelected(event.target.value)}>
      <option value="">Select user</option>
      {users.map(item => <option key={item.username} value={item.username}>
        {item.username} · {roles[item.role]}{item.isActive ? '' : ' · Inactive'}
      </option>)}
    </select></label>
    {user && <div key={user.username}>
      <form className="module-toolbar" onSubmit={event => submit(event, 'update')}>
        <label>Role <select className="form-input" name="role" defaultValue={user.role}>{roleOptions}</select></label>
        <label><input type="checkbox" name="active" defaultChecked={user.isActive} /> Active</label>
        <button className="app-btn" disabled={busy}>Save User</button>
      </form>
      <form className="module-toolbar" onSubmit={event => submit(event, 'reset')}>
        <label>New password <input className="form-input" name="password" type="password" autoComplete="new-password"
          required minLength={12} maxLength={200} /></label>
        <button className="app-btn" disabled={busy}>Reset Password</button>
      </form>
    </div>}
  </section>;
}

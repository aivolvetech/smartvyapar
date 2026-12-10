import { useEffect, useState } from 'react';
import type { AccountParty, AccountsResult } from '../../../shared/models/accounts';
import { saveCsv } from '../import/saveCsv';
import { SummaryCards } from '../workspace/Workspace';

const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const allParties: AccountParty[] = ['customer', 'supplier'];
const label = (value: string) => value.toLowerCase().replaceAll('_', ' ').replace(/^./, first => first.toUpperCase());

export default function AccountsModule({
  initialParty = 'customer',
  parties = allParties,
  canExport = true,
}: {
  initialParty?: AccountParty;
  parties?: AccountParty[];
  canExport?: boolean;
}) {
  const firstParty = parties.includes(initialParty) ? initialParty : parties[0];
  const [party, setParty] = useState<AccountParty>(firstParty ?? 'customer');
  useEffect(() => {
    if (firstParty) setParty(firstParty);
    setSelected('');
    setPage(1);
  }, [firstParty]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AccountsResult>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError('');
    void window.smartVyapar.accounts({ party, search, partyId: selected || undefined, page }).then(response => {
      if (!active) return;
      if (response.success) setData(response.data);
      else setError(response.error ?? 'Could not load accounts.');
    }).catch(() => { if (active) setError('Could not load accounts.'); });
    return () => { active = false; };
  }, [party, search, selected, page]);
  const balances = data?.balances ?? [];
  const account = balances.find(item => item.id === selected);
  const outstanding = balances.reduce((total, item) => total + Math.max(item.balance, 0), 0);
  return <section>
    <div className="sub-nav">
      {parties.map(value => <button key={value} className={`sub-nav-btn ${value === party ? 'active' : ''}`}
        onClick={() => { setParty(value); setSelected(''); setSearch(''); setPage(1); }}>{label(value)} Accounts</button>)}
    </div>
    {data && <SummaryCards metrics={[
      { label: `${label(party)} accounts`, value: balances.length },
      { label: 'Outstanding in results', value: format.format(outstanding) },
      { label: selected ? 'Selected account balance' : 'Accounts with outstanding', value: selected && account ? format.format(account.balance) : balances.filter(item => item.balance > 0).length },
    ]} />}
    <div className="card-surface">
      <div className="module-toolbar">
        <label>Search <input className="form-input" value={search} onChange={event => { setSearch(event.target.value); setSelected(''); setPage(1); }} /></label>
        <label>Account <select className="form-input" value={selected} onChange={event => { setSelected(event.target.value); setPage(1); }}>
          <option value="">Outstanding by account</option>
          {balances.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {canExport && !selected && data && <button className="app-btn" onClick={() => saveCsv(`${party}-outstanding.csv`, [
          ['Account', 'Balance'], ...balances.map(item => [item.name, item.balance]),
        ])}>Export Outstanding</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading accounts…</p>}
      {data && <div className="table-scroll">
        {selected ? <>
          <h2>{account?.name || 'Account Ledger'}</h2>
          <p>{party === 'customer' ? 'Debits increase customer outstanding.' : 'Credits increase supplier outstanding.'}</p>
          <table className="data-table"><thead><tr>{['Date', 'Transaction', 'Reference', 'Debit', 'Credit', 'Balance', 'Remarks'].map(value => <th key={value}>{value}</th>)}</tr></thead>
            <tbody>{data.entries.map(row => <tr key={row.id}><td>{row.occurredAt.slice(0, 10)}</td>
              <td>{label(row.entryType)}</td><td>{row.referenceNumber || label(row.referenceType)}</td>
              <td>{format.format(row.debitAmount)}</td><td>{format.format(row.creditAmount)}</td>
              <td>{format.format(row.runningBalance)}</td><td>{row.notes}</td></tr>)}</tbody></table>
          {!data.totalEntries && <p>No transactions for this account.</p>}
          <div className="module-toolbar"><span>{data.totalEntries} transactions · Page {page}</span>
            <button className="app-btn" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="app-btn" disabled={page * 25 >= data.totalEntries} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </> : <table className="data-table"><thead><tr><th>Account</th><th>Outstanding / (Credit)</th></tr></thead>
          <tbody>{balances.map(item => <tr key={item.id}><td><button className="app-btn" onClick={() => setSelected(item.id)}>{item.name}</button></td>
            <td>{format.format(item.balance)}</td></tr>)}</tbody></table>}
      </div>}
      {data && !selected && !balances.length && <p>No accounts match your search.</p>}
    </div>
  </section>;
}

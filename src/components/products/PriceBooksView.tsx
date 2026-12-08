import { useEffect, useState } from 'react';
import type { PriceBook, PriceBookPricePage } from '../../../shared/models/price-book';
import { EmptyState, ErrorState, FormField, Input, LoadingState, Pagination, Select, StatusBadge } from '../ui';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export default function PriceBooksView() {
  const [books, setBooks] = useState<PriceBook[]>();
  const [id, setId] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [prices, setPrices] = useState<PriceBookPricePage>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const book = books?.find((item) => item.id === id);

  useEffect(() => {
    let active = true;
    setError('');
    window.smartVyapar.listPriceBooks().then((response) => {
      if (!active) return;
      if (!response.success || !response.data) throw new Error(response.error || 'Could not load price books.');
      const available = response.data;
      setBooks(available);
      setId((current) => current || available[0]?.id || '');
    }).catch((err: Error) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setPrices(undefined);
    setError('');
    const timer = window.setTimeout(() => {
      window.smartVyapar.listPriceBookPrices(id, search, page).then((response) => {
        if (!active) return;
        if (!response.success || !response.data) throw new Error(response.error || 'Could not load prices.');
        setPrices(response.data);
      }).catch((err: Error) => { if (active) setError(err.message); });
    }, 150);
    return () => { active = false; window.clearTimeout(timer); };
  }, [id, search, page, retry]);

  if (error) return <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />;
  if (!books) return <LoadingState message="Loading price books…" />;
  if (!book) return <EmptyState title="No price books found" />;

  return <section className="sv-master-workspace">
    <div className="sv-master-toolbar">
      <FormField label="Price book" htmlFor="active-price-book">
        <Select id="active-price-book" value={id} onChange={(event) => {
          setPrices(undefined); setId(event.target.value); setPage(1);
        }}>
          {books.map((item) => <option key={item.id} value={item.id}>{item.name}{item.isDefault ? ' (Default)' : ''}</option>)}
        </Select>
      </FormField>
      <FormField label="Find a product" htmlFor="price-book-search">
        <Input id="price-book-search" placeholder="Name or product code" value={search} onChange={(event) => {
          setPrices(undefined); setSearch(event.target.value); setPage(1);
        }} />
      </FormField>
      <StatusBadge status={book.isActive ? 'ACTIVE' : 'INACTIVE'} />
    </div>
    {!prices ? <LoadingState message="Loading prices…" /> : !prices.items.length
      ? <EmptyState title={search.trim() ? 'No matching prices' : 'This price book has no prices'} />
      : <>
        <div className="sv-table-wrap sv-master-table"><table className="sv-table">
          <thead><tr><th>Product</th><th>Unit</th><th className="sv-num">Selling Price</th>
            <th className="sv-num">Wholesale Price</th><th className="sv-num">MRP</th><th>Effective Dates</th><th>Status</th></tr></thead>
          <tbody>{prices.items.map((item) => <tr key={item.id}>
            <td><strong>{item.productName}</strong><br /><small>{item.productCode}</small></td><td>{item.unit}</td>
            <td className="sv-num">{rupees.format(item.sellingPrice)}</td>
            <td className="sv-num">{item.wholesalePrice == null ? '—' : rupees.format(item.wholesalePrice)}</td>
            <td className="sv-num">{rupees.format(item.mrp)}</td>
            <td>{item.effectiveFrom.slice(0, 10)}{item.effectiveTo && ` to ${item.effectiveTo.slice(0, 10)}`}</td>
            <td><StatusBadge status={item.status} /></td>
          </tr>)}</tbody>
        </table></div>
        {(page > 1 || prices.hasNext) && <Pagination page={page} hasNext={prices.hasNext}
          onPageChange={(next) => { setPrices(undefined); setPage(next); }} />}
      </>}
  </section>;
}

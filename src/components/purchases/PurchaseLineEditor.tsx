import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { TaxRateData } from '../../../shared/types/ipc';
import { Button, PageSection, ProductLookup } from '../ui';
import { formatWeight, type LineWeight } from '../../../shared/models/weight';
import type { useLocationProductStock } from '../ui/useLocationProductStock';

export default function PurchaseLineEditor({ stock, weights, savedLabels = {}, lines, setLines, stockLocationId }: { stock:ReturnType<typeof useLocationProductStock>; weights:LineWeight[]; savedLabels?: Record<string,string>; lines: any[]; setLines: (lines: any[]) => void; stockLocationId?: string }) {
  const products = stock.products;
  const byId = new Map(products.map(p => [p.id,p] as const));
  const [taxRates, setTaxRates] = useState<TaxRateData[]>([]);

  useEffect(() => {
    (async () => {
      const tax = await (window as any).smartVyapar.listTaxRates(true);
      if (tax.success) setTaxRates(tax.data);
    })();
  }, []);

  const update = (idx: number, key: string, value: any) => {
    const next = [...lines];
    next[idx] = { ...next[idx], [key]: value };
    setLines(next);
  };

  const handleProductSelect = (idx: number, prodId: string) => {
    const selected = byId.get(prodId);
    const next = [...lines];
    next[idx] = {
      ...next[idx],
      productId: prodId,
      unitId: undefined,
      unitNameSnapshot: undefined,
      unitPrice: selected ? (selected.purchasePrice ?? 0) : 0,
      mrp: selected ? (selected.mrp ?? 0) : 0
    };
    setLines(next);
  };

  const add = () => setLines([...lines, { productId: '', quantity: 1, unitPrice: 0, mrp: 0, discountType: 'NONE', discountValue: 0 }]);
  const remove = (idx: number) => setLines(lines.filter((_, i) => i !== idx));

  return (
    <PageSection title="Purchase Lines">
      {stock.error && <p role="alert">{stock.error}</p>}
      <div className="sv-table-wrap" style={{ maxHeight: 340 }}>
        <table className="sv-table" style={{minWidth:1020}}>
          <thead><tr><th>Product</th><th>Current Stock</th><th>Qty</th><th className="sv-num">Wt.</th><th>Unit Price</th><th>MRP</th><th>Discount</th><th>Tax</th><th></th></tr></thead>
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx}>
                <td style={{minWidth:205}}>
                  <ProductLookup products={products} value={byId.has(line.productId) ? line.productId : ''}
                    placeholder={line.productId ? savedLabels[line.productId] || (stock.loading ? 'Loading product…' : 'Product unavailable') : undefined}
                    valueBy="id" purpose="purchase" disabled={stock.loading || !stockLocationId}
                    onSelect={id => handleProductSelect(idx, id)} />
                </td>
                <td className="sv-num">
                  {(() => { const p = byId.get(line.productId); const q = p?.locationStock; return <span style={{ color: q == null ? '#64748b' : q > 0 ? '#15803d' : '#b91c1c', fontWeight: 600 }}>{q == null ? '—' : q.toLocaleString('en-IN') + ' ' + (p?.unitShortName ?? '')}</span>; })()}
                </td>
                <td>
                  <input 
                    className="form-input" 
                    style={{ width: '75px', padding: '0.4rem 0.6rem' }} 
                    type="number" 
                    min="0.001" 
                    step="0.001" 
                    value={line.quantity} 
                    onChange={e => update(idx, 'quantity', Number(e.target.value))}
                  />
                  <small style={{display:'block',color:'var(--sv-text-secondary)'}}>{line.unitNameSnapshot || byId.get(line.productId)?.unitShortName}</small>
                </td>
                <td className="sv-num" style={{whiteSpace:"nowrap",fontWeight:600}}>{formatWeight(weights[idx]??{})}</td>
                <td>
                  <input 
                    className="form-input" 
                    style={{ width: '95px', padding: '0.4rem 0.6rem' }} 
                    type="number" 
                    min="0" 
                    step="0.01" 
                    value={line.unitPrice} 
                    onChange={e => update(idx, 'unitPrice', Number(e.target.value))} 
                  />
                </td>
                <td>
                  <input 
                    className="form-input" 
                    style={{ width: '95px', padding: '0.4rem 0.6rem' }} 
                    type="number" 
                    min="0" 
                    step="0.01" 
                    value={line.mrp || 0} 
                    onChange={e => update(idx, 'mrp', Number(e.target.value))} 
                  />
                </td>
                <td style={{ minWidth: 175 }}>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <select 
                      className="form-input" 
                      style={{ width: '85px', padding: '0.4rem 0.3rem', fontSize: '0.85rem' }} 
                      value={line.discountType || 'NONE'} 
                      onChange={e => update(idx, 'discountType', e.target.value)}
                    >
                      <option>NONE</option>
                      <option>PERCENT</option>
                      <option>AMOUNT</option>
                    </select>
                    <input 
                      className="form-input" 
                      style={{ width: '70px', padding: '0.4rem 0.5rem' }} 
                      type="number" 
                      min="0" 
                      step="0.01" 
                      value={line.discountValue || 0} 
                      onChange={e => update(idx, 'discountValue', Number(e.target.value))} 
                    />
                  </div>
                </td>
                <td>
                  <select 
                    className="form-input" 
                    style={{ width: '130px', padding: '0.4rem 0.6rem' }} 
                    value={line.taxRateId || ''} 
                    onChange={e => update(idx, 'taxRateId', e.target.value || undefined)}
                  >
                    <option value="">Product default</option>
                    {taxRates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </td>
                <td>
                  <button 
                    className="app-btn" 
                    style={{ padding: '0.4rem 0.8rem', backgroundColor: 'var(--color-error)', color: 'white', border: 'none' }} 
                    onClick={() => remove(idx)}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
            {lines.length === 0 && <tr><td colSpan={9}>No lines added.</td></tr>}
          </tbody>
        </table>
      </div>
      <div style={{ paddingTop: 12 }}><Button variant="secondary" size="sm" onClick={add}><Plus size={14} /> Add Line</Button></div>
    </PageSection>
  );
}

import {reorder} from '../../../shared/models/distributor';
import {Rules,useRules} from '../accounts/DistributorRules';
import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useState, useEffect, useMemo } from 'react';
import {
  SmartReorderSettings,
  SuggestiveStockItem,
  IPCResponse,
} from '../../../shared/types/ipc';

const DEFAULT_SETTINGS: SmartReorderSettings = {
  lookbackDays: 30,
  targetCoverDays: 15,
  leadTimeDays: 3,
  includeZeroSales: true,
};

export default function SmartReorderSection() {
  const [settings, setSettings] = useState<SmartReorderSettings>(() => {
    try {
      const saved = localStorage.getItem('smart_reorder_settings');
      if (saved) return JSON.parse(saved);
    } catch {}
    return DEFAULT_SETTINGS;
  });

  const [rawItems, setItems] = useState<SuggestiveStockItem[]>([]);
  const rules=useRules('moq');
  const items=useMemo(()=>{
    const byId=new Map(rules.data?.rules.map(r=>[r.target,r]));
    return rawItems.map(item=>{
      const r=byId.get(item.productId);
      if(!r)return item;
      return {...item,suggestedOrderQuantity:reorder(r.threshold,r.extra,item.currentStock,item.suggestedOrderQuantity)};
    });
  },[rawItems,rules.data]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState<string>('');
  const [filterUrgency, setFilterUrgency] = useState<'ALL' | 'REORDER_ONLY' | 'CRITICAL'>('REORDER_ONLY');
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [applyingAll, setApplyingAll] = useState<boolean>(false);
  const [showGuide, setShowGuide] = useState<boolean>(true);

  const fetchReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res: IPCResponse<SuggestiveStockItem[]> = await (window as any).smartVyapar.getSuggestiveStockReport(settings);
      if (res.success && res.data) {
        setItems(res.data);
      } else {
        setError(res.error || 'Failed to generate suggestive stock report.');
      }
    } catch (err: any) {
      setError(err.message || 'Communication error.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
    try {
      localStorage.setItem('smart_reorder_settings', JSON.stringify(settings));
    } catch {}
  }, [settings]);

  const handleApplySingle = async (item: SuggestiveStockItem) => {
    setApplyingId(item.productId);
    setSuccessMsg(null);
    try {
      const res: IPCResponse<boolean> = await (window as any).smartVyapar.applySuggestedReorder(
        item.productId,
        item.suggestedReorderPoint
      );
      if (res.success) {
        setItems(prev =>
          prev.map(p =>
            p.productId === item.productId ? { ...p, reorderLevel: item.suggestedReorderPoint } : p
          )
        );
        setSuccessMsg(`Updated reorder level to ${item.suggestedReorderPoint} for "${item.productName}".`);
        setTimeout(() => setSuccessMsg(null), 4000);
      } else {
        setError(res.error || 'Failed to update reorder level.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to update.');
    } finally {
      setApplyingId(null);
    }
  };

  const handleApplyAll = async () => {
    const candidates = items.filter(
      i => i.urgencyStatus === 'CRITICAL' || i.urgencyStatus === 'REORDER_NOW' || i.suggestedOrderQuantity > 0
    );
    if (candidates.length === 0) {
      setSuccessMsg('No items need reorder updates.');
      return;
    }

    if (!window.confirm(`Update reorder level for all ${candidates.length} items needing reorder?`)) {
      return;
    }

    setApplyingAll(true);
    setError(null);
    try {
      const payload = candidates.map(c => ({
        productId: c.productId,
        reorderLevel: c.suggestedReorderPoint,
      }));
      const res: IPCResponse<{ updatedCount: number }> = await (window as any).smartVyapar.applyAllSuggestedReorder(payload);
      if (res.success) {
        setSuccessMsg(`Successfully updated reorder level for ${res.data?.updatedCount || candidates.length} products!`);
        fetchReport();
        setTimeout(() => setSuccessMsg(null), 5000);
      } else {
        setError(res.error || 'Bulk update failed.');
      }
    } catch (err: any) {
      setError(err.message || 'Bulk update failed.');
    } finally {
      setApplyingAll(false);
    }
  };

  const handleCopyOrderList = () => {
    const orderItems = items.filter(i => i.suggestedOrderQuantity > 0);
    if (orderItems.length === 0) {
      setSuccessMsg('No items currently need ordering.');
      return;
    }

    let text = `📦 *Smart Vyapar Purchase Reorder List*\n`;
    text += `Date: ${new Date().toLocaleDateString()}\n`;
    text += `Target Cover: ${settings.targetCoverDays} days | Lead Time: ${settings.leadTimeDays} days\n`;
    text += `------------------------------------\n`;

    orderItems.forEach((item, index) => {
      text += `${index + 1}. ${item.productName} (${item.productCode})\n`;
      text += `   Current Stock: ${item.currentStock} ${item.primaryUnit} | Avg/Day: ${item.avgDailySales}\n`;
      text += `   👉 Suggested Order: *${item.suggestedOrderQuantity} ${item.primaryUnit}*\n\n`;
    });

    navigator.clipboard.writeText(text);
    setSuccessMsg(`Copied ${orderItems.length} reorder items to clipboard! (Ready to paste on WhatsApp)`);
    setTimeout(() => setSuccessMsg(null), 5000);
  };

  // Filtered Items
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      if (search.trim()) {
        const q = search.toLowerCase();
        const matches =
          item.productName.toLowerCase().includes(q) ||
          item.productCode.toLowerCase().includes(q) ||
          (item.primaryBarcode && item.primaryBarcode.toLowerCase().includes(q)) ||
          (item.categoryName && item.categoryName.toLowerCase().includes(q));
        if (!matches) return false;
      }

      if (filterUrgency === 'CRITICAL') {
        return item.urgencyStatus === 'CRITICAL';
      }
      if (filterUrgency === 'REORDER_ONLY') {
        return (
          item.urgencyStatus === 'CRITICAL' ||
          item.urgencyStatus === 'REORDER_NOW' ||
          item.urgencyStatus === 'ORDER_SOON' ||
          item.suggestedOrderQuantity > 0
        );
      }
      return true;
    });
  }, [items, search, filterUrgency]);

  const can = useWorkspaceAccess();
  async function exportOrders() {
    if (!can('reports.export')) return;
    try {
      const XLSX = await import('xlsx');
      const rows = filteredItems.filter(item => item.suggestedOrderQuantity > 0)
        .map(item => [item.productName, item.productCode, item.suggestedOrderQuantity, item.primaryUnit]);
      if (!rows.length) return;
      const book = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([['Product Name','Product Code','Order Qty','Unit'], ...rows]);
      sheet['!cols'] = [{wch:48},{wch:24},{wch:14},{wch:12}];
      XLSX.utils.book_append_sheet(book, sheet, 'Reorder');
      XLSX.writeFile(book, 'Reorder.xlsx');
    } catch { setError('Could not export the reorder list.'); }
  }

  // Summary Metrics
  const criticalCount = items.filter(i => i.urgencyStatus === 'CRITICAL').length;
  const reorderNowCount = items.filter(i => i.urgencyStatus === 'REORDER_NOW').length;
  const totalSuggestedUnits = items.reduce((sum, i) => sum + i.suggestedOrderQuantity, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
      <Rules state={rules} options={rawItems.map(i=>({id:i.productId,label:i.productCode+' · '+i.productName}))}/>
      {rules.data&&<small>At or below minimum · {items.filter(i=>rules.data?.rules.some(r=>r.target===i.productId&&i.currentStock<=r.threshold)).length} products in this report</small>}
      {/* Settings Control Card */}
      <div className="card-surface" style={{ borderLeft: '4px solid var(--color-primary)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-md)', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.2rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>⚡</span> Smart Reorder & Suggestive Stock Settings
            </h3>
            <p style={{ margin: '4px 0 0 0', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              Sales velocity (ADS) and supplier lead-time are used to automatically calculate required stock levels.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
            {can('reports.export') && <button type="button" className="app-btn btn-secondary"
              disabled={loading || !filteredItems.some(item => item.suggestedOrderQuantity > 0)}
              onClick={() => void exportOrders()}>Export Velocity Excel</button>}
            <button
              type="button"
              className="app-btn btn-secondary"
              onClick={handleCopyOrderList}
              title="Copy list to clipboard to send to suppliers via WhatsApp/Email"
            >
              📋 Copy Sales-Velocity Suggestions
            </button>
            <button
              type="button"
              className="app-btn btn-primary"
              onClick={handleApplyAll}
              disabled={applyingAll || loading}
            >
              {applyingAll ? 'Updating...' : '⚡ Apply All Reorder Levels'}
            </button>
          </div>
        </div>

        {/* Configuration Fields Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-md)', padding: 'var(--space-sm) 0', borderTop: '1px solid var(--border-color)' }}>
          <div className="form-group" style={{ margin: 0 }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Sales History Window
            </label>
            <select
              className="form-input"
              value={settings.lookbackDays}
              onChange={e => setSettings({ ...settings, lookbackDays: Number(e.target.value) })}
              disabled={loading}
            >
              <option value={7}>Last 7 Days (Fast Movers)</option>
              <option value={15}>Last 15 Days</option>
              <option value={30}>Last 30 Days (Recommended)</option>
              <option value={60}>Last 60 Days</option>
              <option value={90}>Last 90 Days</option>
            </select>
          </div>

          <div className="form-group" style={{ margin: 0 }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Target Stock Cover (Days)
            </label>
            <input
              type="number"
              min={1}
              max={180}
              className="form-input"
              value={settings.targetCoverDays}
              onChange={e => setSettings({ ...settings, targetCoverDays: Math.max(1, Number(e.target.value) || 1) })}
              disabled={loading}
              placeholder="e.g. 15 days"
            />
          </div>

          <div className="form-group" style={{ margin: 0 }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Supplier Lead Time (Days)
            </label>
            <input
              type="number"
              min={1}
              max={60}
              className="form-input"
              value={settings.leadTimeDays}
              onChange={e => setSettings({ ...settings, leadTimeDays: Math.max(1, Number(e.target.value) || 1) })}
              disabled={loading}
              placeholder="e.g. 3 days"
            />
          </div>

          <div className="form-group" style={{ margin: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              <input
                type="checkbox"
                checked={settings.includeZeroSales}
                onChange={e => setSettings({ ...settings, includeZeroSales: e.target.checked })}
                disabled={loading}
              />
              <span>Include Zero-Sale Items</span>
            </label>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              Shows catalog items with no sales in period
            </span>
          </div>
        </div>

        {/* Toggle Calculation Guide */}
        <div style={{ marginTop: 'var(--space-md)', paddingTop: 'var(--space-sm)', borderTop: '1px dashed var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-xs)' }}>
          <button
            type="button"
            onClick={() => setShowGuide(!showGuide)}
            style={{ background: 'none', border: 'none', color: 'var(--color-primary)', cursor: 'pointer', fontWeight: 600, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '6px', padding: 0 }}
          >
            <span>{showGuide ? '▼' : '►'}</span>
            <span>📖 Calculation Formula & Terminology Guide (गणना कैसे होती है?)</span>
          </button>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            {showGuide ? 'Click to collapse guide' : 'Click to learn how suggestive reorder works'}
          </span>
        </div>

        {/* Calculation Example & Terminology Explanations */}
        {showGuide && (
          <div style={{ marginTop: 'var(--space-sm)', padding: 'var(--space-md)', background: 'var(--bg-app)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', fontSize: '0.85rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 'var(--space-md)' }}>
              {/* Terminology Column */}
              <div>
                <h4 style={{ margin: '0 0 var(--space-xs) 0', color: 'var(--text-primary)', fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>📌</span> Key Terminology (महत्वपूर्ण शब्दावली)
                </h4>
                <ul style={{ margin: 0, paddingLeft: '1.2rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>ADS (Average Daily Sales):</strong> पिछले चुने गए दिनों (उदा. 30 दिन) में रोज़ाना बिकने वाले औसतन पीस = <em>Total Sold ÷ Lookback Days</em>.
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>Lead Time (सप्लायर समय):</strong> सप्लायर को ऑर्डर देने के बाद दुकान में नया माल पहुँचने में लगने वाले दिन (उदा. 3 दिन).
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>Target Stock Cover:</strong> दुकान में कितने दिनों की बिक्री का एडवांस माल हमेशा मौजूद रहना चाहिए (उदा. 15 दिन).
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>Days Left (दिन बाकी):</strong> करंट स्टॉक कितने दिनों में समाप्त हो जाएगा = <em>Current Stock ÷ ADS</em>.
                  </li>
                </ul>
              </div>

              {/* Practical Calculation Example Column */}
              <div style={{ background: 'var(--bg-surface)', padding: 'var(--space-sm) var(--space-md)', borderRadius: 'var(--radius-xs)', border: '1px solid var(--border-color)' }}>
                <h4 style={{ margin: '0 0 var(--space-xs) 0', color: 'var(--color-primary)', fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>💡</span> Practical Calculation Example (व्यावहारिक उदाहरण)
                </h4>
                <div style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  मान लीजिए एक प्रोडक्ट <strong>"फॉर्च्यून तेल 1L"</strong> है:
                  <div style={{ margin: '6px 0', padding: '6px 10px', background: 'var(--bg-app)', borderRadius: '4px', fontFamily: 'monospace', fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                    • पिछले 30 दिनों में कुल बिका = 150 पीस<br/>
                    • <strong>ADS (दैनिक बिक्री)</strong> = 150 ÷ 30 = <strong>5 पीस/दिन</strong><br/>
                    • दुकान में करंट स्टॉक = <strong>10 पीस</strong><br/>
                    • सप्लायर डिलीवरी = <strong>3 दिन</strong> | टारगेट बैकअप = <strong>15 दिन</strong>
                  </div>
                  <strong style={{ color: 'var(--text-primary)' }}>गणना परिणाम (Result):</strong>
                  <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <span>1. <strong>स्टॉक चलेगा (Days Left)</strong>: 10 ÷ 5 = <strong style={{ color: 'var(--color-error)' }}>2 दिन में खत्म!</strong> (🚨 Critical)</span>
                    <span>2. <strong>Reorder Point (अलर्ट लेवल)</strong>: (5 × 3 दिन) + Safety Buffer = <strong>25 पीस</strong></span>
                    <span>3. <strong>Suggested Order Qty (कितना मंगाएं)</strong>: 5 × (3 + 15 दिन) - 10 = <strong style={{ color: 'var(--color-primary)' }}>+80 पीस</strong></span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Metric Cards Banner */}
      <div className="dashboard-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <div className="card-surface" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Total Tracked Items</span>
          <span style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {loading ? '...' : items.length}
          </span>
        </div>

        <div className="card-surface" style={{ display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid var(--color-error)' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-error)', fontWeight: 600 }}>🚨 Critical / Stockout</span>
          <span style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--color-error)' }}>
            {loading ? '...' : criticalCount}
          </span>
        </div>

        <div className="card-surface" style={{ display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid var(--color-warning)' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-warning)', fontWeight: 600 }}>⚠️ Reorder Now</span>
          <span style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--color-warning)' }}>
            {loading ? '...' : reorderNowCount}
          </span>
        </div>

        <div className="card-surface" style={{ display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid var(--color-primary)' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-primary)', fontWeight: 600 }}>📦 Suggested Order Units</span>
          <span style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--color-primary)' }}>
            {loading ? '...' : totalSuggestedUnits}
          </span>
        </div>
      </div>

      {/* Notifications */}
      {error && <div className="inline-error">{error}</div>}
      {successMsg && (
        <div style={{ padding: '0.75rem 1rem', background: 'var(--color-success-bg)', border: '1px solid var(--color-success)', color: 'var(--color-success)', borderRadius: 'var(--radius-sm)', fontSize: '0.9rem' }}>
          {successMsg}
        </div>
      )}

      {/* Main Table Card */}
      <div className="card-surface" style={{ display: 'flex', flexDirection: 'column' }}>
        {/* Table Filter Toolbar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-md)', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
          <div style={{ display: 'flex', gap: 'var(--space-xs)', background: 'var(--bg-app)', padding: '3px', borderRadius: 'var(--radius-sm)' }}>
            <button
              type="button"
              className={`app-btn btn-sm ${filterUrgency === 'REORDER_ONLY' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ border: 'none' }}
              onClick={() => setFilterUrgency('REORDER_ONLY')}
            >
              Needs Reorder ({criticalCount + reorderNowCount})
            </button>
            <button
              type="button"
              className={`app-btn btn-sm ${filterUrgency === 'CRITICAL' ? 'btn-danger' : 'btn-secondary'}`}
              style={{ border: 'none' }}
              onClick={() => setFilterUrgency('CRITICAL')}
            >
              Critical Only ({criticalCount})
            </button>
            <button
              type="button"
              className={`app-btn btn-sm ${filterUrgency === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ border: 'none' }}
              onClick={() => setFilterUrgency('ALL')}
            >
              All Items ({items.length})
            </button>
          </div>

          <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
            <input
              type="text"
              placeholder="Search product, SKU or barcode..."
              className="form-input"
              style={{ width: '260px' }}
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="app-btn btn-secondary btn-sm"
              onClick={fetchReport}
              disabled={loading}
              title="Recalculate now"
            >
              🔄 Refresh
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="data-table-wrapper" style={{ flex: 1, overflowX: 'auto' }}>
          {loading ? (
            <div className="empty-state">
              <div className="spinner-sm" />
              <span>Analyzing sales velocity and stock balances...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon">✅</span>
              <p className="empty-state-title">No items require reordering under current criteria</p>
              <p className="empty-state-desc">Your inventory is healthy for the selected stock cover period.</p>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product Details</th>
                  <th>Current Stock</th>
                  <th>Daily Velocity (ADS)</th>
                  <th>Days Left</th>
                  <th>Reorder Point (Cur / Sugg)</th>
                  <th>Suggested Order Qty</th>
                  <th>Urgency Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map(item => {
                  let badgeClass = 'badge-connected';
                  let badgeText = 'Healthy';
                  if (item.urgencyStatus === 'CRITICAL') {
                    badgeClass = 'badge-error';
                    badgeText = 'Critical';
                  } else if (item.urgencyStatus === 'REORDER_NOW') {
                    badgeClass = 'badge-offline';
                    badgeText = 'Reorder Now';
                  } else if (item.urgencyStatus === 'ORDER_SOON') {
                    badgeClass = 'badge-offline';
                    badgeText = 'Order Soon';
                  } else if (item.urgencyStatus === 'OVER_STOCK') {
                    badgeClass = 'badge-offline';
                    badgeText = 'Over Stock';
                  }

                  return (
                    <tr key={item.productId} style={{ opacity: item.urgencyStatus === 'CRITICAL' ? 1 : 0.95 }}>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <strong style={{ color: 'var(--text-primary)', fontSize: '0.92rem' }}>
                            {item.productName}
                          </strong>
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                            {item.productCode} {item.primaryBarcode ? `| ${item.primaryBarcode}` : ''} {item.categoryName ? `• ${item.categoryName}` : ''}
                          </span>
                        </div>
                      </td>

                      <td style={{ fontWeight: 600, color: item.currentStock <= 0 ? 'var(--color-error)' : 'var(--text-primary)' }}>
                        {item.currentStock} {item.primaryUnit}
                      </td>

                      <td className="text-mono">
                        {item.avgDailySales} / day
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          ({item.totalSoldInPeriod} sold in {settings.lookbackDays}d)
                        </div>
                      </td>

                      <td>
                        {item.daysOfStockLeft === null ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>No Sales</span>
                        ) : item.daysOfStockLeft <= settings.leadTimeDays ? (
                          <span style={{ color: 'var(--color-error)', fontWeight: 700, fontSize: '0.85rem' }}>
                            🚨 {item.daysOfStockLeft} days
                          </span>
                        ) : item.daysOfStockLeft <= settings.targetCoverDays ? (
                          <span style={{ color: 'var(--color-warning)', fontWeight: 600, fontSize: '0.85rem' }}>
                            ⚠️ {item.daysOfStockLeft} days
                          </span>
                        ) : (
                          <span style={{ color: 'var(--color-success)', fontSize: '0.85rem' }}>
                            🟢 {item.daysOfStockLeft} days
                          </span>
                        )}
                      </td>

                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', fontSize: '0.85rem' }}>
                          <span>Cur: <strong>{item.reorderLevel !== null ? item.reorderLevel : '—'}</strong></span>
                          <span style={{ color: 'var(--color-primary)' }}>
                            Sugg: <strong>{item.suggestedReorderPoint}</strong>
                          </span>
                        </div>
                      </td>

                      <td>
                        {item.suggestedOrderQuantity > 0 ? (
                          <span style={{ fontWeight: 700, color: 'var(--color-primary)', fontSize: '1rem' }}>
                            +{item.suggestedOrderQuantity} {item.primaryUnit}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>0</span>
                        )}
                      </td>

                      <td>
                        <span className={`pill-badge ${badgeClass}`}>{badgeText}</span>
                      </td>

                      <td>
                        <button
                          type="button"
                          className="app-btn btn-secondary btn-sm"
                          onClick={() => handleApplySingle(item)}
                          disabled={applyingId === item.productId || item.reorderLevel === item.suggestedReorderPoint}
                          title={`Update product reorderLevel to ${item.suggestedReorderPoint}`}
                        >
                          {applyingId === item.productId
                            ? '...'
                            : item.reorderLevel === item.suggestedReorderPoint
                            ? '✓ Synced'
                            : 'Apply'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}


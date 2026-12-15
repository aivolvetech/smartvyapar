import { useEffect, useState } from 'react';
import DamageStockForm from './DamageStockForm';
import ExpiredStockForm from './ExpiredStockForm';
import InventoryAdjustmentForm from './InventoryAdjustmentForm';
import InventoryMovementHistory from './InventoryMovementHistory';
import InventoryOverview from './InventoryOverview';
import InventoryStockList from './InventoryStockList';
import LostStockForm from './LostStockForm';
import ProductStockView from './ProductStockView';
import SmartReorderSection from './SmartReorderSection';

type InventoryRoute =
  | { page: 'OVERVIEW' }
  | { page: 'SMART_REORDER' }
  | { page: 'STOCK_LIST' }
  | { page: 'MOVEMENTS' }
  | { page: 'ADJUSTMENT' }
  | { page: 'ADJUSTMENT_OUT' }
  | { page: 'DAMAGE' }
  | { page: 'EXPIRY' }
  | { page: 'LOSS' }
  | { page: 'PRODUCT_STOCK'; productId: string };

export default function InventoryModule({
  onNavigateToImport,
  initialPage = 'OVERVIEW',
  readOnly = false, canAdjust = true, allowLegacyActions = true, canReorder = true, scopeLabel, onNavigateAdjustment,
}: {
  onNavigateToImport?: () => void;
  initialPage?: 'OVERVIEW' | 'STOCK_LIST' | 'MOVEMENTS' | 'ADJUSTMENT';
  readOnly?: boolean;
  canAdjust?: boolean;
  allowLegacyActions?: boolean;
  canReorder?: boolean;
  scopeLabel?: string;
  onNavigateAdjustment?: () => void;
}) {
  const allowAdjust = canAdjust && !readOnly;
  const allowReorder = allowLegacyActions && canReorder && !readOnly;
  const safeInitialPage = initialPage === 'ADJUSTMENT' && !allowAdjust ? 'OVERVIEW' : initialPage;
  const [route, setRoute] = useState<InventoryRoute>({ page: safeInitialPage });
  useEffect(() => {
    setRoute({ page: safeInitialPage });
  }, [safeInitialPage, readOnly, allowAdjust, allowReorder]);

  const openAdjustment=(page: 'ADJUSTMENT'|'ADJUSTMENT_OUT'|'DAMAGE'|'EXPIRY'|'LOSS')=>{
    if(initialPage!=='ADJUSTMENT'&&onNavigateAdjustment){onNavigateAdjustment();return;}
    setRoute({page});
  };
  return (
    <div className="product-module">
      {scopeLabel && <div className="sv-card" style={{ margin: '0 0 12px', padding: 12 }}>
        <strong>Stock scope: {scopeLabel}</strong>
        <div style={{ fontSize: 13, marginTop: 4 }}>
          {readOnly ? 'Read-only consolidated quantities. Select a single branch for adjustments and branch-specific reorder decisions.'
            : 'Stock balances and movements are restricted to this branch.'}
        </div>
      </div>}
      <div className="sub-nav" style={{ padding: '0 var(--space-lg)', borderBottom: '1px solid var(--border-color)', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        <button className={`sub-nav-btn ${route.page === 'OVERVIEW' ? 'active' : ''}`} onClick={() => setRoute({ page: 'OVERVIEW' })}>Overview</button>
        {allowReorder && <button className={`sub-nav-btn ${route.page === 'SMART_REORDER' ? 'active' : ''}`} onClick={() => setRoute({ page: 'SMART_REORDER' })}>Smart Reorder</button>}
        <button className={`sub-nav-btn ${route.page === 'STOCK_LIST' || route.page === 'PRODUCT_STOCK' ? 'active' : ''}`} onClick={() => setRoute({ page: 'STOCK_LIST' })}>Stock List</button>
        <button className={`sub-nav-btn ${route.page === 'MOVEMENTS' ? 'active' : ''}`} onClick={() => setRoute({ page: 'MOVEMENTS' })}>Movements</button>
        {allowAdjust && <>
        <button className={`sub-nav-btn ${route.page === 'ADJUSTMENT' ? 'active' : ''}`} onClick={() => openAdjustment('ADJUSTMENT')}>Adjust In</button>
        <button className={`sub-nav-btn ${route.page === 'ADJUSTMENT_OUT' ? 'active' : ''}`} onClick={() => openAdjustment('ADJUSTMENT_OUT')}>Adjust Out</button>
        <button className={`sub-nav-btn ${route.page === 'DAMAGE' ? 'active' : ''}`} onClick={() => openAdjustment('DAMAGE')}>Damage</button>
        <button className={`sub-nav-btn ${route.page === 'EXPIRY' ? 'active' : ''}`} onClick={() => openAdjustment('EXPIRY')}>Expiry</button>
        <button className={`sub-nav-btn ${route.page === 'LOSS' ? 'active' : ''}`} onClick={() => openAdjustment('LOSS')}>Loss</button>
        </>}
      </div>

      <div className="module-body">
        {route.page === 'OVERVIEW' && <InventoryOverview onAction={(page) => page === 'ADJUSTMENT' ? openAdjustment('ADJUSTMENT') : setRoute({ page })} canAdjust={allowAdjust} canReorder={allowReorder} />}
        {route.page === 'SMART_REORDER' && allowReorder && <SmartReorderSection />}
        {route.page === 'STOCK_LIST' && <InventoryStockList onViewProduct={(productId) => setRoute({ page: 'PRODUCT_STOCK', productId })} onImportOpening={allowLegacyActions && !readOnly ? onNavigateToImport : undefined} />}
        {route.page === 'MOVEMENTS' && <InventoryMovementHistory />}
        {route.page === 'ADJUSTMENT' && allowAdjust && <InventoryAdjustmentForm mode="ADJUSTMENT_IN" onPosted={() => setRoute({ page: 'STOCK_LIST' })} />}
        {route.page === 'ADJUSTMENT_OUT' && allowAdjust && <InventoryAdjustmentForm mode="ADJUSTMENT_OUT" onPosted={() => setRoute({ page: 'STOCK_LIST' })} />}
        {route.page === 'DAMAGE' && allowAdjust && <DamageStockForm onPosted={() => setRoute({ page: 'STOCK_LIST' })} />}
        {route.page === 'EXPIRY' && allowAdjust && <ExpiredStockForm onPosted={() => setRoute({ page: 'STOCK_LIST' })} />}
        {route.page === 'LOSS' && allowAdjust && <LostStockForm onPosted={() => setRoute({ page: 'STOCK_LIST' })} />}
        {route.page === 'PRODUCT_STOCK' && <ProductStockView productId={route.productId} onBack={() => setRoute({ page: 'STOCK_LIST' })} />}
      </div>
    </div>
  );
}

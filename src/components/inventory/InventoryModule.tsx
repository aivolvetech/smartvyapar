import { Modal,Button,Input } from '../ui';
import type { OpeningRow } from '../../../shared/models/opening-dates';
import { useEffect, useState } from 'react';
import DamageStockForm from './DamageStockForm';
import ExpiredStockForm from './ExpiredStockForm';
import InventoryAdjustmentForm from './InventoryAdjustmentForm';
import InventoryMovementHistory from './InventoryMovementHistory';
import InventoryOverview from './InventoryOverview';
import InventoryStockList from './InventoryStockList';
import LostStockForm from './LostStockForm';
import ProductStockView from './ProductStockView';
import MoqReorderSection from './MoqReorderSection';
import SmartReorderSection from './SmartReorderSection';

type InventoryRoute =
  | { page: 'OVERVIEW' }
  | { page: 'SMART_REORDER'; supplier?:string|null }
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
  canCorrectDates=false, initialPage = 'OVERVIEW',
  readOnly = false, canAdjust = true, allowLegacyActions = true, canReorder = true, scopeLabel, onNavigateAdjustment,
}: {
  onNavigateToImport?: () => void;
  canCorrectDates?:boolean;
  initialPage?: 'OVERVIEW' | 'STOCK_LIST' | 'MOVEMENTS' | 'ADJUSTMENT';
  readOnly?: boolean;
  canAdjust?: boolean;
  allowLegacyActions?: boolean;
  canReorder?: boolean;
  scopeLabel?: string;
  onNavigateAdjustment?: () => void;
}) {
  const [revision,reload]=useState(0);
  const [advancedReorder,setAdvancedReorder]=useState(false);
  const allowAdjust = canAdjust && !readOnly;
  const allowReorder = canReorder && !readOnly;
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
        {route.page === 'OVERVIEW' && <InventoryOverview onAction={(page,supplier) => page === 'ADJUSTMENT' ? openAdjustment('ADJUSTMENT') : page==='SMART_REORDER'?setRoute({page,supplier}):setRoute({ page })} onProduct={productId=>setRoute({page:'PRODUCT_STOCK',productId})} canAdjust={allowAdjust} canReorder={allowReorder} />}
        {route.page === 'SMART_REORDER' && allowReorder && <><MoqReorderSection initialSupplier={route.supplier} />{allowLegacyActions && <details className="sv-card" onToggle={e=>setAdvancedReorder(e.currentTarget.open)}><summary>Advanced sales-velocity suggestions</summary>{advancedReorder&&<SmartReorderSection />}</details>}</>}
        {route.page === 'STOCK_LIST' && <InventoryStockList onViewProduct={(productId) => setRoute({ page: 'PRODUCT_STOCK', productId })} onImportOpening={allowLegacyActions && !readOnly ? onNavigateToImport : undefined} />}
        {route.page === 'MOVEMENTS' && <>{!readOnly && canCorrectDates && <OpeningCorrection refresh={()=>reload(v=>v+1)}/>}<InventoryMovementHistory key={revision}/></>}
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

function OpeningCorrection({refresh}:{refresh:()=>void}){
  const [rows,setRows]=useState<OpeningRow[]|null>(null);
  const [ids,select]=useState<string[]>([]);
  const [search,setSearch]=useState('');
  const [day,date]=useState('');
  const [reason,note]=useState('');
  const [busy,wait]=useState(false);
  const [message,notify]=useState('');
  async function run(save:boolean){
    const api=window.smartVyapar.openingDates;
    if(!api)return;
    if(save&&!window.confirm('Change '+ids.length+' opening dates to '+day+'? Historical stock and valuation may change.'))return;
    wait(true);notify('');
    try{
      const response=await api(save?{action:'correct',day,reason,entries:(rows||[]).filter(r=>ids.includes(r.id)).map(({id,occurredAt})=>({id,occurredAt}))}:{action:'list'});
      if(!response.success||!response.data)throw Error(response.error||'Unable to load openings.');
      setRows(response.data);select([]);date('');note('');
      if(save){notify('Updated '+ids.length+' opening dates.');refresh()}
    }catch(e){notify(String(e))}finally{wait(false)}
  }
  const today=new Date();
  const max=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const q=search.trim().toLowerCase();
  const visible=(rows||[]).filter(r=>!q||r.code.toLowerCase().includes(q)||r.name.toLowerCase().includes(q));
  const firstVisible=visible.slice(0,500);
  return <div style={{padding:'8px 0'}}>
    <Button disabled={busy} onClick={()=>void run(false)}>Correct opening dates</Button>
    {!rows&&message&&<p role="alert">{message}</p>}
    {rows&&<Modal open title="Opening stock dates · Selected warehouse" maxWidth={960} onClose={()=>{if(!busy){setRows(null);setSearch('');select([]);notify('')}}}>
      {message&&<p role="status">{message}</p>}
      {!rows.length?<p>No opening stock entries found for the selected warehouse.</p>:<>
        <p>Only unreversed openings are listed. Select up to 500 with the same correct date.</p>
        <div style={{marginBottom:8}}><Input aria-label="Search opening stock" placeholder="Search product code or name..." value={search} disabled={busy} onChange={e=>setSearch(e.target.value)}/></div>
        {!visible.length&&<p>No products match the search.</p>}
        <div style={{maxHeight:'42vh',overflow:'auto'}}><table style={{width:'100%',textAlign:'left',fontSize:13}}>
          <thead><tr><th><input type="checkbox" aria-label="Select visible up to 500" disabled={busy||!firstVisible.length} checked={firstVisible.length>0&&firstVisible.every(r=>ids.includes(r.id))}
            onChange={e=>select(e.target.checked?firstVisible.map(r=>r.id):[])}/></th><th>Warehouse</th><th>Code</th><th>Product</th><th>Qty</th><th>Opening date</th></tr></thead>
          <tbody>{visible.map(r=><tr key={r.id}><td style={{padding:6}}><input type="checkbox" aria-label={r.code} checked={ids.includes(r.id)}
            disabled={busy||(!ids.includes(r.id)&&ids.length>=500)} onChange={e=>select(e.target.checked?[...ids,r.id]:ids.filter(id=>id!==r.id))}/></td>
            <td>{r.warehouse}</td><td>{r.code}</td><td>{r.name}</td><td>{r.quantity}</td><td>{r.occurredAt.slice(0,10)}</td></tr>)}</tbody>
        </table></div>
        <label>Correct opening date<Input type="date" max={max} value={day} disabled={busy} onChange={e=>date(e.target.value)}/></label>
        <label>Reason<Input value={reason} maxLength={300} disabled={busy} onChange={e=>note(e.target.value)}/></label>
        <Button disabled={busy||!ids.length||!day||day>max||!reason.trim()} onClick={()=>void run(true)}>Update dates ({ids.length})</Button>
      </>}
    </Modal>}
  </div>
}

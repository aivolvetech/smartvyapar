import { useEffect, useState } from 'react';
import { isSellableLocationType, type BranchContextState } from '../../../shared/models/branch';

type Capability = 'allowSales' | 'allowPurchaseReceipt' | 'allowSalesReturn' | 'allowStockAdjustment';

export function useTransactionLocations(capability: Capability) {
  const [context, setContext] = useState<BranchContextState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    window.smartVyapar.getBranchContext().then(result => {
      if (!active) return;
      if (!result.success || !result.data) throw new Error(result.error || 'Stock location context is unavailable.');
      setContext(result.data);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : 'Could not load stock locations.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const locations = context?.locations.filter(location =>
    location.isActive && location.branchId === context.operationalBranchId && location[capability] &&
    (capability !== 'allowSales' || isSellableLocationType(location.locationType))) ?? [];
  const writable = Boolean(context && !context.isAllBranches && !context.isAllLocations && context.activeLocation);
  const defaultId = writable ? (locations.find(l => l.id === context?.activeLocationId) ??
    locations.find(l => l.isDefault) ?? locations[0])?.id ?? '' : '';
  return { locations, defaultId, activeId: context?.activeLocationId, writable, loading, error: error || (!loading && !writable ?
    'Select an individual stock location in the application header.' : !loading && !locations.length ?
    'No authorized location supports this transaction.' : '') };
}

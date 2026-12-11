import { useEffect, useState } from 'react';
import type { ProductListItem } from '../../../shared/types/ipc';

export function useLocationProductStock(locationId: string | null | undefined, purpose: 'purchase' | 'sale', enabled = true, refresh = 0) {
  const [result, setResult] = useState<{ key: string; scopeKey:string; products: ProductListItem[]; error: string }>();
  const scopeKey=JSON.stringify([locationId,purpose,enabled]);
  const key = JSON.stringify([locationId, purpose, enabled, refresh]);
  useEffect(() => {
    if (!locationId || !enabled) return;
    let active = true;
    void (async () => {
      try {
        const products: ProductListItem[] = [];
        for (let page = 1; page <= 10; page++) {
          const response = await window.smartVyapar.listProducts({ page, pageSize: 200, sortBy: 'name', sortDirection: 'ASC', isActive: true, stockLocationId: locationId, stockPurpose: purpose });
          if (!active) return;
          if (!response.success || !response.data) throw new Error(response.error || 'Could not load location stock.');
          products.push(...response.data.items);
          if (page >= response.data.pagination.totalPages) break;
        }
        if (active) setResult({ key, scopeKey, products, error: '' });
      } catch (error) {
        if (active) setResult({ key, scopeKey, products: [], error: error instanceof Error ? error.message : 'Could not load location stock.' });
      }
    })();
    return () => { active = false; };
  }, [key, locationId, purpose, enabled]);
  return { products: enabled&&locationId&&result?.scopeKey === scopeKey ? result.products : [], error: result?.key === key ? result.error : '', loading: Boolean(locationId && enabled && result?.key !== key) };
}

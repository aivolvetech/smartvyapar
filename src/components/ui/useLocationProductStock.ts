import { useEffect, useState } from 'react';
import type { ProductListItem } from '../../../shared/types/ipc';

export function useLocationProductStock(locationId: string | null | undefined, purpose: 'purchase' | 'sale', enabled = true, refresh = 0, savedIds: readonly string[] = []) {
  const [result, setResult] = useState<{ key: string; scopeKey:string; products: ProductListItem[]; error: string }>();
  const savedKey = JSON.stringify(savedIds);
  const scopeKey=JSON.stringify([locationId,purpose,enabled]);
  const key = JSON.stringify([locationId, purpose, enabled, refresh, savedKey]);
  useEffect(() => {
    if (!locationId || !enabled) return;
    let active = true;
    void (async () => {
      try {
        const products: ProductListItem[] = [];
        // Continue past the lookup's normal limit only for unresolved saved lines.
        const missing = new Set<string>(JSON.parse(savedKey));
        for (let page = 1; page <= 10 || missing.size > 0; page++) {
          const response = await window.smartVyapar.listProducts({ page, pageSize: 200, sortBy: 'name', sortDirection: 'ASC', isActive: true, stockLocationId: locationId, stockPurpose: purpose });
          if (!active) return;
          if (!response.success || !response.data) throw new Error(response.error || 'Could not load location stock.');
          products.push(...response.data.items);
          for (const product of response.data.items) missing.delete(product.id);
          if (!response.data.items.length || page >= response.data.pagination.totalPages) break;
        }
        if (active) setResult({ key, scopeKey, products, error: '' });
      } catch (error) {
        if (active) setResult({ key, scopeKey, products: [], error: error instanceof Error ? error.message : 'Could not load location stock.' });
      }
    })();
    return () => { active = false; };
  }, [key, locationId, purpose, enabled, savedKey]);
  return { products: enabled&&locationId&&result?.scopeKey === scopeKey ? result.products : [], error: result?.key === key ? result.error : '', loading: Boolean(locationId && enabled && result?.key !== key) };
}

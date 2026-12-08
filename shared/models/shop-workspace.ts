import type { ShopCreateInput } from '../types/ipc';

export interface LocalShopSummary {
  id: string;
  name: string;
}

export interface LocalShopWorkspace {
  activeId: string;
  shops: LocalShopSummary[];
  requiresSignIn: boolean;
}

export interface LocalShopCreateInput extends ShopCreateInput {
  administrator?: { username: string; password: string };
}

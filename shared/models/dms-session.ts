export type DmsRole = 'ADMIN' | 'BANKING' | 'ORDER_CREATION';

export interface DmsUserSummary {
  username: string;
  role: DmsRole;
  isActive: boolean;
}

export type DmsUserRequest = { action: 'list' }
  | { action: 'create'; username: string; role: DmsRole; password: string }
  | { action: 'update'; username: string; role: DmsRole; isActive: boolean }
  | { action: 'reset'; username: string; password: string };

export interface DmsSession {
  enabled: boolean;
  user: { username: string; role: DmsRole } | null;
}

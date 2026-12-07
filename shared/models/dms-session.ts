export type DmsRole = 'ADMIN' | 'BANKING' | 'ORDER_CREATION';

export interface DmsSession {
  enabled: boolean;
  user: { username: string; role: DmsRole } | null;
}

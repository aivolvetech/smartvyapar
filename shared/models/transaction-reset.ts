export type ResetMode = 'FULL' | 'KEEP_OPENING_STOCK';
export interface ResetOptions { mode: ResetMode; resetInvoice: boolean; resetPurchase: boolean }
export interface ResetPreview { company: string; counts: {name:string;count:number}[]; total:number; fingerprint:string; options:ResetOptions }
export interface ResetResult { deleted:number; backupPath:string; checksum:string; completedAt:string }
export interface ResetHistory { completedAt:string; actor:string; deleted:number; backupPath:string; checksum:string; mode:ResetMode }
export type ResetRequest = {action:'availability'} | {action:'history'} | {action:'preview';options:ResetOptions} |
  {action:'execute';options:ResetOptions;fingerprint:string;password:string;confirmation:string};

export type ResetProgress='CHECKING'|'BACKUP'|'VERIFYING_BACKUP'|'RESETTING'|'VERIFYING_RESET';

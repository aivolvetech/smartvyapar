export interface ProductDeleteResult {
  deletedCount: number;
  blockedCount: number;
  blocked: { id: string; productCode: string; reason: string; canDeactivate: boolean }[];
}

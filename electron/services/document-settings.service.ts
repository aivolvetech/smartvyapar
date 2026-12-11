import { getDatabaseConnection } from '../database/database-connection';
import { DEFAULT_DOCUMENT_TEMPLATE, validateDocumentTemplate, type DocumentTemplateSettings } from '../../shared/models/document-template';

const key = (branchId: string | null) => branchId ? 'branch:' + branchId : 'company';
function stored(shopId: string, branchId: string | null): string | undefined {
  const row = getDatabaseConnection().prepare("SELECT settingsJson FROM DocumentTemplateSettings WHERE shopId=? AND scopeKey=? AND documentType='SALES_ORDER'").get(shopId,key(branchId)) as {settingsJson:string} | undefined;
  return row?.settingsJson;
}
export function readDocumentSettings(shopId: string, branchId: string | null) {
  const own = stored(shopId, branchId);
  const fallback = own ?? (branchId ? stored(shopId, null) : undefined);
  return {settings: fallback ? validateDocumentTemplate(JSON.parse(fallback)) : {...DEFAULT_DOCUMENT_TEMPLATE}, inherited: Boolean(branchId && !own)};
}
export function saveDocumentSettings(shopId: string, branchId: string | null, input: unknown, actor: string): DocumentTemplateSettings {
  const settings = validateDocumentTemplate(input);
  const db = getDatabaseConnection();
  db.transaction(() => {
    const old = stored(shopId, branchId) ?? null;
    const json = JSON.stringify(settings), now = new Date().toISOString();
    db.prepare("INSERT INTO DocumentTemplateSettings (shopId,scopeKey,documentType,settingsJson,updatedBy,updatedAt) VALUES (?,?,'SALES_ORDER',?,?,?) ON CONFLICT(shopId,scopeKey,documentType) DO UPDATE SET settingsJson=excluded.settingsJson,updatedBy=excluded.updatedBy,updatedAt=excluded.updatedAt").run(shopId,key(branchId),json,actor,now);
    db.prepare("INSERT INTO DocumentTemplateHistory (shopId,scopeKey,documentType,previousJson,settingsJson,actorUserId,occurredAt) VALUES (?,?,'SALES_ORDER',?,?,?,?)").run(shopId,key(branchId),old,json,actor,now);
  })();
  return settings;
}

export function resetBranchDocumentSettings(shopId:string,branchId:string,actor:string){
 const db=getDatabaseConnection();
 return db.transaction(()=>{
 const old=stored(shopId,branchId);
 db.prepare("DELETE FROM DocumentTemplateSettings WHERE shopId=? AND scopeKey=? AND documentType='SALES_ORDER'").run(shopId,key(branchId));
 const inherited=readDocumentSettings(shopId,branchId);
 if(old)db.prepare("INSERT INTO DocumentTemplateHistory (shopId,scopeKey,documentType,previousJson,settingsJson,actorUserId,occurredAt) VALUES (?,?,'SALES_ORDER',?,?,?,?)").run(shopId,key(branchId),old,JSON.stringify(inherited.settings),actor,new Date().toISOString());
 return inherited;
 })();
}

import type Database from 'better-sqlite3-multiple-ciphers';
import type { Capability } from '../../../shared/models/feature-control';
import type { StandardRoleId } from '../../../shared/models/standard-role-migration';
import { validateStandardRoleUpdate } from '../../../shared/models/standard-role-permissions';
import { decodeStandardRoleDraft, STANDARD_ROLE_DRAFT_KEY, type StandardRolePolicyDraft } from '../../../shared/models/standard-role-policy';

/** Preserve the draft and replace (not deep-merge) the three legacy policy fields. */
export function upsertLegacyFeaturePolicy(db: Database.Database, shopId: string, policy: unknown): void {
  db.prepare(`
    INSERT INTO DmsFeaturePolicy (shopId, policy) VALUES (?, ?)
    ON CONFLICT(shopId) DO UPDATE SET policy = json_set(DmsFeaturePolicy.policy,
      '$.disabled', json_extract(excluded.policy, '$.disabled'),
      '$.roleDenied', json_extract(excluded.policy, '$.roleDenied'),
      '$.templateDenied', json_extract(excluded.policy, '$.templateDenied'))
  `).run(shopId, JSON.stringify(policy));
}

export class StandardRolePolicyRepository {
  constructor(private readonly db: Database.Database, private readonly supported: readonly Capability[]) {}

  private readDocument(shopId: string): Record<string, unknown> {
    const row = this.db.prepare('SELECT policy FROM DmsFeaturePolicy WHERE shopId = ?').get(shopId) as { policy: string } | undefined;
    if (!row) return {};
    const document: unknown = JSON.parse(row.policy);
    if (!document || typeof document !== 'object' || Array.isArray(document)) throw new Error('Invalid company policy.');
    return document as Record<string, unknown>;
  }

  readDraft(shopId: string): StandardRolePolicyDraft {
    return decodeStandardRoleDraft(this.readDocument(shopId)[STANDARD_ROLE_DRAFT_KEY], this.supported);
  }

  /** Caller must supply identity from an authenticated backend session, never a renderer request. */
  saveDraft(shopId: string, actor: { userId: string; role: StandardRoleId }, target: StandardRoleId,
    requested: readonly Capability[], expectedRevision: number): StandardRolePolicyDraft {
    const permissions = validateStandardRoleUpdate(actor.role, target, requested, this.supported);
    return this.db.transaction(() => {
      const document = this.readDocument(shopId);
      const previous = decodeStandardRoleDraft(document[STANDARD_ROLE_DRAFT_KEY], this.supported);
      if (!Number.isSafeInteger(expectedRevision) || previous.revision !== expectedRevision ||
          previous.revision === Number.MAX_SAFE_INTEGER) throw new Error('Role policy changed. Reload before saving.');
      const current: StandardRolePolicyDraft = {
        version: 1, revision: previous.revision + 1, grants: { ...previous.grants, [target]: permissions },
      };
      this.db.prepare(`
        INSERT INTO DmsFeaturePolicy (shopId, policy) VALUES (?, ?)
        ON CONFLICT(shopId) DO UPDATE SET policy = excluded.policy
      `).run(shopId, JSON.stringify({ ...document, [STANDARD_ROLE_DRAFT_KEY]: current }));
      this.db.prepare(`
        INSERT INTO DmsSecurityEvent (shopId, actorUserId, action, entity, details, occurredAt)
        VALUES (?, ?, 'STANDARD_ROLE_DRAFT_UPDATED', ?, ?, ?)
      `).run(shopId, actor.userId, target, JSON.stringify({
        previous: previous.grants[target], current: permissions, revision: current.revision,
      }), new Date().toISOString());
      return current;
    }).immediate();
  }
}

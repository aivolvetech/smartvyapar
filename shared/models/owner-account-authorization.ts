import type { RoleTemplateId } from './feature-control';

/** Only authenticated backend identity and persisted target identity may be supplied. */
export function assertOwnerAccountAdministration(
  actor: RoleTemplateId,
  existing: RoleTemplateId | undefined,
  requested: RoleTemplateId | undefined,
): void {
  if (actor !== 'COMPANY_OWNER' && actor !== 'COMPANY_ADMIN') {
    throw new Error('Company administrator access required.');
  }
  if (actor !== 'COMPANY_OWNER' && (existing === 'COMPANY_OWNER' || requested === 'COMPANY_OWNER')) {
    throw new Error('Only a company owner may administer owner accounts.');
  }
}

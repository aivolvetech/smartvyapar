import type { Capability, FeatureId } from './feature-control';
import type { StandardRoleId } from './standard-role-migration';
import { resolveStandardModuleCapabilities, type StandardRolePolicyDraft } from './standard-role-policy';

export interface OperationalIdentity {
  role: StandardRoleId;
  active: boolean;
  mustChangePassword: boolean;
  assignedStockLocationsOnly: boolean;
  assignedBankAccountsOnly: boolean;
  visibility: 'OWN' | 'TEAM' | 'CUSTOMERS' | 'COMPANY' | undefined;
}
const locationSafe = new Set<Capability>(['application.view','companyProfile.view','branches.view','products.view','customers.view','suppliers.view','stockLocations.view','stockLocations.viewStock']);
const bankSafe = new Set<Capability>(['application.view','companyProfile.view','branches.view']);
/** Conservative operational candidate; query/branch/transaction authorization remains mandatory. */
export function standardOperationalGrants(draft: StandardRolePolicyDraft, identity: OperationalIdentity,
  disabledFeatures: readonly FeatureId[], denied: readonly Capability[], supported: readonly Capability[]): Capability[] {
  const restrictions = supported.filter(right => {
    const feature = right.split('.')[0];
    if (identity.assignedStockLocationsOnly && !locationSafe.has(right)) return true;
    if (identity.assignedBankAccountsOnly && (right === 'banking.post' || right === 'banking.manageSettings' || (!right.startsWith('banking.') && !bankSafe.has(right)))) return true;
    const ownerScoped = identity.visibility === 'OWN' || identity.visibility === 'TEAM' || identity.visibility === undefined;
    if (ownerScoped && (feature === 'banking' || right === 'outstanding.customerBalance')) return true;
    return identity.visibility !== 'COMPANY' && ['reports','salesInvoices','salesReturns','dashboard'].includes(feature);
  });
  return resolveStandardModuleCapabilities(draft,{role:identity.role,active:identity.active,mustChangePassword:identity.mustChangePassword,disabledFeatures,deniedCapabilities:[...denied,...restrictions]},supported);
}

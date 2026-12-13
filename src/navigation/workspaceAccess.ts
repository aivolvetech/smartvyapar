import { createContext, useContext } from 'react';
import type { Capability } from '../../shared/models/feature-control';

// Outside the signed-in DMS shell the legacy application retains its own access checks.
export const WorkspaceAccess = createContext<readonly Capability[] | undefined>(undefined);

export function useWorkspaceAccess() {
  const grants = useContext(WorkspaceAccess);
  return (action: Capability) => grants === undefined || grants.includes(action);
}

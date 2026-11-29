import { createContext, useContext } from "react";
import type { SyncEngine } from "./polling";
import type { WorkspaceCache } from "./resource-cache";

/** Per-session synchronisation objects, created by the portal shell in App.tsx. */
export interface PortalSync {
  engine: SyncEngine;
  /** Owner workspace cache; null in the customer portal. */
  cache: WorkspaceCache | null;
}

export const SyncContext = createContext<PortalSync | null>(null);

export function useSync(): PortalSync {
  const sync = useContext(SyncContext);
  if (!sync) throw Error("useSync must be used inside the signed-in portal.");
  return sync;
}

import { useSyncExternalStore } from "react";
import { getPuterStatus, subscribePuter } from "./puter";
import type { PuterStatus } from "./puter";

export function usePuterStatus(): PuterStatus {
  return useSyncExternalStore(subscribePuter, getPuterStatus, getPuterStatus);
}
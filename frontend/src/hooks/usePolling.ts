import { useEffect, useRef, useSyncExternalStore } from "react";
import type { PollTask } from "../services/polling";
import { useSync } from "../services/sync-context";

/**
 * Registers a read-only polling task with the portal's SyncEngine while the
 * component is mounted. The task runs immediately, then on every
 * synchronisation cycle (every 5 s while the tab is visible), after manual
 * refreshes and after successful mutations. The latest `task` closure is always
 * used, so changing props never creates a second timer; only `id` changes
 * re-register. Cleanup unregisters, so timers never accumulate across
 * navigation or StrictMode double-mounts.
 */
export function usePollTask(id: string | null, task: PollTask) {
  const { engine } = useSync();
  const latest = useRef(task);
  latest.current = task;
  useEffect(() => {
    if (!id) return;
    return engine.register(id, (signal) => latest.current(signal));
  }, [engine, id]);
}

/** Current synchronisation status (re-renders only the subscribing component). */
export function useSyncStatus() {
  const { engine } = useSync();
  return useSyncExternalStore(engine.subscribeStatus, engine.getStatus);
}

/** Notices derived from verified record changes. */
export function useSyncNotices() {
  const { engine } = useSync();
  return useSyncExternalStore(engine.subscribeNotices, engine.getNotices);
}

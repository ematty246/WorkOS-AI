import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { WorkspaceData } from "../services/business";
import { POLLING_INTERVAL_MS, classify, isAbort } from "../services/polling";
import { PAGE_RESOURCES, ALWAYS_KEYS, WORKSPACE_TASK, pollKeysFor } from "../services/resource-cache";
import { useSync } from "../services/sync-context";
import { usePollTask } from "./usePolling";

const noCache = () => () => {};
const nothing = () => undefined;

/**
 * Owner workspace data (same `WorkspaceData` shape as before).
 *
 * The first load fetches every workspace resource once. After that, each
 * 5-second cycle polls only the resources the current page needs (plus the
 * service request list for the pending count, plus a couple of stale inactive
 * resources), and opening another page immediately refreshes that page's
 * resources if they are older than one interval. `error` is only set while no
 * usable data exists; later background failures keep the last good data and
 * are reported through the sync status indicator instead.
 */
export function useBusiness(page: string): { data: WorkspaceData | undefined; error: string; version: number } {
  const { cache, engine } = useSync();
  const data = useSyncExternalStore(cache?.subscribe ?? noCache, cache?.getSnapshot ?? nothing);
  const [error, setError] = useState("");
  const pageRef = useRef(page);
  pageRef.current = page;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  usePollTask(cache ? WORKSPACE_TASK : null, async () => {
    if (!cache) return;
    try {
      // Joins in-flight requests and skips anything refreshed within this interval.
      await cache.load(pollKeysFor(cache, pageRef.current), { maxAge: POLLING_INTERVAL_MS - 500 });
      if (mounted.current) setError("");
    } catch (e) {
      if (mounted.current && !isAbort(e) && !cache.getSnapshot()) setError(classify(e).message || (e as Error).message);
      throw e;
    }
  });

  // Navigating to a page loads its resources right away when they are not fresh.
  useEffect(() => {
    if (!cache?.isReady()) return;
    const keys = [...new Set([...(PAGE_RESOURCES[page] ?? []), ...ALWAYS_KEYS])];
    void engine.track(cache.load(keys, { maxAge: POLLING_INTERVAL_MS })).catch(() => undefined);
  }, [cache, engine, page]);

  return { data, error: data ? "" : error, version: cache?.versionOf(data) ?? 0 };
}

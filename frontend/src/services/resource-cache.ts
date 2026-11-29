import { request, snapshot } from "./http";
import type { Session } from "./http";
import type { ListPage, OrganizationInfo, RecordData, WorkspaceData } from "./business";
import { resources } from "./business";
import { MalformedResponseError, POLLING_INTERVAL_MS, REQUEST_TIMEOUT_MS, isPlainObject, pollLimiter } from "./polling";
import type { SyncEngine } from "./polling";

/**
 * Page-aware, shared cache of the owner workspace.
 *
 * The workspace is still exposed as the existing `WorkspaceData` shape, but it
 * is assembled from independently cached resources (one per existing FastAPI
 * GET endpoint). Polling refreshes only what the active page needs; other
 * resources are reused and refreshed slowly in the background or when a page
 * that needs them opens. Every update is structurally shared, so unchanged
 * records, tables and the snapshot itself keep their object identity and React
 * does not re-render for identical responses.
 */

/* ------------------------------------------------------------------ */
/* Structural sharing (stable change detection)                        */
/* ------------------------------------------------------------------ */

/**
 * Returns `prev` (or parts of it) wherever `next` is deeply equal, and new
 * objects only where something changed. Arrays of records are matched by `id`,
 * never by position, so inserts, removals and re-ordering are detected and
 * unchanged records keep their identity. No updated_at field or record count
 * is assumed.
 */
export function share<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return prev as T;
  if (Array.isArray(next)) {
    if (!Array.isArray(prev)) return next;
    const byId = new Map<string, unknown>();
    for (const item of prev) if (isPlainObject(item) && typeof item.id === "string") byId.set(item.id, item);
    let same = prev.length === next.length;
    const out = next.map((item, index) => {
      const candidate = isPlainObject(item) && typeof item.id === "string" ? byId.get(item.id) : prev[index];
      const shared = share(candidate, item);
      if (shared !== prev[index]) same = false;
      return shared;
    });
    return (same ? prev : out) as T;
  }
  if (isPlainObject(next)) {
    if (!isPlainObject(prev)) return next;
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(prev).length;
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      const shared = share(prev[key], next[key]);
      out[key] = shared;
      if (shared !== prev[key] || !(key in prev)) same = false;
    }
    return (same ? prev : out) as T;
  }
  return next;
}

/* ------------------------------------------------------------------ */
/* Resources                                                           */
/* ------------------------------------------------------------------ */

/** Non-table endpoints of the workspace (unchanged paths). */
export const ENDPOINT_KEYS = [
  "organization",
  "dashboard/summary",
  "dashboard/recent-activity",
  "analytics/revenue",
  "analytics/jobs",
  "analytics/employees",
  "analytics/inventory",
  "dashboard/recent-jobs",
  "inventory/alerts",
] as const;
export const TABLE_KEYS: readonly string[] = resources;
export const ALL_KEYS: readonly string[] = [...ENDPOINT_KEYS, ...TABLE_KEYS];

const DASHBOARD_KEYS = [
  "dashboard/summary",
  "dashboard/recent-activity",
  "dashboard/recent-jobs",
  "inventory/alerts",
  "analytics/revenue",
  "analytics/jobs",
  "analytics/employees",
  "analytics/inventory",
];

/**
 * Resources each owner page renders (directly, through record names in its
 * columns, or in its detail dialog and forms). Polled every cycle while the
 * page is open.
 */
export const PAGE_RESOURCES: Record<string, readonly string[]> = {
  Overview: [...DASHBOARD_KEYS, "appointments"],
  Analytics: [...DASHBOARD_KEYS, "appointments"],
  "Service requests": ["service-requests", "customers", "services", "jobs"],
  Jobs: ["jobs", "customers", "services", "employees", "appointments", "quotations", "invoices", "inventory"],
  Schedule: ["appointments", "employees", "jobs", "customers"],
  Customers: ["customers", "jobs"],
  Employees: ["employees", "skills", "analytics/employees"],
  Services: ["services", "service-categories", "skills", "inventory"],
  Inventory: ["inventory", "inventory/alerts", "analytics/inventory"],
  Quotations: ["quotations", "jobs", "customers", "services", "inventory"],
  Invoices: ["invoices", "payments", "jobs", "customers", "quotations"],
  Payments: ["payments", "invoices", "customers"],
  Settings: ["organization"],
};

/** Polled on every page: the pending service request count in the sidebar and notices. */
export const ALWAYS_KEYS: readonly string[] = ["service-requests"];

/** Inactive resources are refreshed in the background once they are older than this. */
export const BACKGROUND_REFRESH_MS = 60000;
/** How many inactive resources a single cycle may refresh in the background. */
const BACKGROUND_PER_CYCLE = 2;

const SUMMARY = ["dashboard/summary", "dashboard/recent-activity", "dashboard/recent-jobs"];

/**
 * Resources whose content can change when a write to the given top-level
 * path succeeds. Unknown paths refresh everything.
 */
const MUTATION_DEPENDENTS: Record<string, readonly string[]> = {
  customers: ["customers", ...SUMMARY],
  employees: ["employees", "skills", "analytics/employees", ...SUMMARY],
  skills: ["skills", "employees"],
  "service-categories": ["service-categories", "services"],
  services: ["services", "service-categories", "skills", "inventory"],
  inventory: ["inventory", "inventory/alerts", "analytics/inventory", ...SUMMARY],
  "service-requests": ["service-requests", "jobs", "customers", ...SUMMARY],
  jobs: [
    "jobs",
    "employees",
    "appointments",
    "quotations",
    "invoices",
    "inventory",
    "inventory/alerts",
    "analytics/jobs",
    "analytics/employees",
    "analytics/inventory",
    ...SUMMARY,
  ],
  appointments: ["appointments", "jobs", "employees", "analytics/employees", ...SUMMARY],
  schedule: ["appointments", "jobs", "employees", "analytics/employees", ...SUMMARY],
  quotations: ["quotations", "jobs", "invoices", ...SUMMARY],
  invoices: ["invoices", "jobs", "quotations", "payments", "analytics/revenue", ...SUMMARY],
  payments: ["payments", "invoices", "analytics/revenue", ...SUMMARY],
  organization: ["organization"],
};

export function dependentsOf(path: string): readonly string[] {
  return MUTATION_DEPENDENTS[path.split(/[/?]/)[0]] ?? ALL_KEYS;
}

/** Workspace resources behind each AI module (used for explicit freshness checks). */
export function keysForModules(modules: Iterable<string>): string[] {
  const keys = new Set<string>();
  for (const module of modules) {
    if (TABLE_KEYS.includes(module)) keys.add(module);
    else if (module === "analytics") ["analytics/revenue", "analytics/jobs", "analytics/employees", "analytics/inventory"].forEach((k) => keys.add(k));
    else if (module === "dashboard") [...SUMMARY, "inventory/alerts"].forEach((k) => keys.add(k));
    else if (module === "organization") keys.add("organization");
  }
  return [...keys];
}

const union = (...lists: readonly (readonly string[])[]) => [...new Set(lists.flat())];

/* ------------------------------------------------------------------ */
/* Fetching and validation                                             */
/* ------------------------------------------------------------------ */

/** Paginated table load, unchanged from the previous useBusiness `all()`. */
async function fetchAll(path: string, signal: AbortSignal) {
  const records: RecordData[] = [];
  let page = 1;
  while (true) {
    const result = await request<ListPage>(path + "?page_size=100&page=" + page++, "GET", undefined, signal);
    if (!isPlainObject(result) || !Array.isArray(result.items)) throw new MalformedResponseError(path);
    records.push(...result.items);
    if (records.length >= result.total || !result.items.length) return records;
    if (page > 1000) throw new MalformedResponseError(path);
  }
}

const isArray = Array.isArray;
const VALIDATORS: Record<string, (v: unknown) => boolean> = {
  organization: isPlainObject,
  "dashboard/summary": isPlainObject,
  "dashboard/recent-activity": isArray,
  "analytics/revenue": (v) => isPlainObject(v) && isPlainObject(v.daily),
  "analytics/jobs": (v) => isPlainObject(v) && isPlainObject(v.by_status) && isPlainObject(v.daily_completed),
  "analytics/employees": isArray,
  "analytics/inventory": (v) => isPlainObject(v) && isArray(v.usage),
  "dashboard/recent-jobs": isArray,
  "inventory/alerts": isArray,
};

async function fetchResource(key: string, signal: AbortSignal): Promise<unknown> {
  if (TABLE_KEYS.includes(key)) return fetchAll(key, signal);
  const value = await request<unknown>(key, "GET", undefined, signal);
  if (!(VALIDATORS[key] ?? (() => true))(value)) throw new MalformedResponseError(key);
  return value;
}

/* ------------------------------------------------------------------ */
/* Cache                                                               */
/* ------------------------------------------------------------------ */

interface Entry {
  value: unknown;
  /** Start time of the request whose response is currently applied. */
  fetchedAt: number;
  /** Marked after a mutation that may have changed it. */
  stale: boolean;
  /** Monotonic request counter: older responses never overwrite newer ones. */
  seq: number;
  appliedSeq: number;
  inflight: { promise: Promise<void>; startedAt: number } | null;
}

export interface LoadOptions {
  /** Reuse a cached value younger than this (ms). Omit to always request (joining an in-flight request). */
  maxAge?: number;
  /** Require a request that started at or after this time (after a mutation). */
  freshAfter?: number;
  /** Stops waiting (the shared request itself keeps running for other callers). */
  signal?: AbortSignal;
}

type Identity = Pick<Session, "user_id" | "organization_id">;

export class WorkspaceCache {
  private readonly identity: Identity;
  private readonly entries = new Map<string, Entry>();
  private current: WorkspaceData | undefined;
  private version = 0;
  private readonly versions = new WeakMap<WorkspaceData, number>();
  private readonly listeners = new Set<() => void>();
  private lifecycle = new AbortController();

  constructor(identity: Identity) {
    this.identity = identity;
    for (const key of ALL_KEYS)
      this.entries.set(key, { value: undefined, fetchedAt: 0, stale: false, seq: 0, appliedSeq: 0, inflight: null });
  }

  /** Cancels in-flight requests (logout, unmount). Cached data is kept for a StrictMode re-mount of the same session. */
  stop() {
    this.lifecycle.abort();
    this.lifecycle = new AbortController();
    for (const entry of this.entries.values()) entry.inflight = null;
  }

  getSnapshot = () => this.current;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  /** Version of a published snapshot (increments only when data actually changed). */
  versionOf(data: WorkspaceData | undefined) {
    return data ? (this.versions.get(data) ?? 0) : 0;
  }
  getVersion() {
    return this.version;
  }
  isReady() {
    for (const entry of this.entries.values()) if (entry.value === undefined) return false;
    return true;
  }

  markStale(keys: Iterable<string>) {
    for (const key of keys) {
      const entry = this.entries.get(key);
      if (entry) entry.stale = true;
    }
  }

  /** Resources outside `active` that are stale or older than `maxAge`, oldest first. */
  backgroundKeys(active: readonly string[], maxAge = BACKGROUND_REFRESH_MS, limit = BACKGROUND_PER_CYCLE) {
    const now = Date.now();
    return [...this.entries.entries()]
      .filter(([key, e]) => !active.includes(key) && !e.inflight && (e.stale || now - e.fetchedAt >= maxAge))
      .sort(([, a], [, b]) => Number(b.stale) - Number(a.stale) || a.fetchedAt - b.fetchedAt)
      .slice(0, limit)
      .map(([key]) => key);
  }

  /** Loads the given resources (bounded concurrency) and resolves with the resulting version. */
  async load(keys: readonly string[], options: LoadOptions = {}): Promise<number> {
    const jobs = [...new Set(keys)].filter((k) => this.entries.has(k)).map((k) => this.loadOne(k, options));
    const all = Promise.allSettled(jobs);
    const results = options.signal ? await raceSignal(all, options.signal) : await all;
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) throw failed.reason;
    return this.version;
  }

  private loadOne(key: string, { maxAge, freshAfter }: LoadOptions): Promise<void> {
    const entry = this.entries.get(key)!;
    if (
      freshAfter === undefined &&
      maxAge !== undefined &&
      entry.value !== undefined &&
      !entry.stale &&
      Date.now() - entry.fetchedAt < maxAge
    )
      return Promise.resolve();
    if (entry.inflight && (freshAfter === undefined || entry.inflight.startedAt >= freshAfter))
      return entry.inflight.promise;
    const seq = ++entry.seq;
    const signal = this.lifecycle.signal;
    // Infinity while queued behind the concurrency limit: a queued request is
    // sent later than now, so it satisfies any freshness requirement up to now.
    const marker = { promise: Promise.resolve(), startedAt: Number.POSITIVE_INFINITY };
    const promise = pollLimiter
      .run(async () => {
        marker.startedAt = Date.now();
        const value = await fetchResource(key, AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]));
        if (signal.aborted || !this.sameSession()) return;
        if (seq < entry.appliedSeq) return; // a newer response is already applied
        entry.appliedSeq = seq;
        entry.fetchedAt = marker.startedAt;
        entry.stale = false;
        const next = share(entry.value, value);
        if (next !== entry.value) {
          entry.value = next;
          this.publish();
        }
      }, signal)
      .finally(() => {
        if (entry.inflight === marker) entry.inflight = null;
      });
    marker.promise = promise;
    entry.inflight = marker;
    return promise;
  }

  private sameSession() {
    const now = snapshot();
    return !!now && now.user_id === this.identity.user_id && now.organization_id === this.identity.organization_id;
  }

  private publish() {
    if (!this.isReady()) return; // the first snapshot appears once every resource has loaded
    const value = <T,>(key: string) => this.entries.get(key)!.value as T;
    const inventory = value<{ usage: WorkspaceData["usage"] }>("analytics/inventory");
    const assembled: WorkspaceData = {
      org: value<OrganizationInfo>("organization"),
      tables: Object.fromEntries(TABLE_KEYS.map((t) => [t, value<RecordData[]>(t)])),
      summary: value<WorkspaceData["summary"]>("dashboard/summary"),
      activity: value<WorkspaceData["activity"]>("dashboard/recent-activity"),
      trends: value<WorkspaceData["trends"]>("analytics/revenue"),
      jobStats: value<WorkspaceData["jobStats"]>("analytics/jobs"),
      workload: value<WorkspaceData["workload"]>("analytics/employees"),
      alerts: value<RecordData[]>("inventory/alerts"),
      recentJobs: value<RecordData[]>("dashboard/recent-jobs"),
      usage: inventory.usage,
    };
    const next = share(this.current, assembled);
    if (next === this.current) return;
    this.current = next;
    this.version++;
    this.versions.set(next, this.version);
    for (const listener of this.listeners) listener();
  }
}

function raceSignal<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException("Cancelled", "AbortError"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

/* ------------------------------------------------------------------ */
/* Refresh entry points (shared by polling, buttons, mutations and AI) */
/* ------------------------------------------------------------------ */

/** Resources one background cycle polls for the given page. */
export function pollKeysFor(cache: WorkspaceCache, page: string): string[] {
  if (!cache.isReady()) return [...ALL_KEYS];
  const active = union(PAGE_RESOURCES[page] ?? [], ALWAYS_KEYS);
  return union(active, cache.backgroundKeys(active));
}

/**
 * Immediate refresh for the active page.
 * - `scope` (the path of a successful write): refetches every dependent
 *   resource with a request sent after now, and marks the rest stale.
 * - no scope (manual refresh button): refetches the page's resources, joining
 *   requests that are already in flight instead of duplicating them.
 * Open detail views are refreshed too. Resolves with the workspace version.
 */
export function refreshWorkspace(cache: WorkspaceCache, engine: SyncEngine, page: string, scope?: string): Promise<number> {
  const freshAfter = scope !== undefined ? Date.now() : undefined;
  const keys = cache.isReady()
    ? union(PAGE_RESOURCES[page] ?? [], ALWAYS_KEYS, scope !== undefined ? dependentsOf(scope) : [])
    : [...ALL_KEYS];
  if (scope !== undefined) cache.markStale(ALL_KEYS.filter((k) => !keys.includes(k)));
  const work = Promise.all([
    cache.load(keys, freshAfter !== undefined ? { freshAfter } : { maxAge: 0 }),
    engine.refreshNow({ freshAfter, except: WORKSPACE_TASK }),
  ]).then(() => cache.getVersion());
  return engine.track(work);
}

/** Authoritative refresh of every workspace resource (AI refresh_data and approval checks). */
export function refreshEverything(cache: WorkspaceCache, engine: SyncEngine, freshAfter = Date.now()): Promise<number> {
  const work = Promise.all([
    cache.load(ALL_KEYS, { freshAfter }),
    engine.refreshNow({ freshAfter, except: WORKSPACE_TASK }),
  ]).then(() => cache.getVersion());
  return engine.track(work);
}

/**
 * Loads resources the AI needs that are older than two polling intervals
 * (actively polled resources are already fresher, so this mostly affects
 * modules of pages that are not open). Joins in-flight requests.
 */
export function ensureFresh(cache: WorkspaceCache, engine: SyncEngine, keys: readonly string[], signal?: AbortSignal) {
  return engine.track(cache.load(keys, { maxAge: POLLING_INTERVAL_MS * 2, signal }));
}

export const WORKSPACE_TASK = "workspace";

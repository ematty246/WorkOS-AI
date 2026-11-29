import { ApiError, request, snapshot } from "./http";
import type { Session } from "./http";

/**
 * Automatic background synchronisation (replaces the former Supabase Realtime
 * subscription).
 *
 * One SyncEngine exists per signed-in portal session. Components register
 * read-only polling tasks with it; the engine runs every registered task in a
 * single, non-overlapping cycle, then waits POLLING_INTERVAL_MS before the
 * next one (recursive setTimeout, never setInterval). A slow request is
 * allowed to finish: the next cycle is only scheduled after the current one
 * settles, and a task that is still running is joined instead of duplicated.
 *
 * All polling requests are GETs through services/http.ts `request()`, so they
 * use the existing access token, single-flight refresh and logout handling.
 */

export const POLLING_INTERVAL_MS = 5000;
/** Upper bound for exponential backoff after repeated failures. */
export const MAX_BACKOFF_MS = 60000;
/** A polling request that takes longer than this is treated as a timeout. */
export const REQUEST_TIMEOUT_MS = 20000;
/**
 * Maximum concurrent polling GETs for the whole portal. Browsers allow about six
 * HTTP/1.1 connections per host; keeping polling at four leaves room for the
 * user's own saves, form lookups and the AI assistant.
 */
export const MAX_CONCURRENT_REQUESTS = 4;

/* ------------------------------------------------------------------ */
/* Bounded concurrency                                                 */
/* ------------------------------------------------------------------ */

function abortError() {
  return new DOMException("Cancelled", "AbortError");
}

export class Limiter {
  private active = 0;
  private queue: (() => void)[] = [];
  private readonly max: number;

  constructor(max: number) {
    this.max = max;
  }

  async run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.acquire(signal);
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(abortError());
    if (this.active < this.max) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const grant = () => {
        signal?.removeEventListener("abort", onAbort);
        this.active++;
        resolve();
      };
      const onAbort = () => {
        const index = this.queue.indexOf(grant);
        if (index >= 0) this.queue.splice(index, 1);
        reject(abortError());
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.queue.push(grant);
    });
  }

  private release() {
    this.active--;
    this.queue.shift()?.();
  }
}

/** Shared by every polling request of the portal (owner cache, details, customer portal). */
export const pollLimiter = new Limiter(MAX_CONCURRENT_REQUESTS);

/** Read-only GET used by polling: bounded concurrency plus a request timeout. */
export function pollGet<T>(path: string, signal: AbortSignal): Promise<T> {
  return pollLimiter.run(
    () => request<T>(path, "GET", undefined, AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])),
    signal,
  );
}

/* ------------------------------------------------------------------ */
/* Response validation and error classification                        */
/* ------------------------------------------------------------------ */

export class MalformedResponseError extends Error {
  constructor(what: string) {
    super("Unexpected response for " + what + ".");
    this.name = "MalformedResponseError";
  }
}

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export type FailureKind =
  | "aborted"
  | "offline"
  | "network"
  | "timeout"
  | "rate_limited"
  | "server"
  | "auth"
  | "forbidden"
  | "not_found"
  | "rejected"
  | "malformed"
  | "session_changed";

export interface Failure {
  kind: FailureKind;
  retryAfterMs?: number;
  message: string;
}

export function classify(error: unknown): Failure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof DOMException) {
    if (error.name === "TimeoutError") return { kind: "timeout", message: "The server took too long to respond." };
    if (error.name === "AbortError") return { kind: "aborted", message };
  }
  if (error instanceof ApiError) {
    const retryAfterMs = error.retryAfter !== undefined ? error.retryAfter * 1000 : undefined;
    if (error.status === 401) return { kind: "auth", message };
    if (error.status === 403) return { kind: "forbidden", message };
    if (error.status === 404) return { kind: "not_found", message };
    if (error.status === 429) return { kind: "rate_limited", retryAfterMs, message };
    if (error.status >= 500) return { kind: "server", retryAfterMs, message };
    return { kind: "rejected", message };
  }
  if (error instanceof MalformedResponseError) return { kind: "malformed", message };
  if (/sign in required|session changed|account changed/i.test(message))
    return { kind: "session_changed", message };
  if (error instanceof TypeError)
    return typeof navigator !== "undefined" && navigator.onLine === false
      ? { kind: "offline", message: "You are offline." }
      : { kind: "network", message: "The server could not be reached." };
  return { kind: "network", message };
}

export const isAbort = (error: unknown) => classify(error).kind === "aborted";

/* ------------------------------------------------------------------ */
/* Single-flight task runner                                           */
/* ------------------------------------------------------------------ */

export type PollTask = (signal: AbortSignal) => Promise<void>;

/**
 * Runs one polling task without overlap. A caller that only needs "a recent
 * result" joins the running attempt; a caller that needs data fetched after a
 * given moment (for example after a mutation) gets one queued re-run that
 * starts as soon as the running attempt finishes.
 */
class TaskRunner {
  private inflight: { promise: Promise<void>; startedAt: number } | null = null;
  private queued: Promise<void> | null = null;
  private readonly task: PollTask;
  private readonly signal: () => AbortSignal;

  constructor(
    task: PollTask,
    signal: () => AbortSignal,
  ) {
    this.task = task;
    this.signal = signal;
  }

  run(freshAfter?: number): Promise<void> {
    const current = this.inflight;
    if (current && (freshAfter === undefined || current.startedAt >= freshAfter)) return current.promise;
    if (this.queued) return this.queued;
    if (current) {
      const next = current.promise
        .catch(() => undefined)
        .then(() => {
          this.queued = null;
          return this.start();
        });
      this.queued = next;
      return next;
    }
    return this.start();
  }

  private start(): Promise<void> {
    const startedAt = Date.now();
    const promise: Promise<void> = this.task(this.signal()).finally(() => {
      if (this.inflight?.promise === promise) this.inflight = null;
    });
    this.inflight = { promise, startedAt };
    return promise;
  }
}

/* ------------------------------------------------------------------ */
/* Status and notices                                                  */
/* ------------------------------------------------------------------ */

export type SyncPhase = "starting" | "active" | "delayed" | "offline" | "reconnecting" | "unavailable";

export interface SyncStatus {
  phase: SyncPhase;
  /** Time of the last fully successful synchronisation. */
  lastSuccessAt: number | null;
  /** Consecutive failed cycles. */
  failures: number;
  /** Short reason for a delayed / unavailable state. */
  message: string;
}

export interface SyncNotice {
  id: string;
  text: string;
  at: number;
}
export interface NoticeState {
  items: SyncNotice[];
  unread: number;
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

type Identity = Pick<Session, "user_id" | "organization_id">;

export class SyncEngine {
  private readonly identity: Identity;
  private readonly tasks = new Map<string, TaskRunner>();
  private status: SyncStatus = { phase: "starting", lastSuccessAt: null, failures: 0, message: "" };
  private readonly statusListeners = new Set<() => void>();
  private notices: NoticeState = { items: [], unread: 0 };
  private readonly noticeListeners = new Set<() => void>();
  private readonly seen = new Map<string, Map<string, string>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private cycling = false;
  private stopped = true;
  private lifecycle = new AbortController();
  private lastCycleEnd = 0;
  private wasOffline = false;
  private delayOverride: number | null = null;

  constructor(identity: Identity) {
    this.identity = identity;
  }

  /* ----- lifecycle ----- */

  /** Idempotent: safe under React StrictMode's mount → unmount → mount. */
  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.lifecycle = new AbortController();
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("online", this.onOnline);
    window.addEventListener("offline", this.onOffline);
    window.addEventListener("focus", this.onFocus);
    if (navigator.onLine === false) {
      this.wasOffline = true;
      this.setStatus({ phase: "offline", message: "You are offline." });
    }
    void this.cycle();
  }

  /** Stops timers, listeners and in-flight polling requests. */
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.lifecycle.abort();
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("online", this.onOnline);
    window.removeEventListener("offline", this.onOffline);
    window.removeEventListener("focus", this.onFocus);
  }

  /** Aborted when the portal stops (logout, account switch, unmount). */
  get signal() {
    return this.lifecycle.signal;
  }

  private sessionValid() {
    const now = snapshot();
    return !!now && now.user_id === this.identity.user_id && now.organization_id === this.identity.organization_id;
  }

  /* ----- tasks ----- */

  /**
   * Registers a read-only polling task and runs it immediately (initial load).
   * Returns the unregister function; registering the same id again replaces it.
   */
  register(id: string, task: PollTask): () => void {
    const runner = new TaskRunner(task, () => this.lifecycle.signal);
    this.tasks.set(id, runner);
    if (!this.stopped && this.sessionValid()) void this.track(runner.run());
    return () => {
      if (this.tasks.get(id) === runner) this.tasks.delete(id);
    };
  }

  /**
   * Runs registered tasks now, outside the regular schedule. With `freshAfter`
   * each task re-runs unless an attempt started at or after that moment is
   * already running. Rejects with the first non-abort failure.
   */
  refreshNow(options: { freshAfter?: number; only?: string; except?: string } = {}): Promise<void> {
    if (this.stopped || !this.sessionValid()) return Promise.resolve();
    const runners = [...this.tasks.entries()]
      .filter(([id]) => (!options.only || id === options.only) && (!options.except || id !== options.except))
      .map(([, runner]) => runner.run(options.freshAfter));
    return this.track(
      Promise.allSettled(runners).then((results) => {
        const failed = results.find((r) => r.status === "rejected" && !isAbort(r.reason));
        if (failed) throw (failed as PromiseRejectedResult).reason;
      }),
    );
  }

  /** Records the outcome of a direct (unscheduled) refresh in the sync status. */
  track<T>(work: Promise<T>): Promise<T> {
    work.then(
      () => this.succeeded(),
      (error) => this.failed([error]),
    );
    return work;
  }

  /* ----- scheduling ----- */

  private async cycle() {
    if (this.stopped || this.cycling) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.sessionValid()) {
      this.stop();
      return;
    }
    if (document.visibilityState === "hidden") return; // resumes on visibilitychange
    if (navigator.onLine === false) {
      this.wasOffline = true;
      this.setStatus({ phase: "offline", message: "You are offline." });
      this.schedule(MAX_BACKOFF_MS); // safety net if the online event is missed
      return;
    }
    const runners = [...this.tasks.values()];
    if (!runners.length) {
      this.schedule(POLLING_INTERVAL_MS);
      return;
    }
    this.cycling = true;
    if (this.wasOffline) this.setStatus({ phase: "reconnecting", message: "" });
    const results = await Promise.allSettled(runners.map((r) => r.run()));
    this.cycling = false;
    this.lastCycleEnd = Date.now();
    if (this.stopped) return;
    const errors = results
      .filter((r): r is PromiseRejectedResult => r.status === "rejected")
      .map((r) => r.reason)
      .filter((e) => !isAbort(e));
    if (errors.length) this.failed(errors);
    else this.succeeded();
    const delay = this.delayOverride ?? POLLING_INTERVAL_MS;
    this.delayOverride = null;
    this.schedule(delay);
  }

  private schedule(delay: number) {
    if (this.stopped || document.visibilityState === "hidden") return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.cycle(), delay);
  }

  /** Runs a cycle now unless one is running (deduplicated). */
  private trigger() {
    if (this.stopped || this.cycling) return;
    void this.cycle();
  }

  private onVisibility = () => {
    if (document.visibilityState === "hidden") {
      clearTimeout(this.timer);
      this.timer = undefined;
    } else this.trigger();
  };
  private onOnline = () => {
    this.wasOffline = true;
    this.setStatus({ phase: "reconnecting", message: "" });
    this.trigger();
  };
  private onOffline = () => {
    this.wasOffline = true;
    this.setStatus({ phase: "offline", message: "You are offline." });
  };
  private onFocus = () => {
    // Focus often fires together with visibilitychange; skip if a cycle just ran.
    if (Date.now() - this.lastCycleEnd > 1500) this.trigger();
  };

  private succeeded() {
    if (this.stopped) return;
    const recovering = this.status.failures > 0;
    this.wasOffline = false;
    this.setStatus({ phase: "active", lastSuccessAt: Date.now(), failures: 0, message: "" });
    // A direct refresh succeeded while the scheduler was backing off: return to the normal rhythm.
    if (recovering && !this.cycling) this.schedule(POLLING_INTERVAL_MS);
  }

  private failed(errors: unknown[]) {
    if (this.stopped) return;
    const failures = errors.map(classify).filter((f) => f.kind !== "aborted");
    if (!failures.length) return;
    if (failures.some((f) => f.kind === "session_changed") || !this.sessionValid()) {
      this.stop();
      return;
    }
    const count = this.status.failures + 1;
    const offline = navigator.onLine === false || failures.some((f) => f.kind === "offline");
    // Authorization problems are not network glitches: services/http.ts has already
    // refreshed the token or signed the user out; keep the data and slow down.
    const denied = failures.find((f) => f.kind === "auth" || f.kind === "forbidden" || f.kind === "rejected");
    const retryAfter = Math.max(0, ...failures.map((f) => f.retryAfterMs ?? 0));
    const backoff = Math.min(MAX_BACKOFF_MS, POLLING_INTERVAL_MS * 2 ** Math.min(count, 4));
    this.delayOverride = denied ? MAX_BACKOFF_MS : Math.min(5 * 60000, Math.max(backoff, retryAfter));
    if (offline) this.wasOffline = true;
    const worst = denied ?? failures[0];
    this.setStatus({
      phase: offline ? "offline" : denied || count >= 4 ? "unavailable" : this.wasOffline ? "reconnecting" : "delayed",
      failures: count,
      message: offline
        ? "You are offline."
        : worst.kind === "rate_limited"
          ? "The server asked to slow down."
          : worst.kind === "timeout"
            ? "The server is responding slowly."
            : worst.kind === "forbidden" || worst.kind === "auth"
              ? "Access to some records was denied."
              : worst.kind === "malformed"
                ? "The server returned an unexpected response."
                : "The server could not be reached.",
    });
    // If a direct refresh failed while idle, make sure the retry respects the backoff.
    if (!this.cycling && this.timer !== undefined) {
      this.schedule(this.delayOverride);
      this.delayOverride = null;
    }
  }

  /* ----- status store ----- */

  getStatus = () => this.status;
  subscribeStatus = (listener: () => void) => {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  };
  private setStatus(patch: Partial<SyncStatus>) {
    const next = { ...this.status, ...patch };
    if (
      next.phase === this.status.phase &&
      next.lastSuccessAt === this.status.lastSuccessAt &&
      next.failures === this.status.failures &&
      next.message === this.status.message
    )
      return;
    this.status = next;
    for (const listener of this.statusListeners) listener();
  }

  /* ----- notices derived from verified record changes ----- */

  getNotices = () => this.notices;
  subscribeNotices = (listener: () => void) => {
    this.noticeListeners.add(listener);
    return () => {
      this.noticeListeners.delete(listener);
    };
  };
  markNoticesRead() {
    if (!this.notices.unread) return;
    this.notices = { ...this.notices, unread: 0 };
    for (const listener of this.noticeListeners) listener();
  }

  /**
   * Compares a freshly fetched list with what this session saw before and
   * raises a notice for each new record or status change that `describe`
   * reports. The first observation of a list only records a baseline, so
   * existing records never produce notices.
   */
  observe<R extends { id: string }>(
    kind: string,
    rows: readonly R[],
    describe: (row: R, previousStatus: string | undefined) => string | null,
    statusOf: (row: R) => string = (row) => String((row as Record<string, unknown>).status ?? ""),
  ) {
    const known = this.seen.get(kind);
    const next = known ?? new Map<string, string>();
    const fresh: string[] = [];
    for (const row of rows) {
      if (!row || typeof row.id !== "string") continue;
      const status = statusOf(row);
      if (known) {
        const before = known.get(row.id);
        if (before === undefined || before !== status) {
          const text = describe(row, before);
          if (text) fresh.push(text);
        }
      }
      next.set(row.id, status);
    }
    if (next.size > 3000) for (const key of [...next.keys()].slice(0, next.size - 3000)) next.delete(key);
    this.seen.set(kind, next);
    if (!fresh.length) return;
    const at = Date.now();
    this.notices = {
      items: [...fresh.reverse().map((text, i) => ({ id: at + ":" + i + ":" + text, text, at })), ...this.notices.items].slice(0, 8),
      unread: Math.min(99, this.notices.unread + fresh.length),
    };
    for (const listener of this.noticeListeners) listener();
  }
}

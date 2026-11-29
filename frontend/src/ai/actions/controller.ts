import type { Operation } from "../../components/BusinessForm";
import type { RecordData, WorkspaceData } from "../../services/business";
import type { RecordOp } from "../../services/operations";

/**
 * Frontend Action Controller.
 *
 * Existing React components (Owner, Business, Detail, BusinessForm) register
 * typed handles here while they are mounted. AI tools call these handles, which
 * only change React state or call the components' existing handlers. Nothing
 * here touches the DOM, evaluates code or issues HTTP requests.
 *
 * Synchronisation is event-driven: every registered component re-announces
 * itself after each render, and `waitFor` resolves on the first announcement
 * that satisfies a predicate. Timeouts exist only as failure bounds.
 */

/* ------------------------------------------------------------------ */
/* Handle contracts                                                    */
/* ------------------------------------------------------------------ */

export const OWNER_PAGES = {
  Overview: "",
  "Service requests": "service-requests",
  Jobs: "jobs",
  Schedule: "schedule",
  Customers: "customers",
  Employees: "employees",
  Services: "services",
  Inventory: "inventory",
  Quotations: "quotations",
  Invoices: "invoices",
  Payments: "payments",
  Analytics: "analytics",
  Settings: "settings",
} as const;
export type OwnerPage = keyof typeof OWNER_PAGES;
export const PAGE_NAMES = Object.keys(OWNER_PAGES) as OwnerPage[];

/** Page (and tab) that lists each table. */
export const TABLE_PAGE: Record<string, OwnerPage> = {
  "service-requests": "Service requests",
  customers: "Customers",
  employees: "Employees",
  skills: "Employees",
  "service-categories": "Services",
  services: "Services",
  inventory: "Inventory",
  jobs: "Jobs",
  appointments: "Schedule",
  quotations: "Quotations",
  invoices: "Invoices",
  payments: "Payments",
};

export interface PageView {
  page: string;
  table: string | null;
  tabs: string[];
  query: string;
  filter: string;
  filterOptions: string[];
  rows: RecordData[];
  pageIndex: number;
  calendar: { date: string; days: number } | null;
  openRecordId: string | null;
  formOpen: boolean;
  canCreate: boolean;
}

export interface PageHandle {
  readonly page: string;
  view(): PageView;
  setTable(table: string): void;
  setSearch(query: string): void;
  setFilter(filter: string): void;
  setCalendar(date: string, days: number): void;
  setPageIndex(index: number): void;
  openRecord(id: string): boolean;
  closeRecord(): void;
  /** Opens the page's own Create (or Settings "Edit workspace") form. */
  openCreate(): boolean;
  closeOperation(): void;
}

export interface DetailHandle {
  readonly table: string;
  readonly recordId: string;
  loaded: boolean;
  error: string;
  record(): RecordData;
  related(): Record<string, RecordData[]>;
  operations(): RecordOp[];
  run(operationId: string): boolean;
  close(): void;
}

export type FieldKind =
  | "text"
  | "email"
  | "number"
  | "date"
  | "datetime"
  | "select"
  | "boolean";

export interface FormFieldState {
  name: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  /** Raw form value (datetime fields are business-timezone wall time YYYY-MM-DDTHH:mm). */
  value: string;
  /** Human label for select values. */
  display: string;
  options: { value: string; label: string }[] | null;
  aiFilled: boolean;
  userEdited: boolean;
}

export interface FormLine {
  item_type: string;
  item_name: string;
  quantity: string;
  unit_price: string;
  service_id?: string;
  inventory_id?: string;
}

export interface FormState {
  id: string;
  label: string;
  kind: string;
  method: string;
  path: string;
  fields: FormFieldState[];
  missing: string[];
  /** Null when this form has no editable line items. */
  lines: FormLine[] | null;
  customLines: boolean;
  loading: boolean;
  busy: boolean;
  error: string;
  notes: string[];
  /** Hash of exactly what would be submitted right now. */
  hash: string;
  /**
   * Fields of the record being edited whose server value changed after the form
   * was opened (detected by background synchronisation). The local draft is kept.
   * `["(record removed)"]` when the record no longer exists in the latest data.
   */
  conflicts: string[];
  revision: number;
  userRevision: number;
}

export interface FieldIssue {
  field: string;
  message: string;
  candidates?: string[];
}
export interface FieldResult {
  applied: { field: string; value: string }[];
  errors: FieldIssue[];
  conflicts: string[];
}

export interface LineInput {
  item_type?: string;
  catalog?: string;
  item_name?: string;
  quantity?: number;
  unit_price?: number;
}

export interface FormHandle {
  readonly id: string;
  readonly op: Operation;
  state(): FormState;
  setFields(changes: Record<string, unknown>, overwriteManual: boolean): FieldResult;
  editLines(
    action: "replace" | "append" | "update" | "remove",
    index: number | undefined,
    items: LineInput[],
  ): { ok: boolean; message: string };
  validate(): { valid: boolean; messages: string[] };
  /** Runs the form's own submit handler. Only the approval manager calls this. */
  submit(): { ok: boolean; message: string };
  highlight(on: boolean): void;
  close(): void;
}

export type OutcomeStatus =
  | "succeeded"
  | "failed"
  | "uncertain"
  | "local_error"
  | "no_changes"
  | "closed";

export interface FormOutcome {
  formId: string;
  label: string;
  method: string;
  path: string;
  status: OutcomeStatus;
  message: string;
  response?: unknown;
}

/* ------------------------------------------------------------------ */
/* Controller                                                          */
/* ------------------------------------------------------------------ */

/**
 * Synchronisation entry points published by the owner workspace (App.tsx).
 * Each returns the workspace version that contains the requested data.
 */
export interface WorkspaceSync {
  /** Immediate refresh of the active page (same as the refresh button). */
  refresh(): void;
  /** Re-fetches every workspace resource with requests sent at or after `freshAfter`. */
  refreshAll(freshAfter: number): Promise<number>;
  /** Fetches the resources behind these AI modules unless they were synchronised within the last two polling intervals. */
  ensureFresh(modules: string[], signal: AbortSignal): Promise<number>;
}

type Waiter = {
  test: () => boolean;
  resolve: () => void;
  reject: (error: Error) => void;
};

export class UiTimeoutError extends Error {}

class ActionController {
  private page: PageHandle | null = null;
  private detail: DetailHandle | null = null;
  private form: FormHandle | null = null;
  private data: WorkspaceData | null = null;
  private dataRevision = 0;
  private dataAt = 0;
  /** Workspace version currently committed to React and published here. */
  private dataVersion = 0;
  private navigateFn: ((path: string) => void) | null = null;
  private sync: WorkspaceSync | null = null;
  private waiters = new Set<Waiter>();
  private listeners = new Set<() => void>();
  private outcomeListeners = new Set<(outcome: FormOutcome) => void>();
  private version = 0;
  /** Forms opened or filled by the agent. Their outcomes are reported back to it. */
  readonly aiForms = new Set<string>();

  /* ----- registration (called by React components) ----- */

  bindRouter(navigate: (path: string) => void) {
    this.navigateFn = navigate;
    return () => {
      if (this.navigateFn === navigate) this.navigateFn = null;
    };
  }
  /**
   * Called by the owner workspace after every committed render. `version` is
   * the cache version of `data`; it lets callers await a specific refresh even
   * when that refresh returned unchanged data (no new object, no re-render).
   */
  publishData(data: WorkspaceData | undefined, version: number, sync: WorkspaceSync | null) {
    this.sync = sync;
    if (data && data !== this.data) {
      this.data = data;
      this.dataRevision++;
    }
    if (data) {
      this.dataVersion = Math.max(this.dataVersion, version);
      this.dataAt = Date.now();
    }
    this.notify();
  }
  /** Forgets the workspace (logout / account switch) so no data crosses sessions. */
  clearData() {
    this.data = null;
    this.sync = null;
    this.dataVersion = 0;
    this.dataAt = 0;
    this.dataRevision++;
    this.notify();
  }
  registerPage(handle: PageHandle) {
    this.page = handle;
    this.notify();
    return () => {
      if (this.page === handle) {
        this.page = null;
        this.notify();
      }
    };
  }
  registerDetail(handle: DetailHandle) {
    this.detail = handle;
    this.notify();
    return () => {
      if (this.detail === handle) {
        this.detail = null;
        this.notify();
      }
    };
  }
  registerForm(handle: FormHandle) {
    this.form = handle;
    this.notify();
    return () => {
      if (this.form === handle) {
        this.form = null;
        this.notify();
      }
    };
  }
  /** Components call this after every render so waiters see committed state. */
  notify() {
    this.version++;
    for (const waiter of [...this.waiters])
      if (waiter.test()) {
        this.waiters.delete(waiter);
        waiter.resolve();
      }
    for (const listener of this.listeners) listener();
  }
  reportOutcome(outcome: FormOutcome) {
    for (const listener of this.outcomeListeners) listener(outcome);
  }

  /* ----- reads ----- */

  currentPage() {
    return this.page;
  }
  currentDetail() {
    return this.detail;
  }
  currentForm() {
    return this.form;
  }
  workspace() {
    return this.data;
  }
  workspaceRevision() {
    return this.dataRevision;
  }
  /** Time the published workspace was last confirmed by a successful synchronisation. */
  workspaceLoadedAt() {
    return this.dataAt;
  }
  getVersion() {
    return this.version;
  }

  /* ----- actions ----- */

  navigate(page: OwnerPage) {
    if (!this.navigateFn) throw Error("Navigation is not available.");
    const slug = OWNER_PAGES[page];
    this.navigateFn("/owner" + (slug ? "/" + slug : ""));
  }
  refresh() {
    if (!this.sync) throw Error("Data refresh is not available.");
    this.sync.refresh();
  }

  /**
   * Fetches authoritative data for the whole workspace with requests sent at or
   * after `freshAfter`, and resolves once React has committed it. Background
   * polling can never satisfy this: only the requested refresh's own version is
   * awaited, and an unchanged result resolves immediately without a re-render.
   */
  async refreshAndWait(signal: AbortSignal, freshAfter = Date.now(), timeoutMs = 15000): Promise<void> {
    if (!this.sync) throw Error("Data refresh is not available.");
    const scope = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    const version = await abortable(this.sync.refreshAll(freshAfter), scope);
    await this.waitForVersion(version, scope, timeoutMs);
    this.dataAt = Date.now();
  }

  /** Makes sure the data behind these modules was synchronised recently (see WorkspaceSync.ensureFresh). */
  async ensureFresh(modules: string[], signal: AbortSignal, timeoutMs = 8000): Promise<void> {
    if (!this.sync || !this.data) return;
    const scope = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    const version = await abortable(this.sync.ensureFresh(modules, scope), scope);
    await this.waitForVersion(version, scope, timeoutMs);
  }

  private waitForVersion(version: number, signal: AbortSignal, timeoutMs: number) {
    return this.waitFor(() => this.dataVersion >= version, signal, timeoutMs);
  }

  /** Resolves when `test` holds after a component announcement. */
  waitFor(test: () => boolean, signal: AbortSignal, timeoutMs = 8000): Promise<void> {
    if (test()) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new UiTimeoutError("The page did not reach the expected state in time."));
      }, timeoutMs);
      const onAbort = () => {
        cleanup();
        reject(new DOMException("Cancelled", "AbortError"));
      };
      const waiter: Waiter = {
        test,
        resolve: () => {
          cleanup();
          resolve();
        },
        reject,
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        this.waiters.delete(waiter);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.waiters.add(waiter);
    });
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  onOutcome(listener: (outcome: FormOutcome) => void) {
    this.outcomeListeners.add(listener);
    return () => {
      this.outcomeListeners.delete(listener);
    };
  }

  /** Clears agent bookkeeping (logout / organization change). Component handles stay. */
  reset() {
    this.aiForms.clear();
    for (const waiter of [...this.waiters])
      waiter.reject(new DOMException("Cancelled", "AbortError"));
    this.waiters.clear();
  }
}

function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException("Cancelled", "AbortError"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

export const controller = new ActionController();

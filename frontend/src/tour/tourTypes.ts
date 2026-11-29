/* WorkOS Voice Guide: shared types. */

export type Lang = "en" | "ta" | "hi" | "te" | "ml" | "kn";

export type PageId =
  | "overview"
  | "customers"
  | "employees"
  | "services"
  | "inventory"
  | "requests"
  | "jobs"
  | "quotations"
  | "schedule"
  | "invoices"
  | "payments"
  | "analytics"
  | "settings"
  | "assistant";

/** Form kinds the guide can open as read-only tutorial previews (BusinessForm `op.kind`). */
export type TutorialFormKind =
  | "customers"
  | "employees"
  | "skills"
  | "service_categories"
  | "services"
  | "service_materials"
  | "inventory"
  | "stock"
  | "jobs"
  | "job_assignments"
  | "job_materials"
  | "job_updates"
  | "employee_skills"
  | "appointments"
  | "quotations"
  | "invoices"
  | "payment"
  | "rejection"
  | "organizations";

export type Placement = "auto" | "top" | "bottom" | "left" | "right";

/**
 * Interface state a step needs. The controller reconciles towards it before
 * highlighting, so Previous / Next / Replay always see the same screen.
 */
export interface StepUi {
  /** Business list tab, e.g. "skills" on the Employees page. */
  tab?: string;
  /** Open the first record of this table in a read-only detail drawer. */
  record?: string;
  /** Open this form as a tutorial preview (never submitted). */
  form?: TutorialFormKind;
  /** Expand or collapse the existing AI panel for display. */
  ai?: "expanded" | "collapsed";
  /** Show a clearly labelled example card rendered by the guide itself. */
  preview?: "approval" | "trace";
}

export interface TourStep {
  /** Unique, stable across languages. */
  id: string;
  page: PageId;
  /** Real application route. */
  route: string;
  /** `data-tour` id of the element to highlight. */
  target: string;
  /** Highlight a table column: header plus a few representative cells. */
  column?: boolean;
  /** Narration key in languages/*.json; also the audio file id. */
  key: string;
  /** Used when the target is not rendered (empty tables, conditional actions). */
  fallback?: string;
  /** Short note shown when the fallback is used ("appears when …"). */
  fallbackNote?: "noRecords" | "conditional" | "notConnected";
  padding?: number;
  pointer?: Placement;
  ui?: StepUi;
  /** Page navigation step (skipped by "Explain this page"). */
  nav?: boolean;
  /** For form field steps: show required/optional and available choices. */
  field?: boolean;
}

export type TourMode = "full" | "page";

export type TourStatus =
  | "idle"
  | "welcome"
  | "preparing"
  | "navigating"
  | "waiting"
  | "highlighting"
  | "loading"
  | "playing"
  | "paused"
  | "transitioning"
  | "blocked"
  | "completed"
  | "skipped"
  | "error";

export interface TourPrefs {
  language: Lang;
  speed: number;
  volume: number;
  muted: boolean;
  status: "never" | "in_progress" | "completed" | "skipped";
  lastPage: PageId | null;
  lastStep: string | null;
  version: number;
}

export interface NarrationEntry {
  title: string;
  narration: string;
}

export interface LanguagePack {
  ui: Record<string, string>;
  steps: Record<string, NarrationEntry>;
}

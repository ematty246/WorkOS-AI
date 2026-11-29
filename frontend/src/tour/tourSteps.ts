import { formFields, groupFields, isTutorialFieldVisible } from "../components/BusinessForm";
import type { PageId, Placement, StepUi, TourStep, TutorialFormKind } from "./tourTypes";

/**
 * The complete Voice Guide script, in learning order. Definitions are data only:
 * targets are `data-tour` ids rendered by the real components, keys are
 * narration ids shared by every language file and by the generated MP3s.
 */

export const PAGE_ORDER: PageId[] = [
  "overview",
  "customers",
  "employees",
  "services",
  "inventory",
  "requests",
  "jobs",
  "quotations",
  "schedule",
  "invoices",
  "payments",
  "analytics",
  "settings",
  "assistant",
];

export const PAGE_ROUTES: Record<PageId, string> = {
  overview: "/owner",
  customers: "/owner/customers",
  employees: "/owner/employees",
  services: "/owner/services",
  inventory: "/owner/inventory",
  requests: "/owner/service-requests",
  jobs: "/owner/jobs",
  quotations: "/owner/quotations",
  schedule: "/owner/schedule",
  invoices: "/owner/invoices",
  payments: "/owner/payments",
  analytics: "/owner/analytics",
  settings: "/owner/settings",
  assistant: "/owner",
};

/** Page names used by pages/Business.tsx when it registers with the guide. */
export const PAGE_NAMES: Record<PageId, string> = {
  overview: "Overview",
  customers: "Customers",
  employees: "Employees",
  services: "Services",
  inventory: "Inventory",
  requests: "Service requests",
  jobs: "Jobs",
  quotations: "Quotations",
  schedule: "Schedule",
  invoices: "Invoices",
  payments: "Payments",
  analytics: "Analytics",
  settings: "Settings",
  assistant: "Overview",
};

/** Reverse lookup for the "Explain this page" button. */
export const PAGE_BY_NAME: Record<string, PageId> = {
  Overview: "overview",
  Customers: "customers",
  Employees: "employees",
  Services: "services",
  Inventory: "inventory",
  "Service requests": "requests",
  Jobs: "jobs",
  Quotations: "quotations",
  Schedule: "schedule",
  Invoices: "invoices",
  Payments: "payments",
  Analytics: "analytics",
  Settings: "settings",
};

/* ------------------------------------------------------------------ */
/* Builders                                                            */
/* ------------------------------------------------------------------ */

type Extra = Partial<Omit<TourStep, "id" | "page" | "route" | "target" | "key">>;

function on(page: PageId) {
  const route = PAGE_ROUTES[page];
  let n = 0;
  const step = (target: string, key: string, extra: Extra = {}): TourStep => ({
    id: `${page}.${String(++n).padStart(3, "0")}.${key}`,
    page,
    route,
    target,
    key,
    ...extra,
  });
  return {
    step,
    nav: (slug: string, key: string) =>
      step("nav-" + slug, key, { nav: true, fallback: "topbar-menu", fallbackNote: "conditional", pointer: "right" }),
    column: (col: string, key: string, ui?: StepUi) =>
      step("col-" + col, key, { column: true, fallback: "list-table", fallbackNote: "noRecords", pointer: "top", ui }),
    /** Intro, every visible field in on-screen order, then Confirm and Cancel. */
    form: (kind: TutorialFormKind, ui: StepUi = {}, extra: TourStep[] = []) => {
      const u: StepUi = { ...ui, form: kind };
      const keys = Object.keys(formFields[kind] ?? {}).filter((k) => isTutorialFieldVisible(kind, k));
      const ordered = groupFields(keys).flatMap(([, list]) => list);
      return [
        step("form-header", "form." + kind, { ui: u, pointer: "bottom" }),
        ...ordered.map((k) => step(`form-${kind}-${k}`, fieldKey(kind, k), { ui: u, field: true })),
        ...extra.map((s) => ({ ...s, ui: u })),
        step("form-confirm", "form.confirm", { ui: u, pointer: "top" }),
        step("form-cancel", "form.cancel", { ui: u, pointer: "top" }),
      ];
    },
  };
}

/** Field narrations are shared across forms unless the meaning differs. */
const FIELD_OVERRIDES = new Set([
  "organizations.name",
  "skills.name",
  "service_categories.name",
  "services.name",
  "inventory.name",
  "jobs.title",
  "appointments.title",
  "appointments.job_id",
  "appointments.employee_id",
  "appointments.status",
  "job_assignments.employee_id",
  "job_updates.employee_id",
  "invoices.job_id",
  "quotations.job_id",
  "payment.amount",
  "employee_skills.skill_id",
]);
function fieldKey(kind: string, field: string) {
  return FIELD_OVERRIDES.has(kind + "." + field) ? `field.${kind}.${field}` : `field.${field}`;
}

const pointer = (p: Placement): Extra => ({ pointer: p });

/* ------------------------------------------------------------------ */
/* Pages                                                               */
/* ------------------------------------------------------------------ */

function overview(): TourStep[] {
  const { step } = on("overview");
  return [
    step("sidebar", "overview.sidebar", { fallback: "topbar-menu", fallbackNote: "conditional", ...pointer("right") }),
    step("page-heading", "overview.heading"),
    step("page-explain", "overview.explain"),
    step("topbar-live", "overview.live"),
    step("topbar-refresh", "overview.refresh"),
    step("topbar-notifications", "overview.notifications"),
    step("topbar-user", "overview.user"),
    step("page-create", "overview.create"),
    step("quick-actions", "overview.quick"),
    step("kpi-monthly_revenue", "kpi.revenue"),
    step("kpi-outstanding", "kpi.outstanding"),
    step("kpi-active_jobs", "kpi.active"),
    step("kpi-scheduled_appointments", "kpi.appointments"),
    step("stat-customers", "stat.customers"),
    step("stat-employees", "stat.employees"),
    step("stat-available_employees", "stat.available"),
    step("stat-pending_jobs", "stat.pending"),
    step("stat-completed_jobs", "stat.completed"),
    step("stat-low_stock", "stat.lowstock"),
    step("chart-revenue", "chart.revenue"),
    step("chart-revenue-range", "chart.range"),
    step("panel-schedule", "overview.schedule"),
    step("panel-recent-jobs", "overview.recent"),
    step("panel-job-progress", "overview.progress"),
    step("panel-activity", "overview.activity"),
    step("panel-alerts", "overview.alerts"),
    step("panel-workload", "overview.workload"),
  ];
}

function customers(): TourStep[] {
  const { step, nav, column, form } = on("customers");
  const rec: StepUi = { record: "customers" };
  return [
    nav("customers", "nav.customers"),
    step("page-heading", "customers.heading"),
    step("page-heading", "customers.accounts"),
    step("list-filters", "list.filters", { fallback: "list-search", fallbackNote: "noRecords" }),
    step("list-search", "customers.search"),
    step("page-create", "customers.create"),
    ...form("customers"),
    column("full_name", "col.name"),
    column("phone", "col.contact"),
    column("city", "col.city"),
    column("customer_type", "col.customer_type"),
    column("is_active", "col.active"),
    step("list-pager", "list.pager", { fallback: "list-table", fallbackNote: "noRecords" }),
    step("detail-header", "customers.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-op-edit", "detail.edit", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-op-deactivate", "detail.deactivate", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-section-jobs", "customers.history", { ui: rec }),
  ];
}

function employees(): TourStep[] {
  const { step, nav, column, form } = on("employees");
  const rec: StepUi = { record: "employees" };
  return [
    nav("employees", "nav.employees"),
    step("page-heading", "employees.heading"),
    step("list-tabs", "employees.tabs"),
    step("list-filters", "employees.filters", { fallback: "list-search", fallbackNote: "noRecords" }),
    step("list-search", "list.search"),
    step("page-create", "employees.create"),
    ...form("employees"),
    column("full_name", "col.name"),
    column("role", "col.role"),
    column("availability_status", "col.availability"),
    column("hourly_rate", "col.hourly_rate"),
    column("joining_date", "col.joined"),
    column("is_active", "col.active"),
    step("detail-header", "employees.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-op-edit", "detail.edit", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-op-deactivate", "detail.deactivate", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-section-skills", "employees.skills", { ui: rec }),
    step("detail-mapping-skills", "employees.mapping", { ui: rec, fallback: "detail-section-skills", fallbackNote: "conditional" }),
    step("detail-op-add:skills", "employees.addskill", { ui: rec, fallback: "detail-section-skills", fallbackNote: "conditional" }),
    ...form("employee_skills", rec),
    step("tab-skills", "employees.skilltab", { ui: { tab: "skills" } }),
    step("page-create", "skills.create", { ui: { tab: "skills" } }),
    ...form("skills", { tab: "skills" }),
    column("name", "col.skill", { tab: "skills" }),
    column("description", "col.description", { tab: "skills" }),
  ];
}

function services(): TourStep[] {
  const { step, nav, column, form } = on("services");
  const rec: StepUi = { record: "services" };
  const cat: StepUi = { tab: "service-categories" };
  return [
    nav("services", "nav.services"),
    step("page-heading", "services.heading"),
    step("list-tabs", "services.tabs"),
    step("list-search", "list.search"),
    step("page-create", "services.create"),
    ...form("services"),
    column("name", "col.name"),
    column("category_id", "col.category"),
    column("required_skill_id", "col.skill_required"),
    column("base_price", "col.base_price"),
    column("tax_percentage", "col.tax"),
    column("estimated_duration_minutes", "col.duration"),
    column("is_active", "col.active"),
    step("detail-header", "services.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-op-edit", "detail.edit", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-op-deactivate", "detail.deactivate", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-section-materials", "services.materials", { ui: rec }),
    step("detail-mapping-materials", "services.mapping", { ui: rec, fallback: "detail-section-materials", fallbackNote: "conditional" }),
    step("detail-op-add:materials", "services.addmaterial", { ui: rec, fallback: "detail-section-materials", fallbackNote: "conditional" }),
    ...form("service_materials", rec),
    step("tab-service-categories", "services.cattab", { ui: cat }),
    step("page-create", "categories.create", { ui: cat }),
    ...form("service_categories", cat),
    column("name", "col.category_name", cat),
    column("description", "col.description", cat),
    column("is_active", "col.active", cat),
  ];
}

function inventory(): TourStep[] {
  const { step, nav, column, form } = on("inventory");
  const rec: StepUi = { record: "inventory" };
  return [
    nav("inventory", "nav.inventory"),
    step("page-heading", "inventory.heading"),
    step("list-stats", "inventory.stats"),
    step("list-filters", "list.filters", { fallback: "list-search", fallbackNote: "noRecords" }),
    step("list-search", "list.search"),
    step("page-create", "inventory.create"),
    ...form("inventory"),
    column("name", "col.name"),
    column("free_stock", "col.free_stock"),
    column("quantity_available", "col.on_hand"),
    column("quantity_reserved", "col.reserved"),
    column("selling_price", "col.selling_price"),
    column("stock_state", "col.stock_state"),
    step("detail-header", "inventory.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-stock", "inventory.levels", { ui: rec }),
    step("detail-op-adjust_stock", "inventory.adjust", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    ...form("stock", rec, [
      step("form-stock-preview", "stock.preview"),
      step("form-stock-direction", "stock.direction"),
    ]),
    step("detail-op-edit", "detail.edit", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-op-deactivate", "detail.deactivate", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
  ];
}

function requests(): TourStep[] {
  const { step, nav, column, form } = on("requests");
  const rec: StepUi = { record: "service-requests" };
  return [
    nav("service-requests", "nav.requests"),
    step("page-heading", "requests.heading"),
    step("requests-callout", "requests.callout", { fallback: "list-stats", fallbackNote: "conditional" }),
    step("list-stats", "requests.stats"),
    step("list-filters", "list.filters", { fallback: "list-search", fallbackNote: "noRecords" }),
    step("list-search", "list.search"),
    column("request_code", "col.request"),
    column("customer_id", "col.customer"),
    column("service_id", "col.service"),
    column("preferred_start_at", "col.preferred"),
    column("status", "col.request_status"),
    step("detail-header", "requests.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-description", "requests.description", { ui: rec, fallback: "detail-header", fallbackNote: "conditional" }),
    step("detail-op-approve", "requests.approve", { ui: rec, fallback: "detail-header", fallbackNote: "conditional" }),
    step("detail-op-reject", "requests.reject", { ui: rec, fallback: "detail-header", fallbackNote: "conditional" }),
    ...form("rejection", rec),
    step("page-heading", "requests.flow"),
  ];
}

function jobs(): TourStep[] {
  const { step, nav, column, form } = on("jobs");
  const rec: StepUi = { record: "jobs" };
  return [
    nav("jobs", "nav.jobs"),
    step("page-heading", "jobs.heading"),
    step("list-filters", "list.filters", { fallback: "list-search", fallbackNote: "noRecords" }),
    step("list-search", "list.search"),
    step("page-create", "jobs.create"),
    ...form("jobs"),
    column("title", "col.job"),
    column("customer_id", "col.customer"),
    column("service_id", "col.service"),
    column("priority", "col.priority"),
    column("status", "col.job_status"),
    step("detail-header", "jobs.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-stepper", "jobs.lifecycle", { ui: rec }),
    step("detail-requirements", "jobs.requirements", { ui: rec, fallback: "detail-stepper", fallbackNote: "conditional" }),
    step("detail-actions", "jobs.actions", { ui: rec }),
    step("detail-actions", "jobs.transitions", { ui: rec }),
    step("detail-section-assignments", "jobs.assignments", { ui: rec }),
    step("detail-op-add:assignments", "jobs.assign", { ui: rec, fallback: "detail-section-assignments", fallbackNote: "conditional" }),
    ...form("job_assignments", rec),
    step("detail-section-materials", "jobs.materials", { ui: rec }),
    step("detail-op-add:materials", "jobs.addmaterial", { ui: rec, fallback: "detail-section-materials", fallbackNote: "conditional" }),
    ...form("job_materials", rec),
    step("detail-section-updates", "jobs.updates", { ui: rec }),
    step("detail-op-add:updates", "jobs.addupdate", { ui: rec, fallback: "detail-section-updates", fallbackNote: "conditional" }),
    ...form("job_updates", rec),
    step("detail-section-appointments", "jobs.related", { ui: rec }),
  ];
}

function quotations(): TourStep[] {
  const { step, nav, column, form } = on("quotations");
  const rec: StepUi = { record: "quotations" };
  return [
    nav("quotations", "nav.quotations"),
    step("page-heading", "quotations.heading"),
    step("list-stats", "quotations.stats"),
    step("list-filters", "list.filters", { fallback: "list-search", fallbackNote: "noRecords" }),
    step("list-search", "list.search"),
    step("page-create", "quotations.create"),
    ...form("quotations", {}, [
      step("form-lines-toggle", "line.toggle"),
      step("form-line-item_type", "line.type"),
      step("form-line-catalog", "line.catalog"),
      step("form-line-item_name", "line.name"),
      step("form-line-quantity", "line.quantity"),
      step("form-line-unit_price", "line.price"),
      step("form-line-total", "line.total"),
      step("form-line-remove", "line.remove"),
      step("form-line-add", "line.add"),
    ]),
    column("quotation_number", "col.document"),
    column("customer_id", "col.customer"),
    column("total_amount", "col.total"),
    column("valid_until", "col.valid_until"),
    column("status", "col.quote_status"),
    step("detail-header", "quotations.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-document", "doc.document", { ui: rec }),
    step("detail-header", "quotations.statuses", { ui: rec }),
    step("detail-op-approve_quotation", "quotations.approve", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-op-publish_quotation", "quotations.publish", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-op-reject_quotation", "quotations.reject", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-header", "quotations.customer", { ui: rec }),
    step("detail-print", "detail.print", { ui: rec }),
  ];
}

function schedule(): TourStep[] {
  const { step, nav, form } = on("schedule");
  const rec: StepUi = { record: "appointments" };
  return [
    nav("schedule", "nav.schedule"),
    step("page-heading", "schedule.heading"),
    step("schedule-layout", "schedule.layout"),
    step("schedule-date-nav", "schedule.dates"),
    step("schedule-span", "schedule.span"),
    step("schedule-team", "schedule.team"),
    step("schedule-agenda", "schedule.agenda"),
    step("page-create", "schedule.create"),
    ...form("appointments"),
    step("detail-header", "schedule.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-op-edit", "schedule.reschedule", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-op-cancel_appointment", "schedule.cancel", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
  ];
}

function invoices(): TourStep[] {
  const { step, nav, column, form } = on("invoices");
  const rec: StepUi = { record: "invoices" };
  return [
    nav("invoices", "nav.invoices"),
    step("page-heading", "invoices.heading"),
    step("list-stats", "invoices.stats"),
    step("list-filters", "list.filters", { fallback: "list-search", fallbackNote: "noRecords" }),
    step("list-search", "list.search"),
    step("page-create", "invoices.rules"),
    ...form("invoices"),
    column("invoice_number", "col.document"),
    column("customer_id", "col.customer"),
    column("total_amount", "col.total"),
    column("balance_due", "col.payment"),
    column("due_date", "col.due_date"),
    column("status", "col.invoice_status"),
    step("detail-header", "invoices.detail", { ui: rec, fallbackNote: "noRecords" }),
    step("detail-payment-progress", "invoices.progress", { ui: rec, fallback: "detail-document", fallbackNote: "conditional" }),
    step("detail-document", "doc.document", { ui: rec }),
    step("detail-header", "invoices.statuses", { ui: rec }),
    step("detail-op-issue_invoice", "invoices.issue", { ui: rec, fallback: "detail-actions", fallbackNote: "conditional" }),
    step("detail-print", "detail.print", { ui: rec }),
    step("detail-section-payments", "invoices.history", { ui: rec }),
    step("detail-op-add:payments", "invoices.record", { ui: rec, fallback: "detail-section-payments", fallbackNote: "conditional" }),
    ...form("payment", rec),
  ];
}

function payments(): TourStep[] {
  const { step, nav, column } = on("payments");
  return [
    nav("payments", "nav.payments"),
    step("page-heading", "payments.heading"),
    step("list-stats", "payments.stats"),
    step("list-search", "list.search"),
    column("payment_number", "col.payment_number"),
    column("invoice_id", "col.invoice"),
    column("amount", "col.amount"),
    column("payment_method", "col.method"),
    column("payment_date", "col.payment_date"),
    step("page-heading", "payments.partial"),
    step("page-heading", "payments.where"),
  ];
}

function analytics(): TourStep[] {
  const { step, nav } = on("analytics");
  return [
    nav("analytics", "nav.analytics"),
    step("page-heading", "analytics.heading"),
    step("kpi-monthly_revenue", "kpi.revenue"),
    step("kpi-outstanding", "kpi.outstanding"),
    step("kpi-active_jobs", "kpi.active"),
    step("kpi-scheduled_appointments", "kpi.appointments"),
    step("list-totals", "analytics.totals"),
    step("chart-revenue", "chart.revenue"),
    step("chart-revenue-range", "chart.range"),
    step("panel-job-progress", "overview.progress"),
    step("panel-completion", "analytics.completion"),
    step("panel-workload", "overview.workload"),
    step("panel-usage", "analytics.usage"),
    step("panel-alerts", "overview.alerts"),
    step("panel-activity", "overview.activity"),
  ];
}

function settings(): TourStep[] {
  const { step, nav, form } = on("settings");
  return [
    nav("settings", "nav.settings"),
    step("page-heading", "settings.heading"),
    step("settings-registration", "settings.registration"),
    step("settings-copy-link", "settings.copy"),
    step("settings-group-business", "settings.business"),
    step("settings-group-contact", "settings.contact"),
    step("settings-group-address", "settings.address"),
    step("settings-group-regional", "settings.regional"),
    step("page-create", "settings.edit"),
    ...form("organizations"),
    step("voice-guide", "voice.section"),
    step("voice-language", "voice.language"),
    step("voice-speed", "voice.speed"),
    step("voice-volume", "voice.volume"),
    step("voice-preview", "voice.preview"),
    step("voice-restart", "voice.restart"),
    step("voice-resume", "voice.resume", { fallback: "voice-restart", fallbackNote: "conditional" }),
  ];
}

function assistant(): TourStep[] {
  const { step } = on("assistant");
  const closed: StepUi = { ai: "collapsed" };
  const open: StepUi = { ai: "expanded" };
  return [
    step("ai-bar", "ai.intro", { ui: closed, pointer: "top" }),
    step("ai-toggle", "ai.connection", { ui: closed, pointer: "top" }),
    step("ai-input", "ai.input", { ui: closed, pointer: "top" }),
    step("ai-send", "ai.send", { ui: closed, pointer: "top", fallback: "ai-input", fallbackNote: "notConnected" }),
    step("ai-panel", "ai.panel", { ui: open, pointer: "left" }),
    step("ai-conn", "ai.status", { ui: open, pointer: "bottom" }),
    step("ai-model", "ai.model", { ui: open, pointer: "bottom", fallback: "ai-conn" }),
    step("ai-hint", "ai.wispr", { ui: open, pointer: "top" }),
    step("ai-examples", "ai.examples", { ui: open, pointer: "left", fallback: "ai-log", fallbackNote: "conditional" }),
    step("ai-log", "ai.how", { ui: open, pointer: "left" }),
    step("ai-input", "ai.review", { ui: open, pointer: "top" }),
    step("tour-preview-trace", "ai.progress", { ui: { ...open, preview: "trace" } }),
    step("tour-preview-approval", "ai.approval", { ui: { ...open, preview: "approval" } }),
    step("ai-log", "ai.results", { ui: open, pointer: "left" }),
    step("ai-privacy", "ai.privacy", { ui: open, pointer: "top" }),
    step("ai-clear", "ai.clear", { ui: open, pointer: "bottom" }),
    step("ai-minimize", "ai.minimize", { ui: open, pointer: "bottom" }),
  ];
}

const BUILDERS: Record<PageId, () => TourStep[]> = {
  overview,
  customers,
  employees,
  services,
  inventory,
  requests,
  jobs,
  quotations,
  schedule,
  invoices,
  payments,
  analytics,
  settings,
  assistant,
};

export const TOUR_STEPS: TourStep[] = PAGE_ORDER.flatMap((p) => BUILDERS[p]());

/** Special narrations outside the step list (welcome, completion, voice preview). */
export const EXTRA_NARRATION_KEYS = ["tour.welcome", "tour.complete", "tour.preview"];

export function requiredNarrationKeys() {
  return [...new Set([...TOUR_STEPS.map((s) => s.key), ...EXTRA_NARRATION_KEYS])];
}

import { display } from "../../services/business";
import type { RecordData } from "../../services/business";
import { invoiceEligible } from "../../services/workflow";
import { businessInstant, wallTime } from "../../services/time";
import { recordOperations } from "../../services/operations";
import { ToolError } from "../core/errors";
import { defineTool } from "../core/registry";
import { labelFor, project, workspace } from "./shared";

/* Read-only business tools. Every network call is a catalogued GET. */

const money = (value: unknown, currency: string) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return {
    amount: Math.round(n * 100) / 100,
    formatted: new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", {
      style: "currency",
      currency,
    }).format(n),
  };
};

const today = (zone: string) => wallTime(new Date(), zone).slice(0, 10);

/** Accepts business-local YYYY-MM-DDTHH:mm or an ISO instant; returns an ISO instant. */
function instant(value: string, zone: string, label: string): string {
  const text = value.trim().replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) {
    try {
      return businessInstant(text, zone);
    } catch (error) {
      throw new ToolError("invalid_arguments", `${label}: ${(error as Error).message}`, true);
    }
  }
  const ms = Date.parse(text);
  if (!/[zZ]|[+-]\d{2}:\d{2}$/.test(text) || !Number.isFinite(ms))
    throw new ToolError("invalid_arguments", `${label} must be YYYY-MM-DDTHH:mm (business time) or an ISO time with offset.`, true);
  return new Date(ms).toISOString();
}

const getDashboard = defineTool({
  name: "get_dashboard",
  scope: "dashboard",
  description: "Business summary KPIs, recent jobs and recent activity (dashboard endpoints).",
  parameters: {},
  async execute() {
    const data = workspace();
    const c = data.org.currency;
    return {
      business: data.org.name,
      summary: Object.fromEntries(
        Object.entries(data.summary).map(([k, v]) =>
          /revenue|outstanding|amount/.test(k) ? [k, money(v, c)] : [k, v],
        ),
      ),
      recent_jobs: data.recentJobs.slice(0, 10).map((r) => project("jobs", r, data)),
      recent_activity: data.activity.slice(0, 15),
    };
  },
});

const getAnalytics = defineTool({
  name: "get_analytics",
  scope: "analytics",
  description:
    "Analytics from the backend: revenue (completed payments per day), job statistics, employee workload or inventory usage. Revenue defaults to the current month in the business timezone.",
  parameters: {
    kind: { kind: "enum", values: ["revenue", "jobs", "employees", "inventory"], required: true, description: "Which analysis." },
    from: { kind: "date", description: "Revenue range start (inclusive)." },
    to: { kind: "date", description: "Revenue range end (inclusive)." },
  },
  async execute(args) {
    const data = workspace();
    const c = data.org.currency;
    if (args.kind === "revenue") {
      const now = today(data.org.timezone);
      const from = args.from ?? now.slice(0, 8) + "01";
      const to = args.to ?? now;
      const days = Object.entries(data.trends.daily).sort(([a], [b]) => a.localeCompare(b));
      const inRange = days.filter(([d]) => d >= from && d <= to);
      const total = inRange.reduce((sum, [, v]) => sum + Number(v || 0), 0);
      const earliest = days[0]?.[0] ?? null;
      return {
        metric: "Completed payments received (cash basis)",
        range: { from, to },
        total: money(total, c),
        days_with_revenue: inRange.filter(([, v]) => Number(v) > 0).length,
        daily: inRange.map(([d, v]) => ({ date: d, amount: Number(v) })),
        series_covers_from: earliest,
        ...(earliest && from < earliest
          ? { warning: `The revenue series starts at ${earliest}; earlier days are not included.` }
          : {}),
        dashboard_monthly_revenue: money(data.summary.monthly_revenue, c),
        outstanding: money(data.summary.outstanding, c),
        note: "Profit is not available from these endpoints.",
      };
    }
    if (args.kind === "jobs") return data.jobStats;
    if (args.kind === "employees") return { workload: data.workload };
    return {
      usage: data.usage.map((u) => ({
        item: labelFor(data, "inventory", u.inventory_id),
        quantity_used: u.quantity_used,
      })),
      low_stock_alerts: data.alerts.map((r) => project("inventory", r, data)),
    };
  },
});

const getOrganization = defineTool({
  name: "get_organization",
  scope: "organization",
  description: "Business profile: name, type, address, currency, timezone, language.",
  parameters: {},
  async execute() {
    return workspace().org;
  },
});

const inventoryAlerts = defineTool({
  name: "get_inventory_alerts",
  scope: "inventory",
  description: "Items whose free stock is at or below minimum stock (GET inventory/alerts).",
  parameters: {},
  async execute(_args, ctx) {
    const data = workspace();
    const rows = await ctx.get<RecordData[]>("inventory/alerts");
    return { alerts: rows.map((r) => project("inventory", r, data)) };
  },
});

const availability = defineTool({
  name: "check_employee_availability",
  scope: "appointments",
  description: "Employees free in a time range (GET schedule/availability). Times are business-local YYYY-MM-DDTHH:mm.",
  parameters: {
    start: { kind: "string", maxLength: 40, required: true, description: "Range start." },
    end: { kind: "string", maxLength: 40, required: true, description: "Range end." },
  },
  async execute(args, ctx) {
    const data = workspace();
    const start = instant(args.start, data.org.timezone, "start");
    const end = instant(args.end, data.org.timezone, "end");
    if (Date.parse(end) <= Date.parse(start))
      throw new ToolError("invalid_arguments", "end must be after start.", true);
    const rows = await ctx.get<RecordData[]>("schedule/availability", { start, end });
    return {
      range: { start: args.start, end: args.end, timezone: data.org.timezone },
      available: rows.map((r) => ({ id: r.id, name: display(r), role: r.role ?? null })),
    };
  },
});

const qualified = defineTool({
  name: "find_qualified_technicians",
  scope: "employees",
  description:
    "Find active, available employees who hold the skill a job's (or service's) service requires, excluding those already assigned to the job. Optionally intersect with free time in a range. Same rules as the Add assignment form.",
  parameters: {
    job_id: { kind: "uuid", description: "Job to staff." },
    service_id: { kind: "uuid", description: "Service, when there is no job yet." },
    start: { kind: "string", maxLength: 40, description: "Optional range start (business-local YYYY-MM-DDTHH:mm)." },
    end: { kind: "string", maxLength: 40, description: "Optional range end." },
  },
  async execute(args, ctx) {
    const data = workspace();
    const job = args.job_id ? data.tables.jobs.find((j) => j.id === args.job_id) : undefined;
    if (args.job_id && !job) throw new ToolError("not_found", "No job has that id.");
    const serviceId = String(job?.service_id ?? args.service_id ?? "");
    if (!serviceId) throw new ToolError("invalid_arguments", "Provide job_id or service_id.", true);
    const service = data.tables.services.find((s) => s.id === serviceId);
    const skill = service?.required_skill_id ? String(service.required_skill_id) : null;
    const assigned = job ? await ctx.get<RecordData[]>(`jobs/${job.id}/assignments`) : [];
    const candidates = data.tables.employees.filter(
      (e) => e.is_active && e.availability_status === "available" && !assigned.some((a) => a.employee_id === e.id),
    ).slice(0, 40);
    const qualifiedRows: { employee: RecordData; proficiency: unknown }[] = [];
    for (const e of candidates) {
      ctx.signal.throwIfAborted();
      if (!skill) {
        qualifiedRows.push({ employee: e, proficiency: null });
        continue;
      }
      const skills = await ctx.get<RecordData[]>(`employees/${e.id}/skills`);
      const match = skills.find((s) => s.skill_id === skill);
      if (match) qualifiedRows.push({ employee: e, proficiency: match.proficiency_level ?? null });
    }
    let free: Set<string> | null = null;
    if (args.start && args.end) {
      const start = instant(args.start, data.org.timezone, "start");
      const end = instant(args.end, data.org.timezone, "end");
      const rows = await ctx.get<RecordData[]>("schedule/availability", { start, end });
      free = new Set(rows.map((r) => r.id));
    }
    return {
      service: service ? display(service) : null,
      required_skill: skill ? labelFor(data, "skills", skill) : "none (any available employee)",
      already_assigned: assigned.map((a) => labelFor(data, "employees", a.employee_id)),
      qualified: qualifiedRows.map(({ employee, proficiency }) => ({
        id: employee.id,
        name: display(employee),
        role: employee.role ?? null,
        joining_date: employee.joining_date ?? null,
        hourly_rate: employee.hourly_rate ?? null,
        proficiency,
        ...(free ? { free_in_range: free.has(employee.id) } : {}),
      })),
      note: "Assigning still requires opening the job's Add assignments operation and owner approval.",
    };
  },
});

const serviceMaterials = defineTool({
  name: "get_service_materials",
  scope: "services",
  description: "Material requirements of a service joined with live free stock (GET services/{id}/materials).",
  parameters: { service_id: { kind: "uuid", required: true, description: "Service id." } },
  async execute(args, ctx) {
    const data = workspace();
    const rows = await ctx.get<RecordData[]>(`services/${args.service_id}/materials`);
    return {
      service: labelFor(data, "services", args.service_id),
      materials: rows.map((r) => {
        const item = data.tables.inventory.find((i) => i.id === r.inventory_id);
        const need = Number(r.required_quantity);
        const free = Number(item?.free_stock);
        return {
          inventory_id: r.inventory_id,
          name: item ? display(item) : null,
          unit: item?.unit ?? null,
          required_quantity: need,
          is_optional: r.is_optional === true,
          free_stock: Number.isFinite(free) ? free : null,
          sufficient: Number.isFinite(free) ? free >= need : null,
          selling_price: item?.selling_price ?? null,
        };
      }),
    };
  },
});

const jobWorkflow = defineTool({
  name: "get_job_workflow",
  scope: "jobs",
  description:
    "A job's workflow state: status, allowed next statuses, assignments, appointments, quotations, invoices, and which follow-up operations the Jobs page offers right now.",
  parameters: { job_id: { kind: "uuid", required: true, description: "Job id." } },
  async execute(args, ctx) {
    const data = workspace();
    const row = data.tables.jobs.find((j) => j.id === args.job_id);
    if (!row) throw new ToolError("not_found", "No job has that id.");
    const full = await ctx.get<RecordData>(`jobs/${args.job_id}`);
    const related: Record<string, RecordData[]> = {
      assignments: await ctx.get<RecordData[]>(`jobs/${args.job_id}/assignments`),
      materials: await ctx.get<RecordData[]>(`jobs/${args.job_id}/materials`),
      updates: await ctx.get<RecordData[]>(`jobs/${args.job_id}/updates`),
    };
    const ops = recordOperations("jobs", row, full, related, data);
    const of = (t: string) => data.tables[t].filter((r) => r.job_id === row.id).map((r) => project(t, r, data));
    return {
      job: project("jobs", full, data),
      offered_operations: ops.map((o) => ({ operation_id: o.id, label: o.label })),
      assignments: related.assignments.map((a) => ({
        employee: labelFor(data, "employees", a.employee_id),
        status: a.status,
        role: a.assignment_role ?? null,
      })),
      materials: related.materials.map((m) => ({
        item: labelFor(data, "inventory", m.inventory_id),
        quantity_required: m.quantity_required,
        status: m.status ?? null,
      })),
      appointments: of("appointments"),
      quotations: of("quotations"),
      invoices: of("invoices"),
      invoice_eligible: invoiceEligible(data, row.id),
    };
  },
});

const invoiceCheck = defineTool({
  name: "check_invoice_eligibility",
  scope: "invoices",
  description: "Whether a job can be invoiced now (completed, has an accepted quotation, and no active invoice) and why not.",
  parameters: { job_id: { kind: "uuid", required: true, description: "Job id." } },
  async execute(args) {
    const data = workspace();
    const job = data.tables.jobs.find((j) => j.id === args.job_id);
    if (!job) throw new ToolError("not_found", "No job has that id.");
    const accepted = data.tables.quotations.filter((q) => q.job_id === job.id && q.status === "accepted");
    const active = data.tables.invoices.filter((i) => i.job_id === job.id && i.status !== "cancelled");
    return {
      job: display(job),
      eligible: invoiceEligible(data, job.id),
      checks: {
        job_completed: job.status === "completed",
        accepted_quotation: accepted.map((q) => display(q)),
        existing_active_invoices: active.map((i) => display(i)),
      },
    };
  },
});

export const dataTools = [
  getDashboard,
  getAnalytics,
  getOrganization,
  inventoryAlerts,
  availability,
  qualified,
  serviceMaterials,
  jobWorkflow,
  invoiceCheck,
];

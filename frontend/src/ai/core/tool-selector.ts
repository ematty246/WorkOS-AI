import { MODULES } from "./types";
import type { Module } from "./types";

/**
 * Dynamic tool selection. Picks the business modules relevant to a command and
 * the current screen, so the model only sees (and can only run) the tools of
 * those modules plus the always-available core UI tools. The agent can widen
 * the set mid-run with discover_tools for genuine multi-step workflows.
 */

const KEYWORDS: [Module, RegExp][] = [
  ["customers", /\b(customers?|clients?|contact)\b/i],
  ["service-requests", /\b(requests?|bookings?|enquir(y|ies)|inquir(y|ies))\b/i],
  ["employees", /\b(employees?|technicians?|techs?|staff|workers?|team|hourly|rate|availab\w*|assign\w*|joining)\b/i],
  ["skills", /\b(skills?|qualif\w*|certif\w*|proficien\w*|expertise)\b/i],
  ["service-categories", /\b(categor(y|ies))\b/i],
  ["services", /\b(services?|catalog(ue)?|price list)\b(?!\s+requests?)/i],
  ["inventory", /\b(inventory|stock|materials?|items?|sku|lit(re|er)s?|supplier|units?|reserve\w*|cleaning solution)\b/i],
  ["jobs", /\b(jobs?|work orders?|in progress|on hold|complete[sd]?|progress)\b/i],
  ["appointments", /\b(appointments?|schedul\w*|reschedul\w*|slots?|visits?|tomorrow|today|calendar|\d{1,2}\s?(am|pm))\b/i],
  ["quotations", /\b(quot(e|es|ation|ations)|estimates?)\b/i],
  ["invoices", /\b(invoices?|bills?|billing|outstanding|due|overdue|balance)\b/i],
  ["payments", /\b(payments?|paid|pay|upi|cash|cheque|receipts?|collected|transaction)\b/i],
  ["analytics", /\b(revenue|analytics?|trends?|workload|usage|performance|earn\w*|sales|profit|stat(s|istics)|this month|last month)\b/i],
  ["dashboard", /\b(dashboard|summary|overview|recent|activity|how('?s| is) (the )?business)\b/i],
  ["organization", /\b(business (phone|email|address|name)|organi[sz]ation|settings|workspace|timezone|company profile|our (phone|address))\b/i],
];

/** Modules a module usually needs alongside it. */
const COMPANIONS: Partial<Record<Module, Module[]>> = {
  appointments: ["jobs", "employees"],
  quotations: ["jobs", "services", "inventory"],
  invoices: ["jobs", "quotations", "payments"],
  payments: ["invoices"],
  "service-requests": ["customers", "services", "jobs"],
  jobs: ["customers", "services"],
  employees: ["skills"],
  services: ["service-categories", "inventory", "skills"],
  analytics: ["dashboard"],
  dashboard: ["analytics"],
};

export const PAGE_MODULES: Record<string, Module[]> = {
  Overview: ["dashboard"],
  "Service requests": ["service-requests"],
  Jobs: ["jobs"],
  Schedule: ["appointments"],
  Customers: ["customers"],
  Employees: ["employees", "skills"],
  Services: ["services", "service-categories"],
  Inventory: ["inventory"],
  Quotations: ["quotations"],
  Invoices: ["invoices"],
  Payments: ["payments"],
  Analytics: ["analytics"],
  Settings: ["organization"],
};

export function formModules(kind: string, path: string): Module[] {
  const head = path.split("/")[0] ?? "";
  switch (kind) {
    case "stock":
      return ["inventory"];
    case "payment":
      return ["payments", "invoices"];
    case "rejection":
      return ["service-requests"];
    case "transition":
    case "job_updates":
    case "job_materials":
      return ["jobs", "inventory", "employees"];
    case "job_assignments":
      return ["jobs", "employees", "skills"];
    case "employee_skills":
      return ["employees", "skills"];
    case "service_materials":
      return ["services", "inventory"];
    case "organizations":
      return ["organization"];
    default: {
      const table = (kind === "confirm" ? head : kind).replaceAll("_", "-");
      return [table as Module];
    }
  }
}

export interface SelectionContext {
  page: string | null;
  formKind: string | null;
  formPath: string | null;
  /** Modules active in the previous run, kept for short follow-ups. */
  previous: Module[];
}

export function selectModules(text: string, context: SelectionContext): Set<Module> {
  const chosen = new Set<Module>();
  for (const [module, pattern] of KEYWORDS) if (pattern.test(text)) chosen.add(module);
  const direct = chosen.size;
  if (context.page) for (const m of PAGE_MODULES[context.page] ?? []) chosen.add(m);
  if (context.formKind) for (const m of formModules(context.formKind, context.formPath ?? "")) chosen.add(m);
  // Short follow-ups ("his phone is …", "make it 500") keep the previous context.
  if (direct === 0 || text.trim().split(/\s+/).length <= 8)
    for (const m of context.previous) chosen.add(m);
  for (const m of [...chosen]) for (const c of COMPANIONS[m] ?? []) chosen.add(c);
  for (const m of [...chosen])
    if (!(MODULES as readonly string[]).includes(m)) chosen.delete(m);
  if (!chosen.size) chosen.add("dashboard");
  return chosen;
}

import type { Module } from "./types";

/**
 * Central registry of the owner business endpoints the frontend already calls.
 *
 * Every entry below is evidenced by existing frontend code (services/business.ts,
 * pages/Business.tsx, components/BusinessForm.tsx). No path was invented.
 *
 * GET endpoints are executed automatically through the read-only tool context.
 * POST / PATCH / DELETE endpoints are NEVER called by the agent directly: they
 * are reachable only by opening the existing frontend operation (BusinessForm)
 * and the owner approving it, which submits through the existing handler.
 *
 * Excluded on purpose: auth/* (login, register, refresh, me), health,
 * system/status, every customer/* portal endpoint, and customer-side
 * quotation acceptance (the owner UI has no accept action).
 */

export type Method = "GET" | "POST" | "PATCH" | "DELETE";

export interface Endpoint {
  id: string;
  module: Module;
  method: Method;
  /** Path relative to /api/. {id} and {child} match UUIDs only. */
  path: string;
  /** Agent access route: a read tool, or the UI operation id that opens the existing form. */
  access: string;
  /** Owner page that hosts the operation. */
  page: string;
  /** Existing frontend handler that performs the request. */
  handler: string;
  approval: boolean;
  /** Query parameters the frontend actually sends. */
  query?: string[];
  body?: string;
  notes?: string;
}

const list = (module: Module, path: string, page: string): Endpoint => ({
  id: `list_${path.replaceAll("-", "_")}`,
  module,
  method: "GET",
  path,
  access: "query_records (workspace snapshot) · refresh_data",
  page,
  handler: "hooks/useWorkspace.ts useBusiness() → services/resource-cache.ts",
  approval: false,
  query: ["page", "page_size"],
});
const detail = (module: Module, path: string, page: string): Endpoint => ({
  id: `get_${path.replaceAll("-", "_")}`,
  module,
  method: "GET",
  path: `${path}/{id}`,
  access: "get_record · open_record",
  page,
  handler: "pages/Business.tsx Detail",
  approval: false,
});
const related = (
  module: Module,
  path: string,
  suffix: string,
  page: string,
): Endpoint => ({
  id: `get_${path.replaceAll("-", "_")}_${suffix}`,
  module,
  method: "GET",
  path: `${path}/{id}/${suffix}`,
  access: "get_related · open_record",
  page,
  handler: "pages/Business.tsx Detail (relations)",
  approval: false,
});
const read = (
  module: Module,
  path: string,
  access: string,
  handler = "hooks/useWorkspace.ts useBusiness() → services/resource-cache.ts",
  query?: string[],
): Endpoint => ({
  id: `get_${path.replaceAll(/[/-]/g, "_")}`,
  module,
  method: "GET",
  path,
  access,
  page: "Overview / Analytics",
  handler,
  approval: false,
  ...(query ? { query } : {}),
});
const write = (
  module: Module,
  method: Exclude<Method, "GET">,
  path: string,
  access: string,
  page: string,
  body: string,
  notes?: string,
): Endpoint => ({
  id: `${method.toLowerCase()}_${path.replaceAll(/[{}]/g, "").replaceAll(/[/-]/g, "_")}`,
  module,
  method,
  path,
  access,
  page,
  handler: "components/BusinessForm.tsx submit()",
  approval: true,
  body,
  ...(notes ? { notes } : {}),
});

export const ENDPOINTS: Endpoint[] = [
  /* ---------------- GET: organization, dashboard, analytics ---------------- */
  {
    ...read("organization", "organization", "get_organization"),
    page: "Settings",
  },
  read("dashboard", "dashboard/summary", "get_dashboard"),
  read("dashboard", "dashboard/recent-activity", "get_dashboard"),
  read("dashboard", "dashboard/recent-jobs", "get_dashboard"),
  read("analytics", "analytics/revenue", "get_analytics(kind=revenue)"),
  read("analytics", "analytics/jobs", "get_analytics(kind=jobs)"),
  read("analytics", "analytics/employees", "get_analytics(kind=employees)"),
  read("analytics", "analytics/inventory", "get_analytics(kind=inventory)"),
  {
    ...read("inventory", "inventory/alerts", "get_inventory_alerts"),
    page: "Inventory",
  },
  {
    ...read(
      "appointments",
      "schedule/availability",
      "check_employee_availability",
      "components/BusinessForm.tsx (appointments)",
      ["start", "end"],
    ),
    page: "Schedule",
  },

  /* ---------------- GET: lists (12) ---------------- */
  list("service-requests", "service-requests", "Service requests"),
  list("customers", "customers", "Customers"),
  list("employees", "employees", "Employees"),
  list("skills", "skills", "Employees › Skills"),
  list("service-categories", "service-categories", "Services › Categories"),
  list("services", "services", "Services"),
  list("inventory", "inventory", "Inventory"),
  list("jobs", "jobs", "Jobs"),
  list("appointments", "appointments", "Schedule"),
  list("quotations", "quotations", "Quotations"),
  list("invoices", "invoices", "Invoices"),
  list("payments", "payments", "Payments"),

  /* ---------------- GET: record details (9) ---------------- */
  detail("service-requests", "service-requests", "Service requests"),
  detail("customers", "customers", "Customers"),
  detail("employees", "employees", "Employees"),
  detail("services", "services", "Services"),
  detail("inventory", "inventory", "Inventory"),
  detail("jobs", "jobs", "Jobs"),
  detail("appointments", "appointments", "Schedule"),
  detail("quotations", "quotations", "Quotations"),
  detail("invoices", "invoices", "Invoices"),

  /* ---------------- GET: relations (6) ---------------- */
  related("skills", "employees", "skills", "Employees"),
  related("services", "services", "materials", "Services"),
  related("jobs", "jobs", "assignments", "Jobs"),
  related("jobs", "jobs", "materials", "Jobs"),
  related("jobs", "jobs", "updates", "Jobs"),
  related("payments", "invoices", "payments", "Invoices"),

  /* ---------------- POST: create (10) ---------------- */
  write("customers", "POST", "customers", "open_create_form(customers)", "Customers", "forms.json customers"),
  write("employees", "POST", "employees", "open_create_form(employees)", "Employees", "forms.json employees"),
  write("skills", "POST", "skills", "open_create_form(skills)", "Employees › Skills", "forms.json skills"),
  write("service-categories", "POST", "service-categories", "open_create_form(service-categories)", "Services › Categories", "forms.json service_categories"),
  write("services", "POST", "services", "open_create_form(services)", "Services", "forms.json services"),
  write("inventory", "POST", "inventory", "open_create_form(inventory)", "Inventory", "forms.json inventory"),
  write("jobs", "POST", "jobs", "open_create_form(jobs)", "Jobs", "forms.json jobs"),
  write("appointments", "POST", "appointments", "open_create_form(appointments) · job op create:appointments", "Schedule / Jobs", "forms.json appointments", "Employee options are limited to technicians assigned to the job and free in the chosen range."),
  write("quotations", "POST", "quotations", "open_create_form(quotations) · job op create:quotations", "Quotations / Jobs", "job_id, valid_until, discount_amount, notes, terms_and_conditions, items[] (optional custom lines)"),
  write("invoices", "POST", "invoices", "open_create_form(invoices) · quotation op invoice_from_quotation", "Invoices / Quotations", "job_id, quotation_id (accepted), due_date, notes, terms_and_conditions", "Only completed jobs with an accepted quotation and no active invoice are offered."),

  /* ---------------- POST: record actions (15) ---------------- */
  write("service-requests", "POST", "service-requests/{id}/approve", "record op approve", "Service requests", "none", "Only pending requests. Backend may create the job."),
  write("service-requests", "POST", "service-requests/{id}/reject", "record op reject", "Service requests", "rejection_reason (5-1000 chars)", "Only pending requests."),
  write("inventory", "POST", "inventory/{id}/adjust-stock", "record op adjust_stock", "Inventory", "delta (signed quantity)"),
  write("jobs", "POST", "jobs/{id}/status", "record op status:<status>", "Jobs", "status, message", "Frontend sends POST (Operation without method). Only transitions allowed by services/workflow.ts are offered."),
  write("appointments", "POST", "appointments/{id}/cancel", "record op cancel_appointment", "Schedule", "none"),
  write("quotations", "POST", "quotations/{id}/approve", "record op approve_quotation", "Quotations", "none"),
  write("quotations", "POST", "quotations/{id}/publish", "record op publish_quotation", "Quotations", "none"),
  write("quotations", "POST", "quotations/{id}/reject", "record op reject_quotation", "Quotations", "none"),
  write("invoices", "POST", "invoices/{id}/issue", "record op issue_invoice", "Invoices", "none"),
  write("skills", "POST", "employees/{id}/skills", "record op add:skills", "Employees", "skill_id, proficiency_level, years_of_experience"),
  write("services", "POST", "services/{id}/materials", "record op add:materials", "Services", "inventory_id, required_quantity, is_optional"),
  write("jobs", "POST", "jobs/{id}/assignments", "record op add:assignments", "Jobs", "employee_id, assignment_role, notes", "Only active, available employees with the service's required skill are offered."),
  write("jobs", "POST", "jobs/{id}/materials", "record op add:materials", "Jobs", "inventory_id, quantity_required, notes"),
  write("jobs", "POST", "jobs/{id}/updates", "record op add:updates", "Jobs", "message, employee_id, progress_percentage"),
  write("payments", "POST", "invoices/{id}/payments", "record op add:payments", "Invoices", "amount, payment_method, transaction_reference, notes, request_id", "Records an externally verified payment. request_id is the idempotency key generated by BusinessForm. Never auto-retried."),

  /* ---------------- PATCH (12) ---------------- */
  write("customers", "PATCH", "customers/{id}", "record op edit", "Customers", "changed fields only"),
  write("employees", "PATCH", "employees/{id}", "record op edit", "Employees", "changed fields only (incl. availability_status, hourly_rate)"),
  write("service-categories", "PATCH", "service-categories/{id}", "record op edit", "Services › Categories", "changed fields only"),
  write("services", "PATCH", "services/{id}", "record op edit", "Services", "changed fields only"),
  write("inventory", "PATCH", "inventory/{id}", "record op edit", "Inventory", "changed fields only"),
  write("jobs", "PATCH", "jobs/{id}", "record op edit", "Jobs", "changed fields only (customer/service locked)"),
  write("appointments", "PATCH", "appointments/{id}", "record op edit", "Schedule", "changed fields only (reschedule = new times + reschedule_reason)"),
  write("quotations", "PATCH", "quotations/{id}", "record op edit", "Quotations", "changed fields, items[] when customised", "Only draft quotations."),
  write("invoices", "PATCH", "invoices/{id}", "record op edit", "Invoices", "changed fields", "Only draft invoices without a quotation link."),
  write("organization", "PATCH", "organization", "open_settings_form", "Settings", "forms.json organizations"),
  write("skills", "PATCH", "employees/{id}/skills/{child}", "record op edit_mapping:skills:<skill_id>", "Employees", "proficiency_level, years_of_experience"),
  write("services", "PATCH", "services/{id}/materials/{child}", "record op edit_mapping:materials:<inventory_id>", "Services", "required_quantity, is_optional"),

  /* ---------------- DELETE (6) ---------------- */
  write("customers", "DELETE", "customers/{id}", "record op deactivate", "Customers", "none", "Soft deactivation (UI label: Deactivate)."),
  write("employees", "DELETE", "employees/{id}", "record op deactivate", "Employees", "none", "Soft deactivation (UI label: Deactivate)."),
  write("services", "DELETE", "services/{id}", "record op deactivate", "Services", "none", "Soft deactivation (UI label: Deactivate)."),
  write("inventory", "DELETE", "inventory/{id}", "record op deactivate", "Inventory", "none", "Soft deactivation (UI label: Deactivate)."),
  write("skills", "DELETE", "employees/{id}/skills/{child}", "record op remove_mapping:skills:<skill_id>", "Employees", "none", "Removes the employee-skill mapping."),
  write("services", "DELETE", "services/{id}/materials/{child}", "record op remove_mapping:materials:<inventory_id>", "Services", "none", "Removes the service-material requirement."),
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function matches(template: string, path: string): boolean {
  const a = template.split("/");
  const b = path.split("/");
  if (a.length !== b.length) return false;
  return a.every((part, i) =>
    part === "{id}" || part === "{child}" ? UUID.test(b[i] ?? "") : part === b[i],
  );
}

/** Finds the catalogued endpoint for a concrete method + path (query string excluded). */
export function findEndpoint(method: string, path: string): Endpoint | undefined {
  const clean = path.split("?")[0] ?? "";
  return ENDPOINTS.find(
    (entry) => entry.method === method.toUpperCase() && matches(entry.path, clean),
  );
}

export function isCataloguedGet(path: string): boolean {
  return !!findEndpoint("GET", path);
}

export function coverageSummary() {
  const count = (method: Method) =>
    ENDPOINTS.filter((entry) => entry.method === method).length;
  return {
    total: ENDPOINTS.length,
    get: count("GET"),
    post: count("POST"),
    patch: count("PATCH"),
    delete: count("DELETE"),
    modules: new Set(ENDPOINTS.map((entry) => entry.module)).size,
  };
}

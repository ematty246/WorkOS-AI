import type { Operation } from "../components/BusinessForm";
import { invoiceEligible, transitions } from "./workflow";
import { title } from "./business";
import type { RecordData, WorkspaceData } from "./business";

/**
 * Record-level operations, extracted unchanged from the Detail dialog in
 * pages/Business.tsx so that the buttons a human sees and the operations the
 * AI agent may open are produced by exactly the same rules. The agent can never
 * open an operation the UI would not offer for the same record state.
 */

export const columns: Record<string, string[]> = {
  "service-requests": [
    "request_code",
    "customer_id",
    "service_id",
    "preferred_start_at",
    "status",
  ],
  payments: [
    "payment_number",
    "invoice_id",
    "amount",
    "payment_method",
    "payment_date",
  ],
  customers: [
    "customer_code",
    "full_name",
    "phone",
    "city",
    "customer_type",
    "is_active",
  ],
  employees: [
    "employee_code",
    "full_name",
    "role",
    "availability_status",
    "hourly_rate",
  ],
  inventory: [
    "sku",
    "name",
    "quantity_available",
    "quantity_reserved",
    "free_stock",
    "minimum_stock",
    "purchase_price",
    "selling_price",
  ],
  services: [
    "service_code",
    "name",
    "category_id",
    "base_price",
    "estimated_duration_minutes",
    "tax_percentage",
  ],
  jobs: [
    "job_code",
    "title",
    "customer_id",
    "service_id",
    "priority",
    "status",
  ],
  appointments: [
    "title",
    "employee_id",
    "job_id",
    "scheduled_start",
    "scheduled_end",
    "status",
  ],
  quotations: [
    "quotation_number",
    "customer_id",
    "job_id",
    "total_amount",
    "valid_until",
    "status",
  ],
  invoices: [
    "invoice_number",
    "customer_id",
    "job_id",
    "total_amount",
    "balance_due",
    "due_date",
    "status",
  ],
  skills: ["name", "description"],
  "service-categories": ["name", "description", "is_active"],
};

export const relations: Record<string, [string, string][]> = {
  employees: [["skills", "employee_skills"]],
  services: [["materials", "service_materials"]],
  jobs: [
    ["assignments", "job_assignments"],
    ["materials", "job_materials"],
    ["updates", "job_updates"],
  ],
  invoices: [["payments", "payment"]],
};

export const single: Record<string, string> = {
  customers: "customer",
  employees: "employee",
  jobs: "job",
  appointments: "appointment",
  quotations: "quotation",
  invoices: "invoice",
  services: "service",
  inventory: "material",
  skills: "skill",
  "service-categories": "category",
};

/** Tables whose Detail dialog does not call GET {table}/{id}. */
export const NO_DETAIL_ENDPOINT = ["skills", "service-categories", "payments"];

export interface RecordOp {
  /** Stable id the agent uses, e.g. "approve", "status:completed", "add:skills". */
  id: string;
  label: string;
  /** Relation section the button lives in, when it is not a main action. */
  section?: string;
  op: Operation;
}

export function canEdit(table: string, row: RecordData): boolean {
  return (
    !["skills", "payments", "service-requests"].includes(table) &&
    (table !== "appointments" ||
      !["completed", "cancelled"].includes(String(row.status))) &&
    (!["quotations", "invoices"].includes(table) ||
      (row.status === "draft" && !row.quotation_id))
  );
}

/**
 * @param row  the list row (Detail's `row` prop)
 * @param full the record returned by GET {table}/{id} (Detail's `full` state)
 * @param related relation lists loaded by Detail
 */
export function recordOperations(
  table: string,
  row: RecordData,
  full: RecordData,
  related: Record<string, RecordData[]>,
  data: WorkspaceData,
): RecordOp[] {
  const path = table + "/" + row.id;
  const ops: RecordOp[] = [];
  const add = (id: string, op: Operation, section?: string) =>
    ops.push({ id, label: op.label, op, ...(section ? { section } : {}) });
  const action = (
    id: string,
    label: string,
    sub: string,
    kind = "confirm",
    method = "POST",
  ) => add(id, { label, path: path + "/" + sub, kind, method, context: full });

  if (table === "service-requests" && full.status === "pending") {
    action("approve", "Approve request", "approve");
    action("reject", "Reject request", "reject", "rejection");
  }
  if (canEdit(table, row))
    add("edit", {
      label: "Edit " + single[table],
      kind: table.replaceAll("-", "_"),
      path,
      method: "PATCH",
      row: full,
    });
  if (
    ["customers", "employees", "services", "inventory"].includes(table) &&
    row.is_active
  )
    add("deactivate", {
      label: "Deactivate " + single[table],
      kind: "confirm",
      path,
      method: "DELETE",
    });
  if (table === "inventory")
    action("adjust_stock", "Adjust stock", "adjust-stock", "stock");
  if (table === "jobs") {
    const allowed = transitions(
      String(full.status),
      data.tables.quotations.some(
        (q) => q.job_id === row.id && q.status === "accepted",
      ),
      (related.assignments || []).some((a) =>
        ["assigned", "accepted", "in_progress"].includes(String(a.status)),
      ),
      data.tables.appointments.some(
        (a) =>
          a.job_id === row.id &&
          ["scheduled", "confirmed", "in_progress"].includes(
            String(a.status),
          ) &&
          (related.assignments || []).some(
            (t) => t.employee_id === a.employee_id,
          ),
      ),
    );
    for (const status of allowed)
      add("status:" + status, {
        label: "Mark job " + title(status),
        path: path + "/status",
        kind: "transition",
        initial: { status },
      });
    for (const t of ["appointments", "quotations", "invoices"].filter((t) =>
      t === "invoices"
        ? invoiceEligible(data, row.id)
        : t === "appointments"
          ? ["assigned", "scheduled"].includes(String(full.status))
          : !["completed", "cancelled"].includes(String(full.status)),
    ))
      add("create:" + t, {
        label: "Create " + single[t],
        kind: t,
        path: t,
        initial: { job_id: row.id },
      });
  }
  if (
    table === "appointments" &&
    !["completed", "cancelled"].includes(String(row.status))
  )
    action("cancel_appointment", "Cancel appointment", "cancel");
  if (table === "quotations") {
    if (row.status === "draft" || row.status === "awaiting_approval")
      action("approve_quotation", "Approve quotation", "approve");
    if (full.status === "approved")
      action("publish_quotation", "Publish quotation", "publish");
    if (
      ["draft", "approved", "awaiting_approval"].includes(String(row.status))
    )
      action("reject_quotation", "Reject quotation", "reject");
    if (row.status === "accepted" && invoiceEligible(data, String(row.job_id)))
      add("invoice_from_quotation", {
        label: "Invoice accepted quotation",
        path: "invoices",
        kind: "invoices",
        initial: { quotation_id: row.id, job_id: String(row.job_id) },
      });
  }
  if (table === "invoices" && row.status === "draft")
    action("issue_invoice", "Issue invoice", "issue");

  for (const [suffix, kind] of relations[table] || []) {
    for (const r of related[suffix] || []) {
      if (!["employee_skills", "service_materials"].includes(kind)) continue;
      const child = String(r.skill_id || r.inventory_id || r.id);
      add(
        "edit_mapping:" + suffix + ":" + child,
        {
          label: "Edit mapping",
          path: path + "/" + suffix + "/" + child,
          kind,
          method: "PATCH",
          row: r,
        },
        suffix,
      );
      add(
        "remove_mapping:" + suffix + ":" + child,
        {
          label: "Remove mapping",
          path: path + "/" + suffix + "/" + child,
          kind: "confirm",
          method: "DELETE",
        },
        suffix,
      );
    }
    if (
      (kind !== "job_assignments" ||
        ["approved", "assigned"].includes(String(full.status))) &&
      (table !== "jobs" ||
        !["completed", "cancelled"].includes(String(full.status))) &&
      (kind !== "payment" ||
        (["issued", "pending", "partially_paid", "overdue"].includes(
          String(row.status),
        ) &&
          Number(row.balance_due) > 0))
    )
      add(
        "add:" + suffix,
        {
          label: "Add " + title(suffix),
          path: path + "/" + suffix,
          kind,
          method: "POST",
          context: full,
        },
        suffix,
      );
  }
  return ops;
}

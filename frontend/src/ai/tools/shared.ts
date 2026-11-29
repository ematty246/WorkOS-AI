import { display, target } from "../../services/business";
import type { RecordData, WorkspaceData } from "../../services/business";
import { columns } from "../../services/operations";
import { wallTime } from "../../services/time";
import { controller } from "../actions/controller";
import type { FormState } from "../actions/controller";
import { UiTimeoutError } from "../actions/controller";
import { ToolError } from "../core/errors";
import { isSensitiveKey } from "../core/registry";
import { TABLE_MODULES } from "../core/types";
import type { TableModule } from "../core/types";

export const TABLES = TABLE_MODULES;

/** Extra fields worth showing per table beyond the visible table columns. */
const EXTRA: Record<string, string[]> = {
  customers: ["company_name", "address", "state", "postal_code", "notes"],
  employees: ["employment_type", "joining_date", "is_active"],
  services: ["required_skill_id", "description", "is_active"],
  inventory: ["unit", "category", "supplier_name", "storage_location", "is_active"],
  jobs: ["service_address", "city", "preferred_start_at", "estimated_amount", "requested_at"],
  appointments: ["location", "notes", "reschedule_reason"],
  quotations: ["subtotal", "discount_amount", "tax_amount"],
  invoices: ["quotation_id", "amount_paid", "issued_at"],
  "service-requests": ["description", "created_at", "rejection_reason", "job_id"],
  payments: ["status", "transaction_reference"],
};

export function workspace(): WorkspaceData {
  const data = controller.workspace();
  if (!data)
    throw new ToolError("ui_unavailable", "Business records are still loading. Try again shortly.", true);
  return data;
}

export function labelFor(data: WorkspaceData, table: string, id: unknown): string | null {
  if (typeof id !== "string" || !id) return null;
  const row = data.tables[table]?.find((r) => r.id === id);
  return row ? display(row) : null;
}

/** Compact, privacy-scrubbed projection of one record for the model. */
export function project(table: string, row: RecordData, data: WorkspaceData) {
  const out: Record<string, unknown> = { id: row.id };
  const zone = data.org.timezone;
  for (const key of [...(columns[table] ?? []), ...(EXTRA[table] ?? [])]) {
    if (isSensitiveKey(key) || !(key in row)) continue;
    const value = row[key];
    if (Array.isArray(value)) continue;
    if (target[key] && typeof value === "string") {
      out[key] = value;
      out[key.replace(/_id$/, "") + "_name"] = labelFor(data, target[key]!, value);
      continue;
    }
    if (typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value)) {
      out[key] = wallTime(new Date(value), zone).replace("T", " ");
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function assertTable(value: string): TableModule {
  if (!(TABLES as readonly string[]).includes(value))
    throw new ToolError("invalid_arguments", `Unknown table "${value}". Tables: ${TABLES.join(", ")}.`, true);
  return value as TableModule;
}

/** Wraps controller.waitFor so UI timeouts become clean tool errors. */
export async function waitUi(test: () => boolean, signal: AbortSignal, what: string, ms = 8000) {
  try {
    await controller.waitFor(test, signal, ms);
  } catch (error) {
    if (error instanceof UiTimeoutError)
      throw new ToolError("ui_unavailable", `${what} did not appear in time.`, true);
    throw error;
  }
}

const MASKED = new Set(["phone", "alternate_phone", "email", "supplier_phone"]);

/** Form state as shown to the model. Contact values are masked; options are capped. */
export function describeForm(state: FormState) {
  return {
    form_id: state.id,
    title: state.label,
    operation: `${state.method} ${state.path.replace(/[0-9a-f-]{36}/gi, "{id}")}`,
    fields: state.fields.map((f) => ({
      name: f.name,
      label: f.label,
      type: f.kind,
      required: f.required,
      value: MASKED.has(f.name) && f.value ? "(filled)" : f.kind === "select" ? f.display || "" : f.value,
      ...(f.options && f.kind === "select"
        ? {
            options:
              f.options.length > 25
                ? `${f.options.length} options; give the exact name and the form will match it`
                : f.options.map((o) => o.label),
          }
        : {}),
      ...(f.userEdited ? { edited_by_owner: true } : {}),
      ...(f.aiFilled ? { filled_by_ai: true } : {}),
    })),
    missing_required: state.missing,
    ...(state.lines
      ? {
          line_items: state.customLines
            ? state.lines.map((l, i) => ({ index: i + 1, ...l }))
            : "not customised",
        }
      : {}),
    loading_options: state.loading,
    submitting: state.busy,
    form_error: state.error || null,
    notes: state.notes,
  };
}

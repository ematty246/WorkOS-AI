import { Ban, Check, CircleSlash, Loader2, RotateCcw, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ToolTrace } from "../../ai/core/types";

const LABELS: Record<string, string> = {
  navigate_page: "Opened page",
  get_current_view: "Read the screen",
  set_list_view: "Adjusted the list",
  query_records: "Searched records",
  get_record: "Loaded record",
  open_record: "Opened record",
  list_record_operations: "Checked available actions",
  open_record_operation: "Opened operation",
  open_create_form: "Opened create form",
  open_settings_form: "Opened settings form",
  get_active_form: "Read the form",
  update_form_fields: "Filled form fields",
  edit_line_items: "Edited line items",
  validate_form: "Validated the form",
  prepare_submission: "Prepared for approval",
  close_active_form: "Closed the form",
  close_record: "Closed the record",
  refresh_data: "Refreshed data",
  discover_tools: "Activated modules",
  get_dashboard: "Read dashboard",
  get_analytics: "Read analytics",
  get_organization: "Read business profile",
  get_inventory_alerts: "Checked stock alerts",
  check_employee_availability: "Checked availability",
  find_qualified_technicians: "Found qualified technicians",
  get_service_materials: "Checked service materials",
  get_job_workflow: "Checked job workflow",
  check_invoice_eligibility: "Checked invoice eligibility",
};

const ICON: Record<ToolTrace["status"], LucideIcon> = {
  running: Loader2,
  success: Check,
  empty: CircleSlash,
  failed: X,
  cancelled: Ban,
  skipped: RotateCcw,
};
const STATUS_TEXT: Record<ToolTrace["status"], string> = {
  running: "running",
  success: "done",
  empty: "no results",
  failed: "failed",
  cancelled: "cancelled",
  skipped: "skipped",
};

export function ExecutionTrace({ traces, open }: { traces: ToolTrace[]; open: boolean }) {
  if (!traces.length) return null;
  const failed = traces.filter((t) => t.status === "failed").length;
  const done = traces.filter((t) => t.status !== "running").length;
  return (
    <details className="ai-trace" open={open}>
      <summary>
        <span>
          {open && done < traces.length ? `Step ${Math.min(done + 1, traces.length)} of ${traces.length}` : `${traces.length} step${traces.length === 1 ? "" : "s"}`}
          {failed ? ` · ${failed} failed` : ""}
        </span>
      </summary>
      <ol>
        {traces.map((t) => {
          const Icon = ICON[t.status];
          return (
            <li key={t.id} className={"ai-step " + t.status}>
              <span className="ai-step-icon" aria-hidden="true">
                <Icon size={11} className={t.status === "running" ? "ai-spin" : undefined} />
              </span>
              <span>
                {LABELS[t.tool] ?? t.tool}
                <span className="sr-only"> ({STATUS_TEXT[t.status]})</span>
                {t.reason && <small>{t.reason}</small>}
              </span>
              {t.durationMs !== null && <em>{(t.durationMs / 1000).toFixed(1)}s</em>}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

export function currentStep(traces: ToolTrace[]): string | null {
  const running = [...traces].reverse().find((t) => t.status === "running");
  return running ? (LABELS[running.tool] ?? running.tool) : null;
}

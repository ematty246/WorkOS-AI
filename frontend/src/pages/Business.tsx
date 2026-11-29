import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Ban,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  Contact,
  Copy,
  CreditCard,
  FilePlus2,
  FileText,
  Globe2,
  IndianRupee,
  Layers3,
  LayoutList,
  Link2,
  ListChecks,
  MapPin,
  Package,
  PackageMinus,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  Trash2,
  TriangleAlert,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  Wrench,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  ActiveBadge,
  Avatar,
  Badge,
  Callout,
  Empty,
  Head,
  Kpi,
  Meter,
  Modal,
  Pager,
  SearchInput,
  Stat,
  humanize,
} from "../components/ui";
import { Section } from "../components/ui";
import { BusinessForm } from "../components/BusinessForm";
import type { Operation } from "../components/BusinessForm";
import { useSession } from "../services/session-context";
import { day } from "../services/api";
import { display, target, title } from "../services/business";
import type { RecordData, WorkspaceData } from "../services/business";
import { NO_DETAIL_ENDPOINT, columns, recordOperations, relations, single } from "../services/operations";
import type { RecordOp } from "../services/operations";
import { controller } from "../ai/actions/controller";
import { usePollTask } from "../hooks/usePolling";
import { MalformedResponseError, classify, isAbort, isPlainObject, pollGet } from "../services/polling";
import { share } from "../services/resource-cache";
import { useSync } from "../services/sync-context";
import type { DetailHandle, PageHandle } from "../ai/actions/controller";
import { BarChart, HBars, StackedBar } from "../components/Charts";
import { dateParts, dayKey, formatDateTime, formatMoney, minutesLabel, prettyDay, relativeTime } from "../components/format";
import { tourBridge } from "../tour/TourTargetRegistry";
import type { TourPageHandle } from "../tour/TourTargetRegistry";
import type { TutorialFormKind } from "../tour/tourTypes";
import { PAGE_BY_NAME } from "../tour/tourSteps";
import { ExplainPageButton } from "../tour/ExplainPageButton";
import { VoiceGuideSettings } from "../tour/VoiceGuideSettings";

/* ================================================================== */
/* Value formatting (unchanged: also drives list search)               */
/* ================================================================== */

function format(data: WorkspaceData, k: string, v: RecordData[string]) {
  if (v === null || v === undefined || v === "") return "—";
  if (target[k]) {
    const match = data.tables[target[k]]?.find((r) => r.id === v);
    if (match) return display(match);
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v))
    return new Date(v).toLocaleString(undefined, {
      timeZone: String(data.org.timezone),
    });
  return typeof v === "object"
    ? Object.entries(v)
        .filter(([key]) => key !== "id")
        .map(([, value]) => value)
        .join(" · ")
    : /price|amount|balance_due|subtotal|hourly_rate/.test(k)
      ? new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency: data.org.currency,
        }).format(Number(v))
      : String(v).replaceAll("_", " ");
}

/** Display formatting: readable dates in the business timezone, otherwise `format`. */
function show(data: WorkspaceData, k: string, v: RecordData[string]) {
  if (typeof v === "string" && /^\d{4}-\d\d-\d\d(T|$)/.test(v)) return formatDateTime(v, String(data.org.timezone));
  return format(data, k, v);
}

/* ================================================================== */
/* Presentation helpers                                                */
/* ================================================================== */

const PAGE_META: Record<string, { sub: string; icon: LucideIcon }> = {
  "Service requests": { sub: "Requests submitted by customers through the portal. Approving a request creates a job.", icon: ClipboardList },
  Jobs: { sub: "Every job from request to completion, with assignments, materials and progress.", icon: BriefcaseBusiness },
  Schedule: { sub: "Technician appointments by day or week.", icon: CalendarDays },
  Customers: { sub: "Customer records managed by your business.", icon: Contact },
  Employees: { sub: "Your team, their availability and their skills.", icon: Users },
  Services: { sub: "The service catalog customers can request, with pricing and required materials.", icon: Wrench },
  Inventory: { sub: "Materials on hand, reserved for jobs and free to use.", icon: Package },
  Quotations: { sub: "Price quotations: approve internally, then publish to the customer portal.", icon: FileText },
  Invoices: { sub: "Invoices, balances and recorded payments.", icon: Receipt },
  Payments: { sub: "Payments recorded against issued invoices.", icon: CreditCard },
  Settings: { sub: "Business profile, regional preferences and customer registration.", icon: Settings2 },
};

const statusOf = (r: RecordData) => r.status ?? r.availability_status ?? null;

function DateCell({ value, zone }: { value: unknown; zone: string }) {
  const p = dateParts(value, zone);
  if (!p) return <span className="muted">—</span>;
  return (
    <span className="date-cell">
      <span>{p.date}</span>
      {p.time && <small>{p.time}</small>}
    </span>
  );
}

function Primary({ main, sub, code }: { main: ReactNode; sub?: ReactNode; code?: boolean }) {
  return (
    <span className="cell-main">
      <span className="text-link">{main}</span>
      {sub && <small className={code ? "code" : undefined}>{sub}</small>}
    </span>
  );
}

/** Groups record fields for readable detail and settings layouts (display only). */
const FIELD_GROUPS: [string, RegExp][] = [
  ["Contact", /^(phone|alternate_phone|email|supplier_name|supplier_phone|company_name)$/],
  ["Address & location", /^(address|service_address|city|state|postal_code|country|location|storage_location)$/],
  ["Pricing & amounts", /(price|amount|rate|tax|subtotal|balance|total|discount)/],
  ["Dates & timing", /(_at$|_date$|^date$|valid_until|scheduled_|duration|joining)/],
  ["Notes", /(notes|description|terms|message|reason)/],
];
function groupOf(k: string) {
  return FIELD_GROUPS.find(([, re]) => re.test(k))?.[0] ?? "General";
}

function FieldGroups({
  data,
  record,
  exclude = [],
}: {
  data: WorkspaceData;
  record: RecordData;
  exclude?: string[];
}) {
  const entries = Object.entries(record).filter(
    ([k, v]) => !Array.isArray(v) && k !== "id" && v != null && !exclude.includes(k),
  );
  if (!entries.length) return null;
  const order = ["General", ...FIELD_GROUPS.map(([g]) => g)];
  const grouped = order
    .map((g) => [g, entries.filter(([k]) => groupOf(k) === g)] as const)
    .filter(([, list]) => list.length);
  return (
    <>
      {grouped.map(([g, list]) => (
        <div className="detail-section" key={g}>
          <div className="section-head">
            <h3>{g}</h3>
          </div>
          <dl className="dl">
            {list.map(([k, v]) => (
              <div key={k} style={groupOf(k) === "Notes" ? { gridColumn: "1 / -1" } : undefined}>
                <dt>{title(k)}</dt>
                <dd>
                  {k === "status" || k === "availability_status" ? (
                    <Badge value={String(v)} />
                  ) : k === "is_active" ? (
                    <ActiveBadge active={v} />
                  ) : (
                    show(data, k, v)
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </>
  );
}

/* Job lifecycle, using the backend's actual status values. */
const JOB_FLOW = ["pending", "awaiting_approval", "approved", "assigned", "scheduled", "in_progress", "completed"];

function JobStepper({ status }: { status: string }) {
  if (status === "cancelled")
    return (
      <Callout tone="danger" icon={XCircle} title="This job was cancelled">
        No further status changes are available.
      </Callout>
    );
  const position = status === "on_hold" ? JOB_FLOW.indexOf("in_progress") : JOB_FLOW.indexOf(status);
  return (
    <ol className={"stepper" + (status === "on_hold" ? " halted" : "")} aria-label="Job lifecycle">
      {JOB_FLOW.map((s, i) => {
        const state = i < position || status === "completed" ? "done" : i === position ? "current" : "";
        return (
          <li key={s} className={state} aria-current={state === "current" ? "step" : undefined}>
            <span className="dot" aria-hidden="true">
              {state === "done" && <Check />}
            </span>
            <span>{s === "in_progress" && status === "on_hold" ? "On hold" : humanize(s)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Requirement({ ok, label, hint }: { ok: boolean; label: string; hint: string }) {
  return (
    <div className="list-item">
      <span className={"row-icon " + (ok ? "ok" : "warn")} aria-hidden="true">
        {ok ? <CheckCircle2 /> : <CircleDot />}
      </span>
      <span className="row-main">
        <b>{label}</b>
        <small>{ok ? "Done" : hint}</small>
      </span>
      <Badge value={ok ? "Complete" : "Required"} tone={ok ? "green" : "amber"} />
    </div>
  );
}

/** Styling and icons for record operations; behaviour comes from recordOperations. */
function opStyle(id: string): { cls: string; icon?: LucideIcon } {
  if (id === "approve" || id === "approve_quotation") return { cls: "success-btn", icon: Check };
  if (id === "publish_quotation") return { cls: "primary", icon: Send };
  if (id === "issue_invoice") return { cls: "primary", icon: Send };
  if (id === "invoice_from_quotation") return { cls: "primary", icon: FilePlus2 };
  if (id === "status:cancelled") return { cls: "danger-outline", icon: Ban };
  if (id.startsWith("status:")) return { cls: id === "status:on_hold" ? "" : "primary", icon: CircleDot };
  if (id === "reject" || id === "reject_quotation") return { cls: "danger-outline", icon: ThumbsDown };
  if (id === "deactivate") return { cls: "danger-outline", icon: Ban };
  if (id === "cancel_appointment") return { cls: "danger-outline", icon: XCircle };
  if (id === "edit") return { cls: "", icon: Pencil };
  if (id === "adjust_stock") return { cls: "", icon: PackageMinus };
  if (id === "create:appointments") return { cls: "", icon: CalendarPlus };
  if (id === "create:quotations") return { cls: "", icon: FileText };
  if (id === "create:invoices") return { cls: "", icon: Receipt };
  return { cls: "" };
}
const ADD_LABEL: Record<string, string> = {
  payments: "Record payment",
  skills: "Add skill",
  materials: "Add material",
  assignments: "Assign technician",
  updates: "Add update",
};
const isDangerOp = (id: string) =>
  ["reject", "reject_quotation", "deactivate", "cancel_appointment", "status:cancelled"].includes(id);

/* ================================================================== */
/* Document preview (quotations and invoices)                          */
/* ================================================================== */

function DocumentView({
  table,
  record,
  data,
}: {
  table: "quotations" | "invoices";
  record: RecordData;
  data: WorkspaceData;
}) {
  const cur = String(data.org.currency);
  const items = (record[table === "invoices" ? "invoice_items" : "quotation_items"] || []) as RecordData[];
  const m = (v: unknown) => formatMoney(v, cur);
  const total = Number(record.total_amount);
  const balance = Number(record.balance_due);
  const paid =
    record.amount_paid != null
      ? Number(record.amount_paid)
      : table === "invoices" && Number.isFinite(total) && Number.isFinite(balance)
        ? total - balance
        : null;
  const dateKeys = ["issue_date", "invoice_date", "quotation_date", "valid_until", "due_date", "issued_at", "sent_at", "created_at"];
  const dates = dateKeys.filter((k) => record[k] != null).slice(0, 2);
  const taxCols = ["tax_percentage", "tax_amount"].filter((k) => items.some((i) => i[k] != null));
  const org = data.org;
  return (
    <article className="doc print-area" aria-label={table === "invoices" ? "Invoice" : "Quotation"}>
      <header className="doc-head">
        <div>
          <div className="doc-type">{table === "invoices" ? "Invoice" : "Quotation"}</div>
          <h3>{String(record.invoice_number || record.quotation_number || display(record))}</h3>
          <div style={{ marginTop: 6 }}>{record.status != null && <Badge value={String(record.status)} />}</div>
        </div>
        <div className="doc-org">
          <b>{String(org.name)}</b>
          {[org.address, org.city, org.state].filter(Boolean).join(", ") && (
            <small>{[org.address, org.city, org.state].filter(Boolean).join(", ")}</small>
          )}
          {(org.phone || org.email) && (
            <small style={{ display: "block" }}>{[org.phone, org.email].filter(Boolean).join(" · ")}</small>
          )}
        </div>
      </header>
      <div className="doc-meta">
        <div>
          <span>Customer</span>
          <b>{show(data, "customer_id", record.customer_id)}</b>
        </div>
        <div>
          <span>Job</span>
          <b>{show(data, "job_id", record.job_id)}</b>
        </div>
        {dates.map((k) => (
          <div key={k}>
            <span>{title(k)}</span>
            <b>{dateParts(record[k], String(org.timezone))?.date ?? show(data, k, record[k])}</b>
          </div>
        ))}
      </div>
      {items.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ width: 36 }}>#</th>
                <th>Item</th>
                <th className="right">Qty</th>
                <th className="right">Unit price</th>
                {taxCols.map((k) => (
                  <th className="right" key={k}>
                    {k === "tax_percentage" ? "Tax %" : "Tax"}
                  </th>
                ))}
                <th className="right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r, i) => (
                <tr key={String(r.id ?? i)}>
                  <td className="muted tabular">{i + 1}</td>
                  <td>
                    <span className="cell-main">
                      <b style={{ fontWeight: 550, color: "var(--text)" }}>{String(r.item_name ?? r.title ?? "Item")}</b>
                      {r.item_type != null && <small>{humanize(String(r.item_type))}</small>}
                    </span>
                  </td>
                  <td className="right tabular">{String(r.quantity ?? "—")}</td>
                  <td className="right money">{m(r.unit_price)}</td>
                  {taxCols.map((k) => (
                    <td className="right tabular" key={k}>
                      {k === "tax_percentage" ? (r[k] != null ? String(r[k]) + "%" : "—") : m(r[k])}
                    </td>
                  ))}
                  <td className="right money">{r.line_total != null ? m(r.line_total) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="list-empty" style={{ margin: 16 }}>
          No line items on this document.
        </p>
      )}
      <div className="doc-totals">
        <div>
          {[
            ["subtotal", "Subtotal"],
            ["discount_amount", "Discount"],
            ["tax_amount", "Tax"],
          ]
            .filter(([k]) => record[k] != null)
            .map(([k, l]) => (
              <div className="kv" key={k}>
                <span>{l}</span>
                <b>{k === "discount_amount" && Number(record[k]) ? "− " + m(record[k]) : m(record[k])}</b>
              </div>
            ))}
          {record.total_amount != null && (
            <div className="kv total">
              <span>Total</span>
              <b>{m(record.total_amount)}</b>
            </div>
          )}
          {table === "invoices" && paid != null && (
            <div className="kv">
              <span>Amount paid</span>
              <b>{m(paid)}</b>
            </div>
          )}
          {record.balance_due != null && (
            <div className="kv due">
              <span>Outstanding</span>
              <b>{m(record.balance_due)}</b>
            </div>
          )}
        </div>
      </div>
      {(record.notes || record.terms_and_conditions) && (
        <div className="doc-notes">
          {record.notes && (
            <div>
              <h4>Notes</h4>
              <p>{String(record.notes)}</p>
            </div>
          )}
          {record.terms_and_conditions && (
            <div>
              <h4>Terms and conditions</h4>
              <p>{String(record.terms_and_conditions)}</p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function PaymentProgress({ total, balance, currency }: { total: number; balance: number; currency: string }) {
  if (!Number.isFinite(total) || !Number.isFinite(balance) || total <= 0) return null;
  const paid = total - balance;
  return (
    <div className="pay-progress">
      <div className="pp-row">
        <span>
          Paid <b>{formatMoney(paid, currency)}</b>
        </span>
        <span>
          Outstanding <b>{formatMoney(balance, currency)}</b>
        </span>
      </div>
      <Meter value={paid} max={total} tone={balance <= 0 ? "ok" : undefined} large label="Payment progress" />
      <div className="pp-row">
        <span>{Math.round((paid / total) * 100)}% collected</span>
        <span>
          Total <b>{formatMoney(total, currency)}</b>
        </span>
      </div>
    </div>
  );
}

/* ================================================================== */
/* Record detail drawer                                                */
/* ================================================================== */

function Detail({
  table,
  row,
  data,
  close,
  act,
  unavailable,
}: {
  table: string;
  row: RecordData;
  data: WorkspaceData;
  close: () => void;
  act: (o: Operation) => void;
  /** The open record was deleted or became inaccessible during background synchronisation. */
  unavailable: () => void;
}) {
  const path = table + "/" + row.id;
  const [full, setFull] = useState<RecordData>(row),
    [related, setRelated] = useState<Record<string, RecordData[]>>({}),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false);
  const { engine } = useSync();
  const rowRef = useRef(row);
  rowRef.current = row;
  const loadedRef = useRef(false);
  const mountedRef = useRef(true);
  const unavailableRef = useRef(unavailable);
  unavailableRef.current = unavailable;
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  /* The open record and its related lists are polled with the rest of the page
   * (only this record, never every detail). Results are structurally shared, so an
   * unchanged response does not re-render; a failed background poll keeps what is shown. */
  const taskId = "detail:" + path;
  usePollTask(taskId, async (signal) => {
    try {
      const [r, refs] = await Promise.all([
        NO_DETAIL_ENDPOINT.includes(table) ? Promise.resolve(rowRef.current) : pollGet<RecordData>(path, signal),
        Promise.all(
          (relations[table] || []).map(
            async ([suffix]) => [suffix, await pollGet<RecordData[]>(path + "/" + suffix, signal)] as const,
          ),
        ),
      ]);
      if (!isPlainObject(r) || refs.some(([, list]) => !Array.isArray(list))) throw new MalformedResponseError(path);
      if (!mountedRef.current) return;
      setFull((prev) => share(prev, r));
      setRelated((prev) => share(prev, Object.fromEntries(refs)));
      setError("");
      setLoaded(true);
      loadedRef.current = true;
    } catch (e) {
      if (!mountedRef.current || isAbort(e)) throw e;
      const kind = classify(e).kind;
      if (loadedRef.current && (kind === "not_found" || kind === "forbidden")) {
        // Deleted or no longer accessible: stop showing it instead of keeping stale details.
        unavailableRef.current();
        return;
      }
      if (!loadedRef.current) {
        setError((e as Error).message);
        setLoaded(true);
      }
      throw e;
    }
  });
  // The list row of this record changed in a workspace update: refresh the details right away.
  const firstRow = useRef(row);
  useEffect(() => {
    if (row === firstRow.current) return;
    firstRow.current = row;
    void engine.refreshNow({ only: taskId }).catch(() => undefined);
  }, [row, engine, taskId]);
  // Same rules as before, now shared with the AI action controller.
  const ops = recordOperations(table, row, full, related, data);
  const find = (id: string) => ops.find((o) => o.id === id);
  const button = (id: string, text?: string, cls?: string, Icon?: LucideIcon) => {
    const o = find(id);
    return (
      o && (
        <button
          type="button"
          key={id}
          className={cls}
          onClick={() => act(o.op)}
          data-tour={/^(edit|remove)_mapping:/.test(id) ? undefined : "detail-op-" + id}
        >
          {Icon && <Icon aria-hidden="true" />}
          {text ?? o.label}
        </button>
      )
    );
  };
  const latest = useRef<DetailHandle | null>(null);
  latest.current = {
    table,
    recordId: row.id,
    loaded,
    error,
    record: () => full,
    related: () => related,
    operations: () => ops,
    run(operationId) {
      const o = find(operationId);
      if (!o) return false;
      act(o.op);
      return true;
    },
    close,
  };
  useEffect(() => {
    const proxy: DetailHandle = {
      table,
      recordId: row.id,
      get loaded() {
        return latest.current!.loaded;
      },
      get error() {
        return latest.current!.error;
      },
      record: () => latest.current!.record(),
      related: () => latest.current!.related(),
      operations: () => latest.current!.operations(),
      run: (id) => latest.current!.run(id),
      close: () => latest.current!.close(),
    };
    return controller.registerDetail(proxy);
  }, [table, row.id]);
  useEffect(() => {
    controller.notify();
  });
  const main = ops.filter((o) => !o.section);
  const mainLabel = (o: RecordOp) =>
    o.id === "edit"
      ? "Edit"
      : o.id === "deactivate"
        ? "Deactivate"
        : o.id.startsWith("status:")
          ? title(o.id.slice(7))
          : o.id.startsWith("create:")
            ? o.label
            : o.id === "approve_quotation"
              ? "Approve"
              : o.id === "publish_quotation"
                ? "Publish"
                : o.id === "reject_quotation"
                  ? "Reject"
                  : o.id === "invoice_from_quotation"
                    ? "Create invoice"
                    : o.id === "issue_invoice"
                      ? "Issue"
                      : o.label;
  const mainButton = (o: RecordOp) => {
    const s = opStyle(o.id);
    const label = o.id.startsWith("status:") ? "Mark " + title(o.id.slice(7)).toLowerCase() : mainLabel(o);
    return button(o.id, label, s.cls, s.icon);
  };
  const cur = String(data.org.currency);
  const status = statusOf(full);
  const doc = table === "quotations" || table === "invoices";
  const shown = new Set<string>();
  const subtitle = [
    single[table] ? humanize(single[table]) : title(table),
    full.job_code || full.customer_code || full.employee_code || full.service_code || full.sku || full.request_code || full.payment_number,
  ]
    .filter(Boolean)
    .join(" · ");

  /* ---- job context, mirroring the inputs of the workflow transitions (display only) ---- */
  const acceptedQuote =
    table === "jobs" && data.tables.quotations.some((q) => q.job_id === row.id && q.status === "accepted");
  const activeAssignment = (related.assignments || []).some((a) =>
    ["assigned", "accepted", "in_progress"].includes(String(a.status)),
  );
  const scheduledVisit =
    table === "jobs" &&
    data.tables.appointments.some(
      (a) =>
        a.job_id === row.id &&
        ["scheduled", "confirmed", "in_progress"].includes(String(a.status)) &&
        (related.assignments || []).some((t) => t.employee_id === a.employee_id),
    );

  const customer =
    full.customer_id != null ? data.tables.customers.find((c) => c.id === full.customer_id) : undefined;
  const service = full.service_id != null ? data.tables.services.find((s) => s.id === full.service_id) : undefined;

  let body: ReactNode = null;
  if (table === "jobs") {
    ["title", "job_code", "status", "priority", "customer_id", "service_id"].forEach((k) => shown.add(k));
    body = (
      <>
        <div className="detail-section" data-tour="detail-stepper">
          <JobStepper status={String(full.status)} />
        </div>
        {!["completed", "cancelled"].includes(String(full.status)) && (
          <div className="detail-section" data-tour="detail-requirements">
            <div className="section-head">
              <h3>
                <ListChecks aria-hidden="true" /> Workflow requirements
              </h3>
            </div>
            <div className="card-list">
              <Requirement ok={acceptedQuote} label="Quotation accepted by customer" hint="Create and publish a quotation; the customer accepts it in their portal." />
              <Requirement ok={activeAssignment} label="Technician assigned" hint="Add an assignment once the job is approved." />
              <Requirement ok={scheduledVisit} label="Appointment scheduled with an assigned technician" hint="Create an appointment for an assigned technician." />
            </div>
          </div>
        )}
        <div className="detail-section">
          <div className="grid-2" style={{ gap: 12 }}>
            <div className="pay-progress">
              <small>Customer</small>
              {customer ? (
                <span className="person">
                  <Avatar name={display(customer)} />
                  <span>
                    <b style={{ fontWeight: 600 }}>{display(customer)}</b>
                    <small>
                      {[customer.phone, customer.city].filter(Boolean).join(" · ") || String(customer.customer_code ?? "")}
                    </small>
                  </span>
                </span>
              ) : (
                <b>{show(data, "customer_id", full.customer_id)}</b>
              )}
            </div>
            <div className="pay-progress">
              <small>Service</small>
              <b style={{ fontSize: 14 }}>{service ? display(service) : show(data, "service_id", full.service_id)}</b>
              {service && (
                <small>
                  {[
                    service.base_price != null ? formatMoney(service.base_price, cur) : null,
                    service.estimated_duration_minutes != null ? minutesLabel(service.estimated_duration_minutes) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              )}
            </div>
          </div>
        </div>
      </>
    );
  } else if (doc) {
    body = (
      <>
        {table === "invoices" && (
          <div className="detail-section" data-tour="detail-payment-progress">
            <PaymentProgress total={Number(full.total_amount)} balance={Number(full.balance_due)} currency={cur} />
          </div>
        )}
        {table === "quotations" && ["draft", "awaiting_approval"].includes(String(full.status)) && (
          <Callout tone="info" title="Not visible to the customer yet">
            Approve this quotation, then publish it to send it to the customer portal for acceptance.
          </Callout>
        )}
        {table === "quotations" && full.status === "approved" && (
          <Callout tone="brand" icon={Send} title="Ready to publish">
            Publishing makes this quotation available in the customer portal, where the customer can accept or reject it.
          </Callout>
        )}
        <div className="detail-section" data-tour="detail-document">
          <DocumentView table={table as "quotations" | "invoices"} record={full} data={data} />
        </div>
      </>
    );
  } else if (table === "inventory") {
    ["name", "sku", "quantity_available", "quantity_reserved", "free_stock", "minimum_stock"].forEach((k) => shown.add(k));
    const low = data.alerts.some((a) => a.id === row.id);
    const unit = full.unit ? " " + String(full.unit) : "";
    body = (
      <div className="detail-section" data-tour="detail-stock">
        {low && (
          <Callout tone="warn" title="Low stock">
            Free stock is at or below the minimum level of {String(full.minimum_stock ?? "—")}
            {unit}.
          </Callout>
        )}
        <div className="preview-box">
          <div>
            <span>On hand (physical)</span>
            <b>
              {String(full.quantity_available ?? "—")}
              {unit}
            </b>
          </div>
          <div>
            <span>Reserved for jobs</span>
            <b>
              {String(full.quantity_reserved ?? "—")}
              {unit}
            </b>
          </div>
          <div>
            <span>Free to use</span>
            <b className={low ? "down" : undefined}>
              {String(full.free_stock ?? "—")}
              {unit}
            </b>
          </div>
        </div>
        <Meter
          value={Number(full.free_stock) || 0}
          max={Math.max(Number(full.quantity_available) || 0, Number(full.minimum_stock) || 0, 1)}
          marker={Number(full.minimum_stock) || 0}
          tone={low ? "warn" : "ok"}
          label="Free stock against minimum"
        />
        <small>Marker shows the minimum stock level ({String(full.minimum_stock ?? "—")}).</small>
      </div>
    );
  } else if (table === "customers" || table === "employees") {
    ["full_name"].forEach((k) => shown.add(k));
    const jobs =
      table === "customers"
        ? data.tables.jobs.filter((j) => j.customer_id === row.id)
        : [];
    body = (
      <>
        <div className="detail-section">
          <div className="person">
            <Avatar name={display(full)} size="lg" />
            <span>
              <b style={{ fontSize: 16, fontWeight: 650 }}>{display(full)}</b>
              <small>
                {[
                  full.customer_code || full.employee_code,
                  table === "employees" ? full.role : full.customer_type ? humanize(String(full.customer_type)) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </span>
          </div>
          <div className="hstack">
            {full.phone != null && (
              <span className="tag">
                <Phone aria-hidden="true" />
                {String(full.phone)}
              </span>
            )}
            {full.city != null && (
              <span className="tag">
                <MapPin aria-hidden="true" />
                {String(full.city)}
              </span>
            )}
            {full.is_active != null && <ActiveBadge active={full.is_active} />}
            {full.availability_status != null && <Badge value={String(full.availability_status)} />}
          </div>
        </div>
        {table === "customers" && (
          <div className="detail-section" data-tour="detail-section-jobs">
            <div className="section-head">
              <h3>
                <BriefcaseBusiness aria-hidden="true" /> Jobs <span className="count">{jobs.length}</span>
              </h3>
            </div>
            {jobs.length ? (
              <div className="card-list">
                {jobs.map((j) => (
                  <div className="list-item" key={j.id}>
                    <span className="row-main">
                      <b>{display(j)}</b>
                      <small>
                        {[j.job_code, show(data, "service_id", j.service_id)].filter((x) => x && x !== "—").join(" · ")}
                      </small>
                    </span>
                    <Badge value={String(j.status)} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="list-empty">No jobs for this customer yet.</p>
            )}
          </div>
        )}
      </>
    );
  } else if (table === "service-requests") {
    body = (
      <>
        {full.status === "pending" && (
          <Callout tone="brand" icon={ClipboardCheck} title="Awaiting your review">
            Approving this request creates a job from it. Rejecting it asks you for a reason that is recorded with the request.
          </Callout>
        )}
        {full.description != null && (
          <div className="detail-section" data-tour="detail-description">
            <div className="section-head">
              <h3>Problem description</h3>
            </div>
            <p className="pay-progress" style={{ whiteSpace: "pre-wrap", color: "var(--text)" }}>
              {String(full.description)}
            </p>
          </div>
        )}
      </>
    );
    shown.add("description");
  }

  const dangerMain = main.filter((o) => isDangerOp(o.id));
  const regularMain = main.filter((o) => !isDangerOp(o.id));
  const arrays = Object.entries(full).filter(
    ([k, v]) => Array.isArray(v) && !(doc && /_items$/.test(k)),
  );

  return (
    <Modal
      variant="drawer"
      title={display(row)}
      subtitle={subtitle}
      badge={
        status != null ? (
          <Badge value={String(status)} />
        ) : full.is_active != null ? (
          <ActiveBadge active={full.is_active} />
        ) : undefined
      }
      close={close}
      tour="detail"
    >
      {(main.length > 0 || doc) && (
        <div className="action-bar no-print" role="toolbar" aria-label="Record actions" data-tour="detail-actions">
          {regularMain.map(mainButton)}
          <span className="spacer" />
          {doc && (
            <button type="button" onClick={() => window.print()} data-tour="detail-print">
              <Printer aria-hidden="true" /> Print
            </button>
          )}
          {dangerMain.map(mainButton)}
        </div>
      )}
      <div className="modal-scroll">
        <div className="modal-body">
          {error && (
            <p className="alert-box" role="alert">
              <TriangleAlert aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
          {!loaded && (
            <p className="muted" role="status" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} aria-hidden="true" /> Loading full record…
            </p>
          )}
          {body}
          {doc ? (
            <details className="detail-section no-print">
              <summary className="link-btn" style={{ cursor: "pointer" }}>
                All document fields
              </summary>
              <FieldGroups data={data} record={full} exclude={[...shown]} />
            </details>
          ) : (
            <FieldGroups data={data} record={full} exclude={[...shown]} />
          )}
          {table === "jobs" &&
            ["appointments", "quotations", "invoices"].map((k) => {
              const list = data.tables[k].filter((r) => r.job_id === row.id);
              const Icon = k === "appointments" ? CalendarClock : k === "quotations" ? FileText : Receipt;
              return (
                <section className="detail-section" key={k} data-tour={"detail-section-" + k}>
                  <div className="section-head">
                    <h3>
                      <Icon aria-hidden="true" /> {title(k)} <span className="count">{list.length}</span>
                    </h3>
                  </div>
                  {list.length ? (
                    <div className="card-list">
                      {list.map((r) => (
                        <div className="list-item" key={r.id}>
                          <span className="row-main">
                            <b>{display(r)}</b>
                            <small>
                              {r.scheduled_start
                                ? show(data, "scheduled_start", r.scheduled_start)
                                : r.total_amount != null
                                  ? show(data, "total_amount", r.total_amount)
                                  : ""}
                            </small>
                          </span>
                          {r.status != null && <Badge value={String(r.status)} />}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="list-empty">No {k} for this job yet.</p>
                  )}
                </section>
              );
            })}
          {arrays.map(([k, v]) => (
            <section className="detail-section" key={k}>
              <div className="section-head">
                <h3>
                  {title(k)} <span className="count">{(v as RecordData[]).length}</span>
                </h3>
              </div>
              {(v as RecordData[]).length ? (
                <div className="card-list">
                  {(v as RecordData[]).map((r) => (
                    <div className="list-item" key={r.id}>
                      <span className="row-main">
                        <b>
                          {String(
                            r.item_name
                              ? r.item_name + " · " + r.quantity + " × " + show(data, "unit_price", r.unit_price)
                              : r.title || show(data, "job_id", r.job_id),
                          )}
                        </b>
                      </span>
                      <span className="row-end">
                        {r.line_total != null ? show(data, "total_amount", r.line_total) : r.status != null ? <Badge value={String(r.status)} /> : null}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="list-empty">No records</p>
              )}
            </section>
          ))}
          {(relations[table] || []).map(([suffix, kind]) => {
            const list = related[suffix];
            const Icon =
              suffix === "skills"
                ? Sparkles
                : suffix === "materials"
                  ? Package
                  : suffix === "assignments"
                    ? UserPlus
                    : suffix === "updates"
                      ? Activity
                      : suffix === "payments"
                        ? CreditCard
                        : LayoutList;
            const heading =
              table === "jobs" && suffix === "assignments"
                ? "Assigned technicians"
                : table === "jobs" && suffix === "materials"
                  ? "Required materials"
                  : table === "jobs" && suffix === "updates"
                    ? "Progress updates"
                    : table === "invoices" && suffix === "payments"
                      ? "Payment history"
                      : title(suffix);
            return (
              <section className="detail-section" key={suffix} data-tour={"detail-section-" + suffix}>
                <div className="section-head">
                  <h3>
                    <Icon aria-hidden="true" /> {heading}
                    {list && <span className="count">{list.length}</span>}
                  </h3>
                  {button(
                    "add:" + suffix,
                    ADD_LABEL[suffix] ?? "Add " + suffix,
                    "sm",
                    Plus,
                  )}
                </div>
                {suffix === "updates" && list?.length ? (
                  <ol className="timeline">
                    {list.map((r, i) => (
                      <li key={i}>
                        <span className="t-dot" aria-hidden="true">
                          <Activity />
                        </span>
                        <span className="t-body">
                          <b>{String(r.message ?? "Update")}</b>
                          <small>
                            {[
                              r.employee_id ? show(data, "employee_id", r.employee_id) : null,
                              r.progress_percentage != null ? r.progress_percentage + "%" : null,
                              r.created_at ? show(data, "created_at", r.created_at) : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : list?.length ? (
                  <div className="card-list">
                    {list.map((r, i) => {
                      const child = String(r.skill_id || r.inventory_id || r.id);
                      const parts = Object.entries(r)
                        .filter(
                          ([k, v]) =>
                            !["id", "job_id", "invoice_id", "created_at", "updated_at", "service_id"].includes(k) &&
                            v != null &&
                            (k !== "employee_id" || table === "jobs"),
                        )
                        .map(([k, v]) => [k, show(data, k, v)] as const);
                      const [first, ...rest] = parts;
                      const statusPart = rest.find(([k]) => k === "status");
                      return (
                        <div className="list-item" key={i}>
                          {suffix === "assignments" && r.employee_id != null && (
                            <Avatar name={show(data, "employee_id", r.employee_id)} size="sm" />
                          )}
                          <span className="row-main">
                            <b>{first ? first[1] : "—"}</b>
                            <small style={{ whiteSpace: "normal" }}>
                              {rest
                                .filter(([k]) => k !== "status")
                                .map(([, v]) => v)
                                .join(" · ")}
                            </small>
                          </span>
                          {statusPart && <Badge value={String(r.status)} />}
                          {["employee_skills", "service_materials"].includes(kind) && (
                            <span className="actions" data-tour={i === 0 ? "detail-mapping-" + suffix : undefined}>
                              {button("edit_mapping:" + suffix + ":" + child, "Edit", "sm", Pencil)}
                              {button("remove_mapping:" + suffix + ":" + child, "Remove", "sm danger-outline", Trash2)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
                {related[suffix]?.length === 0 && <p className="list-empty">No records</p>}
              </section>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

/* ================================================================== */
/* Overview and Analytics                                              */
/* ================================================================== */

const STATUS_COLORS: Record<string, string> = {
  pending: "#f59e0b",
  awaiting_approval: "#fbbf24",
  approved: "#34d399",
  assigned: "#818cf8",
  scheduled: "#3b82f6",
  in_progress: "#8b5cf6",
  on_hold: "#f97316",
  completed: "#16a34a",
  cancelled: "#cbd5e1",
};

function Metrics({ data, analytics }: { data: WorkspaceData; analytics: boolean }) {
  const nav = useNavigate();
  const orgDay = (value: string | Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: data.org.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(value));
  const today = orgDay(new Date());
  const appointments = data.tables.appointments
    .filter(
      (r) =>
        !["cancelled", "rescheduled"].includes(String(r.status)) && orgDay(String(r.scheduled_start)) === today,
    )
    .sort((a, b) => String(a.scheduled_start).localeCompare(String(b.scheduled_start)));
  const currency = (v: number | string) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: String(data.org.currency),
    }).format(Number(v));
  const compact = (v: number) => formatMoney(v, String(data.org.currency), true);
  const [range, setRange] = useState(7);
  const series = Array.from({ length: range }, (_, i) => day(1 - range + i, new Date(today + "T12:00:00")));
  const money = series.map((d) => Number(data.trends.daily[d] || 0));
  const zone = String(data.org.timezone);

  const statusKeys = [
    ...new Set([
      "pending",
      "assigned",
      "scheduled",
      "in_progress",
      "on_hold",
      "completed",
      ...Object.keys(data.jobStats.by_status),
    ]),
  ].sort((a, b) => (JOB_FLOW.indexOf(a) + 99) % 99 - (JOB_FLOW.indexOf(b) + 99) % 99);
  const segments = statusKeys.map((k) => ({
    key: k,
    label: humanize(k),
    value: Number(data.jobStats.by_status[k] || 0),
    color: STATUS_COLORS[k] ?? "#94a3b8",
  }));
  const totalJobs = segments.reduce((a, s) => a + s.value, 0);
  const completedDays = Object.keys(data.jobStats.daily_completed).sort();
  const lowStock = Number(data.summary.low_stock) || 0;

  const kpis = (
    <div className="kpi-grid">
      <Kpi tour="kpi-monthly_revenue" label={title("monthly_revenue")} icon={IndianRupee} tone="success" value={currency(data.summary.monthly_revenue)} foot="Completed payments" to="/owner/payments" />
      <Kpi tour="kpi-outstanding" label="Outstanding" icon={Wallet} tone="warning" value={currency(data.summary.outstanding)} foot="Unpaid invoice balances" to="/owner/invoices" />
      <Kpi tour="kpi-active_jobs" label={title("active_jobs")} icon={BriefcaseBusiness} value={data.summary.active_jobs} foot="Jobs currently in progress" to="/owner/jobs" />
      <Kpi tour="kpi-scheduled_appointments" label={title("scheduled_appointments")} icon={CalendarDays} tone="info" value={data.summary.scheduled_appointments} foot="Upcoming technician visits" to="/owner/schedule" />
    </div>
  );
  const revenue = (
    <Section
      tour="chart-revenue"
      title="Revenue"
      icon={<Activity />}
      sub="Completed payments per day"
      action={
        <select
          className="sm"
          style={{ width: "auto" }}
          data-tour="chart-revenue-range"
          aria-label="Revenue range"
          value={range}
          onChange={(e) => setRange(+e.target.value)}
        >
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </select>
      }
    >
      <div className="chart">
        <div className="chart-summary">
          <div>
            <small>Completed payments · {range === 7 ? "last 7 days" : "last 30 days"}</small>
            <strong>{currency(money.reduce((a, b) => a + b, 0))}</strong>
          </div>
          <small>
            {prettyDay(series[0])} – {prettyDay(series.at(-1)!)}
          </small>
        </div>
        <BarChart
          label="Daily revenue"
          values={money}
          labels={series.map((d) => prettyDay(d, { day: "numeric", month: "short" }))}
          format={currency}
          axisFormat={compact}
        />
      </div>
    </Section>
  );
  const jobProgress = (
    <Section tour="panel-job-progress" title="Job progress" icon={<BriefcaseBusiness />} to="owner/jobs" sub={totalJobs + " jobs in total"}>
      <div className="stack">
        <StackedBar segments={segments} empty={<Empty compact icon={BriefcaseBusiness} title="No jobs yet" />} />
        <div className="status-list">
          {segments.map((s) => (
            <div className="status-tile" key={s.key}>
              <strong>{s.value}</strong>
              <span>
                <i style={{ background: s.color }} aria-hidden="true" />
                {s.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
  const schedule = (
    <Section tour="panel-schedule" title="Today’s schedule" to="owner/schedule" icon={<Clock3 />} flush sub={prettyDay(today, { weekday: "long", day: "numeric", month: "long" })}>
      {appointments.length ? (
        <div className="rows">
          {appointments.map((r) => (
            <Link key={r.id} className="row-item" to={"/owner/schedule?id=" + r.id}>
              <span className="appt-time" style={{ minWidth: 64 }}>
                {dateParts(r.scheduled_start, zone)?.time}
              </span>
              <span className="row-main">
                <b>{display(r)}</b>
                <small>{[show(data, "employee_id", r.employee_id), show(data, "job_id", r.job_id)].filter((x) => x !== "—").join(" · ")}</small>
              </span>
              {r.status != null && <Badge value={String(r.status)} />}
            </Link>
          ))}
        </div>
      ) : (
        <Empty compact icon={CalendarDays} title="No appointments scheduled" message="Nothing is booked for today." />
      )}
    </Section>
  );
  const recentJobs = (
    <Section tour="panel-recent-jobs" title="Recent jobs" to="owner/jobs" icon={<BriefcaseBusiness />} flush>
      {data.recentJobs.length ? (
        <div className="rows">
          {data.recentJobs.slice(0, 6).map((r) => (
            <Link className="row-item" key={r.id} to={"/owner/jobs?id=" + r.id}>
              <span className="row-icon brand" aria-hidden="true">
                <BriefcaseBusiness />
              </span>
              <span className="row-main">
                <b>{display(r)}</b>
                <small>
                  {[r.job_code, r.customer_id ? show(data, "customer_id", r.customer_id) : null]
                    .filter((x) => x && x !== "—")
                    .join(" · ")}
                </small>
              </span>
              <Badge value={String(r.status)} />
            </Link>
          ))}
        </div>
      ) : (
        <Empty compact icon={BriefcaseBusiness} title="No jobs yet" message="Jobs appear here once created or approved from a request." />
      )}
    </Section>
  );
  const activity = (
    <Section tour="panel-activity" title="Recent activity" icon={<Activity />} flush>
      {data.activity.length ? (
        <div className="panel-body">
          <ol className="timeline">
            {data.activity.map((e, i) => (
              <li key={i}>
                <span className="t-dot" aria-hidden="true">
                  <CircleDot />
                </span>
                <span className="t-body">
                  <b>{e.label}</b>
                  <small title={show(data, "at", e.at)}>
                    {relativeTime(e.at) || show(data, "at", e.at)}
                    {e.type ? " · " + humanize(e.type) : ""}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <Empty compact icon={Activity} title="No business activity yet" />
      )}
    </Section>
  );
  const alerts = (
    <Section tour="panel-alerts" title="Inventory alerts" to="owner/inventory" icon={<AlertTriangle />} flush>
      {data.alerts.length ? (
        <div className="rows">
          {data.alerts.map((r) => (
            <Link className="row-item" key={r.id} to={"/owner/inventory?id=" + r.id}>
              <span className="row-icon warn" aria-hidden="true">
                <Package />
              </span>
              <span className="row-main">
                <b>{display(r)}</b>
                <small>
                  {String(r.free_stock)} free · minimum {String(r.minimum_stock ?? "—")}
                </small>
              </span>
              <Badge value="Low stock" />
            </Link>
          ))}
        </div>
      ) : (
        <Empty compact icon={CheckCircle2} title="Stock levels meet all thresholds" />
      )}
    </Section>
  );
  const workload = (
    <Section tour="panel-workload" title="Employee workload" to="owner/employees" icon={<Users />} sub="Active assignments per employee">
      {data.workload.length ? (
        <HBars items={data.workload.map((r) => ({ label: r.name, value: r.active_assignments }))} format={(v) => v + " active"} />
      ) : (
        <Empty compact icon={Users} title="No employees yet" />
      )}
    </Section>
  );
  const totals = (
    <div className="stat-strip" data-tour="list-totals">
      {(
        [
          ["customers", Contact, "/owner/customers"],
          ["employees", Users, "/owner/employees"],
          ["available_employees", UserRound, "/owner/employees"],
          ["pending_jobs", Clock3, "/owner/jobs"],
          ["completed_jobs", CheckCircle2, "/owner/jobs"],
          ["low_stock", AlertTriangle, "/owner/inventory"],
        ] as [string, LucideIcon, string][]
      ).map(([k, Icon, to]) => (
        <Stat key={k} tour={"stat-" + k} label={title(k)} value={data.summary[k]} icon={Icon} to={to} alert={k === "low_stock" && lowStock > 0} />
      ))}
    </div>
  );
  return (
    <div className="page">
      <Head
        eyebrow={
          <>
            <Building2 aria-hidden="true" />
            {String(data.org.name)}
          </>
        }
        title={analytics ? "Analytics" : "Overview"}
        sub={
          analytics
            ? "Revenue, job flow, team workload and inventory consumption from your live data."
            : prettyDay(today, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
        }
      >
        <ExplainPageButton page={analytics ? "analytics" : "overview"} />
        <button type="button" onClick={() => nav("/owner/jobs?create=1")} className="primary" data-tour="page-create">
          <Plus />
          Create job
        </button>
      </Head>
      {!analytics && (
        <div className="quick-actions" data-tour="quick-actions">
          <Link className="btn quick-action" to="/owner/service-requests">
            <span className="row-icon" aria-hidden="true">
              <ClipboardList />
            </span>
            Review requests
          </Link>
          <Link className="btn quick-action" to="/owner/customers?create=1">
            <span className="row-icon" aria-hidden="true">
              <UserPlus />
            </span>
            Add customer
          </Link>
          <Link className="btn quick-action" to="/owner/schedule?create=1">
            <span className="row-icon" aria-hidden="true">
              <CalendarPlus />
            </span>
            Schedule visit
          </Link>
          <Link className="btn quick-action" to="/owner/quotations?create=1">
            <span className="row-icon" aria-hidden="true">
              <FilePlus2 />
            </span>
            New quotation
          </Link>
        </div>
      )}
      {kpis}
      {totals}
      {analytics ? (
        <>
          {revenue}
          <div className="grid-2">
            {jobProgress}
            <Section tour="panel-completion" title="Job completion trend" icon={<CheckCircle2 />} sub="Jobs completed per day">
              {completedDays.length ? (
                <BarChart
                  label="Jobs completed per day"
                  values={completedDays.map((d) => Number(data.jobStats.daily_completed[d]))}
                  labels={completedDays.map((d) => (/^\d{4}-\d\d-\d\d$/.test(d) ? prettyDay(d, { day: "numeric", month: "short" }) : d))}
                  format={(v) => String(v)}
                  height={170}
                  integer
                />
              ) : (
                <Empty compact icon={CheckCircle2} title="No completed jobs" />
              )}
            </Section>
          </div>
          <div className="grid-2">
            {workload}
            <Section tour="panel-usage" title="Material usage" icon={<Package />} sub="Units consumed on jobs">
              {data.usage.length ? (
                <HBars
                  items={data.usage.map((r) => ({
                    label: show(data, "inventory_id", r.inventory_id),
                    value: Number(r.quantity_used),
                  }))}
                  format={(v) => v + " units"}
                />
              ) : (
                <Empty compact icon={Package} title="No material consumption recorded" />
              )}
            </Section>
          </div>
          <div className="grid-2">
            {alerts}
            {activity}
          </div>
        </>
      ) : (
        <>
          <div className="grid-main">
            {revenue}
            {schedule}
          </div>
          <div className="grid-main">
            {recentJobs}
            {jobProgress}
          </div>
          <div className="grid-3">
            {activity}
            {alerts}
            {workload}
          </div>
        </>
      )}
    </div>
  );
}

/* ================================================================== */
/* Settings                                                            */
/* ================================================================== */

const SETTINGS_GROUPS: [string, LucideIcon, string[], string][] = [
  ["Business information", Building2, ["name", "business_type", "logo_url"], "business"],
  ["Contact information", Phone, ["email", "phone"], "contact"],
  ["Address", MapPin, ["address", "city", "state", "country", "postal_code"], "address"],
  ["Regional preferences", Globe2, ["currency", "timezone", "preferred_language"], "regional"],
];

function SettingsView({
  data,
  organizationId,
  notify,
}: {
  data: WorkspaceData;
  organizationId: string;
  notify: (s: string) => void;
}) {
  const link = location.origin + "/customer/register?organization_id=" + organizationId;
  const entries = Object.entries(data.org).filter(([k]) => !["created_at", "updated_at"].includes(k));
  const grouped = new Set(SETTINGS_GROUPS.flatMap(([, , keys]) => keys));
  const other = entries.filter(([k]) => !grouped.has(k));
  return (
    <>
      <section className="panel" data-tour="settings-registration">
        <header className="panel-head">
          <div>
            <h2>
              <Link2 /> Customer registration
            </h2>
            <div className="panel-sub">Share this link so customers can create an account under {String(data.org.name)}.</div>
          </div>
        </header>
        <div className="panel-body stack">
          <label className="field">
            <span className="field-label">Registration link</span>
            <span className="copy-field">
              <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
              <button
                type="button"
                className="primary"
                data-tour="settings-copy-link"
                onClick={() =>
                  navigator.clipboard.writeText(link).then(
                    () => notify("Registration link copied"),
                    () => notify("Select and copy the registration link above."),
                  )
                }
              >
                <Copy /> Copy registration link
              </button>
            </span>
            <span className="field-hint">
              Customers who open this link register directly with your business. Their portal shows your services,
              their requests, jobs, quotations and invoices. This does not link them to an existing customer record.
            </span>
          </label>
        </div>
      </section>
      <div className="grid-2">
        {SETTINGS_GROUPS.map(([name, Icon, keys, slug]) => {
          const list = entries.filter(([k]) => keys.includes(k));
          if (!list.length) return null;
          return (
            <Section key={name} tour={"settings-group-" + slug} title={name} icon={<Icon />}>
              <dl className="dl one">
                {list.map(([k, v]) => (
                  <div key={k}>
                    <dt>{title(k)}</dt>
                    <dd>{show(data, k, v)}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          );
        })}
        {other.length > 0 && (
          <Section title="Other details" icon={<Layers3 />}>
            <dl className="dl one">
              {other.map(([k, v]) => (
                <div key={k}>
                  <dt>{title(k)}</dt>
                  <dd>{show(data, k, v)}</dd>
                </div>
              ))}
            </dl>
          </Section>
        )}
      </div>
      <VoiceGuideSettings />
    </>
  );
}

/* ================================================================== */
/* Page                                                                */
/* ================================================================== */

/** Voice Guide: the existing record that shows the most of a detail view (viewing only). */
const TOUR_PREFERENCE: Record<string, (r: RecordData) => number> = {
  "service-requests": (r) => (r.status === "pending" ? 2 : 0),
  jobs: (r) =>
    ["approved", "assigned"].includes(String(r.status)) ? 3 : ["completed", "cancelled"].includes(String(r.status)) ? 0 : 1,
  quotations: (r) => (["draft", "awaiting_approval"].includes(String(r.status)) ? 3 : r.status === "approved" ? 2 : 0),
  invoices: (r) => (r.status === "draft" ? 3 : Number(r.balance_due) > 0 ? 2 : 0),
  appointments: (r) => (["completed", "cancelled"].includes(String(r.status)) ? 0 : 1),
  customers: (r) => (r.is_active ? 1 : 0),
  employees: (r) => (r.is_active ? 1 : 0),
  services: (r) => (r.is_active ? 1 : 0),
  inventory: (r) => (r.is_active ? 1 : 0),
};
function firstRecord(table: string, list: RecordData[]): RecordData | undefined {
  const score = TOUR_PREFERENCE[table];
  if (!score) return list[0];
  return list.reduce<RecordData | undefined>((best, r) => (!best || score(r) > score(best) ? r : best), undefined);
}

export function Business({
  page,
  data,
  refresh,
  notify,
  initialId,
}: {
  page: string;
  data: WorkspaceData;
  /** Immediate refresh; pass the written path after a successful save so dependent data is refetched. */
  refresh: (scope?: string) => void;
  notify: (s: string) => void;
  initialId?: string;
}) {
  const { organization_id } = useSession();
  const resource = page === "Service requests" ? "service-requests" : page === "Schedule" ? "appointments" : page.toLowerCase();
  const [table, setTable] = useState(resource),
    [query, search] = useState(""),
    [filter, setFilter] = useState(""),
    [index, setIndex] = useState(0);
  const dateInBusiness = (v: string | Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: data.org.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(v));
  const [date, setDate] = useState(() => dateInBusiness(new Date())),
    [days, setDays] = useState(7);
  const [row, setRow] = useState<RecordData | undefined>(() =>
    data.tables[resource]?.find((r) => r.id === initialId),
  );
  const [scheduleView, setScheduleView] = useState<"agenda" | "table">("agenda");
  const create = (): Operation => ({
    label: "Create " + single[table],
    path: table,
    kind: table.replaceAll("-", "_"),
  });
  const [op, setOp] = useState<Operation | undefined>(() =>
    location.search.includes("create=1") && resource in single ? create() : undefined,
  );
  /** Voice Guide tutorial preview (read-only). Kept apart from `op` so the AI never sees it. */
  const [tutorial, setTutorial] = useState<Operation | undefined>();
  const rows = (data.tables[table] || []).filter(
    (r) =>
      (!filter || String(r.status ?? r.availability_status ?? r.is_active) === filter) &&
      (columns[table] || []).some((k) => format(data, k, r[k]).toLowerCase().includes(query.toLowerCase())) &&
      (table !== "appointments" ||
        (dateInBusiness(String(r.scheduled_end)) >= date &&
          dateInBusiness(String(r.scheduled_start)) < day(days, new Date(date + "T12:00:00")))),
  );
  const opts = [
    ...new Set(
      (data.tables[table] || [])
        .map((r) => r.status ?? r.availability_status ?? r.is_active)
        .filter((x) => x != null)
        .map(String),
    ),
  ];
  const tabs =
    page === "Services"
      ? ["services", "service-categories"]
      : page === "Employees"
        ? ["employees", "skills"]
        : resource in columns
          ? [resource]
          : [];
  const settingsOp = (): Operation => ({
    label: "Edit workspace",
    path: "organization",
    kind: "organizations",
    method: "PATCH",
    row: data.org,
  });
  /* AI action controller handle: exposes the same state changes as the toolbar. */
  const pageHandle = useRef<PageHandle | null>(null);
  pageHandle.current = {
    page,
    view: () => ({
      page,
      table: tabs.length ? table : null,
      tabs,
      query,
      filter,
      filterOptions: opts,
      rows: tabs.length ? rows : [],
      pageIndex: index,
      calendar: table === "appointments" ? { date, days } : null,
      openRecordId: row && !op ? row.id : null,
      formOpen: !!op,
      canCreate: page === "Settings" || table in single,
    }),
    setTable(t) {
      if (!tabs.includes(t)) return;
      setTable(t);
      setFilter("");
      setIndex(0);
      search("");
    },
    setSearch(q) {
      search(q);
      setIndex(0);
    },
    setFilter(f) {
      setFilter(f);
      setIndex(0);
    },
    setCalendar(d, n) {
      setDate(d);
      setDays(n);
    },
    setPageIndex: setIndex,
    openRecord(id) {
      const match = (data.tables[table] || []).find((r) => r.id === id);
      if (!match || op) return false;
      setRow(match);
      return true;
    },
    closeRecord: () => setRow(undefined),
    openCreate() {
      if (op) return false;
      if (page === "Settings") setOp(settingsOp());
      else if (table in single) setOp(create());
      else return false;
      return true;
    },
    closeOperation: () => setOp(undefined),
  };
  useEffect(() => {
    const proxy: PageHandle = {
      page,
      view: () => pageHandle.current!.view(),
      setTable: (t) => pageHandle.current!.setTable(t),
      setSearch: (q) => pageHandle.current!.setSearch(q),
      setFilter: (f) => pageHandle.current!.setFilter(f),
      setCalendar: (d, n) => pageHandle.current!.setCalendar(d, n),
      setPageIndex: (i) => pageHandle.current!.setPageIndex(i),
      openRecord: (id) => pageHandle.current!.openRecord(id),
      closeRecord: () => pageHandle.current!.closeRecord(),
      openCreate: () => pageHandle.current!.openCreate(),
      closeOperation: () => pageHandle.current!.closeOperation(),
    };
    return controller.registerPage(proxy);
  }, [page]);
  useEffect(() => {
    controller.notify();
  });

  /* ---------------------------------------------------------------- Voice Guide bridge
   * The guide only ever opens read-only tutorial previews (op.tutorial: never submitted,
   * never registered with the AI controller) and opens existing records for viewing.
   * It never touches `op` (the owner's own form) and never closes a record the owner opened. */
  const tourRecord = useRef<string | null>(null);
  const openRow = (r: RecordData) => {
    tourRecord.current = null;
    setRow(r);
  };
  const tourHandle = useRef<TourPageHandle | null>(null);
  tourHandle.current = {
    page,
    openPreview(kind) {
      if (op) return false;
      const built = tutorialOp(kind);
      if (!built) return false;
      setTutorial(built);
      return true;
    },
    closePreview: () => setTutorial(undefined),
    previewKind: () => (tutorial ? (tutorial.kind as TutorialFormKind) : null),
    openFirstRecord(t) {
      if (op || t !== table || (row && tourRecord.current === null)) return false;
      const pick = firstRecord(t, data.tables[t] || []);
      if (!pick) return false;
      tourRecord.current = t;
      setRow(pick);
      return true;
    },
    closeRecord() {
      if (tourRecord.current === null) return;
      tourRecord.current = null;
      setRow(undefined);
    },
    tourRecordOpen: () => (row && tourRecord.current) || null,
    setTable(t) {
      if (!tabs.includes(t)) return;
      setTable(t);
      setFilter("");
      setIndex(0);
      search("");
    },
    currentTable: () => table,
    defaultTable: () => resource,
    userBusy: () => !!op || (!!row && tourRecord.current === null),
  };
  useEffect(() => {
    const proxy: TourPageHandle = {
      page,
      openPreview: (k) => tourHandle.current!.openPreview(k),
      closePreview: () => tourHandle.current!.closePreview(),
      previewKind: () => tourHandle.current!.previewKind(),
      openFirstRecord: (t) => tourHandle.current!.openFirstRecord(t),
      closeRecord: () => tourHandle.current!.closeRecord(),
      tourRecordOpen: () => tourHandle.current!.tourRecordOpen(),
      setTable: (t) => tourHandle.current!.setTable(t),
      currentTable: () => tourHandle.current!.currentTable(),
      defaultTable: () => tourHandle.current!.defaultTable(),
      userBusy: () => tourHandle.current!.userBusy(),
    };
    return tourBridge.register(proxy);
  }, [page]);

  function tutorialOp(kind: TutorialFormKind): Operation | undefined {
    const base = { path: "tutorial-preview", tutorial: true } as const;
    const ctx = row ? data.tables[table]?.find((r) => r.id === row.id) || row : undefined;
    const tableOf: Partial<Record<TutorialFormKind, string>> = {
      customers: "customers",
      employees: "employees",
      skills: "skills",
      service_categories: "service-categories",
      services: "services",
      inventory: "inventory",
      jobs: "jobs",
      appointments: "appointments",
      quotations: "quotations",
      invoices: "invoices",
    };
    const t = tableOf[kind];
    if (t) return { ...base, label: "Create " + single[t], kind };
    if (kind === "organizations") return { ...settingsOp(), ...base };
    const scoped: Partial<Record<TutorialFormKind, string>> = {
      employee_skills: ADD_LABEL.skills,
      service_materials: ADD_LABEL.materials,
      job_assignments: ADD_LABEL.assignments,
      job_materials: ADD_LABEL.materials,
      job_updates: ADD_LABEL.updates,
      payment: ADD_LABEL.payments,
      rejection: "Reject request",
      stock: "Adjust stock",
    };
    const label = scoped[kind];
    return label ? { ...base, label, kind, context: ctx } : undefined;
  }

  if (page === "Analytics" || page === "Overview") return <Metrics data={data} analytics={page === "Analytics"} />;
  const settings = page === "Settings";
  const zone = String(data.org.timezone);
  const cur = String(data.org.currency);
  const all = data.tables[table] || [];
  const count = (v: string) => all.filter((r) => String(r.status ?? r.availability_status ?? r.is_active) === v).length;
  const optionLabel = (s: string) => (s === "true" ? "Active" : s === "false" ? "Inactive" : title(s));
  const meta = PAGE_META[page];
  const ref = (k: string, v: RecordData[string]) => show(data, k, v);
  const empty = (s: string) => (s === "—" ? <span className="muted">—</span> : s);

  /* Column presentation per table. `columns` (used for search and by the AI) is unchanged. */
  type Col = { key: string; label: string; right?: boolean; render: (r: RecordData) => ReactNode };
  const statusCol = (key = "status", label = "Status"): Col => ({
    key,
    label,
    render: (r) => (r[key] != null ? <Badge value={String(r[key])} /> : <span className="muted">—</span>),
  });
  const moneyCol = (key: string, label: string): Col => ({
    key,
    label,
    right: true,
    render: (r) => formatMoney(r[key], cur),
  });
  const refCol = (key: string, label: string, person = false): Col => ({
    key,
    label,
    render: (r) => {
      const v = ref(key, r[key]);
      return person && v !== "—" ? (
        <span className="person">
          <Avatar name={v} size="sm" />
          <span className="truncate">{v}</span>
        </span>
      ) : (
        <span className="truncate">{empty(v)}</span>
      );
    },
  });
  const dateCol = (key: string, label: string): Col => ({
    key,
    label,
    render: (r) => <DateCell value={r[key]} zone={zone} />,
  });
  const activeCol: Col = { key: "is_active", label: "Status", render: (r) => <ActiveBadge active={r.is_active} /> };
  const textCol = (key: string, label: string): Col => ({
    key,
    label,
    render: (r) => (r[key] != null && r[key] !== "" ? <span className="truncate">{humanizeText(String(r[key]))}</span> : <span className="muted">—</span>),
  });
  const humanizeText = (s: string) => (/^[a-z_]+$/.test(s) ? humanize(s) : s);

  const DISPLAY: Record<string, Col[]> = {
    "service-requests": [
      {
        key: "request_code",
        label: "Request",
        render: (r) => (
          <Primary
            main={String(r.request_code ?? display(r))}
            sub={r.description != null ? <span title={String(r.description)}>{String(r.description)}</span> : undefined}
          />
        ),
      },
      refCol("customer_id", "Customer", true),
      refCol("service_id", "Requested service"),
      dateCol("preferred_start_at", "Preferred appointment"),
      statusCol(),
    ],
    customers: [
      { key: "full_name", label: "Customer", render: (r) => (
        <span className="person">
          <Avatar name={display(r)} size="sm" />
          <Primary main={display(r)} sub={String(r.customer_code ?? "")} code />
        </span>
      ) },
      { key: "phone", label: "Contact", render: (r) => (
        <span className="cell-main">
          <span>{String(r.phone ?? "—")}</span>
          {r.email != null && <small>{String(r.email)}</small>}
        </span>
      ) },
      textCol("city", "City"),
      textCol("customer_type", "Type"),
      activeCol,
    ],
    employees: [
      { key: "full_name", label: "Employee", render: (r) => (
        <span className="person">
          <Avatar name={display(r)} size="sm" />
          <Primary main={display(r)} sub={String(r.employee_code ?? "")} code />
        </span>
      ) },
      { key: "role", label: "Designation", render: (r) => (
        <span className="cell-main">
          <span>{String(r.role ?? "—")}</span>
          {r.employment_type != null && <small>{humanize(String(r.employment_type))}</small>}
        </span>
      ) },
      statusCol("availability_status", "Availability"),
      moneyCol("hourly_rate", "Hourly rate"),
      dateCol("joining_date", "Joined"),
      activeCol,
    ],
    skills: [
      { key: "name", label: "Skill", render: (r) => <Primary main={display(r)} /> },
      textCol("description", "Description"),
    ],
    "service-categories": [
      { key: "name", label: "Category", render: (r) => <Primary main={display(r)} /> },
      textCol("description", "Description"),
      activeCol,
    ],
    services: [
      { key: "name", label: "Service", render: (r) => <Primary main={display(r)} sub={String(r.service_code ?? "")} code /> },
      refCol("category_id", "Category"),
      refCol("required_skill_id", "Required skill"),
      moneyCol("base_price", "Base price"),
      { key: "tax_percentage", label: "Tax", right: true, render: (r) => (r.tax_percentage != null ? r.tax_percentage + "%" : "—") },
      { key: "estimated_duration_minutes", label: "Duration", render: (r) => minutesLabel(r.estimated_duration_minutes) },
      activeCol,
    ],
    inventory: [
      { key: "name", label: "Material", render: (r) => <Primary main={display(r)} sub={String(r.sku ?? "")} code /> },
      {
        key: "free_stock",
        label: "Free stock vs minimum",
        render: (r) => {
          const low = data.alerts.some((a) => a.id === r.id);
          const free = Number(r.free_stock) || 0;
          const min = Number(r.minimum_stock) || 0;
          return (
            <span className="stock-cell">
              <Meter value={free} max={Math.max(Number(r.quantity_available) || 0, min, 1)} marker={min} tone={low ? "warn" : "ok"} label={display(r) + " free stock"} />
              <small>
                <span>
                  <b style={{ color: low ? "var(--warning-text)" : "var(--text)" }}>{String(r.free_stock ?? "—")}</b> free
                </span>
                <span>min {String(r.minimum_stock ?? "—")}</span>
              </small>
            </span>
          );
        },
      },
      { key: "quantity_available", label: "On hand", right: true, render: (r) => <span className="tabular">{String(r.quantity_available ?? "—")}</span> },
      { key: "quantity_reserved", label: "Reserved", right: true, render: (r) => <span className="tabular">{String(r.quantity_reserved ?? "—")}</span> },
      moneyCol("selling_price", "Selling price"),
      {
        key: "stock_state",
        label: "Stock",
        render: (r) =>
          r.is_active === false ? (
            <ActiveBadge active={false} />
          ) : data.alerts.some((a) => a.id === r.id) ? (
            <Badge value="Low stock" />
          ) : (
            <Badge value="In stock" />
          ),
      },
    ],
    jobs: [
      { key: "title", label: "Job", render: (r) => <Primary main={display(r)} sub={String(r.job_code ?? "")} code /> },
      refCol("customer_id", "Customer", true),
      refCol("service_id", "Service"),
      statusCol("priority", "Priority"),
      statusCol(),
    ],
    appointments: [
      { key: "title", label: "Appointment", render: (r) => <Primary main={display(r)} sub={ref("job_id", r.job_id)} /> },
      refCol("employee_id", "Technician", true),
      dateCol("scheduled_start", "Start"),
      dateCol("scheduled_end", "End"),
      statusCol(),
    ],
    quotations: [
      { key: "quotation_number", label: "Quotation", render: (r) => <Primary main={String(r.quotation_number ?? display(r))} sub={ref("job_id", r.job_id)} /> },
      refCol("customer_id", "Customer", true),
      moneyCol("total_amount", "Total"),
      dateCol("valid_until", "Valid until"),
      statusCol(),
    ],
    invoices: [
      { key: "invoice_number", label: "Invoice", render: (r) => <Primary main={String(r.invoice_number ?? display(r))} sub={ref("job_id", r.job_id)} /> },
      refCol("customer_id", "Customer", true),
      moneyCol("total_amount", "Total"),
      {
        key: "balance_due",
        label: "Payment",
        render: (r) => {
          const total = Number(r.total_amount);
          const bal = Number(r.balance_due);
          if (!Number.isFinite(total) || !Number.isFinite(bal) || total <= 0) return formatMoney(r.balance_due, cur);
          return (
            <span className="mini-progress">
              <Meter value={total - bal} max={total} tone={bal <= 0 ? "ok" : undefined} label="Paid" />
              <small>
                {bal > 0 ? formatMoney(bal, cur) + " due" : "Fully paid"}
              </small>
            </span>
          );
        },
      },
      dateCol("due_date", "Due date"),
      statusCol(),
    ],
    payments: [
      { key: "payment_number", label: "Payment", render: (r) => <Primary main={String(r.payment_number ?? display(r))} sub={r.transaction_reference != null ? "Ref " + r.transaction_reference : undefined} /> },
      { key: "invoice_id", label: "Invoice", render: (r) => {
        const inv = data.tables.invoices.find((i) => i.id === r.invoice_id);
        return (
          <span className="cell-main">
            <span>{ref("invoice_id", r.invoice_id)}</span>
            {inv?.customer_id != null && <small>{ref("customer_id", inv.customer_id)}</small>}
          </span>
        );
      } },
      moneyCol("amount", "Amount"),
      textCol("payment_method", "Method"),
      dateCol("payment_date", "Date"),
      ...(all.some((r) => r.status != null) ? [statusCol()] : []),
    ],
  };
  const cols: Col[] =
    DISPLAY[table] ??
    (columns[table] || []).map((k) => ({ key: k, label: title(k.replace(/_id$/, "")), render: (r: RecordData) => ref(k, r[k]) }));

  /* Summary strips from the loaded records (counts and sums of real fields). */
  const sum = (k: string, list = all) => list.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const by = (...s: string[]) => all.filter((r) => s.includes(String(r.status))).length;
  const strip: ReactNode =
    table === "service-requests" ? (
      <div className="stat-strip cols-4">
        <Stat label="Awaiting review" value={by("pending")} icon={Clock3} alert={by("pending") > 0} />
        <Stat label="Approved" value={by("approved")} icon={CheckCircle2} />
        <Stat label="Rejected" value={by("rejected")} icon={ThumbsDown} />
        <Stat label="All requests" value={all.length} icon={ClipboardList} />
      </div>
    ) : table === "quotations" ? (
      <div className="stat-strip cols-4">
        <Stat label="Needs approval" value={by("draft", "awaiting_approval")} icon={Clock3} />
        <Stat label="Approved, unpublished" value={by("approved")} icon={ShieldCheck} />
        <Stat label="With customer" value={by("sent")} icon={Send} />
        <Stat label="Accepted" value={by("accepted")} icon={CheckCircle2} />
      </div>
    ) : table === "invoices" ? (
      <div className="stat-strip cols-4">
        <Stat label="Outstanding balance" value={formatMoney(sum("balance_due"), cur)} icon={Wallet} />
        <Stat label="Overdue" value={by("overdue")} icon={AlertTriangle} alert={by("overdue") > 0} />
        <Stat label="Drafts" value={by("draft")} icon={FileText} />
        <Stat label="Paid" value={by("paid")} icon={CheckCircle2} />
      </div>
    ) : table === "payments" ? (
      <div className="stat-strip cols-3">
        <Stat label="Total received" value={formatMoney(sum("amount"), cur)} icon={IndianRupee} />
        <Stat label="Payments recorded" value={all.length} icon={CreditCard} />
        <Stat label="Invoices with balance" value={data.tables.invoices.filter((i) => Number(i.balance_due) > 0).length} icon={Receipt} />
      </div>
    ) : table === "inventory" ? (
      <div className="stat-strip cols-3">
        <Stat label="Materials" value={all.filter((r) => r.is_active !== false).length} icon={Package} />
        <Stat label="Low-stock alerts" value={data.alerts.length} icon={AlertTriangle} alert={data.alerts.length > 0} />
        <Stat label="Inactive" value={all.filter((r) => r.is_active === false).length} icon={Ban} />
      </div>
    ) : null;

  /* Schedule-specific views */
  const rangeDays = Array.from({ length: days }, (_, i) => day(i, new Date(date + "T12:00:00")));
  const todayKey = dateInBusiness(new Date());
  const shiftDate = (n: number) => setDate(day(n, new Date(date + "T12:00:00")));
  const agenda =
    table === "appointments" ? (
      <div className="agenda">
        {rangeDays.map((d) => {
          const list = rows
            .filter((r) => dayKey(String(r.scheduled_start), zone) === d || (dayKey(String(r.scheduled_start), zone) < d && dayKey(String(r.scheduled_end), zone) >= d))
            .sort((a, b) => String(a.scheduled_start).localeCompare(String(b.scheduled_start)));
          return (
            <div className="agenda-day" key={d}>
              <div className={"agenda-date" + (d === todayKey ? " today" : "")}>
                <b>{prettyDay(d, { weekday: "long" })}</b>
                <small>{prettyDay(d, { day: "numeric", month: "long" })}</small>
                {d === todayKey && <span className="badge indigo">Today</span>}
              </div>
              {list.length ? (
                <div className="agenda-list">
                  {list.map((r) => {
                    const s = dateParts(r.scheduled_start, zone);
                    const e = dateParts(r.scheduled_end, zone);
                    return (
                      <button type="button" key={r.id} className={"appt s-" + String(r.status)} onClick={() => openRow(r)}>
                        <span className="appt-time">
                          {s?.time ?? "—"}
                          <small>to {e?.time ?? "—"}</small>
                        </span>
                        <span className="appt-body">
                          <b>{display(r)}</b>
                          <span className="appt-meta">
                            <span>
                              <UserRound aria-hidden="true" />
                              {ref("employee_id", r.employee_id) === "—" ? "No technician" : ref("employee_id", r.employee_id)}
                            </span>
                            <span>
                              <BriefcaseBusiness aria-hidden="true" />
                              {ref("job_id", r.job_id)}
                            </span>
                            {(() => {
                              const job = data.tables.jobs.find((j) => j.id === r.job_id);
                              return job?.customer_id != null ? (
                                <span>
                                  <Contact aria-hidden="true" />
                                  {ref("customer_id", job.customer_id)}
                                </span>
                              ) : null;
                            })()}
                            {r.location != null && (
                              <span>
                                <MapPin aria-hidden="true" />
                                {String(r.location)}
                              </span>
                            )}
                          </span>
                        </span>
                        {r.status != null && <Badge value={String(r.status)} />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="agenda-empty">No appointments</p>
              )}
            </div>
          );
        })}
      </div>
    ) : null;

  const table_ =
    rows.length ? (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c.key} className={c.right ? "right" : undefined} data-tour={"col-" + c.key}>
                  {c.label}
                </th>
              ))}
              <th aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {rows.slice(index * 15, index * 15 + 15).map((r) => (
              <tr key={r.id} onClick={() => openRow(r)}>
                {cols.map((c, i) => (
                  <td key={c.key} className={c.right ? "right money" : undefined}>
                    {i === 0 ? (
                      <button
                        type="button"
                        className="text-link"
                        aria-label={"Open " + display(r)}
                        onClick={(e) => {
                          e.stopPropagation();
                          openRow(r);
                        }}
                      >
                        {c.render(r)}
                      </button>
                    ) : (
                      c.render(r)
                    )}
                  </td>
                ))}
                <td className="chev">
                  <ChevronRight aria-hidden="true" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <Empty
        icon={meta?.icon}
        title={all.length ? "No matching records" : "No " + title(table).toLowerCase() + " yet"}
        message={
          all.length
            ? "Try a different search or filter."
            : table in single
              ? "Create the first " + single[table] + " to get started."
              : table === "service-requests"
                ? "Requests submitted by customers in their portal will appear here."
                : table === "payments"
                  ? "Payments recorded on issued invoices will appear here."
                  : undefined
        }
        action={
          all.length && (query || filter) ? (
            <button
              type="button"
              className="sm"
              onClick={() => {
                search("");
                setFilter("");
                setIndex(0);
              }}
            >
              Clear filters
            </button>
          ) : undefined
        }
      />
    );

  return (
    <div className="page">
      <Head
        title={settings ? page : title(table === "appointments" ? "Schedule" : table)}
        sub={meta?.sub}
      >
        <ExplainPageButton page={PAGE_BY_NAME[page]} />
        {(settings || table in single) && (
          <button
            type="button"
            className="primary"
            data-tour="page-create"
            onClick={() => setOp(settings ? settingsOp() : create())}
          >
            {settings ? <Pencil /> : <Plus />}
            {settings ? "Edit workspace" : "Create " + single[table]}
          </button>
        )}
      </Head>
      {settings ? (
        <SettingsView data={data} organizationId={organization_id} notify={notify} />
      ) : (
        <>
          {table === "service-requests" && by("pending") > 0 && (
            <div data-tour="requests-callout">
              <Callout tone="brand" icon={ClipboardCheck} title={by("pending") + " request" + (by("pending") === 1 ? "" : "s") + " awaiting review"}>
                Open a request to approve or reject it. Approving a request creates a job.
              </Callout>
            </div>
          )}
          {strip && <div data-tour="list-stats">{strip}</div>}
          <section className="panel">
            {["Services", "Employees"].includes(page) && (
              <div className="tabs" role="tablist" data-tour="list-tabs">
                {tabs.map((t) => (
                  <button
                    type="button"
                    data-tour={"tab-" + t}
                    role="tab"
                    aria-selected={table === t}
                    key={t}
                    className={"tab" + (table === t ? " selected" : "")}
                    onClick={() => {
                      setTable(t);
                      setFilter("");
                      setIndex(0);
                      search("");
                    }}
                  >
                    {t === "service-categories" ? "Categories" : title(t)}
                    <b>{(data.tables[t] || []).length}</b>
                  </button>
                ))}
              </div>
            )}
            {opts.length > 0 && opts.length <= 10 && (
              <div className="chips" role="group" aria-label="Filter records" data-tour="list-filters">
                <button
                  type="button"
                  className={"chip" + (!filter ? " selected" : "")}
                  aria-pressed={!filter}
                  onClick={() => {
                    setFilter("");
                    setIndex(0);
                  }}
                >
                  All records <b>{all.length}</b>
                </button>
                {opts.map((s) => (
                  <button
                    type="button"
                    key={s}
                    className={"chip" + (filter === s ? " selected" : "")}
                    aria-pressed={filter === s}
                    onClick={() => {
                      setFilter(s);
                      setIndex(0);
                    }}
                  >
                    {optionLabel(s)} <b>{count(s)}</b>
                  </button>
                ))}
              </div>
            )}
            <div className="toolbar">
              <SearchInput
                tour="list-search"
                placeholder={"Search " + (table === "appointments" ? "appointments" : title(table).toLowerCase())}
                value={query}
                onChange={(v) => {
                  search(v);
                  setIndex(0);
                }}
              />
              {opts.length > 10 && (
                <select
                  aria-label="Filter records"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setIndex(0);
                  }}
                >
                  <option value="">All records</option>
                  {opts.map((s) => (
                    <option key={s} value={s}>
                      {optionLabel(s)}
                    </option>
                  ))}
                </select>
              )}
              {table === "appointments" && (
                <div className="segmented" role="group" aria-label="Schedule layout" data-tour="schedule-layout">
                  <button type="button" aria-pressed={scheduleView === "agenda"} onClick={() => setScheduleView("agenda")}>
                    <CalendarDays /> Agenda
                  </button>
                  <button type="button" aria-pressed={scheduleView === "table"} onClick={() => setScheduleView("table")}>
                    <LayoutList /> Table
                  </button>
                </div>
              )}
              <span className="count">
                {rows.length} {rows.length === 1 ? "record" : "records"}
              </span>
            </div>
            {table === "appointments" && (
              <>
                <div className="toolbar">
                  <div className="cal-controls" data-tour="schedule-date-nav">
                    <button type="button" className="icon-btn" aria-label="Previous period" onClick={() => shiftDate(-days)}>
                      <ChevronLeft />
                    </button>
                    <button type="button" onClick={() => setDate(dateInBusiness(new Date()))}>
                      Today
                    </button>
                    <button type="button" className="icon-btn" aria-label="Next period" onClick={() => shiftDate(days)}>
                      <ChevronRight />
                    </button>
                    <input
                      aria-label="Calendar date"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value || day())}
                    />
                    <span className="cal-range">
                      {days === 1
                        ? prettyDay(date, { weekday: "long", day: "numeric", month: "long" })
                        : prettyDay(rangeDays[0], { day: "numeric", month: "short" }) +
                          " – " +
                          prettyDay(rangeDays.at(-1)!, { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                  </div>
                  <div className="segmented" role="group" aria-label="Calendar view" style={{ marginLeft: "auto" }} data-tour="schedule-span">
                    <button type="button" aria-pressed={days === 1} onClick={() => setDays(1)}>
                      Day view
                    </button>
                    <button type="button" aria-pressed={days === 7} onClick={() => setDays(7)}>
                      Week view
                    </button>
                  </div>
                </div>
                <div className="team-strip" aria-label="Technician availability" data-tour="schedule-team">
                  {data.tables.employees
                    .filter((e) => e.is_active !== false)
                    .map((e) => (
                      <span className="team-member" key={e.id}>
                        <Avatar name={display(e)} size="sm" />
                        <b>{display(e)}</b>
                        {e.availability_status != null && <Badge value={String(e.availability_status)} />}
                      </span>
                    ))}
                  {!data.tables.employees.length && <small>No employees yet.</small>}
                </div>
              </>
            )}
            {table === "appointments" && scheduleView === "agenda" ? (
              <div data-tour="schedule-agenda">{agenda}</div>
            ) : (
              <>
                <div data-tour="list-table">{table_}</div>
                {rows.length > 0 && <Pager tour="list-pager" index={index} total={rows.length} size={15} onChange={setIndex} />}
              </>
            )}
          </section>
        </>
      )}
      {row && !op && !tutorial && (
        <Detail
          key={table + ":" + row.id}
          unavailable={() => {
            tourRecord.current = null;
            setRow(undefined);
            notify("That record is no longer available. It may have been removed.");
          }}
          table={table}
          row={data.tables[table]?.find((r) => r.id === row.id) || row}
          data={data}
          close={() => {
            tourRecord.current = null;
            setRow(undefined);
          }}
          act={setOp}
        />
      )}
      {tutorial && !op && (
        <BusinessForm key={"tutorial:" + tutorial.kind} op={tutorial} data={data} close={() => setTutorial(undefined)} saved={() => setTutorial(undefined)} />
      )}
      {op && (
        <BusinessForm
          key={op.path + op.label}
          op={op}
          data={data}
          close={() => setOp(undefined)}
          saved={() => {
            setOp(undefined);
            setRow(undefined);
            notify("Saved successfully");
            refresh(op.path);
          }}
        />
      )}
    </div>
  );
}

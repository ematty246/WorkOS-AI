import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  Mail,
  MapPin,
  Phone,
  Printer,
  Receipt,
  Send,
  ThumbsDown,
  UserRound,
  Wallet,
  Wrench,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AlertBox, Avatar, Badge, Callout, Empty, ErrorState, Head, Meter, Modal, PageSkeleton, SearchInput, humanize } from "../components/ui";
import { ApiError, request } from "../services/http";
import { title } from "../services/business";
import { useSession } from "../services/session-context";
import { usePollTask } from "../hooks/usePolling";
import { MalformedResponseError, classify, isAbort, isPlainObject, pollGet } from "../services/polling";
import { share } from "../services/resource-cache";
import { useSync } from "../services/sync-context";
import { minutesLabel } from "../components/format";

type Value = string | number | boolean | null | Row | Row[];
interface Row {
  [key: string]: Value;
}
interface List {
  items: Row[];
}
const areas = ["services", "service-requests", "jobs", "quotations", "invoices"];
const label = (r: Row) =>
  String(
    r.invoice_number ||
      r.quotation_number ||
      r.title ||
      r.service_name ||
      r.name ||
      r.request_code ||
      r.job_code ||
      "Details",
  );
const link = (area: string, r: Row) => "/customer/" + area + "/" + r.id;
const documentStatuses: Record<string, string[]> = {
  quotations: ["sent", "accepted", "rejected", "expired", "cancelled"],
  invoices: ["issued", "pending", "partially_paid", "paid", "overdue", "cancelled"],
};
function visible(area: string, row: Row) {
  return !documentStatuses[area] || documentStatuses[area].includes(String(row.status));
}
function renderValue(k: string, v: Value, currency: string): string {
  if (v == null) return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v))
    return new Date(v).toLocaleString("en-IN", {
      timeZone: "UTC",
      timeZoneName: "short",
    });
  if (/amount|price|subtotal|balance|estimated_tax|estimated_total|line_total/.test(k) && !isNaN(Number(v)))
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
    }).format(Number(v));
  return String(v).replaceAll("_", " ");
}

/* ------------------------------------------------------------------ */
/* Presentation helpers (display only)                                 */
/* ------------------------------------------------------------------ */

const AREA_META: Record<string, { icon: LucideIcon; sub: string; empty: string }> = {
  services: { icon: Wrench, sub: "Choose a service to see details and request a visit. Prices are estimates.", empty: "No services are available right now." },
  "service-requests": { icon: ClipboardList, sub: "Requests you have submitted and their current status.", empty: "You have not requested a service yet." },
  jobs: { icon: BriefcaseBusiness, sub: "Follow the progress of your service jobs.", empty: "No jobs yet. Jobs appear once a request is approved." },
  quotations: { icon: FileText, sub: "Price quotations from your service provider.", empty: "No quotations yet." },
  invoices: { icon: Receipt, sub: "Your invoices, payments and outstanding balances.", empty: "No invoices yet." },
  appointments: { icon: CalendarClock, sub: "", empty: "No appointments for your active jobs." },
};

/** Timestamp in the business timezone when known, else the original UTC rendering. */
function when(v: Value, zone: string | undefined, currency: string, withTime = true) {
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\d/.test(v)) return renderValue("", v, currency);
  if (!zone || !/T/.test(v)) {
    if (/^\d{4}-\d\d-\d\d$/.test(v))
      return new Date(v + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    return renderValue("", v, currency);
  }
  try {
    return new Date(v).toLocaleString("en-IN", {
      timeZone: zone,
      day: "numeric",
      month: "short",
      year: "numeric",
      ...(withTime ? { hour: "numeric", minute: "2-digit", timeZoneName: "short" } : {}),
    });
  } catch {
    return renderValue("", v, currency);
  }
}

const JOURNEY = ["pending", "approved", "assigned", "scheduled", "in_progress", "completed"];

function rowMeta(key: string, r: Row, currency: string, zone?: string): string {
  const parts: string[] = [];
  const date =
    r.scheduled_start ?? r.preferred_start_at ?? r.due_date ?? r.valid_until ?? r.issue_date ?? r.created_at ?? null;
  if (date) parts.push(when(date, zone, currency, key === "appointments" || key === "service-requests"));
  if (key === "invoices" && r.balance_due != null && Number(r.balance_due) > 0)
    parts.push(renderValue("balance_due", r.balance_due, currency) + " due");
  else if (r.total_amount != null) parts.push(renderValue("total_amount", r.total_amount, currency));
  if (r.job_code && key !== "jobs") parts.push(String(r.job_code));
  return parts.join(" · ");
}

function Facts({ row, currency, exclude = [] }: { row: Row; currency: string; exclude?: string[] }) {
  const scalars = Object.entries(row).filter(
    ([k, v]) => k !== "id" && !k.endsWith("_id") && v != null && typeof v !== "object" && !exclude.includes(k),
  );
  return (
    <>
      {scalars.length > 0 && (
        <dl className="dl">
          {scalars.map(([k, v]) => (
            <div key={k}>
              <dt>{title(k)}</dt>
              <dd>{k === "status" ? <Badge value={String(v)} /> : renderValue(k, v, currency)}</dd>
            </div>
          ))}
        </dl>
      )}
      {Object.entries(row)
        .filter(([k, v]) => v && typeof v === "object" && !exclude.includes(k))
        .map(([k, v]) => (
          <section key={k} className="detail-section">
            <div className="section-head">
              <h3>{title(k)}</h3>
            </div>
            {(Array.isArray(v) ? v : [v as Row]).map((r, i) => (
              <div className="subrecord" key={String(r.id || i)}>
                <Facts row={r} currency={currency} />
              </div>
            ))}
            {Array.isArray(v) && !v.length && <p className="list-empty">No records yet.</p>}
          </section>
        ))}
    </>
  );
}

function itemsOf(row: Row): [string, Row[]] | null {
  for (const [k, v] of Object.entries(row))
    if (Array.isArray(v) && /items$/.test(k)) return [k, v];
  return null;
}

/** Quotation / invoice rendered as a readable document. */
function CustomerDocument({
  area,
  row,
  currency,
  business,
  zone,
}: {
  area: "quotations" | "invoices";
  row: Row;
  currency: string;
  business?: Row;
  zone?: string;
}) {
  const items = itemsOf(row)?.[1] ?? [];
  const m = (v: Value) => renderValue("amount", v, currency);
  const dates = ["issue_date", "invoice_date", "quotation_date", "valid_until", "due_date", "sent_at", "issued_at"].filter(
    (k) => row[k] != null,
  );
  return (
    <article className="doc print-area" aria-label={area === "invoices" ? "Invoice" : "Quotation"}>
      <header className="doc-head">
        <div>
          <div className="doc-type">{area === "invoices" ? "Invoice" : "Quotation"}</div>
          <h3>{label(row)}</h3>
          {row.status != null && (
            <div style={{ marginTop: 6 }}>
              <Badge value={String(row.status)} />
            </div>
          )}
        </div>
        {business && (
          <div className="doc-org">
            <b>{String(business.name ?? "")}</b>
            <small>{[business.address, business.city].filter(Boolean).map(String).join(", ")}</small>
            {(business.phone || business.email) && (
              <small style={{ display: "block" }}>{[business.phone, business.email].filter(Boolean).map(String).join(" · ")}</small>
            )}
          </div>
        )}
      </header>
      {dates.length > 0 && (
        <div className="doc-meta">
          {dates.slice(0, 4).map((k) => (
            <div key={k}>
              <span>{title(k)}</span>
              <b>{when(row[k], zone, currency, false)}</b>
            </div>
          ))}
        </div>
      )}
      {items.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th className="right">Qty</th>
                <th className="right">Unit price</th>
                <th className="right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r, i) => (
                <tr key={String(r.id ?? i)}>
                  <td>
                    <span className="cell-main">
                      <b style={{ fontWeight: 550, color: "var(--text)" }}>{String(r.item_name ?? r.title ?? "Item")}</b>
                      {r.item_type != null && <small>{humanize(String(r.item_type))}</small>}
                    </span>
                  </td>
                  <td className="right tabular">{String(r.quantity ?? "—")}</td>
                  <td className="right money">{m(r.unit_price)}</td>
                  <td className="right money">{r.line_total != null ? m(r.line_total) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="doc-totals">
        <div>
          {[
            ["subtotal", "Subtotal"],
            ["discount_amount", "Discount"],
            ["tax_amount", "Tax"],
          ]
            .filter(([k]) => row[k] != null)
            .map(([k, l]) => (
              <div className="kv" key={k}>
                <span>{l}</span>
                <b>{m(row[k])}</b>
              </div>
            ))}
          {row.total_amount != null && (
            <div className="kv total">
              <span>Total</span>
              <b>{m(row.total_amount)}</b>
            </div>
          )}
          {row.amount_paid != null && (
            <div className="kv">
              <span>Amount paid</span>
              <b>{m(row.amount_paid)}</b>
            </div>
          )}
          {row.balance_due != null && (
            <div className="kv due">
              <span>Outstanding</span>
              <b>{m(row.balance_due)}</b>
            </div>
          )}
        </div>
      </div>
      {(row.notes || row.terms_and_conditions) && (
        <div className="doc-notes">
          {row.notes && (
            <div>
              <h4>Notes</h4>
              <p>{String(row.notes)}</p>
            </div>
          )}
          {row.terms_and_conditions && (
            <div>
              <h4>Terms and conditions</h4>
              <p>{String(row.terms_and_conditions)}</p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

class DocumentUnavailableError extends Error {}

interface CustomerSnapshot {
  business: Row;
  tables: Record<string, Row[]>;
  detail: Row | undefined;
}

/**
 * Loads what one customer portal screen shows, through the existing authorised
 * customer endpoints only (unchanged request set and visibility rules).
 */
async function loadCustomerScreen(area: string, id: string | undefined, signal: AbortSignal): Promise<CustomerSnapshot> {
  const get = async <T,>(path: string) => {
    const value = await pollGet<T>("customer/" + path, signal);
    if (!isPlainObject(value)) throw new MalformedResponseError(path);
    return value;
  };
  const list = async (path: string) => {
    const value = await get<List>(path);
    if (!Array.isArray(value.items)) throw new MalformedResponseError(path);
    return value.items;
  };
  const tables: Record<string, Row[]> = {};
  const collections =
    area === "overview"
      ? areas.filter((a) => a !== "services")
      : areas.includes(area) && !id
        ? [area]
        : [];
  const [business, profile] = await Promise.all([get<Row>("business"), get<Row>("profile")]);
  tables.business = [business];
  tables.profile = [profile];
  await Promise.all(
    collections.map(async (k) => {
      tables[k] = (await list(k)).filter((r) => visible(k, r));
    }),
  );
  let detail: Row | undefined;
  if (id) {
    const path = area + "/" + id;
    detail = await get<Row>(path);
    // Drafts and other non-customer documents are never shown, even if returned.
    if (!visible(area, detail)) throw new DocumentUnavailableError("Document unavailable.");
    const related =
      area === "jobs"
        ? ["timeline", "appointments", "technicians"]
        : area === "invoices"
          ? ["payments"]
          : [];
    const extra = await Promise.all(related.map(async (k) => [k, await list(path + "/" + k)]));
    if (area === "jobs" && detail.service_id) {
      try {
        const service = await get<Row>("services/" + detail.service_id);
        detail.service_name = service.name;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
      }
    }
    detail = { ...detail, ...Object.fromEntries(extra) };
  } else if (area === "overview") {
    const active = tables.jobs.filter((r) => !["cancelled", "completed"].includes(String(r.status)));
    tables.appointments = (await Promise.all(active.map((r) => list("jobs/" + r.id + "/appointments")))).flat();
  }
  return { business, tables, detail };
}

const CUSTOMER_NOTICES: Record<string, (r: Row, before: string | undefined) => string | null> = {
  "service-requests": (r, before) =>
    before !== undefined && ["approved", "rejected"].includes(String(r.status))
      ? "Your service request " + label(r) + " was " + r.status
      : null,
  jobs: (r, before) =>
    before === undefined
      ? "New job " + label(r) + " created"
      : "Job " + label(r) + " is now " + humanize(String(r.status)).toLowerCase(),
  quotations: (r, before) => (before === undefined && r.status === "sent" ? "New quotation " + label(r) + " to review" : null),
  invoices: (r, before) =>
    before === undefined
      ? "New invoice " + label(r)
      : r.status === "paid"
        ? "Invoice " + label(r) + " is fully paid"
        : null,
};

export function Customer({
  area,
  id,
  refresh,
  identity,
}: {
  area: string;
  id?: string;
  refresh: () => void;
  identity: (name: string) => void;
}) {
  const [data, setData] = useState<Record<string, Row[]>>({});
  const [record, setRecord] = useState<Row>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState("");
  const [actionError, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, search] = useState("");
  const [message, notify] = useState("");
  const lock = useRef(false);
  const nav = useNavigate();
  const { engine } = useSync();
  /** Record status when the open confirmation was started (to warn if it changes meanwhile). */
  const [actionStatus, setActionStatus] = useState<string>();
  const loadedRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  /* Initial load, then silent background synchronisation of this screen every 5 s
   * (and immediately after this customer's own actions). The skeleton is shown only
   * until the first successful load; later failures keep the current screen. */
  usePollTask("customer:" + area + "/" + (id ?? ""), async (signal) => {
    try {
      const next = await loadCustomerScreen(area, id, signal);
      if (!mountedRef.current) return;
      identity(String(next.business.name));
      setData((prev) => share(prev, next.tables));
      setRecord((prev) => share(prev, next.detail));
      setError("");
      setLoading(false);
      loadedRef.current = true;
      for (const [k, describe] of Object.entries(CUSTOMER_NOTICES))
        if (next.tables[k]) engine.observe("customer:" + k, next.tables[k] as (Row & { id: string })[], describe);
    } catch (e) {
      if (!mountedRef.current || isAbort(e)) throw e;
      const kind = classify(e).kind;
      const gone = e instanceof DocumentUnavailableError || (!!id && (kind === "not_found" || kind === "forbidden"));
      if (gone) {
        // Deleted, withdrawn or no longer authorised: stop displaying it.
        setRecord(undefined);
        setError(loadedRef.current ? "This document is no longer available." : (e as Error).message);
        setLoading(false);
        if (loadedRef.current) return;
      } else if (!loadedRef.current) {
        setError((e as Error).message);
        setLoading(false);
      }
      throw e;
    }
  });
  const currency = String(data.business?.[0]?.currency || "INR");
  const user = useSession();
  if (error) return <ErrorState title="Could not load your portal" message={error} retry={refresh} />;
  if (loading) return <PageSkeleton label="Loading customer workspace…" />;
  const open = (v: string) => {
    setAction(v);
    setActionStatus(record?.status != null ? String(record.status) : undefined);
    fail("");
  };
  // Background synchronisation showed the record changed while a confirmation was open.
  const changedMeanwhile =
    !!action && action !== "request" && actionStatus !== undefined && String(record?.status ?? "") !== actionStatus;
  const actionStillValid =
    !changedMeanwhile ||
    (area === "quotations" && ["accept", "reject"].includes(action) ? record?.status === "sent" : true) &&
      (action === "cancel" ? record?.status === "pending" : true);
  const business = data.business?.[0];
  const profile = data.profile?.[0];
  const zone = business?.timezone ? String(business.timezone) : undefined;

  function cards(key: string, items: Row[], emptyText?: string) {
    const meta = AREA_META[key];
    return items.length ? (
      <div className="c-list">
        {items.map((r, i) => {
          const inner = (
            <>
              <span className="row-icon brand" aria-hidden="true">
                {meta ? <meta.icon /> : <FileText />}
              </span>
              <span className="row-main">
                <b>{label(r)}</b>
                <small>{rowMeta(key, r, currency, zone)}</small>
              </span>
              <span className="row-end">
                {r.status ? (
                  <Badge value={String(r.status)} />
                ) : (
                  renderValue("estimated_total", r.estimated_total, currency)
                )}
                {key !== "appointments" && <ChevronRight className="chev-icon" aria-hidden="true" />}
              </span>
            </>
          );
          return key === "appointments" ? (
            <div className="row-item" key={String(r.id || i)}>
              {inner}
            </div>
          ) : (
            <Link className="row-item" key={String(r.id || i)} to={link(key, r)}>
              {inner}
            </Link>
          );
        })}
      </div>
    ) : (
      <Empty compact icon={meta?.icon} title={emptyText ?? meta?.empty ?? "Nothing here yet"} />
    );
  }

  /* -------------------------------- detail -------------------------------- */
  let detailBody: ReactNode = null;
  let featured: string[] = [];
  if (record) {
    if (area === "jobs") {
      const status = String(record.status);
      const halted = ["awaiting_approval", "cancelled", "on_hold"].includes(status);
      const steps = halted ? [status] : JOURNEY;
      const position = steps.indexOf(status);
      const technicians = (record.technicians as Row[] | undefined) ?? [];
      const appointments = (record.appointments as Row[] | undefined) ?? [];
      const timeline = (record.timeline as Row[] | undefined) ?? [];
      featured = ["technicians", "appointments", "timeline"];
      detailBody = (
        <>
          <section className="panel panel-pad">
            <div className="section-head" style={{ marginBottom: 14 }}>
              <h3>Job progress</h3>
              <Badge value={status} />
            </div>
            {halted ? (
              <Callout
                tone={status === "cancelled" ? "danger" : "warn"}
                icon={status === "cancelled" ? XCircle : Clock3}
                title={status === "cancelled" ? "This job was cancelled" : humanize(status)}
              >
                {status === "on_hold"
                  ? "Work is paused. Your service provider will update you."
                  : status === "awaiting_approval"
                    ? "Your job is waiting for approval from the service provider."
                    : "Contact your service provider if you have questions."}
              </Callout>
            ) : (
              <ol className="stepper progress-track" aria-label="Job progress">
                {steps.map((s, i) => {
                  const state = i < position || status === "completed" ? "done" : i === position ? "current" : "";
                  return (
                    <li key={s} className={state} aria-current={s === record.status ? "step" : undefined}>
                      <span className="dot" aria-hidden="true">
                        {state === "done" && <Check />}
                      </span>
                      <span>{title(s)}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          <div className="c-grid-2">
            <section className="panel">
              <header className="panel-head">
                <h2>
                  <UserRound /> Your technician{technicians.length === 1 ? "" : "s"}
                </h2>
              </header>
              <div className="panel-body">
                {technicians.length ? (
                  <div className="stack">
                    {technicians.map((t, i) => (
                      <span className="person" key={String(t.id || i)}>
                        <Avatar name={label(t) === "Details" ? String(t.full_name ?? "Technician") : label(t)} />
                        <span>
                          <b style={{ fontWeight: 600 }}>{String(t.full_name ?? t.name ?? "Technician")}</b>
                          <small>
                            {[t.role, t.assignment_role, t.phone].filter(Boolean).map((x) => humanize(String(x))).join(" · ")}
                          </small>
                        </span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="muted">A technician has not been assigned yet.</p>
                )}
              </div>
            </section>
            <section className="panel">
              <header className="panel-head">
                <h2>
                  <CalendarDays /> Appointments
                </h2>
              </header>
              <div className="panel-body">
                {appointments.length ? (
                  <div className="stack">
                    {appointments.map((a, i) => (
                      <div className="kv" key={String(a.id || i)}>
                        <span>
                          <b style={{ color: "var(--text)", fontWeight: 600 }}>{when(a.scheduled_start, zone, currency)}</b>
                          {a.scheduled_end != null && <small style={{ display: "block" }}>Until {when(a.scheduled_end, zone, currency)}</small>}
                        </span>
                        {a.status != null && <Badge value={String(a.status)} />}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted">No appointment has been scheduled yet.</p>
                )}
              </div>
            </section>
          </div>
          <section className="panel">
            <header className="panel-head">
              <h2>
                <Clock3 /> Updates
              </h2>
            </header>
            <div className="panel-body">
              {timeline.length ? (
                <ol className="timeline">
                  {timeline.map((t, i) => (
                    <li key={String(t.id || i)}>
                      <span className="t-dot" aria-hidden="true">
                        <CheckCircle2 />
                      </span>
                      <span className="t-body">
                        <b>{String(t.message ?? t.title ?? (t.status ? humanize(String(t.status)) : "Update"))}</b>
                        <small>
                          {[t.created_at ? when(t.created_at, zone, currency) : null, t.progress_percentage != null ? t.progress_percentage + "%" : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">No updates yet.</p>
              )}
            </div>
          </section>
        </>
      );
    } else if (area === "quotations" || area === "invoices") {
      const items = itemsOf(record);
      if (items) featured = [items[0]];
      const total = Number(record.total_amount);
      const bal = Number(record.balance_due);
      const payments = (record.payments as Row[] | undefined) ?? [];
      if (area === "invoices") featured.push("payments");
      detailBody = (
        <>
          {area === "quotations" && record.status === "sent" && (
            <Callout tone="brand" icon={Send} title="Your response is needed">
              Review the price breakdown below, then accept or reject this quotation.
            </Callout>
          )}
          {area === "invoices" && Number.isFinite(total) && Number.isFinite(bal) && total > 0 && (
            <section className="panel panel-pad">
              <div className="pay-progress" style={{ border: 0, padding: 0, background: "none" }}>
                <div className="pp-row">
                  <span>
                    Paid <b>{renderValue("amount", total - bal, currency)}</b>
                  </span>
                  <span>
                    Outstanding <b>{renderValue("balance_due", bal, currency)}</b>
                  </span>
                </div>
                <Meter value={total - bal} max={total} tone={bal <= 0 ? "ok" : undefined} large label="Payment progress" />
                <div className="pp-row">
                  <span>{Math.round(((total - bal) / total) * 100)}% paid</span>
                  <span>
                    Total <b>{renderValue("total_amount", total, currency)}</b>
                  </span>
                </div>
              </div>
            </section>
          )}
          <CustomerDocument area={area} row={record} currency={currency} business={business} zone={zone} />
          {area === "invoices" && (
            <section className="panel">
              <header className="panel-head">
                <h2>
                  <Wallet /> Payment history
                </h2>
              </header>
              {payments.length ? (
                <div className="c-list">
                  {payments.map((p, i) => (
                    <div className="row-item" key={String(p.id || i)}>
                      <span className="row-icon ok" aria-hidden="true">
                        <CheckCircle2 />
                      </span>
                      <span className="row-main">
                        <b>{renderValue("amount", p.amount, currency)}</b>
                        <small>
                          {[p.payment_date ? when(p.payment_date, zone, currency, false) : null, p.payment_method ? humanize(String(p.payment_method)) : null, p.payment_number]
                            .filter(Boolean)
                            .map(String)
                            .join(" · ")}
                        </small>
                      </span>
                      {p.status != null && <Badge value={String(p.status)} />}
                    </div>
                  ))}
                </div>
              ) : (
                <Empty compact icon={Wallet} title="No payments recorded yet" />
              )}
            </section>
          )}
        </>
      );
    } else if (area === "services") {
      featured = ["name", "description"];
      detailBody = (
        <section className="panel c-service-hero">
          <div className="panel-body stack">
            <span className="c-service-icon" aria-hidden="true">
              <Wrench />
            </span>
            {record.description != null && <p className="c-lede">{String(record.description)}</p>}
            <div className="c-price-grid">
              {(
                [
                  ["base_price", "Base price"],
                  ["estimated_tax", "Estimated tax"],
                  ["estimated_total", "Estimated total"],
                ] as const
              )
                .filter(([k]) => record[k] != null)
                .map(([k, l]) => (
                  <div key={k} className={k === "estimated_total" ? "total" : undefined}>
                    <span>{l}</span>
                    <b>{renderValue(k, record[k], currency)}</b>
                  </div>
                ))}
              {record.estimated_duration_minutes != null && (
                <div>
                  <span>Typical duration</span>
                  <b>{minutesLabel(record.estimated_duration_minutes)}</b>
                </div>
              )}
            </div>
            <small>Prices are estimates. Your service provider confirms the final amount in a quotation.</small>
          </div>
        </section>
      );
    } else if (area === "service-requests") {
      detailBody =
        record.status === "pending" ? (
          <Callout tone="info" icon={Clock3} title="Waiting for review">
            Your service provider will review this request. You can cancel it while it is pending.
          </Callout>
        ) : null;
    }
  }

  /* -------------------------------- page -------------------------------- */
  const firstName = String(user.full_name || "").split(" ")[0];
  const meta = AREA_META[area];
  let page: ReactNode;
  if (record) {
    page = (
      <>
        <Link to={"/customer/" + area} className="c-back no-print">
          <ArrowLeft aria-hidden="true" /> Back to {title(area).toLowerCase()}
        </Link>
        <div className="page-head">
          <div>
            <div className="eyebrow">
              {meta && <meta.icon aria-hidden="true" />}
              {title(area).replace(/s$/, "")}
            </div>
            <h1 className="hstack">
              {label(record)}
              {record.status != null && <Badge value={String(record.status)} />}
            </h1>
          </div>
          <div className="actions no-print">
            {area === "services" && (
              <button type="button" className="primary" onClick={() => open("request")}>
                <CalendarClock /> Request service
              </button>
            )}
            {area === "service-requests" && record.status === "pending" && (
              <button type="button" className="danger-outline" onClick={() => open("cancel")}>
                <XCircle /> Cancel request
              </button>
            )}
            {area === "quotations" && record.status === "sent" && (
              <>
                <button type="button" className="success-btn" onClick={() => open("accept")}>
                  <Check /> Accept quotation
                </button>
                <button type="button" className="danger-outline" onClick={() => open("reject")}>
                  <ThumbsDown /> Reject quotation
                </button>
              </>
            )}
            {area === "invoices" && (
              <button type="button" onClick={() => window.print()}>
                <Printer /> Print invoice
              </button>
            )}
          </div>
        </div>
        {message && (
          <p className="callout success" role="status">
            <CheckCircle2 aria-hidden="true" />
            {message}
          </p>
        )}
        {detailBody}
        <section className="panel no-print-if-doc">
          <header className="panel-head">
            <h2>Details</h2>
          </header>
          <div className="panel-body">
            <Facts row={record} currency={currency} exclude={featured} />
          </div>
        </section>
      </>
    );
  } else if (area === "profile") {
    page = (
      <>
        <Head title="Your profile" sub="Your account details and the business you are registered with." />
        <div className="c-grid-2">
          <section className="panel">
            <div className="panel-body stack">
              <span className="person">
                <Avatar name={String(profile?.full_name ?? user.full_name ?? "")} size="lg" />
                <span>
                  <b style={{ fontSize: 16, fontWeight: 650 }}>{String(profile?.full_name ?? user.full_name ?? "")}</b>
                  <small>Customer account</small>
                </span>
              </span>
              <div className="hstack">
                {profile?.phone != null && (
                  <span className="tag">
                    <Phone aria-hidden="true" />
                    {String(profile.phone)}
                  </span>
                )}
                {(profile?.email ?? user.email) && (
                  <span className="tag">
                    <Mail aria-hidden="true" />
                    {String(profile?.email ?? user.email)}
                  </span>
                )}
                {profile?.city != null && (
                  <span className="tag">
                    <MapPin aria-hidden="true" />
                    {String(profile.city)}
                  </span>
                )}
              </div>
              <Facts row={data.profile[0]} currency={currency} />
            </div>
          </section>
          <section className="panel">
            <header className="panel-head">
              <h2>
                <Building2 /> Your service provider
              </h2>
            </header>
            <div className="panel-body">
              <Facts row={data.business[0]} currency={currency} />
            </div>
          </section>
        </div>
      </>
    );
  } else if (area === "overview") {
    const lists = ["service-requests", "jobs", "quotations", "appointments", "invoices"].map((k) => {
      const items = (data[k] || []).filter((r) =>
        k === "invoices"
          ? Number(r.balance_due) > 0
          : k === "jobs"
            ? !["completed", "cancelled"].includes(String(r.status))
            : true,
      );
      return [k, items] as const;
    });
    const get = (k: string) => lists.find(([x]) => x === k)![1];
    const outstanding = get("invoices").reduce((a, r) => a + (Number(r.balance_due) || 0), 0);
    const toReview = get("quotations").filter((q) => q.status === "sent").length;
    page = (
      <>
        <section className="c-hero">
          <div>
            <p className="c-hero-kicker">{String(business?.name ?? "")}</p>
            <h1>{firstName ? "Hello, " + firstName : "Your service overview"}</h1>
            <p>Track your service requests, jobs, quotations and invoices in one place.</p>
          </div>
          <Link className="btn primary c-hero-cta" to="/customer/services">
            Browse services <ArrowRight />
          </Link>
        </section>
        <div className="c-stats">
          <Link className="c-stat" to="/customer/service-requests">
            <ClipboardList aria-hidden="true" />
            <strong>{get("service-requests").length}</strong>
            <span>Service requests</span>
          </Link>
          <Link className="c-stat" to="/customer/jobs">
            <BriefcaseBusiness aria-hidden="true" />
            <strong>{get("jobs").length}</strong>
            <span>Active jobs</span>
          </Link>
          <Link className={"c-stat" + (toReview ? " attention" : "")} to="/customer/quotations">
            <FileText aria-hidden="true" />
            <strong>{toReview}</strong>
            <span>Quotations to review</span>
          </Link>
          <Link className={"c-stat" + (outstanding > 0 ? " attention" : "")} to="/customer/invoices">
            <Wallet aria-hidden="true" />
            <strong>{renderValue("balance_due", outstanding, currency)}</strong>
            <span>Outstanding</span>
          </Link>
        </div>
        <div className="c-grid-2">
          {lists.map(([k, items]) => {
            const Icon = AREA_META[k]?.icon ?? FileText;
            return (
              <section key={k} className="panel">
                <header className="panel-head">
                  <h2>
                    <Icon />
                    {k === "invoices" ? "Outstanding invoices" : k === "jobs" ? "Active jobs" : k === "appointments" ? "Appointments" : title(k)}
                    <span className="badge gray">{items.length}</span>
                  </h2>
                  {k !== "appointments" && (
                    <Link to={"/customer/" + k}>
                      View all <ChevronRight size={14} />
                    </Link>
                  )}
                </header>
                {cards(k, items.slice(0, 5))}
              </section>
            );
          })}
        </div>
      </>
    );
  } else if (area === "services") {
    const list = (data[area] || []).filter((r) => label(r).toLowerCase().includes(query.toLowerCase()));
    page = (
      <>
        <Head title="Services" sub={meta.sub}>
          <SearchInput placeholder="Search services" value={query} onChange={search} />
        </Head>
        {list.length ? (
          <div className="c-services">
            {list.map((r, i) => (
              <Link className="c-service" key={String(r.id || i)} to={link(area, r)}>
                <span className="c-service-icon" aria-hidden="true">
                  <Wrench />
                </span>
                <b>{label(r)}</b>
                {r.description != null && <p>{String(r.description)}</p>}
                <span className="c-service-foot">
                  <span>
                    <small>Estimated price</small>
                    <strong>
                      {r.estimated_total != null
                        ? renderValue("estimated_total", r.estimated_total, currency)
                        : r.base_price != null
                          ? renderValue("base_price", r.base_price, currency)
                          : "On quotation"}
                    </strong>
                  </span>
                  {r.estimated_duration_minutes != null && (
                    <span className="tag">
                      <Clock3 aria-hidden="true" />
                      {minutesLabel(r.estimated_duration_minutes)}
                    </span>
                  )}
                </span>
                <span className="c-service-cta">
                  View & request <ArrowRight aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <section className="panel">
            <Empty icon={Wrench} title={query ? "No matching services" : meta.empty} />
          </section>
        )}
      </>
    );
  } else {
    const list = (data[area] || []).filter((r) => label(r).toLowerCase().includes(query.toLowerCase()));
    page = (
      <>
        <Head title={title(area)} sub={meta?.sub ?? String(business?.name || "")}>
          {area === "service-requests" && (
            <Link className="btn primary" to="/customer/services">
              <CalendarClock /> New request
            </Link>
          )}
        </Head>
        {message && (
          <p className="callout success" role="status">
            <CheckCircle2 aria-hidden="true" />
            {message}
          </p>
        )}
        <section className="panel">
          <div className="toolbar">
            <SearchInput placeholder={"Search " + title(area).toLowerCase()} value={query} onChange={search} />
            <span className="count">{list.length} shown</span>
          </div>
          {cards(area, list, query ? "No matching records" : undefined)}
        </section>
      </>
    );
  }

  return (
    <div className={"page c-page" + (record && (area === "invoices" || area === "quotations") ? " has-doc" : "")}>
      {page}
      {action && (
        <Modal
          size={action === "request" ? undefined : "sm"}
          icon={action === "request" ? CalendarClock : action === "accept" ? CheckCircle2 : XCircle}
          iconTone={action === "accept" ? "success" : action === "request" ? undefined : "danger"}
          subtitle={record ? label(record) : undefined}
          title={action === "request" ? "Request service" : title(action) + " " + (area === "quotations" ? "quotation" : "request")}
          close={() => {
            if (!lock.current) setAction("");
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (lock.current) return;
              const values = Object.fromEntries(
                new FormData(e.currentTarget),
              ) as Record<string, string>;
              let path = area + "/" + id + "/" + action;
              if (action === "request") {
                path = "service-requests";
                values.service_id = id!;
                if (values.preferred_start_at) {
                  const date = new Date(values.preferred_start_at);
                  if (date.getTime() <= Date.now()) {
                    fail("Choose a future appointment time.");
                    return;
                  }
                  values.preferred_start_at = date.toISOString();
                }
              }
              lock.current = true;
              setBusy(true);
              fail("");
              try {
                await request(
                  "customer/" + path,
                  "POST",
                  Object.keys(values).length
                    ? Object.fromEntries(
                        Object.entries(values).filter(([, v]) => v.trim()),
                      )
                    : undefined,
                );
                setAction("");
                notify("Saved successfully.");
                refresh();
                if (action === "request") nav("/customer/service-requests");
              } catch (err) {
                fail((err as Error).message);
              } finally {
                lock.current = false;
                setBusy(false);
              }
            }}
            className="modal-form"
          >
            <div className="modal-body">
              {action === "request" ? (
                <>
                  <p className="muted">Tell us what needs attention. Your service provider reviews the request and confirms the appointment.</p>
                  <div className="fields">
                    {["description", "service_address", "city", "postal_code", "preferred_start_at", "customer_notes"].map((k) => {
                      const required = ["description", "service_address"].includes(k);
                      const long = k === "description" || k === "customer_notes";
                      const common = {
                        name: k,
                        required,
                        minLength: required ? 5 : undefined,
                        defaultValue: String(
                          (k === "service_address" ? data.profile[0].address : k === "city" ? data.profile[0].city : "") || "",
                        ),
                      };
                      return (
                        <label key={k} className={"field" + (long || k === "service_address" ? " full" : "")}>
                          <span className="field-label">
                            {k === "description" ? "Describe the problem" : k === "preferred_start_at" ? "Preferred appointment" : title(k)}
                            {required ? (
                              <span className="req" aria-hidden="true">
                                *
                              </span>
                            ) : (
                              <span className="opt">Optional</span>
                            )}
                          </span>
                          {long ? (
                            <textarea {...common} rows={3} placeholder={k === "description" ? "e.g. The AC is not cooling and makes a noise" : undefined} />
                          ) : (
                            <input {...common} type={k === "preferred_start_at" ? "datetime-local" : "text"} />
                          )}
                          {k === "preferred_start_at" && <span className="field-hint">Your local time. Choose a time in the future.</span>}
                        </label>
                      );
                    })}
                  </div>
                </>
              ) : action === "reject" ? (
                <>
                  <p className="confirm-summary consequence">
                    {area === "quotations"
                      ? "Let your service provider know why you are rejecting this quotation."
                      : "Let your service provider know why."}
                  </p>
                  <label className="field">
                    <span className="field-label">
                      Rejection reason
                      <span className="req" aria-hidden="true">
                        *
                      </span>
                    </span>
                    <textarea required minLength={5} maxLength={1000} name="rejection_reason" rows={4} />
                    <span className="field-hint">At least 5 characters.</span>
                  </label>
                </>
              ) : (
                <div className="confirm-summary">
                  <p className="consequence">
                    {action === "accept"
                      ? "You are accepting " + (record ? label(record) : "this quotation") +
                        (record?.total_amount != null ? " for " + renderValue("total_amount", record.total_amount, currency) : "") +
                        ". This confirms you agree to the quoted price."
                      : action === "cancel"
                        ? "Your service request " + (record ? label(record) : "") + " will be cancelled."
                        : "Confirm your decision for " + (record ? label(record) : "this record") + "?"}
                  </p>
                </div>
              )}
              {changedMeanwhile && (
                <Callout tone="warn" title="This was updated while you were reviewing it">
                  Its status is now {humanize(String(record?.status ?? "unavailable")).toLowerCase()}.
                  {actionStillValid ? " Check the details before confirming." : " This action is no longer available."}
                </Callout>
              )}
              {actionError && <AlertBox>{actionError}</AlertBox>}
            </div>
            <footer className="modal-foot">
              <button type="button" disabled={busy} onClick={() => setAction("")}>
                {action === "cancel" ? "Keep request" : "Back"}
              </button>
              <button className={action === "reject" || action === "cancel" ? "danger" : action === "accept" ? "success-btn" : "primary"} disabled={busy || !actionStillValid}>
                {busy && <span className="spinner sm" aria-hidden="true" />}
                {busy ? "Submitting…" : action === "request" ? "Submit request" : "Confirm " + action}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </div>
  );
}

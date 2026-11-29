import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { invoiceEligible } from "../services/workflow";
import { businessInstant, wallTime } from "../services/time";
import { ApiError, snapshot } from "../services/http";
import { AlertBox, Callout, Modal } from "./ui";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Check,
  CreditCard,
  FilePlus2,
  Package,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatMoney, formatNumber } from "./format";
import schema from "../services/forms.json";
import { display, request, target, title } from "../services/business";
import type {
  OrganizationInfo,
  RecordData,
  WorkspaceData,
} from "../services/business";
import { controller } from "../ai/actions/controller";
import type {
  FieldKind,
  FieldResult,
  FormFieldState,
  FormHandle,
  FormOutcome,
  FormState,
  LineInput,
} from "../ai/actions/controller";
import { hashOf, resolveValue } from "../ai/actions/forms";
import { GraduationCap } from "lucide-react";

interface Field {
  type: string;
  optional?: boolean;
  not_null?: boolean;
  choices?: string[];
}
type Fields = Record<string, Field>;
const fields: Record<string, Fields> = { ...schema };
const text = { type: "text", optional: true };
const uuid = { type: "uuid" };
const cash = { type: "numeric(12,2)" };
const documentFields: Fields = {
  job_id: uuid,
  discount_amount: { ...cash, optional: true },
  notes: text,
  terms_and_conditions: text,
};
Object.assign(fields, {
  quotations: {
    ...documentFields,
    valid_until: { type: "date", optional: true },
  },
  invoices: {
    ...documentFields,
    quotation_id: uuid,
    due_date: { type: "date" },
  },
  stock: { delta: { type: "numeric(12,3)" } },
  status: {
    status: {
      type: "text",
      choices: [
        "awaiting_approval",
        "approved",
        "scheduled",
        "assigned",
        "in_progress",
        "on_hold",
        "completed",
        "cancelled",
      ],
    },
    message: text,
  },
  payment: {
    amount: cash,
    payment_method: {
      type: "text",
      choices: [
        "cash",
        "upi",
        "bank_transfer",
        "credit_card",
        "debit_card",
        "cheque",
        "other",
      ],
    },
    transaction_reference: text,
    notes: text,
  },
  rejection: { rejection_reason: { type: "text" } },
  transition: {},
  confirm: {},
});
/** Field descriptors per operation kind (read-only view for the AI layer). */
export const formFields: Readonly<Record<string, Readonly<Fields>>> = fields;

export interface Operation {
  label: string;
  path: string;
  kind: string;
  method?: string;
  row?: RecordData | OrganizationInfo;
  context?: RecordData;
  initial?: Record<string, string>;
  /** Voice Guide preview: read-only, never submitted, not visible to the AI agent. */
  tutorial?: boolean;
}
type DraftLine = {
  item_type: string;
  item_name: string;
  quantity: string;
  unit_price: string;
  service_id?: string;
  inventory_id?: string;
};
const LINE_TYPES = ["service", "material", "labour", "transport", "other"];

/** Compares a server value with the opened value, tolerating number / timestamp formatting differences. */
function sameValue(a: unknown, b: unknown) {
  if (a === b) return true;
  if (a == null || b == null) return (a ?? "") === (b ?? "");
  if (typeof a === "object" || typeof b === "object") return JSON.stringify(a) === JSON.stringify(b);
  const x = String(a);
  const y = String(b);
  if (x === y) return true;
  if (x.trim() !== "" && y.trim() !== "" && !isNaN(Number(x)) && !isNaN(Number(y))) return Number(x) === Number(y);
  if (/^\d{4}-\d\d-\d\dT/.test(x) && /^\d{4}-\d\d-\d\dT/.test(y)) return Date.parse(x) === Date.parse(y);
  return false;
}

function inputType(k: string, f: Field) {
  return f.type.startsWith("numeric") || f.type === "integer"
    ? "number"
    : f.type.startsWith("timestamp")
      ? "datetime-local"
      : f.type === "date"
        ? "date"
        : k === "email"
          ? "email"
          : "text";
}

export function BusinessForm({
  op,
  data,
  close,
  saved,
}: {
  op: Operation;
  data: WorkspaceData;
  close: () => void;
  saved: () => void;
}) {
  const locked = useRef(false);
  /** True once this form reached a terminal outcome (saved or nothing to save). */
  const settled = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [formId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const descriptors = fields[op.kind] || {};

  /* Controlled values. Initial values follow exactly the previous defaultValue rules. */
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const [k, f] of Object.entries(descriptors)) {
      let value = String(
        op.row?.[k] ??
          op.initial?.[k] ??
          (op.kind === "appointments" && k === "status" ? "scheduled" : ""),
      );
      if (inputType(k, f) === "datetime-local" && value)
        value = wallTime(new Date(value), data.org.timezone);
      initial[k] = value;
    }
    initial.job_id ||= String(op.row?.job_id || op.initial?.job_id || "");
    initial.quotation_id ||= String(
      op.row?.quotation_id || op.initial?.quotation_id || "",
    );
    return initial;
  });
  const [aiFilled, setAiFilled] = useState<ReadonlySet<string>>(new Set());
  const [userEdited, setUserEdited] = useState<ReadonlySet<string>>(new Set());
  const [revision, setRevision] = useState(0);
  const [userRevision, setUserRevision] = useState(0);
  const [highlighted, setHighlighted] = useState(false);
  const [loadingEligible, setLoadingEligible] = useState(false);

  const job = values.job_id || "";
  const quote = values.quotation_id || "";
  const start = values.scheduled_start || "";
  const end = values.scheduled_end || "";
  const [eligible, setEligible] = useState<string[]>([]);
  const context = op.context;
  useEffect(() => {
    const controllerAbort = new AbortController();
    const get = (path: string) =>
      request<RecordData[]>(path, "GET", undefined, controllerAbort.signal);
    async function load() {
      // Tutorial previews make no requests at all, not even read-only ones.
      if (op.tutorial) return;
      if (op.kind === "job_assignments" && context) {
        setLoadingEligible(true);
        const skill = data.tables.services.find(
          (s) => s.id === context.service_id,
        )?.required_skill_id;
        const assigned = await get("jobs/" + context.id + "/assignments");
        const candidates = data.tables.employees.filter(
          (e) =>
            e.is_active &&
            e.availability_status === "available" &&
            !assigned.some((a) => a.employee_id === e.id),
        );
        const matches = await Promise.all(
          candidates.map(async (e) =>
            !skill ||
            (await get("employees/" + e.id + "/skills")).some(
              (s) => s.skill_id === skill,
            )
              ? e.id
              : "",
          ),
        );
        if (!controllerAbort.signal.aborted)
          setEligible(matches.filter(Boolean));
      } else if (
        op.kind === "appointments" &&
        job &&
        start &&
        end &&
        end > start
      ) {
        setLoadingEligible(true);
        const range = new URLSearchParams({
          start: businessInstant(start, data.org.timezone),
          end: businessInstant(end, data.org.timezone),
        });
        const [assigned, available] = await Promise.all([
          get("jobs/" + job + "/assignments"),
          get("schedule/availability?" + range),
        ]);
        if (!controllerAbort.signal.aborted)
          setEligible(
            available
              .filter((e) =>
                assigned.some(
                  (a) =>
                    a.employee_id === e.id &&
                    ["assigned", "accepted", "in_progress"].includes(
                      String(a.status),
                    ),
                ),
              )
              .map((e) => e.id),
          );
      }
    }
    void load()
      .catch((e) => {
        if (!controllerAbort.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controllerAbort.signal.aborted) setLoadingEligible(false);
      });
    return () => controllerAbort.abort();
    // Depends only on the workspace parts it reads, so background synchronisation of
    // unrelated records does not re-run these lookups (structurally shared arrays keep
    // their identity until their content changes).
  }, [op.kind, op.tutorial, context, data.tables.services, data.tables.employees, data.org.timezone, job, start, end]);

  /* ---------------- Server changes while editing (draft is never reset) ---------------- */
  // The draft above was initialised once from op.row and stays local. Here the latest
  // synchronised record is compared with the version the form was opened from, so the
  // owner is warned instead of another user's change being silently overwritten.
  const conflicts = (() => {
    if (op.tutorial || op.method !== "PATCH" || !op.row) return [] as string[];
    let server: Record<string, unknown> | null | undefined;
    if (op.path === "organization") server = data.org;
    else {
      const [table, id, ...rest] = op.path.split("/");
      if (!id || rest.length || !data.tables[table]) return [] as string[];
      server = data.tables[table].find((r) => r.id === id) ?? null;
    }
    if (server === null) return ["(record removed)"];
    const opened = op.row as Record<string, unknown>;
    return Object.keys(descriptors)
      .filter((k) => k in server! && k in opened && !sameValue(server![k], opened[k]))
      .map((k) => title(k.replace(/_id$/, "")));
  })();
  const doc = ["invoices", "quotations"].includes(op.kind);
  const existing = (op.row?.[
    op.kind === "invoices" ? "invoice_items" : "quotation_items"
  ] || []) as RecordData[];
  const [lines, setLines] = useState<DraftLine[]>(() =>
    op.tutorial && op.kind === "quotations" && !existing.length
      ? [{ item_type: "labour", item_name: "", quantity: "1", unit_price: "" }]
      : existing.map((r) => ({
      item_type: String(r.item_type),
      item_name: String(r.item_name),
      quantity: String(r.quantity),
      unit_price: String(r.unit_price),
      ...(r.service_id ? { service_id: String(r.service_id) } : {}),
      ...(r.inventory_id ? { inventory_id: String(r.inventory_id) } : {}),
    })),
  );
  const [custom, setCustom] = useState(() => !!op.tutorial && op.kind === "quotations");
  /** Display-only direction for the stock adjustment toggle. */
  const [sign, setSign] = useState<"add" | "deduct">("add");
  const linesEditable = doc && op.kind !== "invoices" && !quote;
  const update = (i: number, change: Partial<DraftLine>) => {
    setLines((current) =>
      current.map((v, n) => (n === i ? { ...v, ...change } : v)),
    );
    setUserRevision((n) => n + 1);
  };

  /* ---------------- Field model (shared by rendering, submit and AI) ---------------- */

  const visible = (k: string) =>
    !(
      op.method === "PATCH" &&
      (["job_id", "skill_id", "inventory_id", "quotation_id"].includes(k) ||
        (op.kind === "jobs" && ["customer_id", "service_id"].includes(k)))
    ) && !((quote || op.kind === "invoices") && k === "discount_amount");
  const keys = Object.keys(descriptors).filter(visible);
  const isSelect = (k: string, f: Field) =>
    !!(target[k] || f.choices || f.type === "boolean");
  function optionsFor(k: string, f: Field): [string, string][] {
    const value = values[k] ?? "";
    const ref = target[k];
    return ref
      ? (data.tables[ref] || [])
          .filter(
            (r) =>
              (r.is_active !== false || r.id === value) &&
              (k !== "employee_id" ||
                !["appointments", "job_assignments"].includes(op.kind) ||
                eligible.includes(r.id) ||
                op.row?.employee_id === r.id) &&
              (k !== "job_id" ||
                op.kind !== "invoices" ||
                invoiceEligible(data, r.id)) &&
              (k !== "job_id" ||
                op.kind !== "appointments" ||
                ["assigned", "scheduled"].includes(String(r.status))) &&
              (k !== "quotation_id" ||
                (r.status === "accepted" && r.job_id === job)),
          )
          .map((r) => [r.id, display(r)])
      : (f.choices || (f.type === "boolean" ? ["true", "false"] : [])).map(
          (v) => [v, title(v)],
        );
  }
  const required = (k: string, f: Field) =>
    (k === "employee_id" && op.kind === "appointments") ||
    (!f.optional && op.method !== "PATCH");
  /** The value a submit would read: a select value no longer offered reads as "". */
  function effective(k: string): string {
    const f = descriptors[k];
    const value = values[k] ?? "";
    if (!f || !value || !isSelect(k, f)) return value;
    return optionsFor(k, f).some(([id]) => id === value) ? value : "";
  }

  function setField(k: string, value: string) {
    setValues((current) => {
      const next = { ...current, [k]: value };
      if (k === "job_id" && current.job_id !== value) next.quotation_id = "";
      return next;
    });
    if (k === "job_id" || k === "scheduled_start" || k === "scheduled_end")
      setEligible([]);
  }
  function userChange(k: string, value: string) {
    setField(k, value);
    setUserEdited((s) => new Set(s).add(k));
    setUserRevision((n) => n + 1);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Voice Guide previews are explanations only: they are never submitted.
    if (op.tutorial) return;
    if (locked.current) return;
    const out: Record<string, unknown> = {};
    const report = (outcome: Omit<FormOutcome, "formId" | "label" | "method" | "path">) =>
      controller.reportOutcome({
        formId,
        label: op.label,
        method: op.method || "POST",
        path: op.path,
        ...outcome,
      });
    try {
      for (const k of keys) {
        const field = descriptors[k];
        if (!field) continue;
        const v = effective(k).trim();
        if (op.row && String(op.row[k] ?? "") === v) continue;
        if (!v) {
          if (op.row?.[k] && !field.not_null) out[k] = null;
          continue;
        }
        if (
          field.type.startsWith("timestamp") &&
          op.row?.[k] &&
          new Date(businessInstant(v, data.org.timezone)).getTime() ===
            Math.floor(new Date(String(op.row[k])).getTime() / 60000) * 60000
        )
          continue;
        out[k] = field.type.startsWith("timestamp")
          ? businessInstant(v, data.org.timezone)
          : field.type === "boolean"
            ? v === "true"
            : field.type.startsWith("numeric") || field.type === "integer"
              ? Number(v)
              : v;
      }
    } catch (e) {
      setError((e as Error).message);
      report({ status: "local_error", message: (e as Error).message });
      return;
    }
    if (op.kind === "appointments" && end <= start) {
      setError("End time must follow start time.");
      report({ status: "local_error", message: "End time must follow start time." });
      return;
    }
    if (op.method === "PATCH" && !Object.keys(out).length && !custom) {
      report({ status: "no_changes", message: "Nothing changed, so nothing was saved." });
      settled.current = true;
      close();
      return;
    }
    if (op.kind === "transition") out.status = op.initial?.status;
    const paymentKey = "workos.payment." + snapshot()?.user_id + "." + op.path;
    if (op.kind === "payment") {
      if (
        Number(out.amount) <= 0 ||
        Number(out.amount) > Number(context?.balance_due)
      ) {
        setError("Enter an amount within the outstanding balance.");
        report({
          status: "local_error",
          message: "Enter an amount within the outstanding balance.",
        });
        return;
      }
      const signature = JSON.stringify(out);
      const prior = JSON.parse(sessionStorage.getItem(paymentKey) || "null");
      const id =
        prior?.signature === signature ? prior.id : crypto.randomUUID();
      sessionStorage.setItem(paymentKey, JSON.stringify({ signature, id }));
      out.request_id = id;
    }
    if (doc && custom && !quote) out.items = lines;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await request<unknown>(
        op.path,
        op.method || "POST",
        op.kind === "confirm" ? undefined : out,
      );
      if (op.kind === "payment") sessionStorage.removeItem(paymentKey);
      settled.current = true;
      report({ status: "succeeded", message: "Saved by the backend.", response });
      saved();
    } catch (e) {
      setError((e as Error).message);
      // An ApiError means the backend answered and rejected the request.
      // Anything else (network failure, abort) may or may not have reached it.
      const definite =
        e instanceof ApiError || /Session renewed/.test((e as Error).message);
      report({
        status: definite ? "failed" : "uncertain",
        message: (e as Error).message,
      });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  /* ---------------- AI handle ---------------- */

  const fieldKind = (k: string, f: Field): FieldKind => {
    if (isSelect(k, f)) return f.type === "boolean" && !target[k] ? "boolean" : "select";
    const t = inputType(k, f);
    return t === "datetime-local" ? "datetime" : (t as FieldKind);
  };
  const payload = () => ({
    kind: op.kind,
    path: op.path,
    method: op.method || "POST",
    values: Object.fromEntries(keys.map((k) => [k, effective(k).trim()])),
    lines: doc && custom && !quote ? lines : null,
  });
  function stateNow(): FormState {
    const list: FormFieldState[] = keys.map((k) => {
      const f = descriptors[k]!;
      const options = isSelect(k, f)
        ? optionsFor(k, f).map(([value, label]) => ({ value, label }))
        : null;
      const value = effective(k);
      return {
        name: k,
        label: title(k.replace(/_id$/, "")),
        kind: fieldKind(k, f),
        required: required(k, f),
        value,
        display: options?.find((o) => o.value === value)?.label ?? value,
        options,
        aiFilled: aiFilled.has(k),
        userEdited: userEdited.has(k),
      };
    });
    const notes: string[] = [];
    if (op.kind === "payment")
      notes.push(
        "Outstanding balance " +
          String(context?.balance_due) +
          ". Record only an externally verified payment.",
      );
    if (op.kind === "appointments")
      notes.push(
        "Technician options appear only after job, start and end are set: assigned technicians free in that range.",
      );
    if (op.kind === "confirm")
      notes.push("Confirmation only: no fields. Submitting performs: " + op.label + ".");
    if (linesEditable && !custom)
      notes.push(
        op.row
          ? "Existing line items are retained unless customised."
          : "Without custom line items the job supplies the service and material charges.",
      );
    return {
      id: formId,
      label: op.label,
      kind: op.kind,
      method: op.method || "POST",
      path: op.path,
      fields: list,
      missing: list
        .filter((f) => f.required && !f.value.trim())
        .map((f) => f.name),
      lines: linesEditable ? lines : null,
      customLines: custom,
      loading: loadingEligible,
      busy,
      error,
      notes,
      hash: hashOf(payload()),
      revision,
      userRevision,
      conflicts,
    };
  }

  function setFieldsFromAgent(
    changes: Record<string, unknown>,
    overwriteManual: boolean,
  ): FieldResult {
    const result: FieldResult = { applied: [], errors: [], conflicts: [] };
    const next: Record<string, string> = {};
    for (const [k, raw] of Object.entries(changes)) {
      const f = descriptors[k];
      if (!f || !keys.includes(k)) {
        result.errors.push({
          field: k,
          message: f
            ? "is locked in this form and cannot be changed here."
            : "is not a field of this form. Fields: " + keys.join(", "),
        });
        continue;
      }
      const kind = fieldKind(k, f);
      const options =
        kind === "select" || kind === "boolean"
          ? optionsFor(k, f).map(([value, label]) => ({ value, label }))
          : null;
      const resolved = resolveValue(kind, raw, options, data.org.timezone);
      if (!resolved.ok) {
        result.errors.push({
          field: k,
          message: resolved.message,
          ...(resolved.candidates ? { candidates: resolved.candidates } : {}),
        });
        continue;
      }
      if (
        userEdited.has(k) &&
        !overwriteManual &&
        resolved.value !== (values[k] ?? "")
      ) {
        result.conflicts.push(k);
        continue;
      }
      next[k] = resolved.value;
      result.applied.push({
        field: k,
        value: options?.find((o) => o.value === resolved.value)?.label ?? resolved.value,
      });
    }
    if (Object.keys(next).length) {
      setValues((current) => {
        const merged = { ...current, ...next };
        if ("job_id" in next && current.job_id !== next.job_id && !("quotation_id" in next))
          merged.quotation_id = "";
        return merged;
      });
      if (["job_id", "scheduled_start", "scheduled_end"].some((k) => k in next))
        setEligible([]);
      setAiFilled((s) => new Set([...s, ...Object.keys(next)]));
      setRevision((n) => n + 1);
    }
    return result;
  }

  function lineFrom(input: LineInput, base?: DraftLine): DraftLine | string {
    const type = input.item_type ?? base?.item_type;
    let line: DraftLine = base
      ? { ...base }
      : { item_type: type || "labour", item_name: "", quantity: "1", unit_price: "" };
    if (input.item_type) {
      if (!LINE_TYPES.includes(input.item_type))
        return "item_type must be one of " + LINE_TYPES.join(", ");
      line = { ...line, item_type: input.item_type };
      if (input.item_type !== base?.item_type) {
        delete line.service_id;
        delete line.inventory_id;
      }
    }
    if (input.catalog) {
      const wanted = input.catalog.trim().toLowerCase();
      const pools: ["service" | "material", RecordData[]][] =
        line.item_type === "service"
          ? [["service", data.tables.services]]
          : line.item_type === "material"
            ? [["material", data.tables.inventory]]
            : input.item_type
              ? []
              : [
                  ["service", data.tables.services],
                  ["material", data.tables.inventory],
                ];
      const hits = pools.flatMap(([kind, rows]) =>
        rows
          .filter(
            (r) =>
              r.is_active !== false &&
              (r.id === input.catalog ||
                display(r).toLowerCase() === wanted ||
                String(r.service_code ?? r.sku ?? "").toLowerCase() === wanted),
          )
          .map((r) => [kind, r] as const),
      );
      const loose = hits.length
        ? hits
        : pools.flatMap(([kind, rows]) =>
            rows
              .filter(
                (r) =>
                  r.is_active !== false &&
                  display(r).toLowerCase().includes(wanted),
              )
              .map((r) => [kind, r] as const),
          );
      if (loose.length !== 1)
        return loose.length
          ? `"${input.catalog}" matches several catalog items: ` +
              loose.slice(0, 6).map(([, r]) => display(r)).join(", ")
          : `"${input.catalog}" is not an active catalog service or material.`;
      const [kind, row] = loose[0]!;
      line = {
        item_type: kind,
        item_name: display(row),
        quantity: line.quantity,
        unit_price: String(kind === "service" ? row.base_price : row.selling_price),
        ...(kind === "service" ? { service_id: row.id } : { inventory_id: row.id }),
      };
    }
    if (input.item_name !== undefined) line.item_name = input.item_name;
    if (input.quantity !== undefined) {
      if (!(input.quantity > 0)) return "quantity must be greater than zero";
      line.quantity = String(input.quantity);
    }
    if (input.unit_price !== undefined) {
      if (input.unit_price < 0) return "unit_price cannot be negative";
      line.unit_price = String(input.unit_price);
    }
    if (!line.item_name.trim()) return "item_name is required for non-catalog lines";
    if (line.unit_price === "")
      return `unit_price is required for "${line.item_name}" (ask the owner; never guess a price)`;
    return line;
  }

  function editLines(
    action: "replace" | "append" | "update" | "remove",
    index: number | undefined,
    items: LineInput[],
  ) {
    if (!linesEditable)
      return {
        ok: false,
        message:
          op.kind === "invoices"
            ? "Invoice items come from the accepted quotation and cannot be edited here."
            : "This form has no editable line items.",
      };
    let nextLines = [...lines];
    if (action === "remove" || action === "update") {
      if (!index || index < 1 || index > nextLines.length)
        return { ok: false, message: `index must be 1 to ${nextLines.length}.` };
      if (action === "remove") nextLines.splice(index - 1, 1);
      else {
        const made = lineFrom(items[0] ?? {}, nextLines[index - 1]);
        if (typeof made === "string") return { ok: false, message: made };
        nextLines[index - 1] = made;
      }
    } else {
      const made: DraftLine[] = [];
      for (const [i, item] of items.entries()) {
        const line = lineFrom(item);
        if (typeof line === "string")
          return { ok: false, message: `Item ${i + 1}: ${line}` };
        made.push(line);
      }
      nextLines = action === "replace" ? made : [...nextLines, ...made];
    }
    setLines(nextLines);
    setCustom(true);
    setRevision((n) => n + 1);
    return {
      ok: true,
      message: `${nextLines.length} line item(s) now in the form; "Customize line items" is on.`,
    };
  }

  function validateNow() {
    const messages: string[] = [];
    const form = formRef.current;
    if (form)
      for (const element of Array.from(form.elements)) {
        const input = element as HTMLInputElement;
        if (input.willValidate && !input.checkValidity())
          messages.push(
            (input.name ? title(input.name.replace(/_id$/, "")) : "A line item") +
              ": " +
              input.validationMessage,
          );
      }
    if (op.kind === "appointments" && start && end && end <= start)
      messages.push("End time must follow start time.");
    if (
      op.kind === "payment" &&
      values.amount &&
      (Number(values.amount) <= 0 ||
        Number(values.amount) > Number(context?.balance_due))
    )
      messages.push("Amount must be within the outstanding balance.");
    if (loadingEligible) messages.push("Eligible options are still loading.");
    return { valid: messages.length === 0, messages };
  }

  const latest = useRef<FormHandle | null>(null);
  latest.current = {
    id: formId,
    op,
    state: stateNow,
    setFields: setFieldsFromAgent,
    editLines,
    validate: validateNow,
    submit() {
      const form = formRef.current;
      if (!form) return { ok: false, message: "The form is no longer open." };
      if (busy || locked.current)
        return { ok: false, message: "The form is already submitting." };
      if (!form.checkValidity()) {
        form.reportValidity();
        return { ok: false, message: "The form has invalid or missing fields." };
      }
      form.requestSubmit();
      return { ok: true, message: "Submitted through the existing form handler." };
    },
    highlight: setHighlighted,
    close() {
      if (!busy) close();
    },
  };
  useEffect(() => {
    // Tutorial previews are not registered, so the AI agent can never see or submit them.
    if (op.tutorial) return;
    const proxy: FormHandle = {
      id: formId,
      op,
      state: () => latest.current!.state(),
      setFields: (c, o) => latest.current!.setFields(c, o),
      editLines: (a, i, items) => latest.current!.editLines(a, i, items),
      validate: () => latest.current!.validate(),
      submit: () => latest.current!.submit(),
      highlight: (on) => latest.current!.highlight(on),
      close: () => latest.current!.close(),
    };
    const off = controller.registerForm(proxy);
    return () => {
      off();
      if (!settled.current && controller.aiForms.has(formId))
        controller.reportOutcome({
          formId,
          label: op.label,
          method: op.method || "POST",
          path: op.path,
          status: "closed",
          message: "The form was closed without saving.",
        });
    };
    // The proxy reads the latest render through `latest`; register once per form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formId]);
  useEffect(() => {
    controller.notify();
  });

  /* ---------------- Presentation (display only) ---------------- */

  const meta = describeOperation(op);
  const cur = String(data.org.currency);
  const missing = keys.filter((k) => required(k, descriptors[k]!) && !effective(k).trim());
  const aiCount = keys.filter((k) => aiFilled.has(k)).length;
  const showMissing = highlighted || aiFilled.size > 0;
  const deltaValue = Number(values.delta);
  const deltaMode = values.delta && Number.isFinite(deltaValue) && deltaValue !== 0 ? (deltaValue < 0 ? "deduct" : "add") : sign;
  const fieldsets = groupFields(keys);
  const renderField = (k: string) => {
    const f = descriptors[k]!;
    const value = values[k] ?? "";
    const isRequired = required(k, f);
    const type = inputType(k, f);
    const long = LONG_TEXT.includes(k);
    const label = op.kind === "stock" && k === "delta" ? "Quantity change" : title(k.replace(/_id$/, ""));
    const hint =
      type === "datetime-local"
        ? "Time zone: " + data.org.timezone
        : op.kind === "stock" && k === "delta"
          ? "Positive numbers add stock, negative numbers deduct it. This is a change, not the final quantity."
          : op.kind === "payment" && k === "amount"
            ? "At most " + formatMoney(context?.balance_due, cur) + " (outstanding balance)."
            : k === "employee_id" && ["appointments", "job_assignments"].includes(op.kind)
              ? loadingEligible
                ? "Checking which technicians are eligible…"
                : op.kind === "appointments"
                  ? "Only assigned technicians who are free in this time range are listed."
                  : "Only available, active employees with the required skill are listed."
              : k === "rejection_reason"
                ? "At least 5 characters."
                : undefined;
    const common = {
      name: k,
      required: isRequired,
      "aria-required": isRequired || undefined,
      "data-autofocus": k === keys[0] ? "" : undefined,
    };
    return (
      <label
        key={k}
        data-tour={"form-" + op.kind + "-" + k}
        className={
          "field" +
          (aiFilled.has(k) ? " ai-filled" : "") +
          (showMissing && isRequired && !effective(k).trim() ? " missing" : "") +
          (long || keys.length === 1 ? " full" : "")
        }
      >
        <span className="field-label">
          {label}
          {isRequired ? (
            <span className="req" aria-hidden="true">
              *
            </span>
          ) : (
            <span className="opt">Optional</span>
          )}
          {aiFilled.has(k) && (
            <span className="ai-tag" title={userEdited.has(k) ? "Filled by WorkOS AI, then edited by you" : "Filled by WorkOS AI"}>
              <Sparkles aria-hidden="true" /> AI
            </span>
          )}
        </span>
        {isSelect(k, f) ? (
          <select {...common} value={effective(k)} onChange={(e) => userChange(k, e.target.value)}>
            <option value="">Select…</option>
            {optionsFor(k, f).map(([id, n]) => (
              <option key={id} value={id}>
                {n}
              </option>
            ))}
          </select>
        ) : long ? (
          <textarea
            {...common}
            value={value}
            rows={k === "rejection_reason" ? 4 : 3}
            minLength={k === "rejection_reason" ? 5 : undefined}
            maxLength={k === "rejection_reason" ? 1000 : undefined}
            onChange={(e) => userChange(k, e.target.value)}
          />
        ) : (
          <input
            {...common}
            type={type}
            value={value}
            minLength={k === "rejection_reason" ? 5 : undefined}
            maxLength={k === "rejection_reason" ? 1000 : undefined}
            max={op.kind === "payment" && k === "amount" ? Number(context?.balance_due) : undefined}
            onChange={(e) => userChange(k, e.target.value)}
            step={type === "number" ? "any" : undefined}
          />
        )}
        {hint && <span className="field-hint">{hint}</span>}
      </label>
    );
  };

  return (
    <Modal
      title={op.label}
      subtitle={meta.subtitle(op)}
      icon={meta.icon}
      iconTone={meta.tone}
      size={["confirm", "transition", "rejection"].includes(op.kind) ? "sm" : doc ? "lg" : undefined}
      tour="form"
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit} ref={formRef} className="modal-form">
        <div className="modal-body">
          {op.tutorial && (
            <p className="tutorial-banner" role="note">
              <GraduationCap aria-hidden="true" /> Voice Guide preview · fields are read-only and nothing will be saved.
            </p>
          )}
          <fieldset className={op.tutorial ? "tutorial-shell" : "form-shell"} disabled={!!op.tutorial}>
          {highlighted && (
            <div className="ai-form-banner" role="status">
              <Sparkles aria-hidden="true" />
              <div>
                <b>Prepared by WorkOS AI · {op.label}</b>
                <span>
                  Review every value, then press Confirm here or Approve in the AI panel. Nothing is saved until you do.
                </span>
                <span className="ai-form-stats">
                  <span className="badge indigo">
                    <i aria-hidden="true" />
                    {aiCount} field{aiCount === 1 ? "" : "s"} filled by AI
                  </span>
                  {missing.length ? (
                    <span className="badge amber">
                      <i aria-hidden="true" />
                      Missing: {missing.map((k) => title(k.replace(/_id$/, ""))).join(", ")}
                    </span>
                  ) : (
                    <span className="badge green">
                      <i aria-hidden="true" />
                      All required fields filled
                    </span>
                  )}
                </span>
              </div>
            </div>
          )}
          {meta.consequence && (
            <div className="confirm-summary">
              <p className="consequence">{meta.consequence(op)}</p>
            </div>
          )}
          {op.kind === "payment" && (
            <div className="stack">
              <Callout tone="info" icon={CreditCard} title="Record an externally verified payment">
                Outstanding balance {formatMoney(context?.balance_due, cur)}. No payment is processed here; this only records a payment you have already received.
              </Callout>
              {context?.total_amount != null && (
                <div className="preview-box">
                  <div>
                    <span>Invoice total</span>
                    <b>{formatMoney(context.total_amount, cur)}</b>
                  </div>
                  <div>
                    <span>Outstanding now</span>
                    <b>{formatMoney(context.balance_due, cur)}</b>
                  </div>
                  <div>
                    <span>After this payment</span>
                    <b className={values.amount ? "up" : undefined}>
                      {values.amount && Number.isFinite(Number(values.amount))
                        ? formatMoney(Number(context.balance_due) - Number(values.amount), cur)
                        : "—"}
                    </b>
                  </div>
                </div>
              )}
            </div>
          )}
          {op.kind === "stock" && (
            <div className="stack">
              {context && (
                <div className="preview-box" data-tour="form-stock-preview">
                  <div>
                    <span>On hand now</span>
                    <b>{formatNumber(context.quantity_available, 3)}</b>
                  </div>
                  <div>
                    <span>Change</span>
                    <b className={deltaMode === "deduct" ? "down" : "up"}>
                      {values.delta && Number.isFinite(deltaValue) ? (deltaValue > 0 ? "+" : "") + formatNumber(deltaValue, 3) : "—"}
                    </b>
                  </div>
                  <div>
                    <span>On hand after</span>
                    <b>
                      {values.delta && Number.isFinite(deltaValue) && context.quantity_available != null
                        ? formatNumber(Number(context.quantity_available) + deltaValue, 3)
                        : "—"}
                    </b>
                  </div>
                </div>
              )}
              <div className="delta-toggle" role="group" aria-label="Adjustment direction" data-tour="form-stock-direction">
                <button
                  type="button"
                  className={"add" + (deltaMode === "add" ? " selected" : "")}
                  aria-pressed={deltaMode === "add"}
                  onClick={() => {
                    setSign("add");
                    if (values.delta && deltaValue < 0) userChange("delta", String(Math.abs(deltaValue)));
                  }}
                >
                  <ArrowUpCircle aria-hidden="true" />
                  <span>
                    Add stock
                    <small>Received or returned material</small>
                  </span>
                </button>
                <button
                  type="button"
                  className={"deduct" + (deltaMode === "deduct" ? " selected" : "")}
                  aria-pressed={deltaMode === "deduct"}
                  onClick={() => {
                    setSign("deduct");
                    if (values.delta && deltaValue > 0) userChange("delta", String(-deltaValue));
                  }}
                >
                  <ArrowDownCircle aria-hidden="true" />
                  <span>
                    Deduct stock
                    <small>Damaged, lost or used material</small>
                  </span>
                </button>
              </div>
            </div>
          )}
          {op.kind === "appointments" && (
            <Callout tone="info">Choose the job and time range to see available assigned technicians.</Callout>
          )}
          {keys.length > 0 &&
            (fieldsets.length > 1 ? (
              fieldsets.map(([name, list]) => (
                <fieldset className="fieldset" key={name}>
                  <legend className="fieldset-title">{name}</legend>
                  <div className="fields">{list.map(renderField)}</div>
                </fieldset>
              ))
            ) : (
              <div className="fields">{keys.map(renderField)}</div>
            ))}
          {linesEditable && (
            <fieldset className="fieldset">
              <legend className="fieldset-title">Line items</legend>
              <label className="check" data-tour="form-lines-toggle">
                <input
                  type="checkbox"
                  checked={custom}
                  onChange={(e) => {
                    setCustom(e.target.checked);
                    setUserRevision((n) => n + 1);
                  }}
                />{" "}
                Customize line items
              </label>
              {custom ? (
                <div className="line-items" style={{ marginTop: 12 }}>
                  {lines.map((line, i) => (
                    <div className="line-item" key={i}>
                      <label className="field" data-tour={i === 0 ? "form-line-item_type" : undefined}>
                        <span className="field-label">Charge type</span>
                        <select
                          value={line.item_type}
                          onChange={(e) =>
                            update(i, {
                              item_type: e.target.value,
                              service_id: undefined,
                              inventory_id: undefined,
                            })
                          }
                        >
                          {LINE_TYPES.map((v) => (
                            <option key={v} value={v}>
                              {title(v)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {["service", "material"].includes(line.item_type) ? (
                        <label className="field" data-tour={i === 0 ? "form-line-catalog" : undefined}>
                          <span className="field-label">Catalog item</span>
                          <select
                            value={line.service_id || line.inventory_id || ""}
                            onChange={(e) => {
                              const service = line.item_type === "service";
                              const row = data.tables[service ? "services" : "inventory"].find(
                                (r) => r.id === e.target.value,
                              );
                              if (row)
                                update(i, {
                                  [service ? "service_id" : "inventory_id"]: row.id,
                                  item_name: display(row),
                                  unit_price: String(service ? row.base_price : row.selling_price),
                                });
                            }}
                          >
                            <option value="">Custom</option>
                            {data.tables[line.item_type === "service" ? "services" : "inventory"].map((r) => (
                              <option key={r.id} value={r.id}>
                                {display(r)}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <span className="line-total" aria-hidden="true" data-tour={i === 0 ? "form-line-catalog" : undefined}>
                          <small>Catalog item</small>
                          <b>Custom</b>
                        </span>
                      )}
                      {(["item_name", "quantity", "unit_price"] as const).map((k) => (
                        <label
                          key={k}
                          className={"field" + (k === "item_name" ? " wide" : "")}
                          data-tour={i === 0 ? "form-line-" + k : undefined}
                        >
                          <span className="field-label">{title(k)}</span>
                          <input
                            required
                            type={k === "item_name" ? "text" : "number"}
                            step="any"
                            value={line[k]}
                            onChange={(e) => update(i, { [k]: e.target.value })}
                          />
                        </label>
                      ))}
                      <span className="line-total" data-tour={i === 0 ? "form-line-total" : undefined}>
                        <small>Qty × price</small>
                        <b>
                          {Number.isFinite(Number(line.quantity) * Number(line.unit_price))
                            ? formatMoney(Number(line.quantity) * Number(line.unit_price), cur)
                            : "—"}
                        </b>
                        <button
                          type="button"
                          className="sm ghost"
                          data-tour={i === 0 ? "form-line-remove" : undefined}
                          style={{ marginTop: 4, padding: 0, justifyContent: "flex-start", color: "var(--danger-text)" }}
                          onClick={() => {
                            setLines(lines.filter((_, n) => n !== i));
                            setUserRevision((n) => n + 1);
                          }}
                        >
                          <Trash2 aria-hidden="true" /> Remove line
                        </button>
                      </span>
                    </div>
                  ))}
                  <div>
                    <button
                      type="button"
                      className="sm"
                      data-tour="form-line-add"
                      onClick={() => {
                        setLines([
                          ...lines,
                          {
                            item_type: "labour",
                            item_name: "",
                            quantity: "1",
                            unit_price: "0",
                          },
                        ]);
                        setUserRevision((n) => n + 1);
                      }}
                    >
                      <Plus aria-hidden="true" /> Add line
                    </button>
                  </div>
                  <p className="field-hint">Tax and discounts are applied by the backend when the document is saved.</p>
                </div>
              ) : (
                <p className="field-hint" style={{ marginTop: 8 }}>
                  {op.row ? "Existing items are retained." : "The job supplies the service and material charges."}
                </p>
              )}
            </fieldset>
          )}
          {op.kind === "confirm" && !meta.consequence && <p>Confirm {op.label.toLowerCase()}?</p>}
          {conflicts.length > 0 && (
            <Callout tone="warn" title="This record was updated elsewhere">
              {conflicts[0] === "(record removed)"
                ? "It no longer appears in the latest records. Your entries are kept; saving may fail."
                : "Changed since you opened this form: " +
                  conflicts.join(", ") +
                  ". Your entries are kept. Saving applies the fields you changed; close and reopen the form to start from the latest values."}
            </Callout>
          )}
          {error && <AlertBox>{error}</AlertBox>}
          </fieldset>
        </div>
        <footer className="modal-foot">
          <span className="foot-note">
            {missing.length
              ? missing.length + " required field" + (missing.length === 1 ? "" : "s") + " missing"
              : meta.danger
                ? "This action changes the record immediately."
                : "Nothing is saved until you confirm."}
          </span>
          <button type="button" disabled={busy} onClick={close} data-tour="form-cancel">
            Cancel
          </button>
          <button
            className={meta.danger ? "danger" : "primary"}
            disabled={busy || !!op.tutorial}
            aria-label={"Confirm: " + op.label}
            data-tour="form-confirm"
          >
            {busy ? <span className="spinner sm" aria-hidden="true" /> : <Check aria-hidden="true" />}
            {busy ? "Saving…" : "Confirm"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Operation descriptions and field grouping (display only)            */
/* ------------------------------------------------------------------ */

const LONG_TEXT = [
  "description",
  "notes",
  "internal_notes",
  "customer_notes",
  "terms_and_conditions",
  "message",
  "rejection_reason",
  "reschedule_reason",
];

const FORM_GROUPS: [string, RegExp][] = [
  ["Contact", /^(phone|alternate_phone|email|supplier_name|supplier_phone|company_name)$/],
  ["Address & location", /^(address|service_address|city|state|postal_code|country|location|storage_location)$/],
  ["Pricing", /(price|amount|rate|tax|discount|minimum_stock)/],
  ["Schedule", /(_at$|_date$|valid_until|due_date|scheduled_|duration)/],
  ["Notes", /(notes|description|terms|message|reason)/],
];

/** Splits form fields into labelled sections for long forms; order inside a section is preserved. */
export function groupFields(keys: string[]): [string, string[]][] {
  if (keys.length <= 6) return [["Details", keys]];
  const groups = new Map<string, string[]>();
  for (const k of keys) {
    const g = FORM_GROUPS.find(([, re]) => re.test(k))?.[0] ?? "Details";
    groups.set(g, [...(groups.get(g) ?? []), k]);
  }
  const order = ["Details", ...FORM_GROUPS.map(([g]) => g)];
  return order.filter((g) => groups.has(g)).map((g) => [g, groups.get(g)!]);
}

interface OperationMeta {
  icon: LucideIcon;
  tone?: "danger" | "warning" | "success";
  danger?: boolean;
  subtitle: (op: Operation) => string | undefined;
  consequence?: (op: Operation) => string;
}

function targetName(op: Operation) {
  const r = op.context ?? (op.row as RecordData | undefined);
  return r && "id" in r ? display(r as RecordData) : undefined;
}

function describeOperation(op: Operation): OperationMeta {
  const end = op.path.split("/").at(-1);
  const sub = (op: Operation) => targetName(op);
  const base = op.path.split("/")[0];
  if (op.kind === "transition") {
    const status = String(op.initial?.status ?? "");
    const cancel = status === "cancelled";
    return {
      icon: cancel ? TriangleAlert : Check,
      tone: cancel ? "danger" : undefined,
      danger: cancel,
      subtitle: () => "Change job status",
      consequence: () =>
        cancel
          ? "The job will be cancelled. No further status changes are possible after this."
          : "The job will move to “" + title(status) + "”. You can add an optional message for the job history.",
    };
  }
  if (op.kind === "rejection")
    return {
      icon: TriangleAlert,
      tone: "danger",
      danger: true,
      subtitle: sub,
      consequence: () => "The service request will be rejected. Give a clear reason; it is recorded with the request.",
    };
  if (op.kind === "stock")
    return { icon: Package, subtitle: sub, consequence: () => "Enter how much to add to or deduct from the physical stock." };
  if (op.kind === "payment") return { icon: CreditCard, subtitle: sub };
  if (op.kind === "confirm") {
    if (op.method === "DELETE" && /^Deactivate/.test(op.label))
      return {
        icon: TriangleAlert,
        tone: "danger",
        danger: true,
        subtitle: sub,
        consequence: () => "This record will be deactivated and will no longer be offered when creating new records.",
      };
    if (op.method === "DELETE")
      return {
        icon: TriangleAlert,
        tone: "danger",
        danger: true,
        subtitle: sub,
        consequence: () => "This mapping will be removed from the record.",
      };
    if (base === "service-requests" && end === "approve")
      return {
        icon: Check,
        tone: "success",
        subtitle: sub,
        consequence: () => "Approving this service request creates a new job from it. You can then prepare a quotation and assign a technician.",
      };
    if (base === "appointments" && end === "cancel")
      return {
        icon: TriangleAlert,
        tone: "danger",
        danger: true,
        subtitle: sub,
        consequence: () => "This appointment will be cancelled.",
      };
    if (base === "quotations" && end === "approve")
      return {
        icon: Check,
        tone: "success",
        subtitle: sub,
        consequence: () => "Approves the quotation internally. The customer cannot see it until you publish it.",
      };
    if (base === "quotations" && end === "publish")
      return {
        icon: Check,
        subtitle: sub,
        consequence: () => "Publishes the quotation to the customer portal, where the customer can accept or reject it.",
      };
    if (base === "quotations" && end === "reject")
      return {
        icon: TriangleAlert,
        tone: "danger",
        danger: true,
        subtitle: sub,
        consequence: () => "The quotation will be marked as rejected.",
      };
    if (base === "invoices" && end === "issue")
      return {
        icon: Check,
        subtitle: sub,
        consequence: () => "Issues the invoice to the customer. Issued invoices can receive payments and can no longer be edited.",
      };
    return { icon: Check, subtitle: sub };
  }
  if (op.method === "PATCH") return { icon: Pencil, subtitle: sub };
  return { icon: FilePlus2, subtitle: () => (op.initial?.job_id ? "For the selected job" : undefined) };
}

/** Fields a create (or settings) form shows; mirrors `visible()` above for the Voice Guide. */
export function isTutorialFieldVisible(kind: string, key: string) {
  return !(kind === "invoices" && key === "discount_amount");
}

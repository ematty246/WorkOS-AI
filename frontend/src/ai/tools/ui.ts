import { display } from "../../services/business";
import type { RecordData } from "../../services/business";
import { NO_DETAIL_ENDPOINT, relations } from "../../services/operations";
import { controller, PAGE_NAMES, TABLE_PAGE } from "../actions/controller";
import type { OwnerPage } from "../actions/controller";
import { approvals, rememberOrigin } from "../approvals/manager";
import { ToolError } from "../core/errors";
import { defineTool } from "../core/registry";
import { MODULES } from "../core/types";
import type { Module, Scalar, TableModule, ToolContext } from "../core/types";
import { mention } from "../core/workflow-context";
import {
  TABLES,
  assertTable,
  describeForm,
  labelFor,
  project,
  waitUi,
  workspace,
} from "./shared";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const CREATABLE = [
  "customers",
  "employees",
  "skills",
  "service-categories",
  "services",
  "inventory",
  "jobs",
  "appointments",
  "quotations",
  "invoices",
] as const;

const filterLabel = (value: string) =>
  value === "true" ? "active" : value === "false" ? "inactive" : value;

function summarizeView() {
  const page = controller.currentPage();
  if (!page) return { page: null, message: "No owner page is mounted yet." };
  const view = page.view();
  const data = controller.workspace();
  const form = controller.currentForm();
  const pending = approvals.pending();
  return {
    page: view.page,
    tab: view.table,
    tabs: view.tabs,
    search: view.query || null,
    filter: view.filter ? filterLabel(view.filter) : null,
    filter_options: view.filterOptions.map(filterLabel),
    ...(view.calendar ? { calendar: view.calendar } : {}),
    records_listed: view.rows.length,
    visible_rows:
      data && view.table
        ? view.rows
            .slice(view.pageIndex * 15, view.pageIndex * 15 + 15)
            .map((r) => project(view.table!, r, data))
        : [],
    open_record: view.openRecordId
      ? {
          table: view.table,
          id: view.openRecordId,
          name: data && view.table ? labelFor(data, view.table, view.openRecordId) : null,
        }
      : null,
    open_form: form
      ? { title: form.state().label, missing_required: form.state().missing }
      : null,
    pending_approval: pending ? { label: pending.label, status: pending.status } : null,
  };
}

function openFormGuard(discard: boolean | undefined) {
  const form = controller.currentForm();
  if (!form) return null;
  const state = form.state();
  const filled = state.fields.some((f) => f.aiFilled || f.userEdited) || state.userRevision > 0;
  if (filled && !discard)
    throw new ToolError(
      "precondition_failed",
      `The "${state.label}" form is open with entered values. Finish it, or ask the owner whether to discard it (then pass discard_open_form=true).`,
    );
  return form;
}

async function closeForm(ctx: ToolContext) {
  const form = controller.currentForm();
  if (!form) return;
  approvals.cancelAll("The form was closed by the assistant.");
  form.close();
  await waitUi(() => !controller.currentForm(), ctx.signal, "Closing the form");
}

async function goTo(page: OwnerPage, ctx: ToolContext, discard?: boolean) {
  const form = openFormGuard(discard);
  if (form) await closeForm(ctx);
  if (controller.currentPage()?.page !== page) controller.navigate(page);
  await waitUi(() => controller.currentPage()?.page === page, ctx.signal, `The ${page} page`, 15000);
}

async function showTable(table: string, ctx: ToolContext) {
  const page = controller.currentPage()!;
  if (page.view().table !== table) {
    page.setTable(table);
    await waitUi(() => controller.currentPage()?.view().table === table, ctx.signal, `The ${table} tab`);
  }
}

async function closeDetail(ctx: ToolContext) {
  const detail = controller.currentDetail();
  if (!detail) return;
  detail.close();
  await waitUi(() => !controller.currentDetail(), ctx.signal, "Closing the record");
}

function requireForm() {
  const form = controller.currentForm();
  if (!form)
    throw new ToolError("precondition_failed", "No form is open. Open a create form or a record operation first.");
  return form;
}

function operationsOf() {
  const detail = controller.currentDetail();
  if (!detail) return [];
  return detail.operations().map((o) => ({
    operation_id: o.id,
    label: o.label,
    ...(o.section ? { section: o.section } : {}),
    request: `${o.op.method || "POST"} ${o.op.path.replace(/[0-9a-f-]{36}/gi, "{id}")}`,
  }));
}

async function waitForNewForm(previous: string | undefined, ctx: ToolContext) {
  await waitUi(
    () => {
      const form = controller.currentForm();
      return !!form && form.id !== previous;
    },
    ctx.signal,
    "The form",
  );
  const form = controller.currentForm()!;
  controller.aiForms.add(form.id);
  return form;
}

/* ------------------------------------------------------------------ */
/* Navigation and list view                                            */
/* ------------------------------------------------------------------ */

const navigatePage = defineTool({
  name: "navigate_page",
  scope: "core",
  description:
    "Navigate the owner workspace to a page, exactly like clicking the sidebar. Returns what the page now shows.",
  parameters: {
    page: { kind: "enum", values: PAGE_NAMES, required: true, description: "Owner page." },
    discard_open_form: {
      kind: "boolean",
      description: "Only true if the owner explicitly agreed to discard the open form.",
    },
  },
  async execute(args, ctx) {
    await goTo(args.page, ctx, args.discard_open_form);
    return summarizeView();
  },
});

const getCurrentView = defineTool({
  name: "get_current_view",
  scope: "core",
  description:
    "Read the current page: tab, search, filter, the visible table rows, the open record, the open form and any pending approval.",
  parameters: {},
  async execute() {
    return summarizeView();
  },
});

const setListView = defineTool({
  name: "set_list_view",
  scope: "core",
  description:
    "Change the visible list on the current page: switch tab, type into the search box, pick a filter option, change the schedule date/range, or page through results. Omitted arguments stay unchanged.",
  parameters: {
    tab: { kind: "string", maxLength: 40, description: "Tab/table on this page, e.g. skills or service-categories." },
    search: { kind: "string", maxLength: 100, description: "Text to type into the search box." },
    clear_search: { kind: "boolean", description: "True to empty the search box." },
    filter: { kind: "string", maxLength: 40, description: "One of the page's filter_options, or \"all\"." },
    calendar_date: { kind: "date", description: "Schedule page start date." },
    calendar_days: { kind: "integer", min: 1, max: 7, description: "Schedule view: 1 (day) or 7 (week)." },
    page_number: { kind: "integer", min: 1, description: "Result page (15 rows per page)." },
  },
  async execute(args, ctx) {
    const page = controller.currentPage();
    if (!page) throw new ToolError("ui_unavailable", "No page is mounted.", true);
    if (args.tab !== undefined) {
      if (!page.view().tabs.includes(args.tab))
        throw new ToolError("invalid_arguments", `Tabs on ${page.page}: ${page.view().tabs.join(", ") || "none"}.`, true);
      await showTable(args.tab, ctx);
    }
    const view = () => controller.currentPage()!.view();
    if (args.search !== undefined || args.clear_search) {
      const query = args.clear_search ? "" : (args.search ?? "");
      controller.currentPage()!.setSearch(query);
      await waitUi(() => view().query === query, ctx.signal, "The search box");
    }
    if (args.filter !== undefined) {
      const wanted = args.filter.trim().toLowerCase().replace(/\s+/g, "_");
      const options = view().filterOptions;
      const value =
        wanted === "all"
          ? ""
          : (options.find(
              (o) =>
                o.toLowerCase() === wanted ||
                filterLabel(o) === wanted,
            ) ?? null);
      if (value === null)
        throw new ToolError(
          "invalid_arguments",
          `Filter options here: all, ${options.map(filterLabel).join(", ") || "(none)"}.`,
          true,
        );
      controller.currentPage()!.setFilter(value);
      await waitUi(() => view().filter === value, ctx.signal, "The filter");
    }
    if (args.calendar_date !== undefined || args.calendar_days !== undefined) {
      const current = view().calendar;
      if (!current)
        throw new ToolError("invalid_arguments", "Calendar controls exist only on the Schedule page.", true);
      const date = args.calendar_date ?? current.date;
      const days = args.calendar_days === undefined ? current.days : args.calendar_days > 1 ? 7 : 1;
      controller.currentPage()!.setCalendar(date, days);
      await waitUi(() => view().calendar?.date === date && view().calendar?.days === days, ctx.signal, "The calendar");
    }
    if (args.page_number !== undefined) {
      const index = args.page_number - 1;
      if (index * 15 >= Math.max(view().rows.length, 1))
        throw new ToolError("invalid_arguments", "That result page does not exist.", true);
      controller.currentPage()!.setPageIndex(index);
      await waitUi(() => view().pageIndex === index, ctx.signal, "The result page");
    }
    return summarizeView();
  },
});

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

function matchesFilter(
  row: RecordData,
  key: string,
  wanted: Scalar,
  data: ReturnType<typeof workspace>,
): boolean {
  const value = row[key];
  if (wanted === null) return value === null || value === undefined || value === "";
  if (typeof value === "boolean")
    return String(value) === String(wanted).toLowerCase() ||
      (wanted === "active" && value) || (wanted === "inactive" && !value);
  if (typeof value === "number") return value === Number(wanted);
  if (typeof value !== "string") return false;
  const text = String(wanted).trim().toLowerCase();
  if (value.toLowerCase() === text) return true;
  if (key.endsWith("_id")) {
    const ref = { customer_id: "customers", employee_id: "employees", service_id: "services", category_id: "service-categories", required_skill_id: "skills", skill_id: "skills", inventory_id: "inventory", job_id: "jobs", quotation_id: "quotations", invoice_id: "invoices" }[key];
    const name = ref ? labelFor(data, ref, value) : null;
    return !!name && name.toLowerCase() === text;
  }
  return value.replaceAll("_", " ").toLowerCase() === text.replaceAll("_", " ");
}

const queryRecords = defineTool({
  name: "query_records",
  scope: "core",
  description:
    "Query live business records loaded in the workspace (the same unfiltered backend lists the pages use). Only the filters you pass are applied: never invent filters. Omit everything except table to list all records. Filters are exact matches on real fields (ids or names for *_id fields). Use search for partial name matching.",
  parameters: {
    table: { kind: "enum", values: TABLES, required: true, description: "Record table." },
    search: { kind: "string", maxLength: 100, description: "Case-insensitive text contained in names, codes or text fields." },
    filters: { kind: "map", description: "Exact field filters, e.g. {\"status\":\"pending\"} or {\"customer_id\":\"Rajan\"}. Only real fields of this table." },
    date_field: { kind: "string", maxLength: 40, description: "Date/time field for from/to, e.g. scheduled_start, due_date, payment_date." },
    from: { kind: "date", description: "Inclusive start (business-timezone date)." },
    to: { kind: "date", description: "Inclusive end (business-timezone date)." },
    sort_by: { kind: "string", maxLength: 40, description: "Field to sort by." },
    descending: { kind: "boolean", description: "Sort descending." },
    limit: { kind: "integer", min: 1, max: 50, default: 20, description: "Max rows returned." },
    offset: { kind: "integer", min: 0, default: 0, description: "Rows to skip." },
  },
  async execute(args, ctx) {
    const table = assertTable(args.table);
    ctx.requireModule(table);
    const data = workspace();
    let rows = data.tables[table] ?? [];
    const known = new Set(rows.flatMap((r) => Object.keys(r)));
    for (const [key, value] of Object.entries(args.filters ?? {})) {
      if (!known.has(key) && rows.length)
        throw new ToolError(
          "invalid_arguments",
          `"${key}" is not a field of ${table}. Fields: ${[...known].filter((k) => !/phone|email|organization_id/.test(k)).join(", ")}.`,
          true,
        );
      rows = rows.filter((r) => matchesFilter(r, key, value, data));
    }
    if (args.search) {
      const text = args.search.toLowerCase();
      rows = rows.filter((r) =>
        [display(r), ...Object.entries(r)
          .filter(([k, v]) => typeof v === "string" && !/phone|email|_id$|^id$/.test(k))
          .map(([, v]) => String(v)),
         ...Object.entries(project(table, r, data))
          .filter(([k]) => k.endsWith("_name"))
          .map(([, v]) => String(v ?? ""))]
          .some((v) => v.toLowerCase().includes(text)),
      );
    }
    if (args.date_field) {
      const field = args.date_field;
      if (!known.has(field) && rows.length)
        throw new ToolError("invalid_arguments", `"${field}" is not a field of ${table}.`, true);
      const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: data.org.timezone, year: "numeric", month: "2-digit", day: "2-digit" });
      rows = rows.filter((r) => {
        const v = r[field];
        if (typeof v !== "string" || !v) return false;
        const day = /^\d{4}-\d\d-\d\d$/.test(v) ? v : fmt.format(new Date(v));
        return (!args.from || day >= args.from) && (!args.to || day <= args.to);
      });
    } else if (args.from || args.to)
      throw new ToolError("invalid_arguments", "Pass date_field together with from/to.", true);
    if (args.sort_by) {
      const key = args.sort_by;
      const dir = args.descending ? -1 : 1;
      rows = [...rows].sort((a, b) => {
        const x = a[key], y = b[key];
        if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
        return String(x ?? "").localeCompare(String(y ?? "")) * dir;
      });
    }
    const page = rows.slice(args.offset, args.offset + args.limit);
    for (const r of page.slice(0, 5)) mention(table, r.id, display(r));
    return {
      table,
      as_of: new Date(controller.workspaceLoadedAt()).toISOString(),
      total_matching: rows.length,
      returned: page.length,
      offset: args.offset,
      items: page.map((r) => project(table, r, data)),
    };
  },
});

const getRecord = defineTool({
  name: "get_record",
  scope: "core",
  description:
    "Fetch one record live from the backend (GET {table}/{id}) with its related lists (skills, materials, assignments, updates, payments). Does not change the screen.",
  parameters: {
    table: { kind: "enum", values: TABLES, required: true, description: "Record table." },
    id: { kind: "uuid", required: true, description: "Record id from query_records." },
    include_related: { kind: "boolean", default: true, description: "Also load related lists." },
  },
  async execute(args, ctx) {
    const table = assertTable(args.table);
    ctx.requireModule(table);
    const data = workspace();
    const record = NO_DETAIL_ENDPOINT.includes(table)
      ? data.tables[table]?.find((r) => r.id === args.id)
      : await ctx.get<RecordData>(`${table}/${args.id}`);
    if (!record) throw new ToolError("not_found", `No ${table} record has id ${args.id}.`);
    const related: Record<string, unknown> = {};
    if (args.include_related)
      for (const [suffix] of relations[table] ?? [])
        related[suffix] = await ctx.get<unknown>(`${table}/${args.id}/${suffix}`);
    mention(table, args.id, display(record));
    const out: Record<string, unknown> = { ...project(table, record, data) };
    for (const [key, value] of Object.entries(record))
      if (!(key in out) && !Array.isArray(value)) out[key] = value;
    for (const [key, value] of Object.entries(record))
      if (Array.isArray(value)) out[key] = value.slice(0, 40);
    return { record: out, related };
  },
});

const openRecord = defineTool({
  name: "open_record",
  scope: "core",
  description:
    "Visibly open a record's detail dialog on its page (navigates there first). Returns the record and the operations the dialog offers for its current state.",
  parameters: {
    table: { kind: "enum", values: TABLES, required: true, description: "Record table." },
    id: { kind: "uuid", required: true, description: "Record id." },
    discard_open_form: { kind: "boolean", description: "Only true if the owner agreed to discard the open form." },
  },
  async execute(args, ctx) {
    const table = assertTable(args.table) as TableModule;
    ctx.requireModule(table);
    const data = workspace();
    const row = data.tables[table]?.find((r) => r.id === args.id);
    if (!row) throw new ToolError("not_found", `No ${table} record has id ${args.id}. Use query_records to find it.`);
    const detail = controller.currentDetail();
    if (detail && detail.table === table && detail.recordId === args.id && detail.loaded && !controller.currentForm())
      return { record: project(table, row, data), operations: operationsOf() };
    await goTo(TABLE_PAGE[table]!, ctx, args.discard_open_form);
    await closeDetail(ctx);
    await showTable(table, ctx);
    if (!controller.currentPage()!.openRecord(args.id))
      throw new ToolError("precondition_failed", "The record could not be opened on this page.");
    await waitUi(() => {
      const d = controller.currentDetail();
      return !!d && d.recordId === args.id && d.loaded;
    }, ctx.signal, "The record dialog", 15000);
    const opened = controller.currentDetail()!;
    mention(table, args.id, display(row));
    return {
      record: project(table, opened.record(), workspace()),
      load_error: opened.error || null,
      operations: operationsOf(),
    };
  },
});

const listOperations = defineTool({
  name: "list_record_operations",
  scope: "core",
  description: "List the operations offered by the open record dialog (edit, deactivate, approve, status changes, add payment, …).",
  parameters: {},
  async execute() {
    const detail = controller.currentDetail();
    if (!detail) throw new ToolError("precondition_failed", "No record dialog is open. Call open_record first.");
    return { table: detail.table, id: detail.recordId, operations: operationsOf() };
  },
});

const openOperation = defineTool({
  name: "open_record_operation",
  scope: "core",
  description:
    "Click one of the open record dialog's operations, which opens the existing form or confirmation. Nothing is saved: you must then fill fields if needed and call prepare_submission.",
  parameters: {
    operation_id: { kind: "string", maxLength: 120, required: true, description: "operation_id from open_record / list_record_operations." },
  },
  async execute(args, ctx) {
    const detail = controller.currentDetail();
    if (!detail) throw new ToolError("precondition_failed", "No record dialog is open. Call open_record first.");
    const ops = detail.operations();
    const chosen = ops.find((o) => o.id === args.operation_id);
    if (!chosen)
      throw new ToolError(
        "invalid_arguments",
        `"${args.operation_id}" is not offered for this record in its current state. Offered: ${ops.map((o) => o.id).join(", ") || "none"}.`,
        true,
      );
    const table = detail.table;
    const record = detail.record();
    const related = detail.related();
    const before = controller.currentForm()?.id;
    detail.run(chosen.id);
    const form = await waitForNewForm(before, ctx);
    rememberOrigin(form.id, {
      table,
      id: record.id,
      name: display(record),
      operationId: chosen.id,
      related,
    });
    const state = describeForm(form.state());
    return {
      opened: chosen.label,
      record: display(record),
      form: state,
      next:
        chosen.op.kind === "confirm"
          ? "This is a confirmation with no fields. Explain exactly what it does, then call prepare_submission."
          : "Fill only the values the owner gave, then call prepare_submission.",
    };
  },
});

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */

const openCreateForm = defineTool({
  name: "open_create_form",
  scope: "core",
  description:
    "Navigate to the module's page and open its existing Create form (empty, with the form's own defaults). Then fill it with update_form_fields.",
  parameters: {
    module: { kind: "enum", values: CREATABLE, required: true, description: "What to create." },
    discard_open_form: { kind: "boolean", description: "Only true if the owner agreed to discard the open form." },
  },
  async execute(args, ctx) {
    ctx.requireModule(args.module);
    const existing = controller.currentForm();
    if (existing && existing.op.kind === args.module.replaceAll("-", "_") && existing.op.method !== "PATCH")
      return {
        reused: true,
        message: "The same create form is already open; continuing with it instead of opening a duplicate.",
        form: describeForm(existing.state()),
      };
    await goTo(TABLE_PAGE[args.module]!, ctx, args.discard_open_form);
    await closeDetail(ctx);
    await showTable(args.module, ctx);
    const before = controller.currentForm()?.id;
    if (!controller.currentPage()!.openCreate())
      throw new ToolError("precondition_failed", "The create form could not be opened.");
    const form = await waitForNewForm(before, ctx);
    return { form: describeForm(form.state()) };
  },
});

const openSettingsForm = defineTool({
  name: "open_settings_form",
  scope: "organization",
  description: "Open Settings › Edit workspace (organization details such as phone, address, timezone).",
  parameters: {
    discard_open_form: { kind: "boolean", description: "Only true if the owner agreed to discard the open form." },
  },
  async execute(args, ctx) {
    await goTo("Settings", ctx, args.discard_open_form);
    const before = controller.currentForm()?.id;
    if (!controller.currentPage()!.openCreate())
      throw new ToolError("precondition_failed", "The settings form could not be opened.");
    const form = await waitForNewForm(before, ctx);
    return { form: describeForm(form.state()) };
  },
});

const getActiveForm = defineTool({
  name: "get_active_form",
  scope: "core",
  description: "Read the open form: fields, current values, options, missing required fields and notes.",
  parameters: {},
  async execute() {
    return describeForm(requireForm().state());
  },
});

const DEPENDENT = ["employee_id", "quotation_id"];

const updateFormFields = defineTool({
  name: "update_form_fields",
  scope: "core",
  description:
    "Set or change values in the open form. Only pass fields the owner actually stated (or that you looked up, like a customer id). Selects accept the option's name or id. Dates: YYYY-MM-DD. Date-times: business-local YYYY-MM-DDTHH:mm. null clears a field. Values the owner typed manually are protected unless overwrite_manual_edits is true because the owner explicitly asked to change them.",
  parameters: {
    fields: { kind: "map", required: true, description: "Field name → value." },
    overwrite_manual_edits: { kind: "boolean", default: false, description: "True only when the owner explicitly asked to change a field they edited." },
  },
  async execute(args, ctx) {
    const form = requireForm();
    controller.aiForms.add(form.id);
    const entries = Object.entries(args.fields);
    const first = Object.fromEntries(entries.filter(([k]) => !DEPENDENT.includes(k)));
    const later = Object.fromEntries(entries.filter(([k]) => DEPENDENT.includes(k)));
    const results = [];
    for (const batch of [first, later]) {
      if (!Object.keys(batch).length) continue;
      await waitUi(() => !controller.currentForm()?.state().loading, ctx.signal, "Form options", 12000);
      const current = controller.currentForm();
      if (!current || current.id !== form.id)
        throw new ToolError("precondition_failed", "The form closed while it was being filled.");
      const revision = current.state().revision;
      const result = current.setFields(batch, args.overwrite_manual_edits);
      results.push(result);
      if (result.applied.length)
        await waitUi(() => (controller.currentForm()?.state().revision ?? -1) > revision, ctx.signal, "The form update");
    }
    await waitUi(() => !controller.currentForm()?.state().loading, ctx.signal, "Form options", 12000).catch(() => undefined);
    const state = controller.currentForm()?.state();
    return {
      applied: results.flatMap((r) => r.applied).map((a) => ({
        field: a.field,
        value: /phone|email/.test(a.field) ? "(set)" : a.value,
      })),
      errors: results.flatMap((r) => r.errors),
      ...(results.some((r) => r.conflicts.length)
        ? {
            protected_owner_edits: results.flatMap((r) => r.conflicts),
            note: "The owner typed these values manually. They were kept. Ask before changing them.",
          }
        : {}),
      form: state ? describeForm(state) : null,
    };
  },
});

const editLineItems = defineTool({
  name: "edit_line_items",
  scope: "quotations",
  description:
    "Edit custom line items on the open quotation form (turns on \"Customize line items\"). Use only when the owner specifies items; otherwise the job supplies service and material charges. Catalog items take their catalog price unless the owner states another price. Non-catalog items need item_name and unit_price from the owner. index is 1-based.",
  parameters: {
    action: { kind: "enum", values: ["replace", "append", "update", "remove"], required: true, description: "What to do." },
    index: { kind: "integer", min: 1, description: "Line number for update/remove." },
    items: {
      kind: "list",
      maxItems: 30,
      description: "Items for replace/append (or one item for update).",
      items: {
        item_type: { kind: "enum", values: ["service", "material", "labour", "transport", "other"], description: "Charge type." },
        catalog: { kind: "string", maxLength: 120, description: "Catalog service/material name, code or id." },
        item_name: { kind: "string", maxLength: 200, description: "Line description (non-catalog)." },
        quantity: { kind: "number", min: 0, description: "Quantity." },
        unit_price: { kind: "number", min: 0, description: "Unit price stated by the owner." },
      },
    },
  },
  async execute(args, ctx) {
    const form = requireForm();
    const revision = form.state().revision;
    const result = form.editLines(args.action, args.index, (args.items ?? []) as never);
    if (!result.ok) throw new ToolError("invalid_arguments", result.message, true);
    await waitUi(() => (controller.currentForm()?.state().revision ?? -1) > revision, ctx.signal, "The line items");
    return { message: result.message, form: describeForm(controller.currentForm()!.state()) };
  },
});

const validateForm = defineTool({
  name: "validate_form",
  scope: "core",
  description: "Check the open form with its own validation rules. Returns missing required fields and problems.",
  parameters: {},
  async execute() {
    const form = requireForm();
    const result = form.validate();
    return { valid: result.valid && !form.state().missing.length, missing_required: form.state().missing, problems: result.messages };
  },
});

const prepareSubmission = defineTool({
  name: "prepare_submission",
  scope: "core",
  description:
    "Final step for any create/update/delete/approve/record-payment: validates the open form and shows the owner an approval card bound to the exact values. This does NOT save. Only the owner's Approve/Confirm click saves. After calling it, stop and tell the owner what to review.",
  parameters: {
    summary: { kind: "string", minLength: 5, maxLength: 400, required: true, description: "Plain description of what will happen and to which record." },
    next_steps: { kind: "string", maxLength: 600, description: "Remaining steps of a multi-step request to continue after a successful save, if any." },
  },
  async execute(args) {
    const form = requireForm();
    const state = form.state();
    if (state.busy) throw new ToolError("conflict", "The form is already submitting.");
    const check = form.validate();
    if (state.missing.length || !check.valid)
      throw new ToolError(
        "precondition_failed",
        `Not ready: missing ${state.missing.join(", ") || "nothing"}${check.messages.length ? "; " + check.messages.join("; ") : ""}. Ask the owner only for the missing values.`,
      );
    controller.aiForms.add(form.id);
    const approval = approvals.prepare(form, args.summary, args.next_steps ?? null);
    return {
      data: {
        status: "awaiting_owner_approval",
        operation: approval.label,
        request: approval.endpoint.replace(/[0-9a-f-]{36}/gi, "{id}"),
        changes: approval.changes.map((c) => ({ field: c.field, before: c.before, after: /phone|email/i.test(c.field) ? "(set)" : c.after })),
        instruction:
          "Stop here. Tell the owner to review the highlighted form and press Approve in the AI panel or Confirm in the form. Do not say it is saved.",
      },
      signal: "approval_prepared" as const,
    };
  },
});

const closeActiveForm = defineTool({
  name: "close_active_form",
  scope: "core",
  description: "Cancel the current operation: close the open form without saving and withdraw any pending approval.",
  parameters: {},
  async execute(_args, ctx) {
    if (!controller.currentForm()) return { closed: false, message: "No form was open." };
    await closeForm(ctx);
    return { closed: true, message: "The form was closed. Nothing was saved." };
  },
});

const closeRecord = defineTool({
  name: "close_record",
  scope: "core",
  description: "Close the open record detail dialog.",
  parameters: {},
  async execute(_args, ctx) {
    await closeDetail(ctx);
    return { closed: true };
  },
});

const refreshData = defineTool({
  name: "refresh_data",
  scope: "core",
  description: "Reload all business records from the backend (same as the ↻ button) and wait for fresh data.",
  parameters: {},
  async execute(_args, ctx) {
    // Awaits this specific refresh (requests sent now), never an unrelated background poll.
    try {
      await controller.refreshAndWait(ctx.signal, Date.now(), 20000);
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      throw new ToolError("ui_unavailable", "Fresh data could not be loaded in time. The last synchronised data is still shown.", true);
    }
    return { refreshed_at: new Date(controller.workspaceLoadedAt()).toISOString() };
  },
});

const discoverTools = defineTool({
  name: "discover_tools",
  scope: "core",
  description:
    "Activate more business modules for this request when a multi-step task needs them. Modules: " + MODULES.join(", ") + ".",
  parameters: {
    modules: { kind: "string", maxLength: 300, required: true, description: "Comma-separated module names." },
  },
  async execute(args, ctx) {
    const wanted = args.modules.split(",").map((m) => m.trim()).filter(Boolean);
    const unknown = wanted.filter((m) => !(MODULES as readonly string[]).includes(m));
    if (unknown.length)
      throw new ToolError("invalid_arguments", `Unknown modules: ${unknown.join(", ")}. Valid: ${MODULES.join(", ")}.`, true);
    for (const m of wanted) ctx.modules.add(m as Module);
    return { active_modules: [...ctx.modules] };
  },
});

export const uiTools = [
  navigatePage,
  getCurrentView,
  setListView,
  queryRecords,
  getRecord,
  openRecord,
  listOperations,
  openOperation,
  openCreateForm,
  openSettingsForm,
  getActiveForm,
  updateFormFields,
  editLineItems,
  validateForm,
  prepareSubmission,
  closeActiveForm,
  closeRecord,
  refreshData,
  discoverTools,
];

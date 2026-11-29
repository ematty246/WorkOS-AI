import { snapshot } from "../../services/http";
import { display } from "../../services/business";
import type { RecordData } from "../../services/business";
import { wallTime } from "../../services/time";
import { recordOperations } from "../../services/operations";
import { controller } from "../actions/controller";
import type { FormHandle, FormOutcome } from "../actions/controller";
import { findEndpoint } from "../core/endpoint-catalog";

/**
 * Mandatory approval boundary for every AI-prepared write.
 *
 * The agent can only *prepare* an approval. Execution starts exclusively from a
 * trusted UI click: "Approve" in the AI panel (handled here) or the form's own
 * Confirm button. Model output such as approved=true has no effect anywhere.
 *
 * An approval is bound to: the form instance, a hash of the exact payload, the
 * signed-in owner and organization, and (for record operations) the operation
 * still being offered for the record's current state. Any change invalidates it.
 *
 * NOTE: this boundary is enforced in the browser. It is a safety and UX control
 * for the agent, not an independent server-side guarantee; the backend's own
 * authentication, role checks and business validation remain the authority.
 */

export type ApprovalStatus =
  | "pending"
  | "stale"
  | "revalidating"
  | "submitting"
  | "succeeded"
  | "failed"
  | "uncertain"
  | "rejected"
  | "expired";

export interface ApprovalChange {
  field: string;
  before: string | null;
  after: string;
}

export interface RecordRef {
  table: string;
  id: string;
  name: string;
  operationId: string;
  related: Record<string, RecordData[]>;
}

export interface Approval {
  id: string;
  formId: string;
  label: string;
  method: string;
  path: string;
  endpoint: string;
  semantics: string | null;
  target: string | null;
  hash: string;
  userId: string;
  organizationId: string;
  createdAt: number;
  status: ApprovalStatus;
  summary: string;
  changes: ApprovalChange[];
  message: string;
  nextSteps: string | null;
  response?: unknown;
}

const MASKED = new Set(["phone", "alternate_phone", "email", "supplier_phone"]);

/** Records which record operation opened each form (set by open_record_operation). */
const origins = new Map<string, RecordRef>();
export function rememberOrigin(formId: string, ref: RecordRef) {
  origins.set(formId, ref);
}

class ApprovalManager {
  private items: Approval[] = [];
  private listeners = new Set<() => void>();
  private outcomeListeners = new Set<(outcome: FormOutcome, approval: Approval | null) => void>();

  constructor() {
    controller.subscribe(() => this.sweep());
    controller.onOutcome((outcome) => this.settle(outcome));
  }

  list() {
    return this.items;
  }
  pending() {
    return this.items.find((a) =>
      ["pending", "stale", "revalidating", "submitting"].includes(a.status),
    );
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  /** Reports outcomes of agent-touched forms, with the approval when there was one. */
  onOutcome(listener: (outcome: FormOutcome, approval: Approval | null) => void) {
    this.outcomeListeners.add(listener);
    return () => {
      this.outcomeListeners.delete(listener);
    };
  }

  private emit() {
    this.items = [...this.items];
    for (const listener of this.listeners) listener();
  }
  private patch(id: string, change: Partial<Approval>) {
    const index = this.items.findIndex((a) => a.id === id);
    if (index === -1) return;
    this.items[index] = { ...this.items[index]!, ...change };
    this.emit();
  }

  /** Called by the prepare_submission tool after the form validated. */
  prepare(form: FormHandle, summary: string, nextSteps: string | null): Approval {
    const session = snapshot();
    if (!session || session.role !== "owner") throw Error("An owner session is required.");
    const state = form.state();
    const org = controller.workspace()?.org;
    const zone = org?.timezone ?? "UTC";
    const origin = origins.get(form.id) ?? null;
    const row = form.op.row as RecordData | undefined;

    const before = (name: string, kind: string): string | null => {
      if (!row || row[name] === undefined || row[name] === null) return row ? "" : null;
      const raw = row[name];
      if (kind === "datetime" && typeof raw === "string")
        return wallTime(new Date(raw), zone).replace("T", " ");
      const field = state.fields.find((f) => f.name === name);
      const option = field?.options?.find((o) => o.value === String(raw));
      return option?.label ?? String(raw);
    };
    const changes: ApprovalChange[] = [];
    for (const field of state.fields) {
      const prior = before(field.name, field.kind);
      const after =
        field.kind === "datetime" ? field.value.replace("T", " ") : field.display;
      const changed = row
        ? (prior ?? "") !== after && !(prior === null && !after)
        : !!field.value;
      if (!changed) continue;
      changes.push({
        field: field.label,
        before: MASKED.has(field.name) && prior ? "•••• (on file)" : prior,
        after,
      });
    }
    if (state.lines && state.customLines)
      changes.push({
        field: "Line items",
        before: null,
        after: state.lines
          .map((l) => `${l.item_name} × ${l.quantity} @ ${l.unit_price}`)
          .join("; "),
      });

    const endpoint = findEndpoint(state.method, state.path);
    for (const item of this.items)
      if (["pending", "stale"].includes(item.status))
        item.status = "expired";
    const approval: Approval = {
      id: crypto.randomUUID(),
      formId: form.id,
      label: state.label,
      method: state.method,
      path: state.path,
      endpoint: `${state.method} /api/${state.path}`,
      semantics: endpoint?.notes ?? null,
      target: origin ? `${origin.name} (${origin.table})` : null,
      hash: state.hash,
      userId: session.user_id,
      organizationId: session.organization_id,
      createdAt: Date.now(),
      status: "pending",
      summary: summary.slice(0, 400),
      changes,
      message: "",
      nextSteps: nextSteps ? nextSteps.slice(0, 600) : null,
    };
    this.items.push(approval);
    if (this.items.length > 20) this.items.splice(0, this.items.length - 20);
    form.highlight(true);
    this.emit();
    return approval;
  }

  /** Trusted entry point: only the Approve button in the AI panel calls this. */
  async approve(id: string): Promise<void> {
    const approval = this.items.find((a) => a.id === id);
    if (!approval || approval.status !== "pending") return;
    const fail = (status: ApprovalStatus, message: string) =>
      this.patch(id, { status, message });
    const session = snapshot();
    if (
      !session ||
      session.role !== "owner" ||
      session.user_id !== approval.userId ||
      session.organization_id !== approval.organizationId
    )
      return fail("expired", "The signed-in session changed. Nothing was submitted.");
    const form = controller.currentForm();
    if (!form || form.id !== approval.formId)
      return fail("expired", "The prepared form is no longer open. Nothing was submitted.");
    if (form.state().hash !== approval.hash)
      return fail("stale", "The form changed after it was prepared. Review it again.");

    const origin = origins.get(approval.formId);
    if (origin) {
      this.patch(id, { status: "revalidating", message: "Re-checking the record…" });
      try {
        // Authoritative re-check: waits for requests sent after this click,
        // so a background poll that happened to finish cannot satisfy it.
        await controller.refreshAndWait(AbortSignal.timeout(15000), Date.now(), 15000);
      } catch {
        return fail("failed", "Could not re-check the record before submitting. Nothing was submitted.");
      }
      const data = controller.workspace();
      const row = data?.tables[origin.table]?.find((r) => r.id === origin.id);
      const still =
        data &&
        row &&
        recordOperations(origin.table, row, row, origin.related, data).some(
          (o) => o.id === origin.operationId,
        );
      if (!still)
        return fail(
          "failed",
          `"${origin.operationId}" is no longer allowed for ${display(row ?? { id: origin.id })} in its current state. Nothing was submitted.`,
        );
      const now = snapshot();
      if (!now || now.user_id !== approval.userId || now.organization_id !== approval.organizationId)
        return fail("expired", "The signed-in session changed. Nothing was submitted.");
      const current = controller.currentForm();
      if (!current || current.id !== approval.formId || current.state().hash !== approval.hash)
        return fail("stale", "The form changed while re-checking. Review it again.");
    }
    // Background synchronisation may have shown that someone else changed the record being edited.
    const conflicts = controller.currentForm()?.state().conflicts ?? [];
    if (conflicts.length)
      return fail(
        "stale",
        "The record was changed elsewhere after this form was prepared (" +
          conflicts.join(", ") +
          "). Review the latest values before approving again. Nothing was submitted.",
      );
    this.patch(id, { status: "submitting", message: "Submitting through the existing form…" });
    const started = controller.currentForm()?.submit();
    if (!started?.ok)
      fail("pending", started?.message ?? "The form could not be submitted.");
  }

  reject(id: string) {
    const approval = this.items.find((a) => a.id === id);
    if (!approval || !["pending", "stale"].includes(approval.status)) return;
    this.patch(id, { status: "rejected", message: "Rejected by the owner. Nothing was submitted." });
    const form = controller.currentForm();
    if (form?.id === approval.formId) {
      form.highlight(false);
      form.close();
    }
  }

  /** Owner re-confirms after reviewing manual edits: re-binds to the current payload. */
  rebind(id: string) {
    const approval = this.items.find((a) => a.id === id);
    const form = controller.currentForm();
    if (!approval || approval.status !== "stale" || !form || form.id !== approval.formId) return;
    this.patch(id, { status: "expired" });
    this.prepare(form, approval.summary, approval.nextSteps);
  }

  cancelAll(reason: string) {
    for (const item of this.items)
      if (["pending", "stale", "revalidating"].includes(item.status)) {
        item.status = "expired";
        item.message = reason;
      }
    controller.currentForm()?.highlight(false);
    this.emit();
  }

  clear() {
    this.items = [];
    origins.clear();
    this.emit();
  }

  private sweep() {
    let changed = false;
    const form = controller.currentForm();
    for (const item of this.items) {
      if (!["pending", "stale"].includes(item.status)) continue;
      if (!form || form.id !== item.formId) {
        item.status = "expired";
        item.message = "The form was closed. Nothing was submitted.";
        changed = true;
        continue;
      }
      const same = form.state().hash === item.hash;
      if (item.status === "pending" && !same) {
        item.status = "stale";
        item.message = "The form changed after it was prepared. Review the new values.";
        changed = true;
      } else if (item.status === "stale" && same && !form.state().conflicts.length) {
        item.status = "pending";
        item.message = "";
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  private settle(outcome: FormOutcome) {
    const approval =
      [...this.items]
        .reverse()
        .find(
          (a) =>
            a.formId === outcome.formId &&
            ["pending", "stale", "revalidating", "submitting"].includes(a.status),
        ) ?? null;
    if (approval) {
      const status: ApprovalStatus =
        outcome.status === "succeeded" || outcome.status === "no_changes"
          ? "succeeded"
          : outcome.status === "uncertain"
            ? "uncertain"
            : outcome.status === "closed"
              ? "expired"
              : approval.status === "submitting"
                ? "failed"
                : approval.status;
      this.patch(approval.id, {
        status,
        message: outcome.message,
        ...(outcome.response !== undefined ? { response: outcome.response } : {}),
      });
    }
    if (approval || controller.aiForms.has(outcome.formId))
      for (const listener of this.outcomeListeners)
        listener(outcome, approval ? this.items.find((a) => a.id === approval.id) ?? null : null);
  }
}

export const approvals = new ApprovalManager();

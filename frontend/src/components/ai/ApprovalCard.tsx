import { AlertTriangle, CheckCircle2, Info, Loader2, ShieldCheck, XCircle } from "lucide-react";
import type { Approval } from "../../ai/approvals/manager";
import { useAI } from "./AIProvider";

const STATUS: Record<Approval["status"], string> = {
  pending: "Waiting for your approval",
  stale: "Changed since prepared",
  revalidating: "Re-checking the record…",
  submitting: "Submitting…",
  succeeded: "Saved",
  failed: "Not saved",
  uncertain: "Outcome uncertain",
  rejected: "Rejected",
  expired: "Expired",
};

const METHOD: Record<string, string> = {
  POST: "Create / action",
  PATCH: "Update",
  PUT: "Update",
  DELETE: "Remove / deactivate",
};

export function ApprovalCard({ approval }: { approval: Approval }) {
  const { approve, reject, rebind } = useAI();
  const live = ["pending", "stale", "revalidating", "submitting"].includes(approval.status);
  const working = ["revalidating", "submitting"].includes(approval.status);
  const showBefore = approval.changes.some((c) => c.before !== null);
  return (
    <section className={"ai-approval " + approval.status} aria-label={"Approval: " + approval.label}>
      <div className="ai-approval-head">
        <span className="ai-approval-icon" aria-hidden="true">
          <ShieldCheck size={16} />
        </span>
        <div className="ai-approval-title">
          <span className="ai-approval-kicker">Approval required · {METHOD[approval.method] ?? approval.method}</span>
          <strong>{approval.label}</strong>
        </div>
        <span className="ai-chip">
          {working && <Loader2 size={11} className="ai-spin" aria-hidden="true" />}
          {STATUS[approval.status]}
        </span>
      </div>
      {approval.target && (
        <p className="ai-approval-target">
          <span>Target record</span>
          <b>{approval.target}</b>
        </p>
      )}
      {approval.summary && <p className="ai-approval-summary">{approval.summary}</p>}
      {approval.changes.length > 0 ? (
        <div className="ai-diff-wrap">
          <table className="ai-diff">
            <caption className="sr-only">Expected changes</caption>
            <thead>
              <tr>
                <th scope="col">Field</th>
                {showBefore && <th scope="col">Current</th>}
                <th scope="col">New value</th>
              </tr>
            </thead>
            <tbody>
              {approval.changes.map((c) => (
                <tr key={c.field}>
                  <th scope="row">{c.field}</th>
                  {showBefore && <td className="before">{c.before || "—"}</td>}
                  <td className="after">{c.after || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ai-approval-note">
          <Info size={13} aria-hidden="true" /> No field values: this is a confirmation.
        </p>
      )}
      {approval.semantics && (
        <p className="ai-approval-consequence">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>{approval.semantics}</span>
        </p>
      )}
      <code className="ai-approval-endpoint" title="Backend operation">
        {approval.endpoint.replace(/[0-9a-f-]{36}/gi, "…")}
      </code>
      {approval.message && (
        <p className={"ai-approval-message " + approval.status}>
          {approval.status === "succeeded" ? (
            <CheckCircle2 size={13} aria-hidden="true" />
          ) : approval.status === "failed" || approval.status === "rejected" ? (
            <XCircle size={13} aria-hidden="true" />
          ) : (
            <Info size={13} aria-hidden="true" />
          )}
          <span>{approval.message}</span>
        </p>
      )}
      {live && (
        <div className="ai-approval-actions">
          <button
            type="button"
            className="ai-reject"
            disabled={!["pending", "stale"].includes(approval.status)}
            onClick={() => reject(approval.id)}
          >
            Reject
          </button>
          {approval.status === "stale" ? (
            <button type="button" className="primary" onClick={() => rebind(approval.id)}>
              I reviewed the new values
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={approval.status !== "pending"}
              onClick={(e) => approve(approval.id, e.nativeEvent.isTrusted)}
            >
              {working ? <Loader2 size={14} className="ai-spin" aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}
              Approve &amp; submit
            </button>
          )}
        </div>
      )}
    </section>
  );
}

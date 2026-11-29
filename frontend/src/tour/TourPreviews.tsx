import { Check, Loader2, ShieldCheck } from "lucide-react";
import { ui } from "./languages";
import type { LanguagePack } from "./tourTypes";

/**
 * Clearly labelled example cards used to explain AI approvals and execution
 * progress without running the AI agent. They mirror the real components'
 * appearance (English UI text, as in the app) and their buttons do nothing.
 */
export function TourPreviewCard({ kind, pack }: { kind: "approval" | "trace"; pack: LanguagePack }) {
  return (
    <div className="vg-preview" data-tour={"tour-preview-" + kind} aria-label={ui(pack, "example_only")}>
      <span className="vg-preview-tag">{ui(pack, "example_only")}</span>
      {kind === "approval" ? (
        <section className="ai-approval pending" aria-hidden="true">
          <div className="ai-approval-head">
            <span className="ai-approval-icon">
              <ShieldCheck size={16} />
            </span>
            <div className="ai-approval-title">
              <span className="ai-approval-kicker">Approval required · Create / action</span>
              <strong>Create customer</strong>
            </div>
            <span className="ai-chip">Waiting for your approval</span>
          </div>
          <p className="ai-approval-summary">Create a new customer record.</p>
          <div className="ai-diff-wrap">
            <table className="ai-diff">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>New value</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>Full name</th>
                  <td className="after">Arun Kumar</td>
                </tr>
                <tr>
                  <th>City</th>
                  <td className="after">Chennai</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="ai-approval-actions">
            <button type="button" className="ai-reject" tabIndex={-1} disabled>
              Reject
            </button>
            <button type="button" className="primary" tabIndex={-1} disabled>
              <ShieldCheck size={14} /> Approve &amp; submit
            </button>
          </div>
        </section>
      ) : (
        <div className="ai-msg assistant running vg-trace" aria-hidden="true">
          <p className="ai-thinking">
            <Loader2 size={14} /> Filled form fields
          </p>
          <details className="ai-trace" open>
            <summary>
              <span>Step 3 of 4</span>
            </summary>
            <ol>
              {[
                ["success", "Opened page"],
                ["success", "Opened create form"],
                ["running", "Filled form fields"],
              ].map(([s, l]) => (
                <li key={l} className={"ai-step " + s}>
                  <span className="ai-step-icon">{s === "success" ? <Check size={11} /> : <Loader2 size={11} />}</span>
                  <span>{l}</span>
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}
    </div>
  );
}

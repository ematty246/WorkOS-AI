import { useEffect, useRef, useSyncExternalStore } from "react";
import type { KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  AudioLines,
  ChevronUp,
  CornerDownLeft,
  Loader2,
  Minimize2,
  Plug,
  SendHorizontal,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import SafeMarkdown from "../SafeMarkdown";
import { subscribeOverlay, topOverlay } from "../../services/overlay";
import { connectPuter, DEFAULT_MODEL, signInPuter } from "../../ai/providers/puter";
import { usePuterStatus } from "../../ai/providers/use-puter-status";
import { useAI, useAIState, useApprovals } from "./AIProvider";
import { ApprovalCard } from "./ApprovalCard";
import { BrandLogo } from "../Shell";
import { ExecutionTrace, currentStep } from "./ExecutionTrace";
import "./ai.css";

const PUTER_LABEL: Record<string, string> = {
  idle: "Not connected",
  loading: "Connecting…",
  unavailable: "Unavailable",
  signed_out: "Not connected",
  ready: "Connected",
  error: "Error",
};

const PLACEHOLDER = "Ask anything or dictate with Wispr Flow...";

/** Example requests. Clicking one only places the text in the input; the owner still sends it. */
const EXAMPLES = [
  "Add a customer named Arun Kumar",
  "Show pending service requests",
  "Increase cleaning solution stock by 20 litres",
  "Show this month’s revenue",
];

/**
 * Persistent WorkOS AI command bar. Mounted once in the owner workspace layout,
 * so it survives navigation. When an existing dialog is open (dialogs are modal
 * and make the page inert), the bar is portalled into that dialog so the owner
 * can keep typing or dictating follow-up commands. All state lives in the AI
 * store, so moving between portal targets loses nothing.
 */
export function AICommandBar() {
  const ai = useAI();
  const state = useAIState();
  const puter = usePuterStatus();
  const list = useApprovals();
  const host = useSyncExternalStore(subscribeOverlay, topOverlay, topOverlay);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);

  const live = list.filter((a) => ["pending", "stale", "revalidating", "submitting"].includes(a.status));
  const last = [...state.entries].reverse().find((e) => e.role === "assistant");
  const step = state.running && last?.role === "assistant" ? currentStep(last.traces) : null;
  const ready = puter.state === "ready";
  const busySubmitting = live.some((a) => ["revalidating", "submitting"].includes(a.status));

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.entries, state.expanded, live.length]);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 132) + "px";
  }, [state.draft, host, state.expanded]);

  // Keep the cursor in the command input when the panel is opened.
  useEffect(() => {
    if (state.expanded) input.current?.focus({ preventScroll: true });
  }, [state.expanded]);

  const submit = () => {
    if (!ready) return;
    if (ai.send(state.draft)) ai.store.set({ draft: "" });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      // Keep Escape from closing the dialog the bar may live in.
      e.preventDefault();
      e.stopPropagation();
      ai.store.set({ expanded: false });
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const status = state.running
    ? (step ?? "Thinking…")
    : busySubmitting
      ? "Submitting approved operation…"
      : live.length
        ? live.length === 1
          ? "Approval pending"
          : live.length + " approvals pending"
        : null;

  const composer = (
    <div className="ai-composer">
      <div className="ai-input" data-tour="ai-input">
        {ready ? (
          <textarea
            ref={input}
            rows={1}
            value={state.draft}
            placeholder={PLACEHOLDER}
            aria-label="Command for WorkOS AI"
            aria-describedby="ai-dictation-hint"
            onChange={(e) => ai.store.set({ draft: e.target.value })}
            onKeyDown={onKey}
            maxLength={4000}
          />
        ) : (
          <div className="ai-connect">
            <span>{puter.message}</span>
            {puter.state === "signed_out" || puter.state === "idle" ? (
              <button type="button" className="primary sm" onClick={() => void signInPuter()}>
                <Plug size={15} /> Connect Puter
              </button>
            ) : puter.state === "loading" ? (
              <Loader2 size={16} className="ai-spin" aria-label="Connecting" />
            ) : (
              <button type="button" className="sm" onClick={() => void connectPuter()}>
                Retry
              </button>
            )}
          </div>
        )}
        {state.running ? (
          <button type="button" className="ai-send stop" onClick={ai.stop} title="Stop" aria-label="Stop execution">
            <Square size={14} />
          </button>
        ) : (
          ready && (
            <button
              type="button"
              className="ai-send"
              data-tour="ai-send"
              onClick={submit}
              disabled={!state.draft.trim() || busySubmitting}
              title="Send (Enter)"
              aria-label="Send command"
            >
              <SendHorizontal size={16} />
            </button>
          )
        )}
      </div>
      <p className="ai-hint" id="ai-dictation-hint" data-tour="ai-hint">
        <AudioLines aria-hidden="true" />
        <span>
          Speak with <b>Wispr Flow</b>, then press <kbd>Enter</kbd> to send · <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line
        </span>
      </p>
    </div>
  );

  const bar = (
    <div
      className={"ai-dock" + (state.expanded ? " open" : "") + (host ? " in-dialog" : "")}
      role="region"
      aria-label="WorkOS AI"
    >
      {state.expanded ? (
        <div className="ai-panel" data-tour="ai-panel">
          <div className="ai-panel-head">
            <span className="ai-mark has-image" aria-hidden="true">
              <BrandLogo size={15} />
            </span>
            <span className="ai-title">
              <b>
                WorkOS <em>AI</em>
              </b>
              <span className={"ai-conn " + puter.state} title={puter.message} data-tour="ai-conn">
                <i aria-hidden="true" /> {PUTER_LABEL[puter.state] ?? puter.state}
                {puter.username ? ` · ${puter.username}` : ""}
              </span>
            </span>
            <span className="ai-model" title="Configured model" data-tour="ai-model">
              <Sparkles aria-hidden="true" />
              {DEFAULT_MODEL}
            </span>
            <button
              type="button"
              className="ai-icon"
              data-tour="ai-clear"
              title="Clear conversation"
              aria-label="Clear conversation"
              onClick={ai.clear}
              disabled={!state.entries.length && !live.length}
            >
              <Trash2 size={15} />
            </button>
            <button
              type="button"
              className="ai-icon"
              data-tour="ai-minimize"
              title="Minimize (Esc)"
              aria-label="Minimize WorkOS AI"
              aria-expanded={true}
              onClick={() => ai.store.set({ expanded: false })}
            >
              <Minimize2 size={15} />
            </button>
          </div>
          {status && (
            <div className={"ai-progress" + (live.length && !state.running ? " pending" : "")} role="status">
              {state.running || busySubmitting ? <Loader2 size={13} className="ai-spin" /> : <ShieldCheck size={13} />}
              <span>{status}</span>
            </div>
          )}
          <div className="ai-log" ref={log} aria-live="polite" data-tour="ai-log">
            {!state.entries.length && (
              <div className="ai-empty">
                <span className="ai-empty-mark" aria-hidden="true">
                  <AudioLines />
                </span>
                <strong>Tell WorkOS AI what to do</strong>
                <span>
                  It navigates, opens the right form and fills it in. You review every value and approve before anything is saved.
                </span>
                <div className="ai-examples" data-tour="ai-examples">
                  {EXAMPLES.map((x) => (
                    <button
                      type="button"
                      key={x}
                      className="ai-example"
                      disabled={!ready}
                      onClick={() => {
                        ai.store.set({ draft: x });
                        input.current?.focus();
                      }}
                    >
                      <CornerDownLeft aria-hidden="true" />
                      {x}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {state.entries.map((e) =>
              e.role === "user" ? (
                <div key={e.id} className="ai-msg user">
                  {e.text}
                </div>
              ) : e.role === "event" ? (
                <div key={e.id} className={"ai-msg event " + e.tone}>
                  <SafeMarkdown text={e.text} />
                </div>
              ) : (
                <div key={e.id} className={"ai-msg assistant " + e.status}>
                  {e.status === "running" && !e.text && (
                    <p className="ai-thinking">
                      <Loader2 size={14} className="ai-spin" /> {currentStep(e.traces) ?? "Working…"}
                    </p>
                  )}
                  {e.text && <SafeMarkdown text={e.text} />}
                  {e.error && (
                    <p className="ai-error" role="alert">
                      {e.error}
                    </p>
                  )}
                  <ExecutionTrace traces={e.traces} open={e.status === "running"} />
                </div>
              ),
            )}
            {live.map((a) => (
              <ApprovalCard key={a.id} approval={a} />
            ))}
          </div>
          {composer}
          <p className="ai-privacy" data-tour="ai-privacy">
            Your commands, the current screen and the business records needed for a request are sent to Puter (
            {DEFAULT_MODEL}). Passwords, sign-in tokens and stored phone numbers or emails are never sent. Nothing is saved
            without your approval.
          </p>
        </div>
      ) : (
        <>
          {status && (
            <button
              type="button"
              className={"ai-status" + (live.length && !state.running ? " pending" : "")}
              onClick={() => ai.store.set({ expanded: true })}
            >
              {state.running || busySubmitting ? <Loader2 size={12} className="ai-spin" /> : <i aria-hidden="true" />}
              {status}
            </button>
          )}
          <div className="ai-bar" data-tour="ai-bar">
            <button
              type="button"
              className="ai-toggle"
              data-tour="ai-toggle"
              aria-expanded={false}
              aria-label="Expand WorkOS AI"
              title="Open WorkOS AI"
              onClick={() => ai.store.set({ expanded: true })}
            >
              <span className="ai-mark has-image" aria-hidden="true">
                <BrandLogo size={14} />
              </span>
              <span className={"ai-dot " + puter.state} aria-hidden="true" />
              <ChevronUp size={14} aria-hidden="true" />
            </button>
            {composer}
          </div>
        </>
      )}
    </div>
  );
  return createPortal(bar, host ?? document.body);
}

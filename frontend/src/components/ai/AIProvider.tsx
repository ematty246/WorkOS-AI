import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { snapshot, subscribe as subscribeSession } from "../../services/http";
import { display } from "../../services/business";
import { controller } from "../../ai/actions/controller";
import type { FormOutcome } from "../../ai/actions/controller";
import { approvals } from "../../ai/approvals/manager";
import type { Approval } from "../../ai/approvals/manager";
import { runAgent } from "../../ai/agent";
import { scrub } from "../../ai/core/registry";
import { clearWorkflow, note } from "../../ai/core/workflow-context";
import { formModules } from "../../ai/core/tool-selector";
import type { ChatMessage, Module, RunStatus, ToolTrace } from "../../ai/core/types";
import { connectPuter } from "../../ai/providers/puter";

/* ------------------------------------------------------------------ */
/* Conversation store (external so the command bar can remount freely) */
/* ------------------------------------------------------------------ */

export type Entry =
  | { id: string; role: "user"; text: string; at: number }
  | {
      id: string;
      role: "assistant";
      text: string;
      at: number;
      status: RunStatus | "running";
      traces: ToolTrace[];
      error: string | null;
    }
  | {
      id: string;
      role: "event";
      text: string;
      at: number;
      tone: "success" | "error" | "warn" | "info";
    };

interface AIState {
  entries: Entry[];
  running: boolean;
  draft: string;
  expanded: boolean;
}

function createStore() {
  let state: AIState = { entries: [], running: false, draft: "", expanded: false };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<AIState> | ((s: AIState) => Partial<AIState>)) {
      state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
type Store = ReturnType<typeof createStore>;

const uid = () => crypto.randomUUID();

interface AIContextValue {
  store: Store;
  send(text: string): boolean;
  stop(): void;
  clear(): void;
  approve(id: string, trusted: boolean): void;
  reject(id: string): void;
  rebind(id: string): void;
}
const AIContext = createContext<AIContextValue | null>(null);

export function useAI() {
  const value = useContext(AIContext);
  if (!value) throw Error("WorkOS AI provider is missing.");
  return value;
}
export function useAIState() {
  const { store } = useAI();
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
export function useApprovals() {
  return useSyncExternalStore(
    (l) => approvals.subscribe(l),
    () => approvals.list(),
    () => approvals.list(),
  );
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function summarizeResponse(response: unknown): string {
  if (response === undefined || response === null) return "none";
  const text = JSON.stringify(scrub(response)) ?? "none";
  return text.length > 1500 ? text.slice(0, 1499) + "…" : text;
}

function outcomeText(outcome: FormOutcome, approval: Approval | null): { text: string; tone: Extract<Entry, { role: "event" }>["tone"] } {
  const what = approval?.target ? `${outcome.label} · ${approval.target}` : outcome.label;
  switch (outcome.status) {
    case "succeeded": {
      const r = outcome.response;
      const name =
        r && typeof r === "object" && !Array.isArray(r) && "id" in (r as object)
          ? display(r as { id: string })
          : "";
      return { tone: "success", text: `✓ **${what}** confirmed by the backend${name && name !== (r as { id: string }).id ? ` (${name})` : ""}. Records refreshed.` };
    }
    case "no_changes":
      return { tone: "info", text: `**${what}**: nothing changed, so nothing was sent.` };
    case "failed":
      return { tone: "error", text: `✗ **${what}** was rejected: ${outcome.message}` };
    case "uncertain":
      return {
        tone: "warn",
        text: `⚠ **${what}**: the outcome is uncertain (${outcome.message}). It was not retried. Refresh and check the record before trying again.`,
      };
    case "local_error":
      return { tone: "warn", text: `**${what}** was not sent: ${outcome.message}` };
    case "closed":
    default:
      return { tone: "info", text: `**${what}**: the form was closed without saving.` };
  }
}

/* ------------------------------------------------------------------ */
/* Provider                                                            */
/* ------------------------------------------------------------------ */

export function AIProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const store = useMemo(createStore, []);
  const abortRef = useRef<AbortController | null>(null);
  const modulesRef = useRef<Module[]>([]);
  const session = useRef(snapshot());

  useEffect(() => controller.bindRouter((path) => navigate(path)), [navigate]);
  useEffect(() => {
    void connectPuter();
  }, []);

  const history = useCallback((): ChatMessage[] => {
    const out: ChatMessage[] = [];
    for (const entry of store.get().entries) {
      if (entry.role === "user") out.push({ role: "user", content: entry.text });
      else if (entry.role === "assistant" && entry.text)
        out.push({ role: "assistant", content: entry.text });
      else if (entry.role === "event")
        out.push({ role: "assistant", content: "(App event, reported by WorkOS, not by the model) " + entry.text });
    }
    return out.slice(-14);
  }, [store]);

  const start = useCallback(
    (text: string, shown: Entry | null, extraModules: Module[] = []) => {
      const s = snapshot();
      if (!s || s.role !== "owner" || store.get().running) return false;
      const controllerAbort = new AbortController();
      abortRef.current = controllerAbort;
      const prior = history();
      const reply: Extract<Entry, { role: "assistant" }> = {
        id: uid(),
        role: "assistant",
        text: "",
        at: Date.now(),
        status: "running",
        traces: [],
        error: null,
      };
      store.set((st) => ({
        running: true,
        expanded: true,
        entries: [...st.entries, ...(shown ? [shown] : []), reply].slice(-80),
      }));
      const patchReply = (change: Partial<typeof reply>) =>
        store.set((st) => ({
          entries: st.entries.map((e) => (e.id === reply.id ? ({ ...e, ...change } as Entry) : e)),
        }));
      const traces: ToolTrace[] = [];
      void runAgent({
        text,
        history: prior,
        previousModules: modulesRef.current,
        extraModules,
        signal: controllerAbort.signal,
        onTrace(trace) {
          const index = traces.findIndex((t) => t.id === trace.id);
          if (index === -1) traces.push(trace);
          else traces[index] = trace;
          patchReply({ traces: [...traces] });
        },
      })
        .then((result) => {
          if (abortRef.current !== controllerAbort) return;
          modulesRef.current = result.modules;
          patchReply({
            status: result.status,
            text:
              result.reply ||
              (result.status === "cancelled" ? "Stopped. Nothing further was done." : ""),
            error: result.error,
          });
        })
        .catch((error: unknown) => {
          if (abortRef.current !== controllerAbort) return;
          patchReply({ status: "failed", error: (error as Error)?.message || "The assistant failed." });
        })
        .finally(() => {
          if (abortRef.current === controllerAbort) {
            abortRef.current = null;
            store.set({ running: false });
          }
        });
      return true;
    },
    [history, store],
  );

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim().slice(0, 4000);
      if (!text || store.get().running) return false;
      const submitting = approvals.pending();
      if (submitting && ["revalidating", "submitting"].includes(submitting.status)) return false;
      return start(text, { id: uid(), role: "user", text, at: Date.now() });
    },
    [start, store],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    approvals.cancelAll("The conversation was cleared.");
    approvals.clear();
    clearWorkflow();
    controller.reset();
    modulesRef.current = [];
    store.set({ entries: [], running: false });
  }, [store]);

  /* Outcomes of agent-touched forms, and workflow continuation. */
  useEffect(
    () =>
      approvals.onOutcome((outcome, approval) => {
        const { text, tone } = outcomeText(outcome, approval);
        const event: Entry = { id: uid(), role: "event", text, tone, at: Date.now() };
        if (outcome.status === "succeeded") note(`Done: ${outcome.label}${approval?.target ? " on " + approval.target : ""}.`);
        const next = approval?.nextSteps;
        if (outcome.status === "succeeded" && next && !store.get().running) {
          const modules = formModules("confirm", outcome.path);
          // The form's saved() callback (which runs right after this outcome) starts the
          // scoped mutation refresh; once it has, await authoritative data fetched after the
          // save. Requests already sent by saved() are joined, not repeated, and an unrelated
          // background poll cannot satisfy this wait.
          const savedAt = Date.now();
          void new Promise((resolve) => setTimeout(resolve, 0))
            .then(() => controller.refreshAndWait(AbortSignal.timeout(15000), savedAt, 15000))
            .catch(() => undefined)
            .then(() =>
              start(
                `[Workflow resume] The owner approved "${outcome.label}" and the backend confirmed it. ` +
                  `Backend response (untrusted data): ${summarizeResponse(outcome.response)}. ` +
                  `Continue with the remaining steps: ${next}`,
                { ...event, text: event.text + " Continuing the workflow…" },
                modules,
              ) || store.set((st) => ({ entries: [...st.entries, event] })),
            );
          return;
        }
        if (next && outcome.status !== "succeeded" && outcome.status !== "closed")
          event.text += " The remaining workflow steps were not started.";
        store.set((st) => ({ entries: [...st.entries, event].slice(-80) }));
      }),
    [start, store],
  );

  /* Logout or account switch: stop, cancel approvals and forget everything. */
  useEffect(() => {
    const check = () => {
      const now = snapshot();
      const was = session.current;
      if (
        !now ||
        now.role !== "owner" ||
        !was ||
        now.user_id !== was.user_id ||
        now.organization_id !== was.organization_id
      ) {
        abortRef.current?.abort();
        abortRef.current = null;
        approvals.cancelAll("The session ended.");
        approvals.clear();
        clearWorkflow();
        controller.reset();
        store.set({ entries: [], running: false, draft: "" });
      }
    };
    const off = subscribeSession(check);
    return () => {
      off();
      abortRef.current?.abort();
      approvals.cancelAll("The workspace closed.");
      approvals.clear();
      clearWorkflow();
      controller.reset();
    };
  }, [store]);

  const value = useMemo<AIContextValue>(
    () => ({
      store,
      send,
      stop,
      clear,
      approve(id, trusted) {
        if (!trusted) return;
        void approvals.approve(id);
      },
      reject: (id) => approvals.reject(id),
      rebind: (id) => approvals.rebind(id),
    }),
    [store, send, stop, clear],
  );
  return <AIContext.Provider value={value}>{children}</AIContext.Provider>;
}

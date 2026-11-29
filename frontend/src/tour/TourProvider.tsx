import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAI } from "../components/ai/AIProvider";
import { useSession } from "../services/session-context";
import { TourController } from "./TourController";
import type { TourSnapshot } from "./TourController";
import { storageKey } from "./tourStorage";
import { TourOverlay } from "./TourOverlay";
import { TourWelcome } from "./TourWelcome";
import { TourCompletion } from "./TourCompletion";
import "./tour.css";

const TourContext = createContext<TourController | null>(null);

/** The Voice Guide controller, or null outside the owner workspace. */
export function useTour() {
  return useContext(TourContext);
}

export function useTourState(ctrl: TourController): TourSnapshot {
  return useSyncExternalStore(ctrl.subscribe, ctrl.getSnapshot, ctrl.getSnapshot);
}

/**
 * Mounted inside the owner shell (inside the router, session and AI providers).
 * It is independent of the AI agent: it only reads/sets the panel's expanded
 * flag for display and never sends commands or runs tools.
 */
export function TourProvider({ children }: { children: ReactNode }) {
  const user = useSession();
  const ai = useAI();
  const navigate = useNavigate();
  const loc = useLocation();
  const key = storageKey(user.user_id, user.organization_id);
  const deps = useRef({ navigate, path: loc.pathname });
  deps.current = { navigate, path: loc.pathname };
  const [ctrl] = useState(
    () =>
      new TourController(key, {
        navigate: (p) => deps.current.navigate(p),
        path: () => location.pathname,
        aiExpanded: () => ai.store.get().expanded,
        setAiExpanded: (open) => ai.store.set({ expanded: open }),
      }),
  );
  const state = useTourState(ctrl);
  const focusBefore = useRef<HTMLElement | null>(null);

  // Stop narration on sign-out, session loss or leaving the owner workspace.
  useEffect(() => () => ctrl.dispose(), [ctrl]);

  // Offer the welcome / resume prompt once per browser session. No audio plays until the owner acts.
  useEffect(() => {
    const flag = "workos.voiceguide.offered." + key;
    try {
      if (sessionStorage.getItem(flag)) return;
      sessionStorage.setItem(flag, "1");
    } catch {
      /* ignore */
    }
    const t = setTimeout(() => ctrl.offerWelcome(), 600);
    return () => clearTimeout(t);
  }, [ctrl, key]);

  // Pause if the route changes underneath the guide (browser back, a link).
  const step = state.steps[state.index];
  useEffect(() => {
    if (!step) return;
    if (!["highlighting", "loading", "playing", "paused"].includes(state.status)) return;
    if (loc.pathname !== step.route) ctrl.interrupt("routeChanged");
  }, [loc.pathname, state.status, step, ctrl]);

  // Remember and restore focus around a tour session.
  const running = !["idle", "welcome", "completed", "skipped"].includes(state.status);
  useEffect(() => {
    if (running) {
      if (!focusBefore.current) focusBefore.current = document.activeElement as HTMLElement | null;
    } else if (focusBefore.current) {
      const el = focusBefore.current;
      focusBefore.current = null;
      if (el.isConnected) el.focus({ preventScroll: true });
    }
  }, [running]);

  // Keyboard: Escape exits; real AI commands are held until the tour exits.
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        ctrl.exit();
        return;
      }
      const inAi = (e.target as HTMLElement | null)?.closest?.(".ai-dock");
      if (inAi && e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        ctrl.interrupt("aiBlocked");
      }
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.(".ai-send, .ai-approval-actions button, .ai-example")) {
        e.preventDefault();
        e.stopPropagation();
        ctrl.interrupt("aiBlocked");
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("click", onClick, true);
    };
  }, [running, ctrl]);

  return (
    <TourContext.Provider value={ctrl}>
      {children}
      <TourOverlay ctrl={ctrl} state={state} />
      {state.welcome && <TourWelcome ctrl={ctrl} state={state} />}
      {state.completion && <TourCompletion ctrl={ctrl} state={state} />}
    </TourContext.Provider>
  );
}

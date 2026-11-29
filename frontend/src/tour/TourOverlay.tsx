import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { subscribeOverlay, topOverlay } from "../services/overlay";
import type { TourController, TourSnapshot } from "./TourController";
import { targetBox } from "./TourTargetRegistry";
import type { Box } from "./TourTargetRegistry";
import { TourControls } from "./TourControls";
import { TourPointer } from "./TourPointer";
import type { Side } from "./TourPointer";
import { TourPreviewCard } from "./TourPreviews";

const GAP = 18;

interface Layout {
  box: Box | null;
  panel: { top: number; left: number; width: number };
  side: Side | null;
}

/**
 * Spotlight, pointer and narration panel. Portalled into the top-most open
 * dialog when one is open (dialogs make the rest of the page inert), exactly
 * like the AI command bar. Positions are measured from the live DOM every frame.
 */
export function TourOverlay({ ctrl, state }: { ctrl: TourController; state: TourSnapshot }) {
  const host = useSyncExternalStore(subscribeOverlay, topOverlay, topOverlay);
  const panelRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const active = !["idle", "welcome", "completed", "skipped"].includes(state.status);
  const step = state.steps[state.index];

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = "";
    const tick = () => {
      const el = ctrl.target();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pad = step?.padding ?? 6;
      let box: Box | null = null;
      if (el && el.isConnected) {
        const b = targetBox(el, !!step?.column && state.targetId === step.target);
        box = { top: b.top - pad, left: b.left - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
      }
      const p = panelRef.current;
      const ph = p?.offsetHeight || 240;
      const { panel, side } = place(box, ph, vw, vh, step?.pointer ?? "auto");
      const key = JSON.stringify([box && [box.top, box.left, box.width, box.height].map(Math.round), panel, side]);
      if (key !== last) {
        last = key;
        setLayout({ box, panel, side });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, ctrl, step, state.targetId]);

  // Move keyboard focus to the panel when the tour starts (the owner can tab out freely).
  const started = useRef(false);
  useEffect(() => {
    if (active && !started.current) {
      started.current = true;
      requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    }
    if (!active) started.current = false;
  }, [active]);

  if (!active) return null;
  const box = layout?.box ?? null;
  const ui = (
    <div className="vg-root" role="presentation" data-vg-step={step?.id} data-vg-target={state.targetId ?? ""} data-vg-status={state.status}>
      {/* Click shield: the page is dimmed and not operable during narration (Escape or Exit leaves). */}
      <div className="vg-shield" aria-hidden="true" />
      {box ? (
        <div
          className="vg-spot"
          aria-hidden="true"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
        />
      ) : (
        <div className="vg-dim" aria-hidden="true" />
      )}
      {step?.ui?.preview && <TourPreviewCard kind={step.ui.preview} pack={state.pack} />}
      {box && layout?.side && <TourPointer box={box} side={layout.side} />}
      <div
        ref={panelRef}
        className="vg-panel-wrap"
        style={layout ? { top: layout.panel.top, left: layout.panel.left, width: layout.panel.width } : { visibility: "hidden" }}
      >
        <TourControls ctrl={ctrl} state={state} />
      </div>
    </div>
  );
  return createPortal(ui, host ?? document.body);
}

/** Chooses a panel position that does not cover the target, and the pointer side between them. */
function place(box: Box | null, ph: number, vw: number, vh: number, pref: string) {
  const width = vw < 640 ? vw - 16 : Math.min(420, vw - 24);
  const clampX = (x: number) => Math.max(8, Math.min(x, vw - width - 8));
  const clampY = (y: number) => Math.max(8, Math.min(y, vh - ph - 8));
  if (!box) return { panel: { top: clampY((vh - ph) / 2), left: clampX((vw - width) / 2), width }, side: null as Side | null };
  if (vw < 640) {
    // Mobile: dock at the edge opposite the target.
    const below = box.top + box.height / 2 < vh / 2;
    return {
      panel: { top: below ? vh - ph - 8 : 8, left: 8, width },
      side: (below ? "bottom" : "top") as Side,
    };
  }
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const space = {
    bottom: vh - (box.top + box.height),
    top: box.top,
    right: vw - (box.left + box.width),
    left: box.left,
  };
  const fits: Record<Side, boolean> = {
    bottom: space.bottom >= ph + GAP + 26,
    top: space.top >= ph + GAP + 26,
    right: space.right >= width + GAP + 26,
    left: space.left >= width + GAP + 26,
  };
  const order: Side[] = (
    pref !== "auto" ? [pref as Side, "bottom", "top", "right", "left"] : ["bottom", "top", "right", "left"]
  ).filter((s, i, a) => a.indexOf(s) === i) as Side[];
  const side = order.find((s) => fits[s]);
  const off = GAP + 26; // room for the pointer
  if (side === "bottom") return { panel: { top: box.top + box.height + off, left: clampX(cx - width / 2), width }, side };
  if (side === "top") return { panel: { top: box.top - ph - off, left: clampX(cx - width / 2), width }, side };
  if (side === "right") return { panel: { top: clampY(cy - ph / 2), left: box.left + box.width + off, width }, side };
  if (side === "left") return { panel: { top: clampY(cy - ph / 2), left: box.left - width - off, width }, side };
  // Large targets: put the panel in the corner farthest from the target's centre.
  const top = cy > vh / 2 ? 8 : vh - ph - 8;
  const left = cx > vw / 2 ? 8 : vw - width - 8;
  return { panel: { top, left, width }, side: null };
}

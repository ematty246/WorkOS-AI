import type { TutorialFormKind } from "./tourTypes";

/**
 * Target lookup for the Voice Guide.
 *
 * Components mark themselves with stable `data-tour="…"` attributes. The guide
 * never matches visible text, CSS classes or screen coordinates. Rectangles are
 * read from the live DOM every frame, so the spotlight follows scrolling,
 * resizing, sidebar collapse and dialogs.
 */

export function findTarget(id: string): HTMLElement | null {
  // Prefer a match inside the top-most open dialog (the rest of the page is inert).
  const dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]"));
  const selector = `[data-tour="${CSS.escape(id)}"]`;
  for (let i = dialogs.length - 1; i >= 0; i--) {
    const hit = dialogs[i].querySelector<HTMLElement>(selector);
    if (hit) return hit;
  }
  return document.querySelector<HTMLElement>(selector);
}

export function isShown(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  // Off-canvas (e.g. the collapsed mobile sidebar) is hidden, unless a horizontally
  // scrollable container (a wide table) can bring it into view.
  if ((r.right <= 0 || r.left >= window.innerWidth) && !inHorizontalScroller(el)) return false;
  const style = getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

function inHorizontalScroller(el: HTMLElement) {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const ox = getComputedStyle(p).overflowX;
    if ((ox === "auto" || ox === "scroll") && p.scrollWidth > p.clientWidth) {
      const pr = p.getBoundingClientRect();
      return pr.right > 0 && pr.left < window.innerWidth;
    }
  }
  return false;
}

/** Waits for a target using DOM mutations (no polling timer), bounded by `timeout`. */
export function waitForTarget(id: string, timeout: number, alive: () => boolean): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    const check = () => {
      const el = findTarget(id);
      return el && isShown(el) ? el : null;
    };
    const first = check();
    if (first) return resolve(first);
    let finished = false;
    const finish = (el: HTMLElement | null) => {
      if (finished) return;
      finished = true;
      observer.disconnect();
      clearTimeout(timer);
      resolve(el);
    };
    const observer = new MutationObserver(() => {
      if (!alive()) return finish(null);
      const el = check();
      if (el) finish(el);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-tour", "open", "class"] });
    const timer = setTimeout(() => finish(check()), timeout);
  });
}

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Rectangle of a target; for table columns, the header plus up to three body cells. */
export function targetBox(el: HTMLElement, column: boolean): Box {
  let r = el.getBoundingClientRect();
  if (column && el instanceof HTMLTableCellElement) {
    const table = el.closest("table");
    const index = el.cellIndex;
    const rows = table ? Array.from(table.tBodies[0]?.rows ?? []).slice(0, 3) : [];
    let top = r.top,
      bottom = r.bottom;
    for (const row of rows) {
      const cell = row.cells[index];
      if (!cell) continue;
      const c = cell.getBoundingClientRect();
      top = Math.min(top, c.top);
      bottom = Math.max(bottom, c.bottom);
    }
    r = new DOMRect(r.left, top, r.width, bottom - top);
  }
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

/** Scrolls the target (including nested scroll containers and dialogs) into view and waits until it settles. */
export async function bringIntoView(el: HTMLElement, alive: () => boolean) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const r = el.getBoundingClientRect();
  const margin = 96;
  if (r.top < margin || r.bottom > window.innerHeight - margin || r.left < 0 || r.right > window.innerWidth)
    el.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? "start" : "center", inline: "nearest", behavior: reduce ? "auto" : "smooth" });
  // Wait until the position is stable for two frames (bounded).
  let last = "";
  for (let i = 0; i < 40 && alive(); i++) {
    await new Promise((res) => requestAnimationFrame(() => res(null)));
    const b = el.getBoundingClientRect();
    const key = Math.round(b.top) + ":" + Math.round(b.left);
    if (key === last) break;
    last = key;
  }
}

/* ------------------------------------------------------------------ */
/* Page bridge: lets the guide open read-only previews on owner pages   */
/* ------------------------------------------------------------------ */

export interface TourPageHandle {
  /** Owner page name as used by pages/Business.tsx ("Customers", "Service requests"…). */
  page: string;
  /** Opens a form as a tutorial preview. Returns false when it cannot be opened. */
  openPreview(kind: TutorialFormKind): boolean;
  closePreview(): void;
  previewKind(): TutorialFormKind | null;
  /** Opens the first record of a table read-only. Returns false when there are no records. */
  openFirstRecord(table: string): boolean;
  closeRecord(): void;
  tourRecordOpen(): string | null;
  setTable(table: string): void;
  currentTable(): string;
  /** The table the page opens with (e.g. "employees" rather than the "skills" tab). */
  defaultTable(): string;
  /** True when the owner has their own form or record open (never closed by the guide). */
  userBusy(): boolean;
}

let current: TourPageHandle | null = null;
const waiters = new Set<() => void>();

export const tourBridge = {
  register(handle: TourPageHandle) {
    current = handle;
    for (const w of waiters) w();
    return () => {
      if (current === handle) current = null;
    };
  },
  get page() {
    return current;
  },
  /** Resolves when a page with this name registers (bounded). */
  waitForPage(name: string, timeout: number): Promise<TourPageHandle | null> {
    if (current?.page === name) return Promise.resolve(current);
    return new Promise((resolve) => {
      const check = () => {
        if (current?.page === name) {
          waiters.delete(check);
          clearTimeout(timer);
          resolve(current);
        }
      };
      waiters.add(check);
      const timer = setTimeout(() => {
        waiters.delete(check);
        resolve(current?.page === name ? current : null);
      }, timeout);
    });
  },
  /** Set while the guide is running; read by BusinessForm to refuse real submissions of tutorial forms. */
  active: false,
};

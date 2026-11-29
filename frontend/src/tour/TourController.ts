import { AudioEngine } from "./AudioEngine";
import { englishPack, loadLanguage } from "./languages";
import { PAGE_NAMES, PAGE_ROUTES, TOUR_STEPS } from "./tourSteps";
import { readPrefs, writePrefs } from "./tourStorage";
import { bringIntoView, findTarget, tourBridge, waitForTarget } from "./TourTargetRegistry";
import type { Lang, LanguagePack, PageId, TourMode, TourPrefs, TourStatus, TourStep } from "./tourTypes";

/**
 * Voice Guide state machine.
 *
 * Every asynchronous step (navigation, waiting for a target, audio) carries an
 * execution token. Any user action that changes the step (Next, Previous, Skip,
 * Exit, language change) issues a new token, so stale callbacks are ignored.
 * The guide only reads the DOM, navigates, and opens tutorial previews through
 * the page bridge; it never submits, saves or runs AI tools.
 */

export type TourMessage = "blocked" | "routeChanged" | "autoplay" | "audioError" | "aiBlocked" | null;

export interface TourSnapshot {
  status: TourStatus;
  mode: TourMode;
  steps: TourStep[];
  index: number;
  targetId: string | null;
  fallbackNote: TourStep["fallbackNote"] | "notAvailable" | null;
  audioMissing: boolean;
  message: TourMessage;
  prefs: TourPrefs;
  pack: LanguagePack;
  welcome: "first" | "resume" | null;
  completion: { pages: number; steps: number } | null;
  previewing: Lang | null;
  previewMissing: boolean;
}

export interface TourDeps {
  navigate: (path: string) => void;
  path: () => string;
  aiExpanded: () => boolean;
  setAiExpanded: (open: boolean) => void;
}

export class TourController {
  readonly audio = new AudioEngine();
  private token = 0;
  private listeners = new Set<() => void>();
  private aiRestore: boolean | null = null;
  private state: TourSnapshot;
  private storage: string;
  private deps: TourDeps;

  constructor(storage: string, deps: TourDeps) {
    this.storage = storage;
    this.deps = deps;

    const prefs = readPrefs(storage);
    this.state = {
      status: "idle",
      mode: "full",
      steps: TOUR_STEPS,
      index: 0,
      targetId: null,
      fallbackNote: null,
      audioMissing: false,
      message: null,
      prefs,
      pack: englishPack(),
      welcome: null,
      completion: null,
      previewing: null,
      previewMissing: false,
    };
    this.audio.setSpeed(prefs.speed);
    this.audio.setVolume(prefs.volume);
    this.audio.setMuted(prefs.muted);
    this.audio.onChange(() => this.syncAudio());
    void loadLanguage(prefs.language).then((pack) => this.set({ pack }));
    void this.audio.loadManifest();
  }

  /* ---------------------------------------------------------------- store */

  get snapshot() {
    return this.state;
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.state;
  private set(patch: Partial<TourSnapshot>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
  private savePrefs(patch: Partial<TourPrefs>) {
    const prefs = { ...this.state.prefs, ...patch };
    writePrefs(this.storage, prefs);
    this.set({ prefs });
  }
  get active() {
    return !["idle", "welcome", "completed", "skipped"].includes(this.state.status);
  }
  get step(): TourStep | undefined {
    return this.state.steps[this.state.index];
  }

  private syncAudio() {
    const s = this.state.status;
    if (!["loading", "playing", "paused", "highlighting"].includes(s)) return;
    if (this.audio.loading) this.set({ status: "loading" });
    else if (this.audio.playing) this.set({ status: "playing" });
  }

  /* ------------------------------------------------------------- welcome */

  /** Shows the welcome (first visit) or resume prompt. Never plays audio by itself. */
  offerWelcome() {
    const { status } = this.state.prefs;
    if (status === "never") this.set({ welcome: "first", status: "welcome" });
    else if (status === "in_progress" && this.state.prefs.lastStep) this.set({ welcome: "resume", status: "welcome" });
  }
  dismissWelcome() {
    this.audio.stop();
    if (this.state.prefs.status === "never") this.savePrefs({ status: "skipped" });
    this.set({ welcome: null, status: "idle", previewing: null });
  }

  /* --------------------------------------------------------------- start */

  startFull(resume = false) {
    let index = 0;
    if (resume && this.state.prefs.lastStep) {
      const i = TOUR_STEPS.findIndex((s) => s.id === this.state.prefs.lastStep);
      if (i >= 0) index = i;
    }
    this.audio.stop();
    this.savePrefs({ status: "in_progress" });
    this.set({ welcome: null, completion: null, mode: "full", steps: TOUR_STEPS, previewing: null });
    void this.go(index);
  }

  startPage(page: PageId) {
    const steps = TOUR_STEPS.filter((s) => s.page === page && !s.nav);
    if (!steps.length) return;
    this.audio.stop();
    this.set({ welcome: null, completion: null, mode: "page", steps, previewing: null });
    void this.go(0);
  }

  /* ----------------------------------------------------------- execution */

  private alive(token: number) {
    return () => token === this.token;
  }

  private async go(index: number) {
    const token = ++this.token;
    const alive = this.alive(token);
    this.audio.stop();
    const steps = this.state.steps;
    if (index >= steps.length) return this.finish();
    index = Math.max(0, index);
    const step = steps[index];
    this.set({ index, status: "preparing", targetId: null, fallbackNote: null, audioMissing: false, message: null });
    tourBridge.active = true;

    // 1. Navigate when needed, without closing anything the owner opened.
    const pageName = PAGE_NAMES[step.page];
    if (this.deps.path() !== step.route) {
      if (tourBridge.page?.userBusy()) return this.block();
      this.cleanupPageUi();
      this.set({ status: "navigating" });
      this.deps.navigate(step.route);
    }
    const handle = await tourBridge.waitForPage(pageName, 8000);
    if (!alive()) return;

    // 2. Reconcile tutorial previews towards what this step needs.
    const ui = step.ui ?? {};
    if (handle) {
      if ((ui.form || ui.record || ui.tab) && handle.userBusy()) return this.block();
      const tab = ui.tab ?? handle.defaultTable();
      if (handle.currentTable() !== tab) {
        if (handle.userBusy()) return this.block();
        if (handle.previewKind()) handle.closePreview();
        if (handle.tourRecordOpen()) handle.closeRecord();
        handle.setTable(tab);
        await frames(2);
      }
      const kind = handle.previewKind();
      if (kind && kind !== ui.form) handle.closePreview();
      const rec = handle.tourRecordOpen();
      if (rec && rec !== ui.record) handle.closeRecord();
      if (ui.record && handle.tourRecordOpen() !== ui.record) handle.openFirstRecord(ui.record);
      if (ui.form && handle.previewKind() !== ui.form) handle.openPreview(ui.form);
    }
    if (ui.ai) {
      if (this.aiRestore === null) this.aiRestore = this.deps.aiExpanded();
      this.deps.setAiExpanded(ui.ai === "expanded");
    } else this.restoreAi();
    await frames(2);
    if (!alive()) return;

    // 3. Wait for the real target (bounded), then fall back to a safe explanation target.
    this.set({ status: "waiting" });
    const wait = ui.form || ui.record ? 4000 : 2500;
    let el = await waitForTarget(step.target, wait, alive);
    let used = step.target;
    let note: TourSnapshot["fallbackNote"] = null;
    if (!el && alive()) {
      for (const id of [step.fallback, ui.form ? "form-header" : null, ui.record ? "detail-header" : null, "page-heading"]) {
        if (!id) continue;
        el = await waitForTarget(id, 600, alive);
        if (el) {
          used = id;
          note = step.fallbackNote ?? "notAvailable";
          break;
        }
      }
    }
    if (!alive()) return;
    if (el) await bringIntoView(el, alive);
    if (!alive()) return;
    this.set({ status: "highlighting", targetId: el ? used : null, fallbackNote: el ? note : "notAvailable" });

    if (this.state.mode === "full") this.savePrefs({ lastPage: step.page, lastStep: step.id, status: "in_progress" });
    const next = steps[index + 1];
    if (next) void this.audio.preload(this.state.prefs.language, next.key);

    // 4. Narrate. Advancing happens only on the audio "ended" event.
    await this.speak(token);
  }

  private async speak(token: number) {
    const step = this.step;
    if (!step || token !== this.token) return;
    this.set({ status: "loading", message: null, audioMissing: false });
    const result = await this.audio.play(this.state.prefs.language, step.key);
    if (token !== this.token) return;
    if (result === "ended") return this.advance(token);
    if (result === "cancelled") return;
    if (result === "missing") return this.set({ status: "paused", audioMissing: true });
    if (result === "blocked") return this.set({ status: "paused", message: "autoplay" });
    this.set({ status: "paused", audioMissing: true, message: "audioError" });
  }

  private advance(token: number) {
    if (token !== this.token) return;
    this.set({ status: "transitioning" });
    void this.go(this.state.index + 1);
  }

  private block() {
    this.audio.stop();
    this.set({ status: "blocked", message: "blocked" });
  }

  private finish() {
    this.token++;
    this.audio.stop();
    this.cleanupPageUi();
    this.restoreAi();
    tourBridge.active = false;
    if (this.state.mode === "full") {
      this.savePrefs({ status: "completed", lastPage: null, lastStep: null });
      const pages = new Set(this.state.steps.map((s) => s.page)).size;
      this.set({ status: "completed", targetId: null, completion: { pages, steps: this.state.steps.length } });
    } else this.set({ status: "idle", targetId: null });
  }

  private cleanupPageUi() {
    const page = tourBridge.page;
    if (!page) return;
    if (page.previewKind()) page.closePreview();
    if (page.tourRecordOpen()) page.closeRecord();
  }

  private restoreAi() {
    if (this.aiRestore === null) return;
    this.deps.setAiExpanded(this.aiRestore);
    this.aiRestore = null;
  }

  /* -------------------------------------------------------------- controls */

  pause() {
    if (!this.active) return;
    this.audio.pause();
    this.set({ status: "paused" });
  }

  resume() {
    if (!this.active) return;
    if (this.state.status === "blocked") return void this.go(this.state.index);
    if (this.state.audioMissing) return;
    const token = this.token;
    if (this.audio.hasSource) {
      this.audio.resume(() => this.advance(token));
      this.set({ status: "playing", message: null });
    } else void this.speak(token);
  }

  replay() {
    if (!this.active) return;
    if (this.state.status === "blocked" || !this.state.targetId) return void this.go(this.state.index);
    void this.speak(this.token);
  }

  next() {
    if (this.active) void this.go(this.state.index + 1);
  }
  previous() {
    if (this.active) void this.go(Math.max(0, this.state.index - 1));
  }
  skipPage() {
    if (!this.active) return;
    const { steps, index } = this.state;
    const page = steps[index]?.page;
    let i = index + 1;
    while (i < steps.length && steps[i].page === page) i++;
    void this.go(i);
  }

  exit() {
    this.token++;
    this.audio.stop();
    this.cleanupPageUi();
    this.restoreAi();
    tourBridge.active = false;
    this.set({ status: "idle", targetId: null, message: null, completion: null, welcome: null });
  }

  /** Called when the route changes underneath the guide (back button, a link). */
  interrupt(reason: "routeChanged" | "aiBlocked") {
    if (!this.active) return;
    if (reason === "routeChanged") {
      this.token++;
      this.audio.stop();
      this.set({ status: "blocked", message: "routeChanged", targetId: null });
    } else {
      this.audio.pause();
      this.set({ status: "paused", message: "aiBlocked" });
    }
  }

  closeCompletion() {
    this.set({ completion: null, status: "idle" });
  }

  /* ------------------------------------------------------------ settings */

  async setLanguage(language: Lang) {
    this.savePrefs({ language });
    const pack = await loadLanguage(language);
    if (this.state.prefs.language !== language) return;
    this.set({ pack });
    // Replay the current explanation in the new language, on the same target.
    if (this.active && this.state.targetId !== null && this.state.status !== "blocked") void this.speak(this.token);
  }
  setSpeed(speed: number) {
    this.audio.setSpeed(speed);
    this.savePrefs({ speed });
  }
  setVolume(volume: number) {
    this.audio.setVolume(volume);
    this.savePrefs({ volume });
    if (volume > 0 && this.state.prefs.muted) this.setMuted(false);
  }
  setMuted(muted: boolean) {
    this.audio.setMuted(muted);
    this.savePrefs({ muted });
  }

  /** Plays the short preview sentence in a language (only when the guide is not narrating). */
  async previewVoice(lang: Lang, key = "tour.preview") {
    if (this.active) return;
    if (this.state.prefs.language !== lang) await this.setLanguage(lang);
    this.set({ previewing: lang, previewMissing: false });
    const r = await this.audio.play(lang, key);
    if (this.state.previewing === lang) this.set({ previewing: null, previewMissing: r === "missing" || r === "error" });
  }
  stopPreview() {
    if (this.state.previewing) {
      this.audio.stop();
      this.set({ previewing: null });
    }
  }

  /** The current target element, looked up fresh (it may re-render). */
  target() {
    return this.state.targetId ? findTarget(this.state.targetId) : null;
  }

  pageRoute(page: PageId) {
    return PAGE_ROUTES[page];
  }

  dispose() {
    this.token++;
    tourBridge.active = false;
    this.audio.dispose();
    this.listeners.clear();
  }
}

function frames(n: number) {
  return new Promise<void>((resolve) => {
    let i = 0;
    const tick = () => (++i >= n ? resolve() : requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  });
}

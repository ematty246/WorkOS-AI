import type { Lang } from "./tourTypes";

/**
 * Narration playback on a single native HTMLAudioElement.
 *
 * - Only one narration plays at a time; starting another cancels the previous.
 * - Every play() gets a token. Completion and error callbacks fire only for the
 *   current token, so a late "ended" event can never advance the wrong step.
 * - Audio files are pre-generated MP3s in /public/narration, listed in
 *   /public/narration/manifest.json. Missing files are reported, not faked.
 */

export type PlayResult = "ended" | "missing" | "blocked" | "error" | "cancelled";

interface ManifestEntry {
  path: string;
  status?: string;
  size?: number;
}
interface Manifest {
  languages?: Partial<Record<Lang, { entries?: Record<string, ManifestEntry> }>>;
}

const BASE = (import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");

export class AudioEngine {
  private audio: HTMLAudioElement | null = null;
  private preloader: HTMLAudioElement | null = null;
  private token = 0;
  private settle: ((r: PlayResult) => void) | null = null;
  private manifestLoad: Promise<Manifest | null> | null = null;
  private speed = 1;
  private volume = 1;
  private muted = false;
  private listeners = new Set<() => void>();
  playing = false;
  loading = false;

  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit() {
    for (const l of this.listeners) l();
  }

  /** Loads the generated manifest once. The app keeps working when it does not exist yet. */
  loadManifest(): Promise<Manifest | null> {
    if (!this.manifestLoad)
      this.manifestLoad = fetch(BASE + "narration/manifest.json", { cache: "no-cache" })
        .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
        .catch(() => null);
    return this.manifestLoad;
  }

  /** URL of a generated narration file, or null when it was not generated. */
  async url(lang: Lang, id: string): Promise<string | null> {
    const m = await this.loadManifest();
    const entry = m?.languages?.[lang]?.entries?.[id];
    if (!entry || (entry.status && entry.status !== "ok") || !entry.path) return null;
    return BASE + "narration/" + entry.path.replace(/^\/+/, "");
  }

  private element() {
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.preload = "auto";
    }
    return this.audio;
  }

  private apply(a: HTMLAudioElement) {
    a.playbackRate = this.speed;
    a.defaultPlaybackRate = this.speed;
    a.volume = this.volume;
    a.muted = this.muted;
  }

  /** Plays one narration file and resolves when it finishes (or is cancelled). */
  async play(lang: Lang, id: string): Promise<PlayResult> {
    this.stop();
    const token = ++this.token;
    this.loading = true;
    this.emit();
    const src = await this.url(lang, id);
    if (token !== this.token) return "cancelled";
    if (!src) {
      this.loading = false;
      this.emit();
      return "missing";
    }
    const a = this.element();
    return new Promise<PlayResult>((resolve) => {
      const done = (r: PlayResult) => {
        if (token !== this.token && r !== "cancelled") return;
        a.onended = a.onerror = a.onplaying = a.onpause = null;
        this.settle = null;
        this.playing = false;
        this.loading = false;
        this.emit();
        resolve(r);
      };
      this.settle = done;
      a.onended = () => token === this.token && done("ended");
      a.onerror = () => token === this.token && done("error");
      a.onplaying = () => {
        if (token !== this.token) return;
        this.loading = false;
        this.playing = true;
        this.emit();
      };
      a.onpause = () => {
        if (token !== this.token || a.ended) return;
        this.playing = false;
        this.emit();
      };
      a.src = src;
      this.apply(a);
      a.currentTime = 0;
      a.play().catch((e: unknown) => {
        if (token !== this.token) return;
        // Autoplay restrictions: keep the step and wait for a user gesture.
        if (e instanceof DOMException && e.name === "NotAllowedError") {
          this.loading = false;
          this.playing = false;
          this.emit();
          this.settle = null;
          a.onended = () => token === this.token && done("ended");
          resolve("blocked");
        } else if (!(e instanceof DOMException && e.name === "AbortError")) done("error");
      });
    });
  }

  /** Resumes after a pause or an autoplay block. The pending play() promise is not re-created. */
  resume(onEnded?: () => void) {
    const a = this.audio;
    if (!a || !a.src) return;
    const token = this.token;
    if (onEnded)
      a.onended = () => {
        if (token !== this.token) return;
        this.playing = false;
        this.emit();
        onEnded();
      };
    this.apply(a);
    void a.play().catch(() => {});
  }

  pause() {
    this.audio?.pause();
    this.playing = false;
    this.emit();
  }

  stop() {
    this.token++;
    const settle = this.settle;
    this.settle = null;
    if (this.audio) {
      this.audio.onended = this.audio.onerror = this.audio.onplaying = this.audio.onpause = null;
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
    }
    this.playing = false;
    this.loading = false;
    settle?.("cancelled");
    this.emit();
  }

  get hasSource() {
    return !!this.audio?.getAttribute("src");
  }

  /** Warms the cache for the next narration only. */
  async preload(lang: Lang, id: string) {
    const src = await this.url(lang, id);
    if (!src) return;
    if (!this.preloader) {
      this.preloader = new Audio();
      this.preloader.preload = "auto";
    }
    if (this.preloader.src !== new URL(src, location.href).href) this.preloader.src = src;
  }

  setSpeed(s: number) {
    this.speed = s;
    if (this.audio) this.apply(this.audio);
  }
  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.audio) this.apply(this.audio);
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.audio) this.apply(this.audio);
  }

  dispose() {
    this.stop();
    this.listeners.clear();
    if (this.preloader) this.preloader.removeAttribute("src");
  }
}

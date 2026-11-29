import type { Lang, TourPrefs } from "./tourTypes";

/** Bump when the step list changes so stored resume points are not reused blindly. */
export const TOUR_VERSION = 1;

const DEFAULTS: TourPrefs = {
  language: "en",
  speed: 1,
  volume: 1,
  muted: false,
  status: "never",
  lastPage: null,
  lastStep: null,
  version: TOUR_VERSION,
};

const LANGS: Lang[] = ["en", "ta", "hi", "te", "ml", "kn"];

/** Preferences are scoped to the signed-in owner and their organization. */
export function storageKey(userId: string, orgId: string) {
  return `workos.voiceguide.v1.${orgId}.${userId}`;
}

export function readPrefs(key: string): TourPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null") as Partial<TourPrefs> | null;
    if (!raw || typeof raw !== "object") return { ...DEFAULTS };
    const prefs: TourPrefs = { ...DEFAULTS, ...raw };
    if (!LANGS.includes(prefs.language)) prefs.language = "en";
    if (![0.8, 1, 1.15, 1.3].includes(prefs.speed)) prefs.speed = 1;
    prefs.volume = Math.min(1, Math.max(0, Number(prefs.volume) || 0));
    if (prefs.version !== TOUR_VERSION) {
      // Content changed: keep preferences, forget the resume point.
      prefs.lastPage = null;
      prefs.lastStep = null;
      if (prefs.status === "in_progress") prefs.status = "never";
      prefs.version = TOUR_VERSION;
    }
    return prefs;
  } catch {
    return { ...DEFAULTS };
  }
}

export function writePrefs(key: string, prefs: TourPrefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* storage unavailable (private mode): preferences live for this session only */
  }
}

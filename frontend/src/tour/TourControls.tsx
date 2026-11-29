import { useEffect, useState } from "react";
import {
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { narration, ui, SPEEDS } from "./languages";
import { LanguageSelect } from "./LanguageSelector";
import type { TourController, TourSnapshot } from "./TourController";

/** Floating narration panel: subtitles, progress and playback controls. */
export function TourControls({ ctrl, state }: { ctrl: TourController; state: TourSnapshot }) {
  const { pack, prefs, steps, index, status } = state;
  const step = steps[index];
  const [more, setMore] = useState(false);
  const [info, setInfo] = useState<{ required: boolean | null; choices: string[] }>({ required: null, choices: [] });
  const t = (k: string, v?: Record<string, string | number>) => ui(pack, k, v);

  // Field steps: read required/optional and the available choices from the real field.
  useEffect(() => {
    if (!step?.field || state.targetId !== step.target) {
      setInfo({ required: null, choices: [] });
      return;
    }
    const el = ctrl.target();
    const input = el?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea");
    const choices =
      input instanceof HTMLSelectElement
        ? Array.from(input.options)
            .filter((o) => o.value)
            .map((o) => o.text)
        : [];
    setInfo({ required: input ? input.required : null, choices });
  }, [ctrl, step, state.targetId]);

  if (!step) return null;
  const entry = narration(pack, step.key);
  const pages = [...new Set(steps.map((s) => s.page))];
  const pageNo = pages.indexOf(step.page) + 1;
  const inPage = steps.filter((s) => s.page === step.page);
  const stepNo = inPage.indexOf(step) + 1;
  const playing = status === "playing";
  const busy = ["preparing", "navigating", "waiting", "loading", "transitioning"].includes(status);
  const pct = Math.round(((index + 1) / steps.length) * 100);
  const message =
    state.message === "blocked"
      ? t("blocked")
      : state.message === "routeChanged"
        ? t("route_changed")
        : state.message === "autoplay"
          ? t("autoplay")
          : state.message === "aiBlocked"
            ? t("ai_blocked")
            : state.message === "audioError"
              ? t("audio_error")
              : null;
  const note =
    state.fallbackNote === "noRecords"
      ? t("no_records")
      : state.fallbackNote === "conditional"
        ? t("conditional")
        : state.fallbackNote === "notConnected"
          ? t("not_connected")
          : state.fallbackNote === "notAvailable"
            ? t("not_available")
            : null;

  return (
    <section
      className="vg-panel"
      role="dialog"
      aria-modal="false"
      aria-label={t("brand")}
      tabIndex={-1}
      lang={prefs.language}
    >
      <header className="vg-head">
        <span className="vg-mark" aria-hidden="true">
          <AudioLines />
        </span>
        <div className="vg-head-text">
          <b>{t("brand")}</b>
          <small>
            {t("page." + step.page)} · {state.mode === "page" ? t("this_page") : t("page_of", { n: pageNo, total: pages.length })}
          </small>
        </div>
        {(playing || status === "loading") && (
          <span className={"vg-eq" + (status === "loading" ? " loading" : "")} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
        )}
        <button type="button" className="vg-icon" onClick={() => ctrl.exit()} aria-label={t("exit")} title={t("exit") + " (Esc)"}>
          <X />
        </button>
      </header>

      <div className="vg-progress" aria-hidden="true">
        <i style={{ width: pct + "%" }} />
      </div>

      <div className="vg-body" aria-live="polite">
        <span className="vg-step">{t("step_of", { n: stepNo, total: inPage.length })}</span>
        <h3 className="vg-title">{entry.title}</h3>
        <p className="vg-subtitle">{entry.narration}</p>
        {(info.required !== null || info.choices.length > 0) && (
          <div className="vg-field-info">
            {info.required !== null && (
              <span className={"badge " + (info.required ? "red" : "gray")}>
                <i aria-hidden="true" />
                {info.required ? t("required") : t("optional")}
              </span>
            )}
            {info.choices.length > 0 && (
              <span className="vg-choices">
                <b>{t("choices")}:</b> {info.choices.slice(0, 8).join(" · ")}
                {info.choices.length > 8 ? " …" : ""}
              </span>
            )}
          </div>
        )}
        {note && (
          <p className="vg-note">
            <Info aria-hidden="true" /> {note}
          </p>
        )}
        {state.audioMissing && !message && (
          <p className="vg-note">
            <VolumeX aria-hidden="true" /> {t("no_audio")}
          </p>
        )}
        {message && (
          <div className="vg-message" role="status">
            <span>{message}</span>
            {(state.message === "blocked" || state.message === "routeChanged" || state.message === "autoplay" || state.message === "aiBlocked") && (
              <button type="button" className="sm primary" onClick={() => ctrl.resume()}>
                {t("continue")}
              </button>
            )}
            {state.message === "aiBlocked" && (
              <button type="button" className="sm" onClick={() => ctrl.exit()}>
                {t("exit")}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="vg-controls" role="toolbar" aria-label={t("brand")}>
        <button type="button" className="vg-ctl" onClick={() => ctrl.previous()} disabled={index === 0} aria-label={t("previous")} title={t("previous")}>
          <ChevronLeft />
        </button>
        {playing ? (
          <button type="button" className="vg-ctl vg-main" onClick={() => ctrl.pause()} aria-label={t("pause")} title={t("pause")}>
            <Pause />
          </button>
        ) : (
          <button
            type="button"
            className="vg-ctl vg-main"
            onClick={() => ctrl.resume()}
            disabled={busy || state.audioMissing}
            aria-label={busy ? t("loading") : t("play")}
            title={busy ? t("loading") : t("play")}
          >
            {busy ? <Loader2 className="vg-spin" /> : <Play />}
          </button>
        )}
        <button type="button" className="vg-ctl" onClick={() => ctrl.replay()} disabled={busy} aria-label={t("replay")} title={t("replay")}>
          <RotateCcw />
        </button>
        <button type="button" className="vg-ctl vg-next" onClick={() => ctrl.next()} aria-label={t("next")}>
          <span>{t("next")}</span>
          <ChevronRight />
        </button>
        <button
          type="button"
          className={"vg-ctl" + (more ? " on" : "")}
          aria-expanded={more}
          aria-label={t("more")}
          title={t("more")}
          onClick={() => setMore(!more)}
        >
          <Settings2 />
        </button>
      </div>

      {more && (
        <div className="vg-more">
          <label className="vg-row">
            <span>{t("language")}</span>
            <LanguageSelect value={prefs.language} onChange={(l) => void ctrl.setLanguage(l)} label={t("language")} />
          </label>
          <label className="vg-row">
            <span>{t("speed")}</span>
            <select className="sm vg-select" aria-label={t("speed")} value={prefs.speed} onChange={(e) => ctrl.setSpeed(+e.target.value)}>
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s === 1 ? "1.0" : String(s)}x
                </option>
              ))}
            </select>
          </label>
          <div className="vg-row">
            <span>{t("volume")}</span>
            <span className="vg-volume">
              <button
                type="button"
                className="vg-icon"
                aria-label={prefs.muted ? t("unmute") : t("mute")}
                aria-pressed={prefs.muted}
                onClick={() => ctrl.setMuted(!prefs.muted)}
              >
                {prefs.muted ? <VolumeX /> : <Volume2 />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={prefs.muted ? 0 : prefs.volume}
                aria-label={t("volume")}
                onChange={(e) => ctrl.setVolume(+e.target.value)}
              />
            </span>
          </div>
          <div className="vg-row vg-row-actions">
            {state.mode === "full" && (
              <button type="button" className="sm" onClick={() => ctrl.skipPage()}>
                <SkipForward /> {t("skip_page")}
              </button>
            )}
            <button type="button" className="sm danger-outline" onClick={() => ctrl.exit()}>
              <X /> {t("exit")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

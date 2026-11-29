import { AudioLines, Loader2, Play, RotateCcw, Square, StepForward, Volume2, VolumeX } from "lucide-react";
import { useTour, useTourState } from "./TourProvider";
import { LanguageSelect } from "./LanguageSelector";
import { SPEEDS, ui } from "./languages";
import type { TourController } from "./TourController";

/** Permanent Voice Guide section on the Settings page. */
export function VoiceGuideSettings() {
  const ctrl = useTour();
  if (!ctrl) return null;
  return <Inner ctrl={ctrl} />;
}

function Inner({ ctrl }: { ctrl: TourController }) {
  const state = useTourState(ctrl);
  const { prefs, pack } = state;
  const t = (k: string) => ui(pack, k);
  const previewing = state.previewing === prefs.language;
  const canResume = prefs.status === "in_progress" && !!prefs.lastStep;
  return (
    <section className="panel" data-tour="voice-guide" lang={prefs.language}>
      <header className="panel-head">
        <div>
          <h2>
            <AudioLines /> {t("brand")}
          </h2>
          <div className="panel-sub">{t("settings_sub")}</div>
        </div>
        <span className={"badge " + (prefs.status === "completed" ? "green" : prefs.status === "in_progress" ? "amber" : "gray")}>
          <i aria-hidden="true" />
          {t("status_" + prefs.status)}
        </span>
      </header>
      <div className="panel-body vg-settings">
        <label className="field">
          <span className="field-label">{t("language")}</span>
          <LanguageSelect tour="voice-language" value={prefs.language} onChange={(l) => void ctrl.setLanguage(l)} label={t("language")} />
        </label>
        <label className="field">
          <span className="field-label">{t("speed")}</span>
          <select data-tour="voice-speed" value={prefs.speed} onChange={(e) => ctrl.setSpeed(+e.target.value)}>
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s === 1 ? "1.0" : String(s)}x
              </option>
            ))}
          </select>
        </label>
        <div className="field" data-tour="voice-volume">
          <span className="field-label">{t("volume")}</span>
          <span className="vg-volume wide">
            <button
              type="button"
              className="icon-btn"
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
            <span className="tabular">{Math.round((prefs.muted ? 0 : prefs.volume) * 100)}%</span>
          </span>
        </div>
        <div className="vg-settings-actions">
          <button
            type="button"
            data-tour="voice-preview"
            onClick={() => (previewing ? ctrl.stopPreview() : void ctrl.previewVoice(prefs.language))}
            disabled={ctrl.active}
          >
            {previewing ? <Square /> : state.previewing ? <Loader2 className="vg-spin" /> : <Play />}
            {previewing ? t("stop_preview") : t("preview_voice")}
          </button>
          <button type="button" data-tour="voice-restart" onClick={() => ctrl.startFull(false)} disabled={ctrl.active}>
            <RotateCcw /> {t("restart_tour")}
          </button>
          {canResume && (
            <button type="button" className="primary" data-tour="voice-resume" onClick={() => ctrl.startFull(true)} disabled={ctrl.active}>
              <StepForward /> {t("resume_tour")}
            </button>
          )}
        </div>
        {state.previewMissing && <p className="field-hint">{t("no_audio_short")}</p>}
      </div>
    </section>
  );
}

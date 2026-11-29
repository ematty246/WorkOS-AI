import { useEffect } from "react";
import { AudioLines, Clock, Loader2, Play, RotateCcw, ShieldCheck, Square, Volume2 } from "lucide-react";
import { Modal } from "../components/ui";
import { Wordmark } from "../components/Shell";
import { LanguageGrid } from "./LanguageSelector";
import { ui, narration } from "./languages";
import type { TourController, TourSnapshot } from "./TourController";
import { PAGE_ORDER } from "./tourSteps";

/**
 * First-visit welcome (or resume prompt). Nothing plays until the owner presses
 * a button here, which also satisfies browser autoplay rules.
 */
export function TourWelcome({ ctrl, state }: { ctrl: TourController; state: TourSnapshot }) {
  const { pack, prefs } = state;
  const t = (k: string) => ui(pack, k);
  const resume = state.welcome === "resume";
  const previewing = state.previewing === prefs.language;
  useEffect(() => () => ctrl.stopPreview(), [ctrl]);
  const welcome = narration(pack, "tour.welcome");

  // Plays the welcome narration in the chosen language (only on the owner's click).
  const playWelcome = () => (previewing ? ctrl.stopPreview() : void ctrl.previewVoice(prefs.language, "tour.welcome"));

  return (
    <Modal title={t("brand")} subtitle={t("tagline")} icon={AudioLines} close={() => ctrl.dismissWelcome()}>
      <div className="modal-scroll">
        <div className="modal-body vg-welcome">
          <div className="vg-welcome-brand">
            <Wordmark />
          </div>
          <h3 className="vg-welcome-title">{resume ? t("resume_title") : welcome.title}</h3>
          <p className="vg-welcome-text">{resume ? t("resume_body") : welcome.narration}</p>
          {!resume && (
            <ul className="vg-welcome-points">
              <li>
                <Volume2 aria-hidden="true" /> {t("point_voice")}
              </li>
              <li>
                <ShieldCheck aria-hidden="true" /> {t("point_safe")}
              </li>
              <li>
                <Clock aria-hidden="true" /> {ui(pack, "point_time", { n: PAGE_ORDER.length })}
              </li>
            </ul>
          )}
          <div className="vg-welcome-lang">
            <span className="field-label">{t("choose_language")}</span>
            <LanguageGrid value={prefs.language} onChange={(l) => { ctrl.stopPreview(); void ctrl.setLanguage(l); }} label={t("choose_language")} />
          </div>
          <div className="vg-welcome-preview">
            <button type="button" onClick={playWelcome} aria-pressed={previewing}>
              {previewing ? <Square /> : state.previewing ? <Loader2 className="vg-spin" /> : <Play />}
              {previewing ? t("stop_preview") : t("preview_voice")}
            </button>
            {state.previewMissing && <small>{t("no_audio_short")}</small>}
          </div>
        </div>
      </div>
      <footer className="modal-foot">
        {resume ? (
          <>
            <button type="button" onClick={() => ctrl.dismissWelcome()}>
              {t("later")}
            </button>
            <button type="button" onClick={() => ctrl.startFull(false)}>
              <RotateCcw /> {t("start_over")}
            </button>
            <button type="button" className="primary" onClick={() => ctrl.startFull(true)} data-autofocus="">
              <Play /> {t("resume_tour")}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => ctrl.dismissWelcome()}>
              {t("skip")}
            </button>
            <button type="button" className="primary" onClick={() => ctrl.startFull(false)} data-autofocus="">
              <Play /> {t("start_tour")}
            </button>
          </>
        )}
      </footer>
    </Modal>
  );
}

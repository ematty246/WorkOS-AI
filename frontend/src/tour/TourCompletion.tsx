import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Layers3, ListChecks, RotateCcw } from "lucide-react";
import { Modal } from "../components/ui";
import { narration, ui } from "./languages";
import type { TourController, TourSnapshot } from "./TourController";

export function TourCompletion({ ctrl, state }: { ctrl: TourController; state: TourSnapshot }) {
  const nav = useNavigate();
  const { pack, completion, prefs } = state;
  const t = (k: string) => ui(pack, k);
  const done = narration(pack, "tour.complete");
  // The owner has just finished an interactive tour, so this narration is user-initiated.
  useEffect(() => {
    void ctrl.audio.play(prefs.language, "tour.complete");
    return () => ctrl.audio.stop();
  }, [ctrl, prefs.language]);
  if (!completion) return null;
  return (
    <Modal title={t("brand")} icon={CheckCircle2} iconTone="success" close={() => ctrl.closeCompletion()}>
      <div className="modal-scroll">
        <div className="modal-body vg-complete">
          <span className="vg-complete-mark" aria-hidden="true">
            <CheckCircle2 />
          </span>
          <h3>{t("complete_title")}</h3>
          <p>{done.narration}</p>
          <div className="vg-complete-stats">
            <div>
              <Layers3 aria-hidden="true" />
              <strong>{completion.pages}</strong>
              <span>{t("pages_explored")}</span>
            </div>
            <div>
              <ListChecks aria-hidden="true" />
              <strong>{completion.steps}</strong>
              <span>{t("features_explained")}</span>
            </div>
            <div>
              <CheckCircle2 aria-hidden="true" />
              <strong>{t("completed")}</strong>
              <span>{t("status")}</span>
            </div>
          </div>
        </div>
      </div>
      <footer className="modal-foot">
        <button
          type="button"
          onClick={() => {
            ctrl.closeCompletion();
            ctrl.startFull(false);
          }}
        >
          <RotateCcw /> {t("replay_tour")}
        </button>
        <button
          type="button"
          className="primary"
          data-autofocus=""
          onClick={() => {
            ctrl.closeCompletion();
            nav("/owner");
          }}
        >
          {t("start_managing")} <ArrowRight />
        </button>
      </footer>
    </Modal>
  );
}

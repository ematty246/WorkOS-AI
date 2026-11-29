import { Volume2 } from "lucide-react";
import { useTour, useTourState } from "./TourProvider";
import { ui } from "./languages";
import type { PageId } from "./tourTypes";

/** "Explain this page": replays the guide for the current page only. */
export function ExplainPageButton({ page }: { page: PageId | undefined }) {
  const ctrl = useTour();
  if (!ctrl || !page) return null;
  return <Inner ctrl={ctrl} page={page} />;
}

function Inner({ ctrl, page }: { ctrl: NonNullable<ReturnType<typeof useTour>>; page: PageId }) {
  const state = useTourState(ctrl);
  const label = ui(state.pack, "explain_page");
  return (
    <button
      type="button"
      className="vg-explain"
      data-tour="page-explain"
      onClick={() => ctrl.startPage(page)}
      disabled={ctrl.active}
      title={label}
      lang={state.prefs.language}
    >
      <Volume2 aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

import { Check } from "lucide-react";
import { LANGUAGES } from "./languages";
import type { Lang } from "./tourTypes";

/** Compact select for the narration panel and settings. */
export function LanguageSelect({
  value,
  onChange,
  label,
  id,
  tour,
}: {
  value: Lang;
  onChange: (l: Lang) => void;
  label: string;
  id?: string;
  tour?: string;
}) {
  return (
    <select
      id={id}
      className="sm vg-select"
      aria-label={label}
      value={value}
      data-tour={tour}
      onChange={(e) => onChange(e.target.value as Lang)}
    >
      {LANGUAGES.map((l) => (
        <option key={l.code} value={l.code} lang={l.code}>
          {l.native}
          {l.code !== "en" ? ` · ${l.english}` : ""}
        </option>
      ))}
    </select>
  );
}

/** Large language choice used in the welcome screen (native scripts). */
export function LanguageGrid({ value, onChange, label }: { value: Lang; onChange: (l: Lang) => void; label: string }) {
  return (
    <div className="vg-lang-grid" role="radiogroup" aria-label={label}>
      {LANGUAGES.map((l) => (
        <button
          type="button"
          role="radio"
          aria-checked={value === l.code}
          key={l.code}
          lang={l.code}
          className={"vg-lang" + (value === l.code ? " selected" : "")}
          onClick={() => onChange(l.code)}
        >
          <b>{l.native}</b>
          <small>{l.english}</small>
          {value === l.code && <Check className="vg-lang-check" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

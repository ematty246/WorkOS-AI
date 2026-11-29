import type { ReactNode } from "react";

/** Rounds a maximum up to a readable axis ceiling (1, 2, 2.5, 5 × 10^n). */
function niceMax(value: number) {
  if (value <= 0) return 1;
  const power = Math.pow(10, Math.floor(Math.log10(value)));
  for (const step of [1, 2, 2.5, 5, 10]) if (value <= step * power) return step * power;
  return 10 * power;
}

/**
 * Lightweight, responsive vertical bar chart built from HTML and CSS
 * (crisp at any width, no charting dependency). Values are drawn as given.
 */
export function BarChart({
  values,
  labels,
  format,
  axisFormat,
  height = 190,
  label,
  integer,
}: {
  values: number[];
  labels: string[];
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
  height?: number;
  label: string;
  /** Counts: keep every axis tick a whole number. */
  integer?: boolean;
}) {
  const raw = niceMax(Math.max(...values, 0));
  const max = integer ? Math.max(4, Math.ceil(raw / 4) * 4) : raw;
  const ticks = [1, 0.75, 0.5, 0.25, 0];
  const step = Math.max(1, Math.ceil(values.length / 8));
  const axis = axisFormat ?? format;
  return (
    <figure className="bars" aria-label={label} style={{ margin: 0 }}>
      <div className="bars-plot" style={{ height }}>
        <div className="bars-axis" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ bottom: t * 100 + "%" }}>
              {axis(max * t)}
            </span>
          ))}
        </div>
        <div className="bars-area">
          {ticks.map((t) => (
            <i key={t} className="bars-grid" style={{ bottom: t * 100 + "%" }} aria-hidden="true" />
          ))}
          <ol className="bars-cols">
            {values.map((v, i) => (
              <li key={labels[i] + i} title={labels[i] + ": " + format(v)}>
                <span
                  className={"bars-bar" + (v ? "" : " zero")}
                  style={{ height: v ? Math.max(2, (v / max) * 100) + "%" : "2px" }}
                />
                <span className="sr-only">
                  {labels[i]}: {format(v)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="bars-x" aria-hidden="true">
        {labels.map((l, i) => (
          <span key={l + i} style={{ visibility: i % step === 0 || i === labels.length - 1 ? "visible" : "hidden" }}>
            {l}
          </span>
        ))}
      </div>
    </figure>
  );
}

export interface Segment {
  key: string;
  label: string;
  value: number;
  color: string;
}

/** Proportional stacked bar with an accessible legend. */
export function StackedBar({ segments, empty }: { segments: Segment[]; empty?: ReactNode }) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  if (!total) return <>{empty}</>;
  return (
    <div className="stack">
      <div className="stacked" role="img" aria-label={segments.map((s) => `${s.label} ${s.value}`).join(", ")}>
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <i key={s.key} title={`${s.label}: ${s.value}`} style={{ flex: s.value, background: s.color }} />
          ))}
      </div>
    </div>
  );
}

/** Horizontal bar list: label · bar · value. */
export function HBars({
  items,
  format = (v) => String(v),
  tone,
}: {
  items: { label: string; value: number; hint?: string }[];
  format?: (v: number) => string;
  tone?: "ok" | "warn" | "bad";
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="hbars">
      {items.map((i, n) => (
        <div className="hbar" key={i.label + n} title={i.hint}>
          <span>{i.label}</span>
          <div className={"meter" + (tone ? " " + tone : "")} aria-hidden="true">
            <i style={{ width: Math.max(i.value ? 3 : 0, (i.value / max) * 100) + "%" }} />
          </div>
          <b>{format(i.value)}</b>
        </div>
      ))}
    </div>
  );
}

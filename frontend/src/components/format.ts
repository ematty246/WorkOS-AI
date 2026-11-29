/**
 * Presentation-only formatting helpers shared by the redesigned pages.
 * They never change values; they only decide how existing values are shown.
 */

export function currencyFormatter(currency: string, compact = false) {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      ...(compact ? { notation: "compact", maximumFractionDigits: 1 } : {}),
    });
  } catch {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
  }
}

export function formatMoney(value: unknown, currency: string, compact = false) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return currencyFormatter(currency, compact).format(n);
}

export function formatNumber(value: unknown, digits = 2) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(n);
}

const isoDateTime = /^\d{4}-\d\d-\d\dT/;
const isoDate = /^\d{4}-\d\d-\d\d$/;

/** Returns { date, time } parts for a timestamp in the business timezone. */
export function dateParts(value: unknown, timeZone?: string) {
  if (typeof value !== "string" || !value) return null;
  if (isoDate.test(value)) {
    const d = new Date(value + "T12:00:00");
    return {
      date: d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
      time: "",
      weekday: d.toLocaleDateString("en-IN", { weekday: "short" }),
    };
  }
  if (!isoDateTime.test(value)) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const opts = timeZone ? { timeZone } : {};
  try {
    return {
      date: d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", ...opts }),
      time: d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", ...opts }),
      weekday: d.toLocaleDateString("en-IN", { weekday: "short", ...opts }),
    };
  } catch {
    return {
      date: d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
      time: d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }),
      weekday: d.toLocaleDateString("en-IN", { weekday: "short" }),
    };
  }
}

export function formatDateTime(value: unknown, timeZone?: string) {
  const p = dateParts(value, timeZone);
  if (!p) return value == null || value === "" ? "—" : String(value);
  return p.time ? p.date + ", " + p.time : p.date;
}

export function formatTime(value: unknown, timeZone?: string) {
  return dateParts(value, timeZone)?.time ?? "";
}

/** "2026-11-28" style key for an instant in a timezone. */
export function dayKey(value: string | Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

export function prettyDay(key: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) {
  return new Date(key + "T12:00:00").toLocaleDateString("en-IN", opts);
}

export function relativeTime(value: unknown) {
  if (typeof value !== "string") return "";
  const d = new Date(value).getTime();
  if (!Number.isFinite(d)) return "";
  const diff = Date.now() - d;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400000],
    ["hour", 3600000],
    ["minute", 60000],
  ];
  for (const [unit, ms] of units)
    if (abs >= ms) return rtf.format(-Math.round(diff / ms), unit);
  return "just now";
}

export function minutesLabel(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "—";
  const h = Math.floor(n / 60);
  const m = Math.round(n % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

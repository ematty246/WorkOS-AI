import { wallTime } from "../../services/time";
import type { FieldKind } from "./controller";

/**
 * Deterministic conversion of agent-supplied values into the exact string an
 * existing BusinessForm input would hold. Nothing is guessed: a value that
 * cannot be matched to exactly one allowed option is rejected with candidates.
 */

export type Resolution =
  | { ok: true; value: string }
  | { ok: false; message: string; candidates?: string[] };

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})$/;
const AWARE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

const norm = (value: string) =>
  value.trim().toLowerCase().replace(/[\s-]+/g, "_");

function realDate(text: string) {
  const m = DATE.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return (
    d.getUTCFullYear() === +m[1]! &&
    d.getUTCMonth() === +m[2]! - 1 &&
    d.getUTCDate() === +m[3]!
  );
}

export function resolveValue(
  kind: FieldKind,
  raw: unknown,
  options: { value: string; label: string }[] | null,
  timezone: string,
): Resolution {
  if (raw === null || (typeof raw === "string" && raw.trim() === ""))
    return { ok: true, value: "" };
  switch (kind) {
    case "boolean": {
      if (typeof raw === "boolean") return { ok: true, value: String(raw) };
      const text = norm(String(raw));
      if (["true", "yes", "active", "on", "y"].includes(text))
        return { ok: true, value: "true" };
      if (["false", "no", "inactive", "off", "n"].includes(text))
        return { ok: true, value: "false" };
      return { ok: false, message: "must be true or false." };
    }
    case "number": {
      const text =
        typeof raw === "number"
          ? String(raw)
          : String(raw).replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
      const value = Number(text);
      if (!text || !Number.isFinite(value))
        return { ok: false, message: "must be a number." };
      return { ok: true, value: String(value) };
    }
    case "date": {
      const text = String(raw).trim().slice(0, 10);
      if (!realDate(text))
        return { ok: false, message: "must be a real date in YYYY-MM-DD format." };
      return { ok: true, value: text };
    }
    case "datetime": {
      const text = String(raw).trim();
      const local = LOCAL.exec(text);
      if (local) {
        if (!realDate(local[1]!) || +local[2]! > 23 || +local[3]! > 59)
          return { ok: false, message: "is not a valid date and time." };
        return { ok: true, value: `${local[1]}T${local[2]}:${local[3]}` };
      }
      if (AWARE.test(text) && Number.isFinite(Date.parse(text)))
        return { ok: true, value: wallTime(new Date(text), timezone) };
      return {
        ok: false,
        message: `must be a business-timezone (${timezone}) date and time as YYYY-MM-DDTHH:mm.`,
      };
    }
    case "select": {
      const list = options ?? [];
      const text = String(raw).trim();
      const exact = list.find((o) => o.value === text);
      if (exact) return { ok: true, value: exact.value };
      const wanted = text.toLowerCase();
      const byLabel = list.filter(
        (o) => o.label.toLowerCase() === wanted || norm(o.value) === norm(text),
      );
      if (byLabel.length === 1) return { ok: true, value: byLabel[0]!.value };
      const partial = byLabel.length
        ? byLabel
        : list.filter((o) => o.label.toLowerCase().includes(wanted));
      if (partial.length === 1) return { ok: true, value: partial[0]!.value };
      if (partial.length > 1)
        return {
          ok: false,
          message: "matches more than one option. Ask the owner which one.",
          candidates: partial.slice(0, 8).map((o) => o.label),
        };
      return {
        ok: false,
        message: list.length
          ? "does not match any allowed option."
          : "has no allowed options right now (the form may restrict choices by eligibility).",
        candidates: list.slice(0, 12).map((o) => o.label),
      };
    }
    case "email":
    case "text":
    default: {
      if (typeof raw !== "string" && typeof raw !== "number")
        return { ok: false, message: "must be text." };
      const text = String(raw).trim();
      if (text.length > 2000) return { ok: false, message: "is too long." };
      return { ok: true, value: text };
    }
  }
}

/** Stable JSON used to bind approvals to an exact payload. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map(
          (key) =>
            JSON.stringify(key) +
            ":" +
            stableStringify((value as Record<string, unknown>)[key]),
        )
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}

/** Small non-cryptographic hash (FNV-1a) for change detection, not security. */
export function hashOf(value: unknown): string {
  const text = stableStringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0") + ":" + text.length;
}

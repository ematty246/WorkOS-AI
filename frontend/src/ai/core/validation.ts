import { ToolError } from "./errors";
import type {
  Args,
  FieldSpec,
  JsonSchemaObject,
  JsonSchemaProperty,
  ParamSpec,
  ScalarFieldSpec,
} from "./types";

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const DEFAULT_MAX_LENGTH = 200;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const invalid = (message: string) =>
  new ToolError("invalid_arguments", message, true);

/** Reusable pagination fields. Limits mirror the backend (page >= 1, page_size 1-100). */
export const pagination = {
  page: {
    kind: "integer",
    description: "Page number, starting at 1.",
    min: 1,
    default: 1,
  },
  page_size: {
    kind: "integer",
    description: "Records per page, 1 to 100.",
    min: 1,
    max: 100,
    default: 25,
  },
} as const satisfies ParamSpec;

/* ------------------------------------------------------------------ */
/* Argument parsing and validation                                     */
/* ------------------------------------------------------------------ */

function objectArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw invalid("Arguments must be a JSON object.");
  return value;
}

/**
 * Accepts a JSON string, an object, or nothing. Missing, empty and JSON `null`
 * arguments are all treated as {} (some providers send "null" for tools that
 * take no parameters). Arrays and primitives are rejected.
 */
export function parseArguments(raw: unknown): Record<string, unknown> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw invalid("Arguments must be a valid JSON object.");
    }
    if (parsed === null) return {};
    return objectArguments(parsed);
  }
  return objectArguments(raw);
}

type Checked = { ok: true; value: unknown } | { ok: false; error: string };
const accept = (value: unknown): Checked => ({ ok: true, value });

function validDate(text: string): boolean {
  const match = DATE_PATTERN.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function check(key: string, field: ScalarFieldSpec, value: unknown): Checked {
  const bad = (reason: string): Checked => ({
    ok: false,
    error: `"${key}" ${reason}`,
  });
  switch (field.kind) {
    case "string": {
      if (typeof value !== "string") return bad("must be a string.");
      const text = value.trim();
      const min = field.minLength ?? 1;
      const max = field.maxLength ?? DEFAULT_MAX_LENGTH;
      if (text.length < min || text.length > max)
        return bad(`must be ${min} to ${max} characters.`);
      return accept(text);
    }
    case "enum": {
      if (typeof value !== "string") return bad("must be a string.");
      const text = value.trim();
      if (!field.values.includes(text))
        return bad(`must be one of: ${field.values.join(", ")}.`);
      return accept(text);
    }
    case "uuid": {
      if (typeof value !== "string" || !UUID_PATTERN.test(value.trim()))
        return bad("must be a valid UUID.");
      return accept(value.trim().toLowerCase());
    }
    case "integer": {
      if (typeof value !== "number" || !Number.isInteger(value))
        return bad("must be an integer number.");
      if (
        (field.min !== undefined && value < field.min) ||
        (field.max !== undefined && value > field.max)
      )
        return bad(
          `must be between ${field.min ?? "-∞"} and ${field.max ?? "∞"}.`,
        );
      return accept(value);
    }
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value))
        return bad("must be a finite number.");
      if (
        (field.min !== undefined && value < field.min) ||
        (field.max !== undefined && value > field.max)
      )
        return bad(
          `must be between ${field.min ?? "-∞"} and ${field.max ?? "∞"}.`,
        );
      return accept(value);
    }
    case "boolean": {
      if (typeof value !== "boolean") return bad("must be true or false.");
      return accept(value);
    }
    case "date": {
      if (typeof value !== "string" || !validDate(value.trim()))
        return bad("must be a real calendar date in YYYY-MM-DD format.");
      return accept(value.trim());
    }
    case "datetime": {
      if (
        typeof value !== "string" ||
        !DATETIME_PATTERN.test(value.trim()) ||
        !Number.isFinite(Date.parse(value.trim()))
      )
        return bad(
          "must be an ISO 8601 date-time with a timezone offset, for example 2026-11-29T11:00:00+05:30.",
        );
      return accept(value.trim());
    }
    default: {
      const unreachable: never = field;
      return unreachable;
    }
  }
}

const MAP_KEY = /^[a-z][a-z0-9_]{0,63}$/;

function checkField(key: string, field: FieldSpec, value: unknown): Checked {
  if (field.kind === "map") {
    if (!isRecord(value)) return { ok: false, error: `"${key}" must be an object.` };
    const entries = Object.entries(value);
    if (entries.length > (field.maxEntries ?? 40))
      return { ok: false, error: `"${key}" has too many entries.` };
    const out: Record<string, string | number | boolean | null> = {};
    for (const [name, item] of entries) {
      if (!MAP_KEY.test(name))
        return { ok: false, error: `"${key}.${name.slice(0, 40)}" is not a valid field name.` };
      if (item === null) out[name] = null;
      else if (typeof item === "string") {
        if (item.length > 2000)
          return { ok: false, error: `"${key}.${name}" is too long.` };
        out[name] = item;
      } else if (typeof item === "number" && Number.isFinite(item)) out[name] = item;
      else if (typeof item === "boolean") out[name] = item;
      else
        return {
          ok: false,
          error: `"${key}.${name}" must be a string, number, boolean or null.`,
        };
    }
    return accept(out);
  }
  if (field.kind === "list") {
    if (!Array.isArray(value)) return { ok: false, error: `"${key}" must be an array.` };
    if (value.length > (field.maxItems ?? 30))
      return { ok: false, error: `"${key}" has too many items.` };
    const rows: Record<string, unknown>[] = [];
    for (const [index, item] of value.entries()) {
      if (!isRecord(item))
        return { ok: false, error: `"${key}[${index}]" must be an object.` };
      for (const name of Object.keys(item))
        if (!Object.prototype.hasOwnProperty.call(field.items, name))
          return { ok: false, error: `"${key}[${index}].${name}" is not allowed.` };
      const row: Record<string, unknown> = {};
      for (const [name, spec] of Object.entries(field.items)) {
        const raw = item[name];
        const absent =
          raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");
        if (absent) {
          if (spec.required) return { ok: false, error: `"${key}[${index}].${name}" is required.` };
          continue;
        }
        const result = check(`${key}[${index}].${name}`, spec, raw);
        if (!result.ok) return result;
        row[name] = result.value;
      }
      rows.push(row);
    }
    return accept(rows);
  }
  return check(key, field, value);
}

/**
 * Rules:
 *  - omitted / null / blank optional values are treated as "not supplied"
 *    (defaults apply), so false and 0 are always preserved;
 *  - required fields reject omitted, null and blank values;
 *  - non-blank values that fail validation are rejected, never silently dropped;
 *  - unknown arguments are rejected.
 */
export function validateArguments<P extends ParamSpec>(
  spec: P,
  raw: unknown,
): Args<P> {
  const input = parseArguments(raw);
  const errors: string[] = [];
  const output: Record<string, unknown> = {};

  for (const key of Object.keys(input))
    if (!Object.prototype.hasOwnProperty.call(spec, key))
      errors.push(`Unknown argument "${key}".`);

  for (const [key, field] of Object.entries(spec)) {
    const value = input[key];
    const absent =
      value === undefined ||
      value === null ||
      (typeof value === "string" && value.trim() === "");
    if (absent) {
      if (field.required === true) errors.push(`"${key}" is required.`);
      else {
        const fallback = "default" in field ? field.default : undefined;
        if (fallback !== undefined) output[key] = fallback;
      }
      continue;
    }
    const result = checkField(key, field, value);
    if (result.ok) output[key] = result.value;
    else errors.push(result.error);
  }

  if (errors.length)
    throw invalid(
      errors.join(" ") +
        ` Allowed arguments: ${Object.keys(spec).join(", ") || "none"}.`,
    );
  return output as unknown as Args<P>;
}

/* ------------------------------------------------------------------ */
/* JSON schema generation (advertised schema == validator)             */
/* ------------------------------------------------------------------ */

function property(field: FieldSpec): JsonSchemaProperty {
  switch (field.kind) {
    case "map":
      return {
        type: "object",
        description: field.description,
        additionalProperties: { type: ["string", "number", "boolean", "null"] },
      };
    case "list": {
      const properties: Record<string, JsonSchemaProperty> = {};
      const required: string[] = [];
      for (const [name, item] of Object.entries(field.items)) {
        properties[name] = property(item);
        if (item.required) required.push(name);
      }
      return {
        type: "array",
        description: field.description,
        maxItems: field.maxItems ?? 30,
        items: { type: "object", properties, required, additionalProperties: false },
      };
    }
    case "string":
      return {
        type: "string",
        description: field.description,
        minLength: field.minLength ?? 1,
        maxLength: field.maxLength ?? DEFAULT_MAX_LENGTH,
        ...(field.default !== undefined ? { default: field.default } : {}),
      };
    case "enum": {
      if (!field.values.length) throw Error("Enum field needs values.");
      return {
        type: "string",
        description: field.description,
        enum: [...field.values],
        ...(field.default !== undefined ? { default: field.default } : {}),
      };
    }
    case "uuid":
      return {
        type: "string",
        format: "uuid",
        description: field.description + " (UUID)",
      };
    case "integer":
    case "number":
      return {
        type: field.kind,
        description: field.description,
        ...(field.min !== undefined ? { minimum: field.min } : {}),
        ...(field.max !== undefined ? { maximum: field.max } : {}),
        ...(field.default !== undefined ? { default: field.default } : {}),
      };
    case "boolean":
      return {
        type: "boolean",
        description: field.description,
        ...(field.default !== undefined ? { default: field.default } : {}),
      };
    case "date":
      return {
        type: "string",
        format: "date",
        description: field.description + " (YYYY-MM-DD)",
      };
    case "datetime":
      return {
        type: "string",
        format: "date-time",
        description:
          field.description +
          " (ISO 8601 with timezone offset, e.g. 2026-11-29T11:00:00+05:30)",
      };
    default: {
      const unreachable: never = field;
      return unreachable;
    }
  }
}

export function toJsonSchema(spec: ParamSpec): JsonSchemaObject {
  const properties: Record<string, JsonSchemaProperty> = {};
  const required: string[] = [];
  for (const [key, field] of Object.entries(spec)) {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(key))
      throw Error("Invalid parameter name: " + key);
    properties[key] = property(field);
    if (field.required === true) required.push(key);
  }
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  };
}

/* ------------------------------------------------------------------ */
/* Backend response validation                                         */
/* ------------------------------------------------------------------ */

const shape = (label: string) =>
  new ToolError(
    "invalid_response",
    `The backend returned an unexpected ${label} response.`,
  );

export function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw shape(label);
  return value;
}

export function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw shape(label);
  return value;
}

export function asRecordArray(
  value: unknown,
  label: string,
): Record<string, unknown>[] {
  return asArray(value, label).map((row) => asRecord(row, label));
}

/** Tolerant numeric reader: backend decimals are numbers, but accept numeric strings. */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export interface ListPage {
  items: Record<string, unknown>[];
  total: number;
  page: number | null;
  pageSize: number | null;
}

/** Validates the {items,total[,page,page_size]} listing shape. */
export function listPage(value: unknown, label: string): ListPage {
  const record = asRecord(value, label);
  const total = toNumber(record.total);
  if (total === null || total < 0) throw shape(label);
  return {
    items: asRecordArray(record.items, label),
    total,
    page: toNumber(record.page),
    pageSize: toNumber(record.page_size),
  };
}
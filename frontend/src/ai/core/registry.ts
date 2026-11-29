import { toFailure } from "./errors";
import { isRecord, toJsonSchema, validateArguments } from "./validation";
import type {
  Module,
  ParamSpec,
  RegisteredTool,
  ToolDefinition,
  ToolResult,
  ToolScope,
  ToolSignal,
  ToolSpec,
} from "./types";

/**
 * Keys never sent to the model: credentials, tenant ids, direct contact details
 * and URLs. Phone and email are only ever typed by the owner into a form; the
 * model never needs to read stored ones back.
 */
const SENSITIVE_KEYS = new Set([
  "organization_id",
  "access_token",
  "refresh_token",
  "token",
  "password",
  "email",
  "phone",
  "alternate_phone",
  "supplier_phone",
  "avatar_url",
  "logo_url",
  "reviewed_by",
  "user_id",
  "auth_user_id",
  "request_id",
]);

export const isSensitiveKey = (key: string) => SENSITIVE_KEYS.has(key);

export function scrub(value: unknown, depth = 0): unknown {
  if (depth > 12) return "[truncated]";
  if (Array.isArray(value)) return value.map((row) => scrub(row, depth + 1));
  if (typeof value === "object" && value !== null) {
    const clean: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value))
      if (!SENSITIVE_KEYS.has(key)) clean[key] = scrub(item, depth + 1);
    return clean;
  }
  if (typeof value === "string" && value.length > 600)
    return value.slice(0, 599) + "…";
  return value;
}

/** Empty means "succeeded, nothing found": an empty array, an empty page, or an empty object. */
export function isEmpty(data: unknown): boolean {
  if (data === null || data === undefined) return true;
  if (Array.isArray(data)) return data.length === 0;
  if (typeof data === "object") {
    const record = data as Record<string, unknown>;
    if (Array.isArray(record.items)) return record.items.length === 0;
    return Object.keys(record).length === 0;
  }
  return false;
}

const NAME_PATTERN = /^[a-z][a-z0-9_]{2,63}$/;

function unwrap(result: unknown): { data: unknown; signal?: ToolSignal } {
  if (
    isRecord(result) &&
    Object.keys(result).length === 2 &&
    "data" in result &&
    result.signal === "approval_prepared"
  )
    return { data: result.data, signal: "approval_prepared" };
  return { data: result };
}

/** Validates arguments, runs the tool, scrubs the result and returns a structured outcome. Never throws. */
export function defineTool<const P extends ParamSpec>(
  definition: ToolDefinition<P>,
): RegisteredTool {
  if (!NAME_PATTERN.test(definition.name))
    throw Error("Invalid tool name: " + definition.name);
  const schema = toJsonSchema(definition.parameters);
  return {
    name: definition.name,
    scope: definition.scope,
    description: definition.description,
    parameters: definition.parameters,
    schema,
    async run(rawArguments, ctx): Promise<ToolResult> {
      let args;
      try {
        args = validateArguments(definition.parameters, rawArguments);
      } catch (error) {
        return { ok: false, error: toFailure(error) };
      }
      try {
        ctx.signal.throwIfAborted();
        ctx.assertActive();
        if (definition.scope !== "core") ctx.requireModule(definition.scope);
        const { data, signal } = unwrap(await definition.execute(args, ctx));
        ctx.assertActive();
        const clean = scrub(data);
        return { ok: true, data: clean, empty: isEmpty(clean), signal };
      } catch (error) {
        return { ok: false, error: toFailure(error, ctx.signal) };
      }
    },
  };
}

export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();

  /** Re-registering a name replaces it, which keeps hot module reloads safe. */
  register(...tools: RegisteredTool[]): void {
    for (const tool of tools) this.tools.set(tool.name, tool);
  }
  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }
  names(): string[] {
    return [...this.tools.keys()].sort();
  }
  list(): RegisteredTool[] {
    return [...this.tools.values()];
  }
  /** Tool specs for the core tools plus the tools of the selected modules. */
  specs(modules: ReadonlySet<Module>): ToolSpec[] {
    return this.list()
      .filter((tool) => tool.scope === "core" || modules.has(tool.scope))
      .map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.schema,
      }));
  }
  isExposed(name: string, modules: ReadonlySet<Module>): boolean {
    const tool = this.tools.get(name);
    return !!tool && (tool.scope === "core" || modules.has(tool.scope as Module));
  }
  scopes(): ToolScope[] {
    return [...new Set(this.list().map((tool) => tool.scope))];
  }
}

export const registry = new ToolRegistry();

/**
 * Shared types for the single WorkOS AI agent.
 *
 * There is exactly one agent. Tools are grouped by business module so the
 * orchestrator can expose only the relevant subset per request (dynamic tool
 * selection). There is no specialist sub-agent anywhere.
 */

/* ---------- Business modules (tool categories) ---------- */

export const MODULES = [
  "customers",
  "service-requests",
  "employees",
  "skills",
  "service-categories",
  "services",
  "inventory",
  "jobs",
  "appointments",
  "quotations",
  "invoices",
  "payments",
  "analytics",
  "dashboard",
  "organization",
] as const;
export type Module = (typeof MODULES)[number];

/** Modules that correspond to a record table in the workspace snapshot. */
export const TABLE_MODULES = [
  "customers",
  "service-requests",
  "employees",
  "skills",
  "service-categories",
  "services",
  "inventory",
  "jobs",
  "appointments",
  "quotations",
  "invoices",
  "payments",
] as const satisfies readonly Module[];
export type TableModule = (typeof TABLE_MODULES)[number];

/* ---------- Parameter specs (single source for schema AND validation) ---------- */

interface FieldBase {
  description: string;
  /** Default false. Required fields reject omitted, null and blank values. */
  required?: boolean;
}
export interface StringField extends FieldBase {
  kind: "string";
  minLength?: number;
  maxLength?: number;
  default?: string;
}
export interface EnumField extends FieldBase {
  kind: "enum";
  values: readonly string[];
  default?: string;
}
export interface UuidField extends FieldBase {
  kind: "uuid";
}
export interface IntegerField extends FieldBase {
  kind: "integer";
  min?: number;
  max?: number;
  default?: number;
}
export interface NumberField extends FieldBase {
  kind: "number";
  min?: number;
  max?: number;
  default?: number;
}
export interface BooleanField extends FieldBase {
  kind: "boolean";
  default?: boolean;
}
/** YYYY-MM-DD */
export interface DateField extends FieldBase {
  kind: "date";
}
/** ISO 8601 date-time that includes an offset or Z. */
export interface DateTimeField extends FieldBase {
  kind: "datetime";
}
/** Flat object of scalar values, e.g. form field values or equality filters. */
export interface MapField extends FieldBase {
  kind: "map";
  maxEntries?: number;
}
/** Array of small objects that are validated against `items`. */
export interface ListField extends FieldBase {
  kind: "list";
  items: Record<string, ScalarFieldSpec>;
  maxItems?: number;
}
export type ScalarFieldSpec =
  | StringField
  | EnumField
  | UuidField
  | IntegerField
  | NumberField
  | BooleanField
  | DateField
  | DateTimeField;
export type FieldSpec = ScalarFieldSpec | MapField | ListField;
export type ParamSpec = Record<string, FieldSpec>;

export type Scalar = string | number | boolean | null;

type ScalarValue<F> = F extends { kind: "integer" | "number" }
  ? number
  : F extends { kind: "boolean" }
    ? boolean
    : F extends { kind: "enum"; values: readonly (infer V)[] }
      ? V
      : string;

type ValueOf<F> = F extends { kind: "map" }
  ? Record<string, Scalar>
  : F extends { kind: "list"; items: infer I }
    ? { [K in keyof I]?: ScalarValue<I[K]> }[]
    : ScalarValue<F>;

type IsDefined<F> = F extends { required: true }
  ? true
  : F extends { default: string | number | boolean }
    ? true
    : false;

/** Validated argument type: required and defaulted fields are always present. */
export type Args<P extends ParamSpec> = {
  [K in keyof P as IsDefined<P[K]> extends true ? K : never]: ValueOf<P[K]>;
} & {
  [K in keyof P as IsDefined<P[K]> extends true ? never : K]?: ValueOf<P[K]>;
};

/* ---------- JSON schema advertised to the model ---------- */

export interface JsonSchemaProperty {
  type: "string" | "integer" | "number" | "boolean" | "object" | "array";
  description?: string;
  enum?: string[];
  format?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  maxItems?: number;
  default?: string | number | boolean;
  additionalProperties?: boolean | { type: string[] };
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
  items?: JsonSchemaProperty;
}
export interface JsonSchemaObject {
  type: "object";
  properties: Record<string, JsonSchemaProperty>;
  required: string[];
  additionalProperties: false;
}
export interface ToolSpec {
  name: string;
  description: string;
  parameters: JsonSchemaObject;
}

/* ---------- Tools ---------- */

export type ToolErrorCode =
  | "unknown_tool"
  | "invalid_arguments"
  | "not_found"
  | "forbidden"
  | "conflict"
  | "ambiguous"
  | "precondition_failed"
  | "module_not_selected"
  | "backend_rejected"
  | "backend_error"
  | "invalid_response"
  | "session_changed"
  | "ui_unavailable"
  | "cancelled"
  | "timeout"
  | "internal";

export interface ToolFailure {
  code: ToolErrorCode;
  message: string;
  retryable: boolean;
}

/** `empty: true` means the call succeeded and found nothing. It is never a failure. */
export type ToolResult =
  | { ok: true; data: unknown; empty: boolean; signal?: ToolSignal }
  | { ok: false; error: ToolFailure };

/** Out-of-band signals a tool can raise for the orchestrator. */
export type ToolSignal = "approval_prepared";

export type QueryParams = Record<
  string,
  string | number | boolean | null | undefined
>;

export interface OrgProfile {
  name: string;
  currency: string;
  timezone: string;
}

/**
 * What a tool may do with the network: GET catalogued, validated paths through
 * the authenticated client. There is deliberately no mutation method. Every
 * write goes through an existing frontend form and the owner's approval click.
 */
export interface ToolContext {
  readonly signal: AbortSignal;
  readonly userId: string;
  readonly organizationId: string;
  get<T>(path: string, query?: QueryParams): Promise<T>;
  organization(): Promise<OrgProfile>;
  /** Throws ToolError("session_changed") if the session differs from the one that started this run. */
  assertActive(): void;
  withSignal(signal: AbortSignal): ToolContext;
  /** Modules exposed for this run. Shared and growable through discover_tools. */
  readonly modules: Set<Module>;
  /** Throws ToolError("module_not_selected") unless `module` is active. */
  requireModule(module: Module): void;
}

export type ToolScope = "core" | Module;

export interface ToolDefinition<P extends ParamSpec> {
  name: string;
  /** "core" tools are always exposed; module tools only when their module is selected. */
  scope: ToolScope;
  description: string;
  parameters: P;
  execute(
    args: Args<P>,
    ctx: ToolContext,
  ): Promise<unknown | { data: unknown; signal: ToolSignal }>;
}

export interface RegisteredTool {
  readonly name: string;
  readonly scope: ToolScope;
  readonly description: string;
  readonly parameters: ParamSpec;
  readonly schema: JsonSchemaObject;
  run(rawArguments: unknown, ctx: ToolContext): Promise<ToolResult>;
}

/* ---------- LLM ---------- */

export interface ToolCallRequest {
  id: string;
  name: string;
  /** Raw model output: a JSON string or an object. Always validated before use. */
  arguments: unknown;
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string;
      toolCalls?: ToolCallRequest[];
      /** Opaque provider message, echoed back unchanged when it carried tool calls. */
      providerMessage?: unknown;
    }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface LlmRequest {
  messages: ChatMessage[];
  tools: ToolSpec[];
  signal: AbortSignal;
  timeoutMs?: number;
}
export interface LlmResponse {
  content: string;
  toolCalls: ToolCallRequest[];
  providerMessage?: unknown;
}
export interface LlmProvider {
  complete(request: LlmRequest): Promise<LlmResponse>;
}

/* ---------- Execution traces ---------- */

export type TraceStatus =
  | "running"
  | "success"
  | "empty"
  | "failed"
  | "cancelled"
  | "skipped";

export interface ToolTrace {
  id: string;
  scope: ToolScope | "system";
  tool: string;
  status: TraceStatus;
  startedAt: number;
  durationMs: number | null;
  /** Safe, user-displayable failure reason. */
  reason: string | null;
}

export type RunStatus =
  | "completed"
  | "awaiting_approval"
  | "cancelled"
  | "failed"
  | "limit_reached";
export interface RunResult {
  status: RunStatus;
  reply: string;
  error: string | null;
  traces: ToolTrace[];
  /** Modules that were active by the end of the run (carried into follow-ups). */
  modules: Module[];
}

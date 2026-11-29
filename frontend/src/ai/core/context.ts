import { request, snapshot } from "../../services/http";
import { ToolError } from "./errors";
import { asRecord } from "./validation";
import { isCataloguedGet } from "./endpoint-catalog";
import type { Module, OrgProfile, QueryParams, ToolContext } from "./types";

/** Only fixed resource paths, optionally followed by UUID or word segments. No query, no dots, no scheme. */
const SAFE_PATH =
  /^[a-z][a-z0-9-]*(?:\/(?:[a-z][a-z0-9-]*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))*$/i;

function withQuery(path: string, query?: QueryParams): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    // Only undefined, null and "" are skipped; 0 and false are real values.
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? path + "?" + text : path;
}

function parseOrganization(raw: unknown): OrgProfile {
  const record = asRecord(raw, "organization");
  const { name, currency, timezone } = record;
  if (
    typeof name !== "string" ||
    typeof currency !== "string" ||
    !/^[A-Z]{3}$/.test(currency) ||
    typeof timezone !== "string"
  )
    throw new ToolError(
      "invalid_response",
      "The backend returned an unexpected organization response.",
    );
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    throw new ToolError("invalid_response", "The organization timezone is invalid.");
  }
  return { name, currency, timezone };
}

/**
 * Creates a read-only (GET-only, catalogue-restricted) context bound to the signed-in owner session at the moment
 * of creation. Every request re-checks that the session is unchanged, before
 * sending and after the response arrives, so stale data never crosses sessions.
 * The access token is never exposed here: requests go through services/http.ts.
 */
export function createToolContext(
  signal: AbortSignal,
  modules: Set<Module>,
): ToolContext {
  const start = snapshot();
  if (!start || start.role !== "owner")
    throw new ToolError("forbidden", "An owner session is required.");
  const userId = start.user_id;
  const organizationId = start.organization_id;
  let organization: Promise<OrgProfile> | undefined;

  const assertActive = () => {
    const now = snapshot();
    if (
      !now ||
      now.role !== "owner" ||
      now.user_id !== userId ||
      now.organization_id !== organizationId
    )
      throw new ToolError(
        "session_changed",
        "The signed-in session changed, so this request was discarded.",
      );
  };

  const get = async <T>(
    scope: AbortSignal,
    path: string,
    query?: QueryParams,
  ): Promise<T> => {
    assertActive();
    if (!SAFE_PATH.test(path) || !isCataloguedGet(path))
      throw new ToolError("internal", "Blocked an API path outside the endpoint catalog.");
    scope.throwIfAborted();
    const result = await request<T>(
      withQuery(path, query),
      "GET",
      undefined,
      scope,
    );
    assertActive();
    return result;
  };

  const build = (scope: AbortSignal): ToolContext => ({
    signal: scope,
    userId,
    organizationId,
    assertActive,
    get: <T>(path: string, query?: QueryParams) => get<T>(scope, path, query),
    organization: () => {
      if (organization) return organization;
      const pending = get<unknown>(scope, "organization").then(parseOrganization);
      organization = pending;
      pending.catch(() => {
        if (organization === pending) organization = undefined;
      });
      return pending;
    },
    withSignal: (next: AbortSignal) => build(next),
    modules,
    requireModule: (module: Module) => {
      if (!modules.has(module))
        throw new ToolError(
          "module_not_selected",
          `The "${module}" module is not active for this request. Call discover_tools with ["${module}"] first if it is genuinely needed.`,
          true,
        );
    },
  });

  return build(signal);
}
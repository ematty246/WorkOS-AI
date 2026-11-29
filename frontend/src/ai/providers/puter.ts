import { ProviderError, clip } from "../core/errors";
import { isRecord } from "../core/validation";
import type {
  ChatMessage,
  LlmProvider,
  LlmRequest,
  LlmResponse,
  ToolCallRequest,
  ToolSpec,
} from "../core/types";

const SDK_URL = "https://js.puter.com/v2/";
const MODEL_PATTERN = /^[A-Za-z0-9._:/-]{1,100}$/;
/** The only model WorkOS AI uses. It is never silently replaced by another model. */
export const DEFAULT_MODEL = "gpt-6-luna";

interface PuterAuth {
  isSignedIn(): boolean | Promise<boolean>;
  signIn(options?: Record<string, unknown>): Promise<unknown>;
  getUser(): Promise<{ username?: string } | null | undefined>;
}
interface PuterAi {
  chat(messages: unknown, options?: Record<string, unknown>): Promise<unknown>;
  listModels?(): Promise<unknown>;
}
interface PuterSdk {
  auth: PuterAuth;
  ai: PuterAi;
}
declare global {
  interface Window {
    puter?: PuterSdk;
  }
}

/* ------------------------------------------------------------------ */
/* Status store (useSyncExternalStore-compatible)                      */
/* ------------------------------------------------------------------ */

export type PuterState =
  | "idle"
  | "loading"
  | "unavailable"
  | "signed_out"
  | "ready"
  | "error";

export interface PuterStatus {
  state: PuterState;
  model: string;
  username: string | null;
  message: string;
}

let status: PuterStatus = {
  state: "idle",
  model: DEFAULT_MODEL,
  username: null,
  message: "Puter is not connected yet.",
};
const listeners = new Set<() => void>();

function update(patch: Partial<PuterStatus>): void {
  const next = { ...status, ...patch };
  if (
    next.state === status.state &&
    next.model === status.model &&
    next.username === status.username &&
    next.message === status.message
  )
    return;
  status = next;
  for (const listener of listeners) listener();
}

export const getPuterStatus = (): PuterStatus => status;
export function subscribePuter(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* ------------------------------------------------------------------ */
/* SDK loading and connection                                          */
/* ------------------------------------------------------------------ */

let sdkPromise: Promise<PuterSdk> | null = null;

function waitForGlobal(): Promise<PuterSdk> {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const poll = () => {
      if (window.puter) return resolve(window.puter);
      if (++tries > 40)
        return reject(new ProviderError("unavailable", "Puter SDK did not initialise."));
      window.setTimeout(poll, 50);
    };
    poll();
  });
}

function loadSdk(): Promise<PuterSdk> {
  if (window.puter) return Promise.resolve(window.puter);
  if (sdkPromise) return sdkPromise;
  const pending = new Promise<PuterSdk>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.dataset.puterSdk = "true";
    const timer = window.setTimeout(
      () => reject(new ProviderError("unavailable", "Puter SDK load timed out.")),
      15000,
    );
    script.onload = () => {
      window.clearTimeout(timer);
      waitForGlobal().then(resolve, reject);
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new ProviderError("unavailable", "Puter SDK could not be loaded."));
    };
    document.head.appendChild(script);
  });
  sdkPromise = pending.catch((error: unknown) => {
    sdkPromise = null;
    document.querySelector("script[data-puter-sdk]")?.remove();
    throw error;
  });
  return sdkPromise;
}

async function refreshAuth(sdk: PuterSdk): Promise<void> {
  const signedIn = await sdk.auth.isSignedIn();
  if (!signedIn) {
    update({
      state: "signed_out",
      username: null,
      message: "Connect Puter to enable WorkOS AI.",
    });
    return;
  }
  const user = await sdk.auth.getUser().catch(() => null);
  update({
    state: "ready",
    username: user?.username ?? null,
    message: "Connected to Puter.",
  });
}

let connecting: Promise<PuterStatus> | null = null;

/** Loads the SDK and reads the sign-in state. Never opens a popup. Safe to call repeatedly. */
export function connectPuter(): Promise<PuterStatus> {
  if (connecting) return connecting;
  update({ state: "loading", message: "Connecting to Puter…" });
  const attempt = (async () => {
    try {
      const sdk = await loadSdk();
      await refreshAuth(sdk);
    } catch (error) {
      update({
        state: "unavailable",
        username: null,
        message:
          error instanceof ProviderError
            ? error.message
            : "Puter is unavailable. The rest of WorkOS AI still works.",
      });
    }
    return status;
  })();
  connecting = attempt.finally(() => {
    connecting = null;
  });
  return connecting;
}

/**
 * Must be called directly from a click handler: browsers block sign-in popups
 * that are not tied to a user gesture, so the SDK must already be loaded.
 */
export async function signInPuter(): Promise<PuterStatus> {
  const sdk = window.puter;
  if (!sdk) {
    await connectPuter();
    update({ message: "Puter finished loading. Click “Sign in to Puter” again." });
    return status;
  }
  try {
    await sdk.auth.signIn();
    await refreshAuth(sdk);
  } catch {
    update({
      state: "signed_out",
      username: null,
      message: "Puter sign-in was cancelled or failed.",
    });
  }
  return status;
}

/** Best-effort list of model ids Puter currently exposes. Returns [] when unavailable. */
export async function listPuterModels(): Promise<string[]> {
  const sdk = window.puter;
  if (!sdk?.ai.listModels) return [];
  try {
    const raw = await sdk.ai.listModels();
    if (!Array.isArray(raw)) return [];
    const ids: string[] = [];
    for (const entry of raw) {
      if (typeof entry === "string") ids.push(entry);
      else if (isRecord(entry) && typeof entry.id === "string") ids.push(entry.id);
    }
    return ids.filter((id) => MODEL_PATTERN.test(id)).slice(0, 500);
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Wire format                                                         */
/* ------------------------------------------------------------------ */

function wireArguments(args: unknown): string {
  return typeof args === "string" ? args : JSON.stringify(args ?? {});
}

function toWire(messages: ChatMessage[]): unknown[] {
  return messages.map((message) => {
    switch (message.role) {
      case "assistant": {
        if (message.toolCalls?.length) {
          const echoed = message.providerMessage;
          if (isRecord(echoed) && echoed.role === "assistant") return echoed;
          return {
            role: "assistant",
            content: message.content,
            tool_calls: message.toolCalls.map((call) => ({
              id: call.id,
              type: "function",
              function: { name: call.name, arguments: wireArguments(call.arguments) },
            })),
          };
        }
        return { role: "assistant", content: message.content };
      }
      case "tool":
        return {
          role: "tool",
          tool_call_id: message.toolCallId,
          content: message.content,
        };
      default:
        return { role: message.role, content: message.content };
    }
  });
}

function toWireTools(tools: ToolSpec[]): unknown[] {
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((part) =>
        typeof part === "string"
          ? part
          : isRecord(part) && typeof part.text === "string"
            ? part.text
            : "",
      )
      .join("");
  return "";
}

function parseToolCalls(raw: unknown): ToolCallRequest[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry, index) => {
    const call = isRecord(entry) ? entry : {};
    const fn = isRecord(call.function) ? call.function : call;
    return {
      id: typeof call.id === "string" && call.id ? call.id : `call_${index}`,
      name: typeof fn.name === "string" ? fn.name : "",
      arguments: fn.arguments ?? fn.input ?? call.input ?? "{}",
    };
  });
}

function normalizeReply(reply: unknown): LlmResponse {
  if (typeof reply === "string") return { content: reply, toolCalls: [] };
  if (!isRecord(reply))
    throw new ProviderError("invalid_response", "The AI provider returned an unreadable reply.");
  const message = isRecord(reply.message) ? reply.message : reply;
  const toolCalls = parseToolCalls(message.tool_calls);
  return {
    content: textOf(message.content),
    toolCalls,
    providerMessage: toolCalls.length ? message : undefined,
  };
}

function describeError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  const record = isRecord(error) ? error : {};
  const nested = isRecord(record.error) ? record.error : record;
  const code = typeof nested.code === "string" ? nested.code : "";
  const message =
    typeof nested.message === "string"
      ? nested.message
      : error instanceof Error
        ? error.message
        : "";
  const text = code + " " + message;
  if (
    /model/i.test(text) &&
    /not.?found|unavailable|unknown|invalid|not supported|does not exist|no such/i.test(text)
  )
    return new ProviderError(
      "model_unavailable",
      `The configured model "${DEFAULT_MODEL}" is not available on Puter right now. WorkOS AI does not switch to another model automatically.`,
    );
  if (/tool|function.?call/i.test(text) && /not supported|unsupported|invalid|not allowed/i.test(text))
    return new ProviderError(
      "tools_unsupported",
      `"${DEFAULT_MODEL}" rejected tool calling, so WorkOS AI cannot operate the app with it.`,
    );
  if (/auth|sign.?in|log.?in|unauthori[sz]ed/i.test(text)) {
    update({
      state: "signed_out",
      username: null,
      message: "Connect Puter to enable WorkOS AI.",
    });
    return new ProviderError("signed_out", "Sign in to Puter to use the assistant.");
  }
  return new ProviderError(
    "provider_error",
    clip(message || "The AI provider returned an error."),
  );
}

function withDeadline<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  ms: number,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new ProviderError("cancelled", "Request cancelled."));
      return;
    }
    let finished = false;
    const done = (settle: () => void) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      settle();
    };
    const onAbort = () =>
      done(() => reject(new ProviderError("cancelled", "Request cancelled.")));
    const timer = window.setTimeout(
      () =>
        done(() =>
          reject(
            new ProviderError("timeout", "The AI provider took too long to respond."),
          ),
        ),
      ms,
    );
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => done(() => resolve(value)),
      (error: unknown) => done(() => reject(error)),
    );
  });
}

/* ------------------------------------------------------------------ */
/* Provider                                                            */
/* ------------------------------------------------------------------ */

/**
 * The provider receives only chat messages and tool schemas. It has no access to
 * the WorkOS session, so authentication tokens cannot reach Puter through it.
 * Puter documents no way to cancel an in-flight chat call: on cancel or timeout
 * the late reply is discarded, but the provider-side request may still finish.
 */
export const puterProvider: LlmProvider = {
  async complete(request: LlmRequest): Promise<LlmResponse> {
    if (request.signal.aborted)
      throw new ProviderError("cancelled", "Request cancelled.");
    if (status.state !== "ready") await connectPuter();
    const current = getPuterStatus();
    if (current.state === "signed_out")
      throw new ProviderError("signed_out", "Sign in to Puter to use the assistant.");
    const sdk = window.puter;
    if (current.state !== "ready" || !sdk)
      throw new ProviderError("unavailable", "Puter is unavailable right now.");

    const options: Record<string, unknown> = { model: DEFAULT_MODEL };
    if (request.tools.length) options.tools = toWireTools(request.tools);

    try {
      const reply = await withDeadline(
        sdk.ai.chat(toWire(request.messages), options),
        request.signal,
        request.timeoutMs ?? 60000,
      );
      return normalizeReply(reply);
    } catch (error) {
      throw describeError(error);
    }
  },
};
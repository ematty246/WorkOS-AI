import { ApiError } from "../../services/http";
import type { ToolErrorCode, ToolFailure } from "./types";

export class ToolError extends Error {
  code: ToolErrorCode;
  retryable: boolean;
  constructor(code: ToolErrorCode, message: string, retryable = false) {
    super(message);
    this.name = "ToolError";
    this.code = code;
    this.retryable = retryable;
  }
}

export type ProviderErrorCode =
  | "unavailable"
  | "signed_out"
  | "timeout"
  | "cancelled"
  | "provider_error"
  | "model_unavailable"
  | "tools_unsupported"
  | "invalid_response";

export class ProviderError extends Error {
  code: ProviderErrorCode;
  constructor(code: ProviderErrorCode, message: string) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
  }
}

export function clip(text: string, max = 240): string {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

function abortCode(signal?: AbortSignal): "timeout" | "cancelled" | null {
  if (!signal?.aborted) return null;
  const reason: unknown = signal.reason;
  return reason instanceof DOMException && reason.name === "TimeoutError"
    ? "timeout"
    : "cancelled";
}

/**
 * Converts any thrown value into a failure that is safe to show and to give the
 * model. Authentication, permission and server-side (5xx) errors are replaced by
 * fixed generic messages so backend internals are never exposed. Short
 * 404/409/400/422 messages from the backend are kept because they let the model
 * correct a call.
 */
export function toFailure(error: unknown, signal?: AbortSignal): ToolFailure {
  const aborted = abortCode(signal);
  if (aborted)
    return {
      code: aborted,
      message:
        aborted === "timeout"
          ? "The data request timed out."
          : "The request was cancelled.",
      retryable: aborted === "timeout",
    };
  if (error instanceof ToolError)
    return {
      code: error.code,
      message: clip(error.message, 600),
      retryable: error.retryable,
    };
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403)
      return {
        code: "forbidden",
        message: "The owner session is not permitted to perform this request.",
        retryable: false,
      };
    if (error.status >= 500)
      return {
        code: "backend_error",
        message: "The WorkOS backend is temporarily unavailable.",
        retryable: true,
      };
    const message = clip(error.message || "Request failed.");
    if (error.status === 404)
      return { code: "not_found", message, retryable: false };
    if (error.status === 409)
      return { code: "conflict", message, retryable: false };
    if (error.status === 400 || error.status === 422)
      return { code: "backend_rejected", message, retryable: true };
    return { code: "backend_error", message, retryable: false };
  }
  if (error instanceof DOMException && error.name === "AbortError")
    return {
      code: "cancelled",
      message: "The request was cancelled.",
      retryable: false,
    };
  if (error instanceof TypeError)
    return {
      code: "backend_error",
      message: "Could not reach the WorkOS backend.",
      retryable: true,
    };
  if (
    error instanceof Error &&
    /sign in|session|account changed/i.test(error.message)
  )
    return {
      code: "session_changed",
      message: clip(error.message),
      retryable: false,
    };
  return {
    code: "internal",
    message: "Unexpected failure while running the tool.",
    retryable: false,
  };
}
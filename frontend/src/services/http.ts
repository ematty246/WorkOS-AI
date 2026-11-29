export type Role = "owner" | "customer";
export interface Session {
  role: Role;
  user_id: string;
  organization_id: string;
  full_name: string;
  email: string;
  access_token: string;
  refresh_token: string;
  expiresAt: number;
}
export type AuthResult = Session & { expires_in: number; message: string };
const base =
  (import.meta.env.VITE_API_BASE_URL || "https://backend-liart-kappa-78.vercel.app")
    .replace(/\/+$/, "")
    .replace(/\/api$/, "") + "/api/";
const storage = "workos.session.v1";
function read(): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(storage) || "null");
    return s?.access_token &&
      s.refresh_token &&
      ["owner", "customer"].includes(s.role)
      ? s
      : null;
  } catch {
    return null;
  }
}
let session = read();
let generation = 0;
let lifecycle = new AbortController();
const changes = new EventTarget();
export const snapshot = () => session;
export function subscribe(listener: () => void) {
  changes.addEventListener("change", listener);
  return () => changes.removeEventListener("change", listener);
}
function save(value: Session | null) {
  session = value;
  if (value) sessionStorage.setItem(storage, JSON.stringify(value));
  else sessionStorage.removeItem(storage);
  changes.dispatchEvent(new Event("change"));
}
export function logout() {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith("workos.payment.")) sessionStorage.removeItem(key);
  generation++;
  lifecycle.abort();
  lifecycle = new AbortController();
  rotation = undefined;
  save(null);
}
function accept(result: AuthResult, role: Role) {
  if (
    result.role !== role ||
    !result.access_token ||
    !result.refresh_token ||
    !result.organization_id ||
    !result.user_id
  )
    throw Error("A valid session for this portal is required.");
  save({ ...result, expiresAt: Date.now() + result.expires_in * 1000 });
}
export class ApiError extends Error {
  status: number;
  /** Seconds from a Retry-After response header (429 / 503), when present. */
  retryAfter?: number;
  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
function retryAfterSeconds(res: Response): number | undefined {
  const header = res.headers.get("Retry-After");
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, (at - Date.now()) / 1000) : undefined;
}
const messages: Record<number, string> = {
  400: "Invalid request.",
  401: "Please sign in again.",
  403: "Permission denied.",
  404: "Record unavailable.",
  409: "This action conflicts with the current record.",
  422: "Please check the fields.",
  503: "Database unavailable.",
};
export async function send<T>(
  path: string,
  method = "GET",
  body?: unknown,
  token?: string,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(base + path, {
    method,
    signal,
    cache: "no-store",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (
    !res.ok &&
    path === "system/status" &&
    data?.mode === "configuration_error"
  )
    return data as T;
  if (!res.ok) {
    const d = data?.detail;
    const message = Array.isArray(d)
      ? d
          .map((e) =>
            [e.loc?.slice(1).join("."), e.msg].filter(Boolean).join(" · "),
          )
          .join("\n")
      : typeof d === "string"
        ? d
        : "";
    throw new ApiError(
      res.status,
      message || messages[res.status] || "Request failed (" + res.status + ").",
      retryAfterSeconds(res),
    );
  }
  return data as T;
}
export async function authenticate(role: Role, kind: string, body: unknown) {
  const epoch = generation;
  const result = await send<AuthResult>(
    "auth/" + role + "/" + kind,
    "POST",
    body,
    undefined,
    lifecycle.signal,
  );
  if (epoch !== generation) throw Error("Session changed.");
  if (result.access_token) accept(result, role);
  return result;
}
let rotation: Promise<void> | undefined;
export function refreshSession() {
  const old = session;
  if (!old) return Promise.reject(Error("Sign in required."));
  if (rotation) return rotation;
  const epoch = generation;
  rotation = send<AuthResult>(
    "auth/" + old.role + "/refresh",
    "POST",
    { refresh_token: old.refresh_token },
    undefined,
    lifecycle.signal,
  )
    .then((result) => {
      if (epoch !== generation) throw Error("Session changed.");
      if (
        result.user_id !== old.user_id ||
        result.organization_id !== old.organization_id
      ) {
        logout();
        throw Error("Account changed. Sign in again.");
      }
      accept(result, old.role);
    })
    .catch((e) => {
      if (
        epoch === generation &&
        e instanceof ApiError &&
        [400, 401, 403].includes(e.status)
      )
        logout();
      throw e;
    })
    .finally(() => {
      if (epoch === generation) rotation = undefined;
    });
  return rotation;
}
export async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  if (!session) throw Error("Sign in required.");
  const scope = lifecycle.signal;
  const combined = signal ? AbortSignal.any([scope, signal]) : scope;
  if (session.expiresAt <= Date.now() + 15000) await refreshSession();
  const token = session?.access_token;
  try {
    return await send<T>(path, method, body, token, combined);
  } catch (e) {
    if (
      !combined.aborted &&
      e instanceof ApiError &&
      e.status === 403 &&
      /inactive|workspace is unavailable|onboarding/i.test(e.message)
    )
      logout();
    if (!(e instanceof ApiError) || e.status !== 401 || combined.aborted)
      throw e;
    if (token === session?.access_token) await refreshSession();
    if (method !== "GET")
      throw Error(
        "Session renewed. Review the record before submitting again.",
        { cause: e },
      );
    const renewed = session?.access_token;
    try {
      return await send<T>(path, method, body, renewed, combined);
    } catch (retryError) {
      if (
        !combined.aborted &&
        retryError instanceof ApiError &&
        retryError.status === 401 &&
        renewed === session?.access_token
      )
        logout();
      throw retryError;
    }
  }
}
export async function verifySession() {
  const old = session;
  if (!old) return;
  const me = await request<
    Pick<
      Session,
      "organization_id" | "user_id" | "role" | "full_name" | "email"
    >
  >("auth/" + old.role + "/me");
  if (
    !session ||
    me.user_id !== old.user_id ||
    me.organization_id !== old.organization_id ||
    me.role !== old.role
  )
    throw new ApiError(403, "Account membership has changed.");
  save({ ...session, ...me });
}

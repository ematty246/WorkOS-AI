import { useEffect } from "react";
import { refreshSession } from "./http";
import type { Session } from "./http";

/**
 * Proactive access-token renewal, moved unchanged out of the former
 * services/live.ts when Supabase Realtime was removed: the session is renewed
 * 30 seconds before it expires through the existing single-flight
 * `refreshSession()` (which also handles logout on rejected refresh tokens).
 * Re-arms itself whenever a renewal updates `expiresAt`.
 */
export function useSessionRefresh(user: Session) {
  useEffect(() => {
    const timer = setTimeout(
      () => {
        void refreshSession().catch(() => {});
      },
      Math.max(1000, user.expiresAt - Date.now() - 30000),
    );
    return () => clearTimeout(timer);
  }, [user.expiresAt]);
}

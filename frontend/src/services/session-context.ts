import { createContext, useContext } from "react";
import type { Session } from "./http";
export const AuthContext = createContext<Session | null>(null);
export function useSession() {
  const user = useContext(AuthContext);
  if (!user) throw Error("Sign in to open this workspace.");
  return user;
}

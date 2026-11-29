import { createContext, useContext } from "react";

import type { State } from "../services/api";
export type FormKind = "Job" | "Customer" | "Employee" | "Material" | "Invoice";
export type Workspace = {
  s: State;

  notify: (v: string) => void;

  detail: (page: string, id: string) => void;
  tamil: boolean;
  setTamil: (v: boolean) => void;
};
export const Context = createContext<Workspace | null>(null);
export function useWork() {
  const ctx = useContext(Context);
  if (!ctx) throw Error("Missing workspace");
  return ctx;
}
export const prettyDate = (date: string) =>
  new Date(date + "T12:00:00").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });

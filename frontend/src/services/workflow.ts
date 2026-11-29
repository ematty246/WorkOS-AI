import type { WorkspaceData } from "./business";
export function invoiceEligible(data: WorkspaceData, job: string) {
  return (
    data.tables.jobs.some((j) => j.id === job && j.status === "completed") &&
    data.tables.quotations.some(
      (q) => q.job_id === job && q.status === "accepted",
    ) &&
    !data.tables.invoices.some(
      (i) => i.job_id === job && i.status !== "cancelled",
    )
  );
}
export function transitions(
  status: string,
  accepted: boolean,
  assigned: boolean,
  scheduled: boolean,
): string[] {
  switch (status) {
    case "pending":
      return [
        "awaiting_approval",
        ...(accepted ? ["approved"] : []),
        "cancelled",
      ];
    case "awaiting_approval":
      return [...(accepted ? ["approved"] : []), "cancelled"];
    case "approved":
      return [...(accepted && assigned ? ["assigned"] : []), "cancelled"];
    case "assigned":
      return [
        ...(accepted && assigned && scheduled ? ["scheduled"] : []),
        "cancelled",
      ];
    case "scheduled":
    case "on_hold":
      return [
        ...(accepted && assigned && scheduled ? ["in_progress"] : []),
        "cancelled",
      ];
    case "in_progress":
      return ["on_hold", "completed", "cancelled"];
    default:
      return [];
  }
}

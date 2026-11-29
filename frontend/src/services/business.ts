export interface RecordData {
  id: string;
  [field: string]: string | number | boolean | null | RecordData[];
}
export interface ListPage {
  items: RecordData[];
  total: number;
}
export interface SystemStatus {
  mode: "connected" | "preview" | "configuration_error";
}
export type OrganizationInfo = Omit<RecordData, "id"> & {
  name: string;
  currency: string;
  timezone: string;
};
export interface WorkspaceData {
  org: OrganizationInfo;
  tables: Record<string, RecordData[]>;
  summary: Record<string, number | string>;
  activity: { label: string; at: string; type: string }[];
  trends: { daily: Record<string, number> };
  jobStats: {
    daily_completed: Record<string, number>;
    by_status: Record<string, number>;
  };
  workload: { name: string; active_assignments: number }[];
  recentJobs: RecordData[];
  alerts: RecordData[];
  usage: { inventory_id: string; quantity_used: number }[];
}
import { request } from "./http";
export { request };
// The workspace loader (previously useBusiness here) now lives in
// hooks/useWorkspace.ts on top of services/resource-cache.ts.
/** Record tables of the owner workspace (each is a paginated FastAPI list endpoint). */
export const resources = [
  "service-requests",
  "customers",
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
];
export const title = (key: string) =>
  key
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/^./, (v) => v.toUpperCase());
export const display = (row: RecordData) =>
  String(
    row.full_name ||
      row.name ||
      row.title ||
      row.invoice_number ||
      row.quotation_number ||
      row.request_code ||
      row.job_code ||
      row.payment_number ||
      row.id,
  );
export const target: Record<string, string> = {
  customer_id: "customers",
  employee_id: "employees",
  service_id: "services",
  category_id: "service-categories",
  required_skill_id: "skills",
  skill_id: "skills",
  inventory_id: "inventory",
  job_id: "jobs",
  quotation_id: "quotations",
  invoice_id: "invoices",
};

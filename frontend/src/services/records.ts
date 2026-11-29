import { money, customerName, employeeName } from "./api";
import type { State } from "./api";
import { prettyDate } from "./context";
import type { FormKind } from "./context";
export function rows(
  s: State,
  page: string,
): { cols: string[]; rows: string[][]; agent: string; form?: FormKind } {
  switch (page) {
    case "Jobs":
      return {
        cols: [
          "Job ID",
          "Customer",
          "Service",
          "Technician",
          "Status",
          "Amount",
        ],
        rows: s.jobs.map((j) => [
          j.id,
          customerName(s, j.customer),
          j.service,
          employeeName(s, j.employee),
          j.status,
          money(j.amount),
        ]),
        agent: "OrderDesk AI",
        form: "Job",
      };
    case "Customers":
      return {
        cols: ["ID", "Customer", "Phone", "Area", "Jobs"],
        rows: s.customers.map((c) => [
          c.id,
          c.name,
          c.phone,
          c.area,
          String(s.jobs.filter((j) => j.customer === c.id).length),
        ]),
        agent: "Customer directory",
        form: "Customer",
      };
    case "Employees":
      return {
        cols: ["ID", "Employee", "Role", "Skills", "Status", "Active jobs"],
        rows: s.employees.map((e) => [
          e.id,
          e.name,
          e.role,
          e.skills,
          e.status,
          String(
            s.jobs.filter(
              (j) =>
                j.employee === e.id &&
                ["Scheduled", "In progress"].includes(j.status),
            ).length,
          ),
        ]),
        agent: "TeamPilot AI",
        form: "Employee",
      };
    case "Inventory":
      return {
        cols: [
          "SKU",
          "Material",
          "Available",
          "Minimum stock",
          "Unit price",
          "Status",
        ],
        rows: s.inventory.map((m) => [
          m.id,
          m.name,
          String(m.qty),
          String(m.min),
          money(m.price),
          m.qty < m.min ? "Low stock" : "In stock",
        ]),
        agent: "ResourcePilot AI",
        form: "Material",
      };
    default: {
      const quote = page === "Quotations";
      return {
        cols: [
          quote ? "Quotation" : "Invoice",
          "Customer",
          "Service",
          "Amount",
          quote ? "Valid until" : "Due date",
          "Status",
        ],
        rows: s[quote ? "quotations" : "invoices"].map((b) => {
          const j = s.jobs.find((x) => x.id === b.job)!;
          return [
            b.id,
            customerName(s, j.customer),
            j.service,
            money(b.labour + b.materials),
            prettyDate(b.date),
            b.status,
          ];
        }),
        agent: quote ? "QuotePilot AI" : "PaymentPilot AI",
        form: quote ? undefined : "Invoice",
      };
    }
  }
}

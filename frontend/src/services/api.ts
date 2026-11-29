export const categories = [
  "AC service",
  "Electrical repair",
  "Plumbing",
  "Equipment maintenance",
];
export const statuses = ["Scheduled", "In progress", "Completed", "Cancelled"];
export type Customer = {
  id: string;
  name: string;
  phone: string;
  area: string;
};
export type Employee = Customer & {
  skills: string;
  status: string;
  role: string;
};
export type Job = {
  id: string;
  customer: string;
  service: string;
  employee: string;
  date: string;
  time: string;
  status: string;
  priority: string;
  usage?: { sku: string; units: number }[];
  amount: number;
};
export type Material = {
  id: string;
  name: string;
  qty: number;
  min: number;
  price: number;
};
export type Bill = {
  id: string;
  job: string;
  labour: number;
  materials: number;
  status: string;
  date: string;
};
export type State = {
  jobs: Job[];
  customers: Customer[];
  employees: Employee[];
  inventory: Material[];
  invoices: Bill[];
  quotations: Bill[];
};
export const money = (n: number) => "₹" + n.toLocaleString("en-IN");
export function day(offset = 0, base = new Date()) {
  const d = new Date(base);
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
// Prior period snapshots for the seeded demo workspace.
export const priorSnapshot = { activeJobs: 10, outstanding: 36950 };
const customers = [
  "Ananya Rao",
  "Karthik Kumar",
  "Meera Iyer",
  "Arjun Patel",
  "Divya Menon",
  "Sanjay Shah",
  "Priya Nair",
  "Rahul Joshi",
].map((name, i) => ({
  id: "C-" + (101 + i),
  name,
  phone: "90000 0000" + i,
  area: ["Anna Nagar", "Velachery", "Adyar", "T. Nagar"][i % 4],
}));
const employees = ["Ravi Kumar", "Deepa S.", "Manoj Raj", "Anu Paul"].map(
  (name, i) => ({
    ...customers[i],
    id: "T-" + i,
    name,
    role: "Technician",
    skills: categories[i],
    status: ["Available", "On job", "Available", "Offline"][i],
  }),
);
const jobs: Job[] = Array.from({ length: 146 }, (_, i) => ({
  id: "WO-" + (1048 - i),
  customer: customers[i % 8].id,
  service: categories[i % 4],
  employee: employees[i % 4].id,
  date: day(
    i < 4
      ? 0
      : i < 12
        ? 1 + Math.floor((i - 4) / 4)
        : -Math.floor((i - 12) / 2) - 1,
  ),
  time: ["09:00", "10:30", "13:00", "15:30"][i % 4],
  status: i === 0 ? "In progress" : i < 12 ? "Scheduled" : "Completed",
  priority: i % 4 === 1 ? "High" : "Normal",
  usage: i < 12 ? [] : [{ sku: "MAT-" + (101 + (i % 5)), units: 1 + (i % 3) }],
  amount: [1800, 950, 1250, 2400][i % 4],
}));
const bill = (j: Job, i: number, quote: boolean): Bill => ({
  id: (quote ? "QT-" : "INV-") + (220 + i),
  job: j.id,
  labour: Math.floor(j.amount * 0.6),
  materials: j.amount - Math.floor(j.amount * 0.6),
  date: day(quote ? 3 : i % 5 === 0 ? -2 : 4),
  status: quote
    ? ["Draft", "Sent", "Approved", "Rejected"][i % 4]
    : i % 5 === 0
      ? "Overdue"
      : i % 5 === 1
        ? "Pending"
        : "Paid",
});
const seed: State = {
  customers,
  employees,
  jobs,
  quotations: jobs.slice(0, 8).map((j, i) => bill(j, i, true)),
  invoices: jobs.slice(12).map((j, i) => bill(j, i, false)),
  inventory: [
    "Copper pipe · 1/4 inch",
    "Start capacitor · 35 μF",
    "Drain hose",
    "Insulation tape",
    "PVC elbow",
  ].map((name, i) => ({
    id: "MAT-" + (101 + i),
    name,
    qty: [6, 3, 21, 34, 12][i],
    min: [12, 8, 10, 10, 5][i],
    price: [320, 450, 180, 65, 90][i],
  })),
};
export const previewData = seed;
export const customerName = (s: State, id: string) =>
  s.customers.find((c) => c.id === id)?.name ?? "Unassigned";
export const employeeName = (s: State, id: string) =>
  s.employees.find((c) => c.id === id)?.name ?? "Unassigned";

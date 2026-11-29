import { useWork, prettyDate } from "../services/context";
import { useState } from "react";
import {
  Activity,
  AudioLines,
  BriefcaseBusiness,
  Boxes,
  CalendarDays,
  Clock3,
  IndianRupee,
  Plus,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import { day, money, customerName, employeeName, categories } from "../services/api";
import type { State, Job } from "../services/api";
import { Head, Badge, Avatar, Kpi, Section, Empty, Meter } from "../components/ui";
import { Grid } from "../components/Records";
import { BarChart, HBars } from "../components/Charts";
export { Section } from "../components/ui";

export function Timeline({ jobs }: { jobs: Job[] }) {
  const { s, detail } = useWork();
  return jobs.length ? (
    <div className="agenda-list">
      {[...jobs]
        .sort((a, b) => a.time.localeCompare(b.time))
        .map((j) => (
          <button
            type="button"
            key={j.id}
            className={"appt s-" + j.status.toLowerCase().replaceAll(" ", "_")}
            onClick={() => detail("Jobs", j.id)}
          >
            <span className="appt-time">
              {j.time}
              <small>{j.id}</small>
            </span>
            <span className="appt-body">
              <b>{customerName(s, j.customer)}</b>
              <span className="appt-meta">
                <span>
                  <BriefcaseBusiness aria-hidden="true" />
                  {j.service}
                </span>
                <span>
                  <Users aria-hidden="true" />
                  {employeeName(s, j.employee)}
                </span>
              </span>
            </span>
            <Badge value={j.status} />
          </button>
        ))}
    </div>
  ) : (
    <Empty compact icon={CalendarDays} title="No appointments scheduled" message="Nothing is booked for this day." />
  );
}
function metrics(s: State, start: string, end: string) {
  const jobs = s.jobs.filter((j) => j.date >= start && j.date <= end);
  const ids = new Set(jobs.map((j) => j.id));
  const invoices = s.invoices.filter((b) => ids.has(b.job));
  return {
    jobs,
    revenue: invoices.filter((b) => b.status === "Paid").reduce((a, b) => a + b.materials + b.labour, 0),
    due: invoices.filter((b) => b.status !== "Paid").reduce((a, b) => a + b.materials + b.labour, 0),
    completed: jobs.filter((j) => j.status === "Completed").length,
  };
}
const compactMoney = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(n);

export function Performance({ analytics = false }: { analytics?: boolean }) {
  const { s } = useWork(),
    [span, setSpan] = useState(7),
    [series, select] = useState("Revenue"),
    end = day(),
    start = day(1 - span),
    period = metrics(s, start, end);
  const keys = Array.from({ length: span }, (_, i) => day(i + 1 - span));
  const values = keys.map((d) => {
    const p = metrics(s, d, d);
    return series === "Revenue" ? p.revenue : p.completed;
  });
  return (
    <>
      <Section
        title="Business performance"
        icon={<Activity />}
        sub={prettyDate(start) + " – " + prettyDate(end)}
        action={
          <div className="hstack">
            <div className="segmented" role="group" aria-label="Series">
              {["Revenue", "Completed jobs"].map((k) => (
                <button type="button" key={k} aria-pressed={series === k} onClick={() => select(k)}>
                  {k}
                </button>
              ))}
            </div>
            <select
              className="sm"
              style={{ width: "auto" }}
              aria-label="Performance range"
              value={span}
              onChange={(e) => setSpan(+e.target.value)}
            >
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </div>
        }
      >
        <div className="chart">
          <div className="chart-summary">
            <div>
              <small>{series === "Revenue" ? "Paid invoices in period" : "Jobs completed in period"}</small>
              <strong>{series === "Revenue" ? money(period.revenue) : period.completed}</strong>
            </div>
          </div>
          <BarChart
            label={series + " per day"}
            values={values}
            labels={keys.map((k) => prettyDate(k))}
            format={(v) => (series === "Revenue" ? money(v) : String(Math.round(v)))}
            axisFormat={(v) => (series === "Revenue" ? compactMoney(v) : String(Math.round(v)))}
            integer={series !== "Revenue"}
          />
        </div>
      </Section>
      {analytics && (
        <div className="grid-2">
          <Section title="Service categories" sub="Jobs in the selected period">
            <HBars items={categories.map((c) => ({ label: c, value: period.jobs.filter((j) => j.service === c).length }))} format={(v) => v + " jobs"} />
          </Section>
          <Section title="Employee performance" sub="Completed jobs in the selected period">
            <HBars
              items={s.employees.map((e) => ({
                label: e.name,
                value: period.jobs.filter((j) => j.employee === e.id && j.status === "Completed").length,
              }))}
              format={(v) => v + " done"}
              tone="ok"
            />
          </Section>
          <Section title="Customer growth & payments">
            <div className="kv">
              <span>First-time customers</span>
              <b>
                {
                  s.customers.filter((c) => {
                    const first = s.jobs
                      .filter((j) => j.customer === c.id)
                      .map((j) => j.date)
                      .sort()[0];
                    return first >= start && first <= end;
                  }).length
                }
              </b>
            </div>
            <div className="kv">
              <span>Outstanding on period jobs</span>
              <b>{money(period.due)}</b>
            </div>
          </Section>
          <Section title="Inventory usage" sub="Units used on completed jobs">
            <HBars
              items={s.inventory.map((m) => ({
                label: m.name,
                value: period.jobs
                  .filter((j) => j.status === "Completed")
                  .flatMap((j) => j.usage ?? [])
                  .filter((entry) => entry.sku === m.id)
                  .reduce((sum, entry) => sum + entry.units, 0),
              }))}
              format={(v) => v + " units"}
            />
          </Section>
        </div>
      )}
    </>
  );
}
export default function Overview() {
  const { s, tamil } = useWork();
  const today = day(),
    month = today.slice(0, 7) + "-01",
    now = metrics(s, month, today);
  const appointments = s.jobs.filter((j) => j.date === today && j.status !== "Cancelled");
  const low = s.inventory.filter((m) => m.qty < m.min);
  return (
    <div className="page">
      <Head
        eyebrow={
          <>
            <CalendarDays aria-hidden="true" />
            {new Date().toLocaleDateString("en-IN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </>
        }
        title={tamil ? "காலை வணக்கம், Alex" : "Good morning, Alex"}
        sub={tamil ? "இன்றைய வணிக நிலவரம்." : "Here's what's happening with your business today."}
      >
        <button type="button" className="primary" disabled title="Preview is read-only">
          <Plus />
          Create job
        </button>
      </Head>
      <div className="kpi-grid">
        <Kpi
          label="Active jobs"
          icon={BriefcaseBusiness}
          value={s.jobs.filter((j) => ["In progress", "Scheduled"].includes(j.status)).length}
          foot="Scheduled or in progress"
        />
        <Kpi label="Today’s bookings" icon={CalendarDays} tone="info" value={appointments.length} foot="Appointments today" />
        <Kpi label="Revenue this month" icon={IndianRupee} tone="success" value={money(now.revenue)} foot="Paid invoices" />
        <Kpi
          label="Outstanding payments"
          icon={Wallet}
          tone="warning"
          value={money(s.invoices.filter((b) => b.status !== "Paid").reduce((a, b) => a + b.labour + b.materials, 0))}
          foot="Unpaid invoices"
        />
      </div>
      <div className="grid-main">
        <Section title="Today’s schedule" to="schedule" icon={<Clock3 />}>
          <Timeline jobs={appointments.slice(0, 4)} />
        </Section>
        <section className="panel ai-preview-card">
          <header className="panel-head">
            <h2>
              <AudioLines /> WorkOS AI assistant
            </h2>
            <span className="badge gray">
              <i aria-hidden="true" />
              Connected mode only
            </span>
          </header>
          <div className="panel-body stack">
            <p className="muted">
              In a connected workspace the assistant stays at the bottom of every page. Dictate with Wispr Flow or type
              a request, and WorkOS AI opens the right page and fills the real form for you.
            </p>
            <div className="callout brand">
              <ShieldCheck aria-hidden="true" />
              <div className="callout-body">
                <b>Nothing is saved without your approval</b>
                <span>Every prepared change is shown field by field before you confirm it.</span>
              </div>
            </div>
          </div>
        </section>
      </div>
      <Section title="Recent jobs" to="jobs" icon={<BriefcaseBusiness />} flush>
        <Grid page="Jobs" limit={5} />
      </Section>
      <Performance />
      <div className="grid-2">
        <Section title="Inventory alerts" to="inventory" icon={<Boxes />} flush>
          {low.length ? (
            <div className="rows">
              {low.map((m) => (
                <div className="row-item" key={m.id}>
                  <span className="row-icon warn" aria-hidden="true">
                    <Boxes />
                  </span>
                  <span className="row-main">
                    <b>{m.name}</b>
                    <small>
                      {m.qty} available · {m.min} required
                    </small>
                  </span>
                  <div style={{ width: 90 }}>
                    <Meter value={m.qty} max={m.min} tone="warn" label={m.name + " stock"} />
                  </div>
                  <Badge value="Low stock" />
                </div>
              ))}
            </div>
          ) : (
            <Empty compact icon={Boxes} title="Stock levels are healthy" />
          )}
        </Section>
        <Section title="Team availability" to="employees" icon={<Users />} flush>
          <div className="rows">
            {s.employees.map((e) => (
              <div className="row-item" key={e.id}>
                <Avatar name={e.name} />
                <span className="row-main">
                  <b>{e.name}</b>
                  <small>{e.skills}</small>
                </span>
                <Badge value={e.status} />
              </div>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}

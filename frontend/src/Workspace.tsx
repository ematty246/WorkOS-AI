import { Context, useWork } from "./services/context";
import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  BriefcaseBusiness,
  Users,
  FileText,
  CalendarDays,
  Contact,
  Boxes,
  Receipt,
  ChartNoAxesCombined,
  Settings,
  CircleHelp,
  Menu,
  Search,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Building2,
  Globe,
  Layers3,
  Wrench,
} from "lucide-react";
import { previewData, day } from "./services/api";
import { Head, Avatar, Empty, Section, Toast } from "./components/ui";
import { rows } from "./services/records";
import { Records, Detail } from "./components/Records";
import Overview, { Performance, Timeline } from "./pages/Overview";
import { Sidebar, usePopover, useShellState } from "./components/Shell";
import type { NavGroup } from "./components/Shell";

const groups = [
  {
    name: "Workspace",
    links: [
      ["Overview", "/", LayoutDashboard],
      ["Jobs", "/jobs", BriefcaseBusiness],
      ["Schedule", "/schedule", CalendarDays],
    ],
  },
  {
    name: "Management",
    links: [
      ["Customers", "/customers", Contact],
      ["Employees", "/employees", Users],
      ["Services", "/services", Layers3],
      ["Inventory", "/inventory", Boxes],
    ],
  },
  {
    name: "Finance",
    links: [
      ["Quotations", "/quotations", FileText],
      ["Invoices", "/invoices", Receipt],
    ],
  },
  {
    name: "Administration",
    links: [
      ["Analytics", "/analytics", ChartNoAxesCombined],
      ["Settings", "/settings", Settings],
      ["Help & Support", "/help", CircleHelp],
    ],
  },
] as const;
const ta: Record<string, string> = {
  Overview: "கண்ணோட்டம்",
  Jobs: "வேலைகள்",
  Customers: "வாடிக்கையாளர்கள்",
  Quotations: "மதிப்பீடுகள்",
  Schedule: "அட்டவணை",
  Employees: "பணியாளர்கள்",
  Inventory: "சரக்குகள்",
  Invoices: "விலைப்பட்டியல்",
  Analytics: "பகுப்பாய்வு",
};
const modules = ["Jobs", "Customers", "Quotations", "Employees", "Inventory", "Invoices"];
function Schedule() {
  const { s } = useWork(),
    [date, change] = useState(day()),
    [span, range] = useState(1);
  const days = Array.from({ length: span }, (_, i) => day(i, new Date(date + "T12:00:00")));
  const today = day();
  return (
    <div className="page">
      <Head title="Schedule" sub="Technician appointments by day">
        <div className="segmented" role="group" aria-label="Calendar view">
          {[
            [1, "Day"],
            [7, "Week"],
          ].map(([v, l]) => (
            <button type="button" key={v} aria-pressed={span === v} onClick={() => range(+v)}>
              {l} view
            </button>
          ))}
        </div>
      </Head>
      <section className="panel">
        <div className="toolbar">
          <div className="cal-controls">
            <button
              type="button"
              className="icon-btn"
              aria-label="Previous period"
              onClick={() => change(day(-span, new Date(date + "T12:00:00")))}
            >
              <ChevronLeft />
            </button>
            <button type="button" onClick={() => change(day())}>
              Today
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Next period"
              onClick={() => change(day(span, new Date(date + "T12:00:00")))}
            >
              <ChevronRight />
            </button>
            <input
              aria-label="Calendar date"
              type="date"
              value={date}
              onChange={(e) => e.target.value && change(e.target.value)}
            />
          </div>
        </div>
        <div className="agenda">
          {days.map((d) => {
            const list = s.jobs.filter((j) => j.date === d && j.status !== "Cancelled");
            return (
              <div className="agenda-day" key={d}>
                <div className={"agenda-date" + (d === today ? " today" : "")}>
                  <b>
                    {new Date(d + "T12:00:00").toLocaleDateString("en-IN", {
                      weekday: "long",
                    })}
                  </b>
                  <small>
                    {new Date(d + "T12:00:00").toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "long",
                    })}
                  </small>
                  {d === today && <span className="badge indigo">Today</span>}
                </div>
                <Timeline jobs={list} />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
function Shell() {
  const s = previewData;
  const brand = "Demo Services";
  const [item, inspect] = useState<{ page: string; id: string } | null>(null),
    [toast, notify] = useState(""),
    [tamil, setTamil] = useState(() => {
      try {
        return localStorage.getItem("workos-lang") === "ta";
      } catch {
        return false;
      }
    }),
    [query, search] = useState(""),
    [seen, read] = useState(false);
  const shell = useShellState("workos-preview-sidebar");
  const pop = usePopover();
  const loc = useLocation(),
    nav = useNavigate();
  const all = groups.flatMap((g) => [...g.links]);
  const page = all.find((l) => l[1] === loc.pathname)?.[0] ?? "Settings";
  const group = groups.find((g) => g.links.some((l) => l[1] === loc.pathname))?.name ?? "Administration";
  useEffect(() => {
    try {
      localStorage.setItem("workos-lang", tamil ? "ta" : "en");
    } catch {
      /* storage unavailable */
    }
  }, [tamil]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => notify(""), 3000);
    return () => clearTimeout(id);
  }, [toast]);
  function go(path: string) {
    nav(path);
    shell.setDrawer(false);
    pop.setOpen("");
    search("");
  }
  function detail(page: string, id: string) {
    inspect({ page, id });
    pop.setOpen("");
  }
  const low = s.inventory.filter((m) => m.qty < m.min);
  const navGroups: NavGroup[] = groups.map((g) => ({
    name: g.name,
    items: g.links.map(([label, to, icon]) => ({
      label: tamil ? ta[label] || label : label,
      to,
      icon,
      end: true,
    })),
  }));
  const results = query.trim()
    ? modules.flatMap((p) =>
        rows(s, p)
          .rows.filter((r) => r.join(" ").toLowerCase().includes(query.toLowerCase()))
          .slice(0, 3)
          .map((r) => ({ p, r })),
      )
    : [];
  return (
    <Context.Provider value={{ s, notify, detail, tamil, setTamil }}>
      <div className={"app" + (shell.collapsed ? " collapsed" : "") + (shell.drawer ? " drawer" : "")}>
        {shell.drawer && (
          <button type="button" className="scrim" aria-label="Close navigation" onClick={() => shell.setDrawer(false)} />
        )}
        <Sidebar
          groups={navGroups}
          org={brand}
          orgSub="Preview · read-only"
          orgIcon={<Building2 />}
          onOrgClick={() => go("/settings")}
          collapsed={shell.collapsed}
          onCollapse={() => {
            shell.setCollapsed(!shell.collapsed);
            shell.setDrawer(false);
          }}
          onNavigate={() => {
            shell.setDrawer(false);
            pop.setOpen("");
          }}
          footer={
            <button type="button" className="user-chip" onClick={() => go("/settings")} title="Local operator">
              <Avatar name="Local operator" size="sm" />
              <span>
                <b>Local operator</b>
                <small>Local workspace</small>
              </span>
            </button>
          }
        />
        <div className="main">
          <header className="topbar">
            <button
              type="button"
              className="top-icon menu-btn"
              aria-label="Open navigation"
              onClick={() => shell.setDrawer(!shell.drawer)}
            >
              <Menu size={19} />
            </button>
            <nav className="crumbs" aria-label="Breadcrumb">
              <span className="crumb-group">{group}</span>
              <ChevronRight aria-hidden="true" />
              <b aria-current="page">{tamil ? ta[page] || page : page}</b>
            </nav>
            <div className="top-tools" ref={pop.ref}>
              <div className="popover-anchor">
                <button
                  type="button"
                  className="global-search"
                  aria-label="Search workspace"
                  aria-expanded={pop.open === "search"}
                  onClick={() => pop.toggle("search")}
                >
                  <Search />
                  <span>Search workspace</span>
                </button>
                {pop.open === "search" && (
                  <div className="popover wide">
                    <label className="searchbox" style={{ maxWidth: "none", flexBasis: "auto" }}>
                      <Search aria-hidden="true" />
                      <input
                        autoFocus
                        aria-label="Search all records"
                        value={query}
                        onChange={(e) => search(e.target.value)}
                        placeholder="Search all records"
                      />
                    </label>
                    {results.map(({ p, r }) => (
                      <button type="button" className="menu-item" key={p + r[0]} onClick={() => detail(p, r[0])}>
                        <span className="tag">{p}</span>
                        <span>
                          {r[0]} · {r[1]}
                        </span>
                      </button>
                    ))}
                    {query && !results.length && <p className="menu-empty">No matching records</p>}
                    {!query && <p className="menu-empty">Type to search jobs, customers, staff and documents.</p>}
                  </div>
                )}
              </div>
              <div className="popover-anchor">
                <button
                  type="button"
                  className="top-icon lang-btn"
                  title="Change language"
                  aria-label="Change language"
                  onClick={() => pop.toggle("lang")}
                >
                  <Globe size={16} />
                  <span>{tamil ? "த" : "EN"}</span>
                </button>
                {pop.open === "lang" && (
                  <div className="popover" style={{ width: 180 }}>
                    {["English", "தமிழ்"].map((x, i) => (
                      <button
                        type="button"
                        className="menu-item"
                        key={x}
                        aria-pressed={tamil === !!i}
                        onClick={() => {
                          setTamil(!!i);
                          pop.setOpen("");
                        }}
                      >
                        {x}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="popover-anchor">
                <button
                  type="button"
                  className="top-icon"
                  title="Notifications"
                  aria-label="Notifications"
                  onClick={() => {
                    pop.toggle("alerts");
                    read(true);
                  }}
                >
                  <Bell size={18} />
                  {!seen && <span className="ping" aria-hidden="true" />}
                </button>
                {pop.open === "alerts" && (
                  <div className="popover">
                    <div className="popover-head">
                      <h3>Notifications</h3>
                    </div>
                    {low.map((m) => (
                      <button type="button" className="menu-item" key={m.id} onClick={() => detail("Inventory", m.id)}>
                        <Boxes />
                        <span>
                          {m.name}
                          <br />
                          <small>Low stock · {m.qty} left</small>
                        </span>
                      </button>
                    ))}
                    {!low.length && <p className="menu-empty">No new notifications.</p>}
                  </div>
                )}
              </div>
              <span className="divider" aria-hidden="true" />
              <div className="popover-anchor">
                <button type="button" className="top-user" title="Profile menu" onClick={() => pop.toggle("profile")}>
                  <Avatar name="Local operator" size="sm" />
                  <b>Local operator</b>
                  <ChevronDown />
                </button>
                {pop.open === "profile" && (
                  <div className="popover">
                    <div className="popover-section">
                      <b>Local operator</b>
                      <small>{brand}</small>
                    </div>
                    <button type="button" className="menu-item" onClick={() => go("/settings")}>
                      <Settings /> Workspace settings
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>
          <main className="content">
            <Routes>
              <Route index element={<Overview />} />
              {modules.map((p) => (
                <Route key={p} path={p.toLowerCase()} element={<Records key={p} page={p} />} />
              ))}
              <Route
                path="services"
                element={
                  <div className="page">
                    <Head title="Services" sub="Your service catalog" />
                    <Section title="Service catalog" icon={<Wrench />}>
                      <Empty
                        icon={Layers3}
                        title="Catalog available in connected mode"
                        message="Connect the workspace database to view its service catalog."
                      />
                    </Section>
                  </div>
                }
              />
              <Route path="schedule" element={<Schedule />} />
              <Route
                path="analytics"
                element={
                  <div className="page">
                    <Head title="Analytics" sub="Revenue, workload and stock usage" />
                    <Performance analytics />
                  </div>
                }
              />
              <Route
                path="settings"
                element={
                  <div className="page">
                    <Head title="Settings" sub="Preview workspace preferences" />
                    <Section title="Workspace preferences">
                      <div className="kv">
                        <span>Business workspace</span>
                        <b>Demo Services</b>
                      </div>
                      <div className="kv">
                        <span>Local workspace</span>
                        <b>Local operator</b>
                      </div>
                      <label className="kv">
                        <span>Assistant & navigation language</span>
                        <select
                          style={{ width: "auto" }}
                          value={tamil ? "ta" : "en"}
                          onChange={(e) => setTamil(e.target.value === "ta")}
                        >
                          <option value="en">English</option>
                          <option value="ta">தமிழ்</option>
                        </select>
                      </label>
                    </Section>
                  </div>
                }
              />
              <Route
                path="help"
                element={
                  <div className="page">
                    <Head title="Help & Support" sub="Answers about this demonstration workspace" />
                    <Section title="Using the demo" flush>
                      {[
                        ["How do I book a service?", "In connected mode, open Jobs and choose Create job."],
                        [
                          "Where are changes saved?",
                          "Connected business records are saved in Supabase. Preview data is read-only.",
                        ],
                        [
                          "How does voice work?",
                          "In connected mode, dictate into the WorkOS AI command bar with Wispr Flow and press Enter. The preview has no assistant.",
                        ],
                      ].map(([q, a]) => (
                        <details className="faq" key={q}>
                          <summary>
                            {q}
                            <ChevronDown aria-hidden="true" />
                          </summary>
                          <p>{a}</p>
                        </details>
                      ))}
                    </Section>
                  </div>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </div>

      {item && <Detail {...item} close={() => inspect(null)} />}
      {toast && <Toast message={toast} close={() => notify("")} />}
    </Context.Provider>
  );
}
export default function Workspace() {
  return <Shell />;
}

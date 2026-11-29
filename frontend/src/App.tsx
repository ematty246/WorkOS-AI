import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BrowserRouter, Link, NavLink, Navigate, useLocation } from "react-router-dom";
import {
  Bell,
  BriefcaseBusiness,
  Boxes,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Contact,
  CreditCard,
  Eye,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  RefreshCw,
  Settings,
  UserRound,
  Users,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Workspace from "./Workspace";
import { Access, RoleSelect } from "./pages/Access";
import { Business } from "./pages/Business";
import { Customer } from "./pages/Customer";
import type { SystemStatus } from "./services/business";
import { ApiError, logout, send, snapshot, subscribe, verifySession } from "./services/http";
import type { Session } from "./services/http";
import { useBusiness } from "./hooks/useWorkspace";
import { useSyncNotices, useSyncStatus } from "./hooks/usePolling";
import { POLLING_INTERVAL_MS, SyncEngine } from "./services/polling";
import type { SyncPhase } from "./services/polling";
import { WorkspaceCache, ensureFresh, keysForModules, refreshEverything, refreshWorkspace } from "./services/resource-cache";
import { SyncContext, useSync } from "./services/sync-context";
import type { PortalSync } from "./services/sync-context";
import { useSessionRefresh } from "./services/session-refresh";
import type { WorkspaceSync } from "./ai/actions/controller";
import "./portal.css";
import { AuthContext } from "./services/session-context";
import { AIProvider } from "./components/ai/AIProvider";
import { AICommandBar } from "./components/ai/AICommandBar";
import { controller } from "./ai/actions/controller";
import { Avatar, ErrorState, PageSkeleton, Toast } from "./components/ui";
import { display } from "./services/business";
import { Sidebar, Wordmark, usePopover, useShellState } from "./components/Shell";
import type { NavGroup } from "./components/Shell";
import { TourProvider } from "./tour/TourProvider";

/* Route slugs and page names are unchanged; only their presentation is grouped. */
const ownerLinks = [
  ["", "Overview", LayoutDashboard],
  ["service-requests", "Service requests", ClipboardList],
  ["jobs", "Jobs", BriefcaseBusiness],
  ["schedule", "Schedule", CalendarDays],
  ["customers", "Customers", Contact],
  ["employees", "Employees", Users],
  ["services", "Services", Wrench],
  ["inventory", "Inventory", Boxes],
  ["quotations", "Quotations", FileText],
  ["invoices", "Invoices", Receipt],
  ["payments", "Payments", CreditCard],
  ["analytics", "Analytics", ChartNoAxesCombined],
  ["settings", "Settings", Settings],
] as const;
const ownerGroupSlugs: [string, string[]][] = [
  ["Workspace", ["", "service-requests", "jobs", "schedule"]],
  ["Management", ["customers", "employees", "services", "inventory"]],
  ["Finance", ["quotations", "invoices", "payments"]],
  ["Administration", ["analytics", "settings"]],
];
const customerLinks = [
  ["", "Overview", LayoutDashboard],
  ["services", "Services", Wrench],
  ["service-requests", "Service requests", ClipboardList],
  ["jobs", "Jobs", BriefcaseBusiness],
  ["quotations", "Quotations", FileText],
  ["invoices", "Invoices", Receipt],
  ["profile", "Profile", Contact],
] as const;
/** Short labels for the customer's mobile tab bar. */
const customerShort: Record<string, string> = {
  "": "Home",
  services: "Services",
  "service-requests": "Requests",
  jobs: "Jobs",
  quotations: "Quotes",
  invoices: "Invoices",
  profile: "Profile",
};

function Owner({
  page,
  refresh,
  workspaceSync,
  notify,
  identity,
  pending,
}: {
  page: string;
  refresh: (scope?: string) => void;
  workspaceSync: WorkspaceSync;
  notify: (s: string) => void;
  identity: (name: string) => void;
  pending: (n: number) => void;
}) {
  const { data, error, version } = useBusiness(page);
  const { engine } = useSync();
  useEffect(() => {
    if (data) {
      identity(String(data.org.name));
      pending((data.tables["service-requests"] || []).filter((r) => r.status === "pending").length);
    }
  }, [data, identity, pending]);
  // Notifications derived from verified changes in existing records (first load is a silent baseline).
  useEffect(() => {
    if (!data) return;
    engine.observe("owner:service-requests", data.tables["service-requests"] || [], (r, before) =>
      before === undefined
        ? "New service request " + display(r)
        : r.status === "cancelled"
          ? "Service request " + display(r) + " was cancelled"
          : null,
    );
    engine.observe("owner:quotations", data.tables.quotations || [], (r, before) =>
      before !== undefined && ["accepted", "rejected"].includes(String(r.status))
        ? "Quotation " + display(r) + " was " + r.status + " by the customer"
        : null,
    );
    engine.observe("owner:customers", data.tables.customers || [], (r, before) =>
      before === undefined ? "New customer " + display(r) : null,
    );
  }, [data, engine]);
  // Share the synchronised workspace and its refresh entry points with the AI action controller.
  useEffect(() => {
    controller.publishData(data, version, workspaceSync);
  }, [data, version, workspaceSync]);
  useEffect(() => () => controller.clearData(), []);

  if (!data) {
    if (error) return <ErrorState title="Could not load business records" message={error} retry={() => refresh()} />;
    return <PageSkeleton label="Loading business records…" />;
  }
  return (
    <Business
      key={page}
      page={page}
      data={data}
      refresh={refresh}
      notify={notify}
      initialId={new URLSearchParams(location.search).get("id") || undefined}
    />
  );
}

/** Automatic synchronisation indicator (replaces the former Realtime status). Same pill styling. */
const SYNC_LABEL: Record<SyncPhase, string> = {
  starting: "Syncing",
  active: "Auto-sync active",
  delayed: "Sync delayed",
  offline: "Offline",
  reconnecting: "Reconnecting",
  unavailable: "Sync unavailable",
};
const SYNC_TONE: Record<SyncPhase, string> = {
  starting: "connecting",
  active: "live",
  delayed: "connecting",
  offline: "down",
  reconnecting: "connecting",
  unavailable: "down",
};
function SyncIndicator() {
  const status = useSyncStatus();
  const seconds = POLLING_INTERVAL_MS / 1000;
  const last = status.lastSuccessAt
    ? " Last updated at " + new Date(status.lastSuccessAt).toLocaleTimeString() + "."
    : " Waiting for the first successful update.";
  const tip =
    "Automatic synchronization every " + seconds + " seconds." + last + (status.message ? " " + status.message : "");
  return (
    <span className={"live-pill " + SYNC_TONE[status.phase]} role="status" title={tip} aria-label={SYNC_LABEL[status.phase] + ". " + tip} data-tour="topbar-live">
      <i aria-hidden="true" />
      <span>{SYNC_LABEL[status.phase]}</span>
    </span>
  );
}

function Notifications({ open, toggle }: { open: boolean; toggle: () => void }) {
  const { engine } = useSync();
  const notices = useSyncNotices();
  useEffect(() => {
    if (open) engine.markNoticesRead();
  }, [open, notices, engine]);
  const unread = notices.unread > 0;
  return (
    <div className="popover-anchor">
      <button
        type="button"
        className="top-icon"
        data-tour="topbar-notifications"
        aria-label={unread ? "Notifications (new)" : "Notifications"}
        aria-expanded={open}
        title="Notifications"
        onClick={toggle}
      >
        <Bell size={18} />
        {unread && <span className="ping" aria-hidden="true" />}
      </button>
      {open && (
        <div className="popover" role="status">
          <div className="popover-head">
            <h3>Notifications</h3>
          </div>
          {notices.items.length ? (
            notices.items.map((n) => (
              <div className="menu-item" style={{ cursor: "default" }} key={n.id} title={new Date(n.at).toLocaleTimeString()}>
                <Bell size={16} />
                <span>{n.text}</span>
              </div>
            ))
          ) : (
            <p className="menu-empty">No new notifications this session.</p>
          )}
        </div>
      )}
    </div>
  );
}

function Portal({ user }: { user: Session }) {
  const loc = useLocation();
  const customer = user.role === "customer";
  const prefix = customer ? "/customer" : "/owner";
  const links = customer ? customerLinks : ownerLinks;
  const [root, area = "", id, extra] = loc.pathname.split("/").filter(Boolean);
  const entry = links.find(([key]) => key === area);
  const [name, identity] = useState("");
  const [pendingRequests, setPending] = useState(0);
  const [toast, notify] = useState("");
  const [spinning, spin] = useState(false);
  const shell = useShellState();
  const pop = usePopover();
  useSessionRefresh(user);
  // One synchronisation engine (and, for owners, one workspace cache) per signed-in session.
  // Gate keys Portal by role + organization + user, so a different account always gets new ones.
  const [sync] = useState<PortalSync>(() => ({
    engine: new SyncEngine(user),
    cache: customer ? null : new WorkspaceCache(user),
  }));
  useEffect(() => {
    sync.engine.start();
    return () => {
      sync.engine.stop();
      sync.cache?.stop();
    };
  }, [sync]);
  const pageName = entry?.[1] ?? "Overview";
  const pageRef = useRef(pageName);
  pageRef.current = pageName;
  /** Immediate refresh. `scope` is the path of a successful write (dependent data is refetched). */
  const refresh = useCallback(
    (scope?: string) => {
      const work = sync.cache
        ? refreshWorkspace(sync.cache, sync.engine, pageRef.current, scope)
        : sync.engine.refreshNow({ freshAfter: Date.now() });
      void work.catch(() => undefined);
    },
    [sync],
  );
  const workspaceSync = useMemo<WorkspaceSync>(
    () => ({
      refresh: () => refresh(),
      refreshAll: (freshAfter) =>
        sync.cache ? refreshEverything(sync.cache, sync.engine, freshAfter) : Promise.resolve(0),
      ensureFresh: (modules, signal) =>
        sync.cache ? ensureFresh(sync.cache, sync.engine, keysForModules(modules), signal) : Promise.resolve(0),
    }),
    [refresh, sync],
  );
  const notifyCb = useCallback((s: string) => notify(s), []);
  const identityCb = useCallback((s: string) => identity(s), []);
  const pendingCb = useCallback((n: number) => setPending(n), []);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => notify(""), 3500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    if (!spinning) return;
    const t = setTimeout(() => spin(false), 700);
    return () => clearTimeout(t);
  }, [spinning]);
  const { setDrawer } = shell;
  useEffect(() => {
    setDrawer(false);
  }, [loc.pathname, setDrawer]);
  if (!customer && root && ownerLinks.some(([key]) => key === root))
    return <Navigate replace to={"/owner" + loc.pathname + loc.search} />;
  if (
    root !== user.role ||
    !entry ||
    extra ||
    (id && (!customer || ["profile", ""].includes(area)))
  )
    return <Navigate replace to={prefix} />;

  const doRefresh = () => {
    spin(true);
    refresh();
  };
  const notifications = <Notifications open={pop.open === "alerts"} toggle={() => pop.toggle("alerts")} />;
  const userMenu = (
    <div className="popover-anchor">
      <button
        type="button"
        className="top-user"
        data-tour="topbar-user"
        aria-haspopup="menu"
        aria-expanded={pop.open === "user"}
        onClick={() => pop.toggle("user")}
      >
        <Avatar name={user.full_name || user.email} size="sm" />
        <b>{user.full_name}</b>
        <ChevronDown />
      </button>
      {pop.open === "user" && (
        <div className="popover" role="menu">
          <div className="popover-section">
            <b>{user.full_name}</b>
            <small>{user.email}</small>
            <div style={{ marginTop: 6 }}>
              <span className="badge indigo">
                <i aria-hidden="true" />
                {customer ? "Customer account" : "Business owner"}
              </span>
            </div>
          </div>
          {customer ? (
            <Link role="menuitem" className="menu-item btn" to="/customer/profile" onClick={() => pop.setOpen("")}>
              <UserRound /> Your profile
            </Link>
          ) : (
            <Link role="menuitem" className="menu-item btn" to="/owner/settings" onClick={() => pop.setOpen("")}>
              <Settings /> Business settings
            </Link>
          )}
          <button type="button" role="menuitem" className="menu-item danger-item" onClick={logout}>
            <LogOut /> Sign out
          </button>
        </div>
      )}
    </div>
  );
  const livePill = <SyncIndicator />;
  const refreshBtn = (
    <button type="button" className="top-icon" title="Refresh records" aria-label="Refresh records" onClick={doRefresh} data-tour="topbar-refresh">
      <RefreshCw size={17} className={spinning ? "spin-once" : undefined} />
    </button>
  );

  if (customer) {
    const content = (
      <div className="cshell">
        <header className="c-header">
          <div className="c-header-inner">
            <Link to="/customer" className="c-brand" aria-label="Customer portal home">
              <Wordmark />
            </Link>
            <span className="c-org" title={name}>
              <b>{name || "Customer portal"}</b>
              <small>Customer portal</small>
            </span>
            <div className="top-tools" ref={pop.ref}>
              {livePill}
              {refreshBtn}
              {notifications}
              {userMenu}
            </div>
          </div>
          <nav className="c-nav" aria-label="Customer navigation">
            {customerLinks.map(([path, label, Icon]) => (
              <NavLink
                end={!path}
                key={path}
                to={prefix + (path ? "/" + path : "")}
                className={({ isActive }) => "c-link" + (isActive ? " active" : "")}
              >
                <Icon aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main className="c-content">
          <Customer
            key={loc.pathname}
            area={area || "overview"}
            id={id}
            identity={identityCb}
            refresh={refresh}
          />
        </main>
        <nav className="c-tabbar" aria-label="Customer navigation">
          {customerLinks.map(([path, label, Icon]) => (
            <NavLink
              end={!path}
              key={path}
              to={prefix + (path ? "/" + path : "")}
              aria-label={label}
              className={({ isActive }) => "c-tab" + (isActive ? " active" : "")}
            >
              <Icon aria-hidden="true" />
              <span>{customerShort[path]}</span>
            </NavLink>
          ))}
        </nav>
        {toast && <Toast message={toast} close={() => notify("")} />}
      </div>
    );
    return (
      <AuthContext.Provider value={user}>
        <SyncContext.Provider value={sync}>{content}</SyncContext.Provider>
      </AuthContext.Provider>
    );
  }

  const byKey = Object.fromEntries(ownerLinks.map(([k, label, icon]) => [k, { label, icon }])) as Record<
    string,
    { label: string; icon: LucideIcon }
  >;
  const groups: NavGroup[] = ownerGroupSlugs.map(([groupName, slugs]) => ({
    name: groupName,
    items: slugs.map((slug) => ({
      label: byKey[slug].label,
      icon: byKey[slug].icon,
      to: prefix + (slug ? "/" + slug : ""),
      end: !slug,
      tour: "nav-" + (slug || "overview"),
      count: slug === "service-requests" ? pendingRequests : undefined,
    })),
  }));
  const group = ownerGroupSlugs.find(([, slugs]) => slugs.includes(area))?.[0] ?? "Workspace";

  const ownerShell = (
    <div className={"app ai-enabled" + (shell.collapsed ? " collapsed" : "") + (shell.drawer ? " drawer" : "")}>
      {shell.drawer && (
        <button type="button" className="scrim" aria-label="Close navigation" onClick={() => shell.setDrawer(false)} />
      )}
      <Sidebar
        groups={groups}
        org={name || "Your business"}
        orgSub="Owner workspace"
        collapsed={shell.collapsed}
        onCollapse={() => shell.setCollapsed(!shell.collapsed)}
        onNavigate={() => shell.setDrawer(false)}
        footer={
          <div className="user-chip" title={user.full_name}>
            <Avatar name={user.full_name || user.email} size="sm" />
            <span>
              <b>{user.full_name}</b>
              <small>Business owner</small>
            </span>
            <button
              type="button"
              className="collapse-btn signout-btn"
              title="Sign out"
              aria-label="Sign out"
              onClick={logout}
            >
              <LogOut size={16} />
            </button>
          </div>
        }
      />
      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="top-icon menu-btn"
            data-tour="topbar-menu"
            aria-label="Open navigation"
            onClick={() => shell.setDrawer(true)}
          >
            <Menu size={19} />
          </button>
          <nav className="crumbs" aria-label="Breadcrumb">
            <span className="crumb-group">{group}</span>
            <ChevronRight aria-hidden="true" />
            <b aria-current="page">{entry[1]}</b>
          </nav>
          <div className="top-tools" ref={pop.ref}>
            {livePill}
            {refreshBtn}
            {notifications}
            <span className="divider" aria-hidden="true" />
            {userMenu}
          </div>
        </header>
        <main className="content" id="main">
          <Owner
            page={entry[1]}
            refresh={refresh}
            workspaceSync={workspaceSync}
            notify={notifyCb}
            identity={identityCb}
            pending={pendingCb}
          />
        </main>
      </div>
      {toast && <Toast message={toast} close={() => notify("")} />}
      <AICommandBar />
    </div>
  );
  return (
    <AuthContext.Provider value={user}>
      <SyncContext.Provider value={sync}>
        <AIProvider>
          <TourProvider>{ownerShell}</TourProvider>
        </AIProvider>
      </SyncContext.Provider>
    </AuthContext.Provider>
  );
}

function Gate() {
  const user = useSyncExternalStore(subscribe, snapshot);
  const [mode, setMode] = useState<SystemStatus["mode"] | "loading" | "unavailable">("loading");
  const [attempt, retry] = useState(0);
  const [failure, setFailure] = useState("");
  const loc = useLocation();
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
    async function boot() {
      let status: SystemStatus;
      try {
        await send("health", "GET", undefined, undefined, signal);
        status = await send<SystemStatus>("system/status", "GET", undefined, undefined, signal);
      } catch {
        if (!controller.signal.aborted) setMode("unavailable");
        return;
      }
      if (controller.signal.aborted) return;
      if (status.mode === "connected" && snapshot()) {
        try {
          await verifySession();
        } catch (e) {
          if (controller.signal.aborted) return;
          if (e instanceof ApiError && [401, 403].includes(e.status)) logout();
          else {
            setFailure((e as Error).message);
            setMode("configuration_error");
            return;
          }
        }
      }
      if (!controller.signal.aborted) setMode(status.mode);
    }
    void boot();
    return () => controller.abort();
  }, [attempt]);
  const recheck = () => {
    setMode("loading");
    retry((n) => n + 1);
  };
  if (mode === "loading")
    return (
      <main className="boot">
        <div className="boot-card" role="status">
          <Wordmark />
          <span className="spinner" aria-hidden="true" />
          <p>Opening WorkOS AI…</p>
        </div>
      </main>
    );
  if (mode === "configuration_error")
    return (
      <main className="boot">
        <section className="panel panel-pad boot-card">
          <Wordmark />
          <h1>Workspace unavailable</h1>
          <p>{failure || "Check the backend database configuration."}</p>
          <button type="button" className="primary" onClick={recheck}>
            <RefreshCw /> Retry connection
          </button>
        </section>
      </main>
    );
  if (mode !== "connected")
    return (
      <>
        <div className="preview-banner" role="status">
          <Eye aria-hidden="true" />
          <span>
            {mode === "unavailable" ? "Backend unavailable · " : ""}Read-only preview · Demonstration data
          </span>
          <button type="button" onClick={recheck}>
            <RefreshCw /> Check connection
          </button>
        </div>
        <Workspace />
      </>
    );
  if (user) return <Portal key={user.role + user.organization_id + user.user_id} user={user} />;
  const match = loc.pathname.match(/^\/(owner|customer)\/(login|register)\/?$/);
  if (match)
    return (
      <Access
        key={loc.pathname}
        role={match[1] === "customer" ? "customer" : "owner"}
        register={match[2] === "register"}
      />
    );
  if (loc.pathname === "/") return <RoleSelect />;
  return <Navigate replace to={loc.pathname.startsWith("/customer") ? "/customer/login" : "/owner/login"} />;
}
export default function App() {
  return (
    <BrowserRouter>
      <Gate />
    </BrowserRouter>
  );
}

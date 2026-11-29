import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { NavLink } from "react-router-dom";
import { Layers3, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface NavItem {
  /** Voice Guide target id, rendered as data-tour. */
  tour?: string;
  label: string;
  to: string;
  icon: LucideIcon;
  end?: boolean;
  count?: number;
}
export interface NavGroup {
  name: string;
  items: NavItem[];
}

/** Website logo, served from public/workos-logo.png (works under any Vite base path). */
export const LOGO_SRC = import.meta.env.BASE_URL + "workos-logo.png";

/**
 * The WorkOS AI logo image. Falls back to the previous icon only if the image
 * file cannot be loaded, so the brand mark never renders as a broken image.
 */
export function BrandLogo({ size }: { size?: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Layers3 size={size} />;
  return <img src={LOGO_SRC} alt="" width={size} height={size} draggable={false} onError={() => setFailed(true)} />;
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <span className="logo has-image" aria-hidden="true">
        <BrandLogo />
      </span>
      <span>
        WorkOS <em>AI</em>
      </span>
    </span>
  );
}

/** Collapsed (desktop) and drawer (mobile) state for the application shell. */
export function useShellState(storageKey = "workos-sidebar") {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === "collapsed";
    } catch {
      return false;
    }
  });
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, collapsed ? "collapsed" : "expanded");
    } catch {
      /* storage unavailable: keep in memory only */
    }
  }, [collapsed, storageKey]);
  useEffect(() => {
    if (!drawer) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawer(false);
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [drawer]);
  return { collapsed, setCollapsed, drawer, setDrawer };
}

/** Closes a popover on outside pointer-down or Escape. */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [ref, open, close]);
}

export function Sidebar({
  groups,
  org,
  orgSub,
  orgIcon,
  onOrgClick,
  collapsed,
  onCollapse,
  onNavigate,
  footer,
}: {
  groups: NavGroup[];
  org: string;
  orgSub: string;
  orgIcon?: ReactNode;
  onOrgClick?: () => void;
  collapsed: boolean;
  onCollapse: () => void;
  onNavigate: () => void;
  footer?: ReactNode;
}) {
  const orgBody = (
    <>
      <span className="org-icon" aria-hidden="true">
        {orgIcon ??
          org
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase()}
      </span>
      <span className="org-text">
        <strong title={org}>{org}</strong>
        <small>{orgSub}</small>
      </span>
    </>
  );
  return (
    <aside className="sidebar" aria-label="Primary" data-tour="sidebar">
      <div className="sidebar-top">
        <Wordmark />
        <button
          type="button"
          className="collapse-btn"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={onCollapse}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>
      {onOrgClick ? (
        <button type="button" className="org-card" title={org} onClick={onOrgClick}>
          {orgBody}
        </button>
      ) : (
        <div className="org-card" title={org}>
          {orgBody}
        </div>
      )}
      <nav className="sidebar-nav" aria-label="Workspace navigation">
        {groups.map((g) => (
          <div className="nav-group" key={g.name}>
            <h4>{g.name}</h4>
            {g.items.map(({ label, to, icon: Icon, end, count, tour }) => (
              <NavLink
                key={to}
                data-tour={tour}
                to={to}
                end={end}
                title={collapsed ? label : undefined}
                className={({ isActive }) => "nav-item" + (isActive ? " active" : "")}
                onClick={onNavigate}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
                {!!count && (
                  <b className="nav-count" aria-label={count + " pending"}>
                    {count > 99 ? "99+" : count}
                  </b>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      {footer && <div className="sidebar-foot">{footer}</div>}
      {collapsed && (
        <div className="sidebar-foot expand-foot">
          <button
            type="button"
            className="collapse-btn expand-btn"
            aria-label="Expand sidebar"
            title="Expand sidebar"
            onClick={onCollapse}
          >
            <PanelLeftOpen size={16} />
          </button>
        </div>
      )}
    </aside>
  );
}

export function usePopover() {
  const [open, setOpen] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, !!open, () => setOpen(""));
  const toggle = (name: string) => setOpen((v) => (v === name ? "" : name));
  return { open, setOpen, toggle, ref };
}

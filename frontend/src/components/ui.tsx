import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Info,
  RefreshCw,
  Search,
  SearchX,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { popOverlay, pushOverlay } from "../services/overlay";

/* ------------------------------------------------------------------ */
/* Status semantics                                                    */
/* ------------------------------------------------------------------ */

export type Tone = "green" | "blue" | "violet" | "indigo" | "amber" | "red" | "gray";

/** Maps both backend values (snake_case) and preview labels to a colour tone. */
const TONES: Record<string, Tone> = {
  // positive / finished
  completed: "green",
  paid: "green",
  approved: "green",
  accepted: "green",
  available: "green",
  "in stock": "green",
  active: "green",
  confirmed: "green",
  succeeded: "green",
  success: "green",
  true: "green",
  // in motion
  in_progress: "violet",
  "in progress": "violet",
  "on job": "violet",
  busy: "violet",
  // scheduled / sent / informational
  scheduled: "blue",
  sent: "blue",
  issued: "blue",
  assigned: "indigo",
  partially_paid: "indigo",
  proposed: "amber",
  // waiting on someone
  pending: "amber",
  awaiting_approval: "amber",
  draft: "gray",
  on_hold: "amber",
  "low stock": "amber",
  rescheduled: "gray",
  on_leave: "amber",
  // negative
  overdue: "red",
  rejected: "red",
  cancelled: "red",
  expired: "gray",
  failed: "red",
  offline: "gray",
  inactive: "gray",
  false: "gray",
  // priorities
  urgent: "red",
  high: "amber",
  normal: "blue",
  low: "gray",
};

export function toneOf(value: string): Tone {
  const key = String(value).trim().toLowerCase();
  return TONES[key] ?? TONES[key.replaceAll(" ", "_")] ?? "gray";
}

/** Human label for a status-like value: "in_progress" -> "In progress". */
export function humanize(value: string) {
  const text = String(value).replaceAll("_", " ").replaceAll("-", " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Status pill. Always shows readable text; colour is supplementary. */
export function Badge({
  value,
  tone,
  dot = true,
}: {
  value: string;
  tone?: Tone;
  dot?: boolean;
}) {
  const label = /[_]/.test(value) || value === value.toLowerCase() ? humanize(value) : value;
  return (
    <span className={"badge " + (tone ?? toneOf(value))}>
      {dot && <i aria-hidden="true" />}
      {label}
    </span>
  );
}

export function ActiveBadge({ active }: { active: unknown }) {
  const on = active === true || active === "true";
  return <Badge value={on ? "Active" : "Inactive"} tone={on ? "green" : "gray"} />;
}

/* ------------------------------------------------------------------ */
/* Identity                                                            */
/* ------------------------------------------------------------------ */

export function initials(name: string) {
  return (
    String(name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((n) => n[0])
      .join("") || "?"
  );
}

export function Avatar({ name, size }: { name: string; size?: "sm" | "lg" }) {
  return (
    <span
      className={"avatar tone" + (String(name).length % 4) + (size ? " " + size : "")}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function Person({ name, sub, size }: { name: string; sub?: ReactNode; size?: "sm" | "lg" }) {
  return (
    <span className="person">
      <Avatar name={name} size={size} />
      <span>
        <b className="truncate" style={{ fontWeight: 550, color: "var(--text)" }}>
          {name}
        </b>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Dialogs                                                             */
/* ------------------------------------------------------------------ */

/**
 * Accessible modal built on <dialog>.showModal(). It registers with the
 * overlay stack so the persistent AI command bar can portal into the top-most
 * dialog (the rest of the page is inert while a modal is open).
 *
 * variant "dialog": centred, used for forms and confirmations.
 * variant "drawer": right-hand sheet, used for record details.
 */
export function Modal({
  title,
  close,
  children,
  variant = "dialog",
  size,
  subtitle,
  icon: Icon,
  iconTone,
  badge,
  tour,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  variant?: "dialog" | "drawer";
  size?: "sm" | "lg";
  subtitle?: ReactNode;
  icon?: LucideIcon;
  iconTone?: "danger" | "warning" | "success";
  badge?: ReactNode;
  /** Voice Guide target prefix: the header gets data-tour="{tour}-header". */
  tour?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    // Prefer a designated first field over the close button for initial focus.
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    pushOverlay(dialog);
    return () => {
      popOverlay(dialog);
      dialog.close();
    };
  }, []);
  const titleId = useRef("dlg-" + Math.random().toString(36).slice(2, 9)).current;
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={(variant === "drawer" ? "drawer" : "modal") + (size ? " size-" + size : "")}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <header className="modal-head" data-tour={tour ? tour + "-header" : undefined}>
        {Icon && (
          <span className={"modal-head-icon" + (iconTone ? " " + iconTone : "")} aria-hidden="true">
            <Icon />
          </span>
        )}
        <div className="modal-title">
          <h2 id={titleId}>
            {title}
            {badge}
          </h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="modal-close no-print" aria-label="Close dialog" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Page scaffolding                                                    */
/* ------------------------------------------------------------------ */

export function Head({
  title,
  sub,
  children,
  eyebrow,
}: {
  title: string;
  sub?: ReactNode;
  children?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div data-tour="page-heading">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}

/** Panel with a header. `to` is a path relative to the site root ("owner/jobs"). */
export function Section({
  title,
  to,
  children,
  icon,
  sub,
  action,
  flush,
  className,
  tour,
}: {
  title: string;
  to?: string;
  children: ReactNode;
  icon?: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  className?: string;
  tour?: string;
}) {
  return (
    <section className={"panel" + (className ? " " + className : "")} data-tour={tour}>
      <header className="panel-head">
        <div>
          <h2>
            {icon}
            {title}
          </h2>
          {sub && <div className="panel-sub">{sub}</div>}
        </div>
        {action}
        {to && (
          <Link to={"/" + to}>
            View all <ChevronRight size={14} />
          </Link>
        )}
      </header>
      <div className={"panel-body" + (flush ? " flush" : "")}>{children}</div>
    </section>
  );
}

export function Kpi({
  label,
  value,
  icon: Icon,
  tone,
  foot,
  to,
  tour,
}: {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  tone?: "success" | "warning" | "info" | "danger";
  tour?: string;
  foot?: ReactNode;
  to?: string;
}) {
  const body = (
    <>
      <div className="kpi-top">
        <span>{label}</span>
        <span className={"kpi-icon" + (tone ? " " + tone : "")} aria-hidden="true">
          <Icon />
        </span>
      </div>
      <div className="kpi-value">{value}</div>
      {foot && <div className="kpi-foot">{foot}</div>}
    </>
  );
  return to ? (
    <Link className="kpi" to={to} data-tour={tour}>
      {body}
    </Link>
  ) : (
    <section className="kpi" data-tour={tour}>
      {body}
    </section>
  );
}

export function Stat({
  label,
  value,
  icon: Icon,
  alert,
  to,
  tour,
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  alert?: boolean;
  to?: string;
  tour?: string;
}) {
  const body = (
    <>
      <span>
        {Icon && <Icon aria-hidden="true" />}
        {label}
      </span>
      <strong>{value}</strong>
    </>
  );
  return to ? (
    <Link className={"stat" + (alert ? " alert" : "")} to={to} data-tour={tour}>
      {body}
    </Link>
  ) : (
    <div className={"stat" + (alert ? " alert" : "")} data-tour={tour}>
      {body}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
  tour,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label?: string;
  tour?: string;
}) {
  return (
    <label className="searchbox" data-tour={tour}>
      <Search aria-hidden="true" />
      <input
        type="search"
        aria-label={label ?? placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" className="clear" aria-label="Clear search" onClick={() => onChange("")}>
          <X />
        </button>
      )}
    </label>
  );
}

export function Pager({
  index,
  total,
  size,
  onChange,
  tour,
}: {
  index: number;
  total: number;
  size: number;
  onChange: (index: number) => void;
  tour?: string;
}) {
  const from = total ? index * size + 1 : 0;
  const to = Math.min(total, (index + 1) * size);
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="pager" data-tour={tour}>
      <span>
        {total ? (
          <>
            Showing <b className="tabular">{from}</b>–<b className="tabular">{to}</b> of{" "}
            <b className="tabular">{total}</b>
          </>
        ) : (
          "No records"
        )}
      </span>
      <div className="actions">
        <button type="button" className="sm" disabled={!index} onClick={() => onChange(index - 1)}>
          <ChevronLeft /> Previous
        </button>
        <span className="tabular">
          Page {index + 1} of {pages}
        </span>
        <button
          type="button"
          className="sm"
          disabled={(index + 1) * size >= total}
          onClick={() => onChange(index + 1)}
        >
          Next <ChevronRight />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Feedback                                                            */
/* ------------------------------------------------------------------ */

export function Empty({
  title = "No matching records",
  message,
  icon: Icon = SearchX,
  action,
  compact,
}: {
  title?: string;
  message?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={"empty" + (compact ? " compact" : "")}>
      <span className="empty-icon" aria-hidden="true">
        <Icon />
      </span>
      <strong>{title}</strong>
      {message && <p>{message}</p>}
      {action && <div className="actions">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, retry, title = "Something went wrong" }: { message: string; retry?: () => void; title?: string }) {
  return (
    <section className="panel error-state" role="alert">
      <span className="empty-icon" aria-hidden="true">
        <CircleAlert />
      </span>
      <h2>{title}</h2>
      <p className="muted">{message}</p>
      {retry && (
        <button type="button" onClick={retry}>
          <RefreshCw /> Retry
        </button>
      )}
    </section>
  );
}

export function PageSkeleton({ label }: { label: string }) {
  return (
    <div className="loading-page" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="skeleton-block skel-head" />
      <div className="skel-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div className="skeleton-block" key={i} />
        ))}
      </div>
      <div className="skeleton-block skel-panel" />
    </div>
  );
}

export function Callout({
  tone = "info",
  icon,
  title,
  children,
}: {
  tone?: "info" | "warn" | "danger" | "success" | "brand";
  icon?: LucideIcon;
  title?: ReactNode;
  children?: ReactNode;
}) {
  const Icon =
    icon ?? (tone === "warn" || tone === "danger" ? AlertTriangle : tone === "success" ? CheckCircle2 : Info);
  return (
    <div className={"callout " + tone}>
      <Icon aria-hidden="true" />
      <div className="callout-body">
        {title && <b>{title}</b>}
        {children && <span>{children}</span>}
      </div>
    </div>
  );
}

export function AlertBox({ children }: { children: ReactNode }) {
  return (
    <p className="alert-box" role="alert">
      <CircleAlert aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function Toast({ message, close }: { message: string; close: () => void }) {
  return (
    <div role="status" className="toast">
      <CheckCircle2 aria-hidden="true" />
      <span>{message}</span>
      <button type="button" aria-label="Dismiss notification" onClick={close}>
        <X size={14} />
      </button>
    </div>
  );
}

export function Meter({
  value,
  max,
  tone,
  marker,
  label,
  large,
}: {
  value: number;
  max: number;
  tone?: "ok" | "warn" | "bad";
  marker?: number;
  label?: string;
  large?: boolean;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div
      className={"meter" + (tone ? " " + tone : "") + (large ? " lg" : "")}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={label}
    >
      <i style={{ width: pct + "%" }} />
      {marker !== undefined && max > 0 && (
        <b style={{ left: "calc(" + Math.min(100, (marker / max) * 100) + "% - 1px)" }} />
      )}
    </div>
  );
}

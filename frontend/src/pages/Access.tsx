import { useState, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  AudioLines,
  BadgeCheck,
  Building2,
  CalendarCheck,
  CheckCircle2,
  CircleAlert,
  Eye,
  EyeOff,
  FileCheck2,
  Lock,
  Mail,
  ReceiptText,
  ShieldCheck,
  UserRound,
  Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { authenticate } from "../services/http";
import type { Role } from "../services/http";
import { title } from "../services/business";
import { Wordmark } from "../components/Shell";

const LABELS: Record<string, string> = {
  full_name: "Full name",
  email: "Email address",
  password: "Password",
  phone: "Phone number",
  business_name: "Business name",
  business_type: "Business type",
  organization_id: "Business ID",
  address: "Address",
  city: "City",
};
const PLACEHOLDERS: Record<string, string> = {
  full_name: "e.g. Priya Raman",
  email: "you@example.com",
  phone: "e.g. 98765 43210",
  business_name: "e.g. CoolAir Services",
  business_type: "e.g. AC repair & maintenance",
  organization_id: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
  address: "House / street / area",
  city: "e.g. Chennai",
};
const AUTOCOMPLETE: Record<string, string> = {
  full_name: "name",
  email: "email",
  phone: "tel",
  business_name: "organization",
  address: "street-address",
  city: "address-level2",
};
const WIDE = ["email", "password", "address", "organization_id"];

const STORY: Record<Role, { headline: string; lede: string; points: [LucideIcon, string, string][] }> = {
  owner: {
    headline: "Run your service business by voice.",
    lede: "WorkOS AI turns spoken instructions into prepared jobs, quotations and invoices, and nothing is saved until you approve it.",
    points: [
      [AudioLines, "Voice-first operations", "Dictate with Wispr Flow and WorkOS AI opens and fills the right form."],
      [ShieldCheck, "You stay in control", "Every change is shown for review and needs your approval."],
      [Workflow, "One connected workflow", "Requests, jobs, schedules, stock and billing in one workspace."],
    ],
  },
  customer: {
    headline: "Your AC service, all in one place.",
    lede: "Request a visit, follow your technician's progress and review quotations and invoices from your service provider.",
    points: [
      [CalendarCheck, "Book a service", "Choose a service and your preferred appointment time."],
      [FileCheck2, "Approve quotations", "Review the price breakdown and accept or reject online."],
      [ReceiptText, "Track invoices", "See what you have paid and what is outstanding."],
    ],
  },
};

function AuthAside({ role }: { role: Role }) {
  const story = STORY[role];
  return (
    <aside className="auth-aside" aria-hidden="false">
      <Wordmark />
      <div className="auth-story">
        <span className="auth-kicker">
          {role === "owner" ? <Building2 /> : <UserRound />}
          {role === "owner" ? "For business owners" : "For customers"}
        </span>
        <h2>{story.headline}</h2>
        <p>{story.lede}</p>
        <ul>
          {story.points.map(([Icon, head, body]) => (
            <li key={head}>
              <span className="auth-point-icon" aria-hidden="true">
                <Icon />
              </span>
              <span>
                <b>{head}</b>
                <small>{body}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p className="auth-foot">
        <BadgeCheck aria-hidden="true" /> Human-in-the-loop by design: the assistant prepares, you approve.
      </p>
    </aside>
  );
}

export function RoleSelect() {
  return (
    <main className="auth role-page">
      <AuthAside role="owner" />
      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-mobile-brand">
            <Wordmark />
          </div>
          <h1>Welcome to WorkOS AI</h1>
          <p className="auth-sub">Choose how you would like to sign in.</p>
          <div className="role-options">
            <Link className="role-option" to="/owner/login">
              <span className="role-icon" aria-hidden="true">
                <Building2 />
              </span>
              <span className="role-text">
                <b>Business owner</b>
                <small>Manage jobs, team, stock and billing with the AI assistant.</small>
              </span>
              <ArrowRight className="role-arrow" aria-hidden="true" />
            </Link>
            <Link className="role-option" to="/customer/login">
              <span className="role-icon customer" aria-hidden="true">
                <UserRound />
              </span>
              <span className="role-text">
                <b>Customer</b>
                <small>Request services and follow your jobs, quotations and invoices.</small>
              </span>
              <ArrowRight className="role-arrow" aria-hidden="true" />
            </Link>
          </div>
          <p className="auth-switch">
            New business? <Link to="/owner/register">Register your business</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

export function Access({ role, register }: { role: Role; register: boolean }) {
  const [params] = useSearchParams();
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState<"error" | "success">("error");
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);
  const lock = useRef(false);
  const fields = register
    ? [
        "full_name",
        "email",
        "password",
        "phone",
        ...(role === "owner" ? ["business_name", "business_type"] : ["organization_id", "address", "city"]),
      ]
    : ["email", "password"];
  const prefilledOrg = role === "customer" && !!params.get("organization_id");
  const heading = register
    ? role === "owner"
      ? "Register your business"
      : "Create your customer account"
    : "Welcome back";
  const sub = register
    ? role === "owner"
      ? "Set up your WorkOS AI workspace in under a minute."
      : "Register with the service provider who shared this link."
    : role === "owner"
      ? "Sign in to your business workspace."
      : "Sign in to your customer portal.";
  return (
    <main className="auth">
      <AuthAside role={role} />
      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-mobile-brand">
            <Wordmark />
          </div>
          <div className="role-switch" role="tablist" aria-label="Account type">
            <Link
              role="tab"
              aria-selected={role === "owner"}
              className={role === "owner" ? "selected" : ""}
              to={"/owner/" + (register ? "register" : "login")}
            >
              <Building2 aria-hidden="true" /> Business owner
            </Link>
            <Link
              role="tab"
              aria-selected={role === "customer"}
              className={role === "customer" ? "selected" : ""}
              to={"/customer/" + (register ? "register" : "login") + (role === "customer" ? location.search : "")}
            >
              <UserRound aria-hidden="true" /> Customer
            </Link>
          </div>
          <h1>{heading}</h1>
          <p className="auth-sub">{sub}</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (lock.current) return;
              lock.current = true;
              setBusy(true);
              setMessage("");
              const form = e.currentTarget;
              try {
                const result = await authenticate(
                  role,
                  register ? "register" : "login",
                  Object.fromEntries(new FormData(form)),
                );
                if (!result.access_token) {
                  setTone("success");
                  setMessage(result.message || "Check your email to verify your account, then sign in.");
                  form.reset();
                }
              } catch (err) {
                setTone("error");
                setMessage((err as Error).message);
              } finally {
                lock.current = false;
                setBusy(false);
              }
            }}
          >
            <div className={register ? "fields" : "fields one"}>
              {fields.map((k) => (
                <label key={k} className={"field" + (WIDE.includes(k) || !register ? " full" : "")}>
                  <span className="field-label">{LABELS[k] ?? title(k)}</span>
                  <span className="input-group">
                    {k === "email" && <Mail aria-hidden="true" />}
                    {k === "password" && <Lock aria-hidden="true" />}
                    <input
                      name={k}
                      required
                      placeholder={k === "password" ? (register ? "At least 8 characters" : "Your password") : PLACEHOLDERS[k]}
                      autoComplete={
                        k === "password"
                          ? register
                            ? "new-password"
                            : "current-password"
                          : (AUTOCOMPLETE[k] ?? "off")
                      }
                      type={
                        k === "password"
                          ? reveal
                            ? "text"
                            : "password"
                          : k === "email"
                            ? "email"
                            : k === "phone"
                              ? "tel"
                              : "text"
                      }
                      minLength={k === "password" && register ? 8 : undefined}
                      pattern={
                        k === "organization_id"
                          ? "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                          : undefined
                      }
                      defaultValue={k === "organization_id" ? params.get(k) || "" : undefined}
                    />
                    {k === "password" && (
                      <button
                        type="button"
                        className="input-addon"
                        aria-label={reveal ? "Hide password" : "Show password"}
                        aria-pressed={reveal}
                        onClick={() => setReveal(!reveal)}
                      >
                        {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    )}
                  </span>
                  {k === "password" && register && (
                    <span className="field-hint">Use at least 8 characters.</span>
                  )}
                  {k === "organization_id" && (
                    <span className="field-hint">
                      {prefilledOrg
                        ? "Filled in from your registration link."
                        : "Find this in the registration link your service provider shared."}
                    </span>
                  )}
                </label>
              ))}
            </div>
            {message &&
              (tone === "success" ? (
                <p className="auth-msg success" role="status">
                  <CheckCircle2 aria-hidden="true" />
                  {message}
                </p>
              ) : (
                <p className="auth-msg error" role="alert">
                  <CircleAlert aria-hidden="true" />
                  {message}
                </p>
              ))}
            <button className="primary auth-submit" disabled={busy}>
              {busy && <span className="spinner sm" aria-hidden="true" />}
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
              {!busy && <ArrowRight aria-hidden="true" />}
            </button>
          </form>
          <p className="auth-switch">
            {register ? "Already registered?" : role === "owner" ? "New to WorkOS AI?" : "New customer?"}{" "}
            <Link to={"/" + role + "/" + (register ? "login" : "register") + location.search}>
              {register ? "Sign in" : role === "owner" ? "Register your business" : "Create an account"}
            </Link>
          </p>
          <p className="auth-alt">
            <Link to={"/" + (role === "owner" ? "customer" : "owner") + "/login"}>
              {role === "owner" ? "Customer sign-in" : "Business owner sign-in"}
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/">All sign-in options</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

import { useEffect, useId, useRef } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  ChartNoAxesColumnIncreasing,
  LayoutGrid,
  LockKeyhole,
  LogOut,
  Monitor,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "../services/theme-state.js";
import Tooltip from "./Tooltip.jsx";

export function Brand() {
  return (
    <Link className="cn-brand" to="/rooms" aria-label="CodeNest rooms">
      <span className="cn-brand-mark">
        <img src="/codenest-mark.svg" alt="" width="34" height="34" aria-hidden="true" />
      </span>
      <span className="cn-brand-word">
        Code<span>Nest</span>
      </span>
    </Link>
  );
}

export function Avatar({ name = "", index = 0, color, online, className = "" }) {
  return (
    <span
      className={`cn-avatar ${color ? "has-color" : `color-${index % 8}`} ${online ? "online" : "offline"} ${className}`}
      style={color ? { "--cn-avatar-color": color } : undefined}
      title={online === undefined ? name : `${name} · ${online ? "online" : "offline"}`}
    >
      {name?.charAt(0).toUpperCase() || "?"}
      {online !== undefined && <i />}
    </span>
  );
}

export function IconButton({ children, className = "", title, tooltip, label, ...props }) {
  const accessibleLabel = label || props["aria-label"] || title || "Action";
  const button = (
    <button className={`cn-icon-button ${className}`} type="button" {...props} aria-label={accessibleLabel}>
      {children}
    </button>
  );
  if (!tooltip && !title) return button;
  return (
    <Tooltip content={tooltip || title || accessibleLabel} placement="bottom">
      {button}
    </Tooltip>
  );
}

export function ThemeToggle({ compact = false }) {
  const [, setTheme, preference] = useTheme(),
    order = ["dark", "light", "system"],
    next = order[(order.indexOf(preference) + 1) % order.length];
  const Icon = preference === "system" ? Monitor : preference === "dark" ? Sun : Moon;
  const text = `Theme: ${preference === "system" ? "System" : preference === "dark" ? "Dark" : "Light"}. Switch to ${next === "system" ? "System" : next === "dark" ? "Dark" : "Light"}.`;
  return (
    <Tooltip content={text} placement="bottom">
      <button
        className={`cn-theme-toggle ${compact ? "compact" : ""}`}
        type="button"
        onClick={() => setTheme(next)}
        aria-label={`Theme: ${preference}. Switch to ${next}`}
      >
        <Icon size={16} />
        {!compact && (
          <span>{preference === "system" ? "System" : preference === "dark" ? "Dark" : "Light"}</span>
        )}
      </button>
    </Tooltip>
  );
}

export function Button({
  children,
  primary = false,
  tone = "",
  className = "",
  type = "button",
  loading = false,
  tooltip,
  ...props
}) {
  const button = (
    <button
      type={type}
      className={`cn-button ${primary ? "primary" : ""} ${tone ? `tone-${tone}` : ""} ${className}`}
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <span className="cn-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
  return tooltip ? <Tooltip content={tooltip}>{button}</Tooltip> : button;
}

export function Alert({ children, tone = "error" }) {
  return children ? (
    <div className={`cn-alert ${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  ) : null;
}

export function StatusDot({ state = "idle" }) {
  return <span className={`cn-status-dot ${state}`} aria-hidden="true" />;
}

export function PageHeader({ children }) {
  return (
    <header className="cn-page-header">
      <Brand />
      <div className="cn-page-header-actions">
        {children}
        <ThemeToggle compact />
      </div>
    </header>
  );
}

export function Page({ eyebrow, title, intro, children, back = "/rooms", wide = false, actions }) {
  return (
    <>
      <PageHeader>
        {back && (
          <Link className="cn-muted-link" to={back}>
            <ArrowLeft size={15} />
            {back === "/rooms" ? "Back to rooms" : "Back"}
          </Link>
        )}
        {actions}
      </PageHeader>
      <main className={`cn-page ${wide ? "wide" : ""}`}>
        <div className="cn-page-heading">
          <div>
            <div className="cn-eyebrow">{eyebrow}</div>
            <h1>{title}</h1>
            {intro && <p className="cn-intro">{intro}</p>}
          </div>
          {actions && <div className="cn-page-heading-actions">{actions}</div>}
        </div>
        {children}
      </main>
    </>
  );
}

export function AppSidebar({ active = "rooms", user, onAccount, onLogout }) {
  return (
    <aside className="cn-app-sidebar">
      <Brand />
      <div className="cn-sidebar-workspace">
        <span className="cn-section-label">PERSONAL WORKSPACE</span>
        <div className="cn-sidebar-profile">
          <Avatar name={user.name} />
          <div>
            <strong>{user.name}</strong>
            <span>Python learner</span>
          </div>
        </div>
      </div>
      <nav className="cn-sidebar-nav" aria-label="Main navigation">
        <NavLink
          to="/rooms"
          title="Rooms"
          aria-label="Rooms"
          className={({ isActive }) => (isActive || active === "rooms" ? "active" : "")}
        >
          <LayoutGrid size={18} />
          <span>Rooms</span>
        </NavLink>
        <NavLink
          to="/progress"
          title="Learning progress"
          aria-label="Learning progress"
          className={({ isActive }) => (isActive || active === "progress" ? "active" : "")}
        >
          <ChartNoAxesColumnIncreasing size={18} />
          <span>Learning progress</span>
        </NavLink>
        <NavLink
          to="/privacy"
          title="Privacy & data"
          aria-label="Privacy & data"
          className={({ isActive }) => (isActive || active === "privacy" ? "active" : "")}
        >
          <BookOpen size={18} />
          <span>Privacy & data</span>
        </NavLink>
      </nav>
      <div className="cn-sidebar-spacer" />
      <div className="cn-sidebar-local">
        <span className="cn-sidebar-local-icon">
          <ShieldCheck size={18} />
        </span>
        <div>
          <strong>Private by design</strong>
          <p>Invite-only rooms. Optional AI stays on your device.</p>
          <Link to="/privacy">How CodeNest handles data</Link>
        </div>
      </div>
      <div className="cn-sidebar-account">
        <button type="button" aria-label="Account settings" title="Account settings" onClick={onAccount}>
          <Settings size={17} />
          <span>Account settings</span>
        </button>
        <button type="button" onClick={onLogout} aria-label="Sign out" title="Sign out">
          <LogOut size={17} />
        </button>
      </div>
    </aside>
  );
}

export function AppTopbar({ title, children }) {
  return (
    <header className="cn-app-topbar">
      <div className="cn-app-breadcrumb">
        <LockKeyhole size={15} />
        <span>CodeNest</span>
        <i>/</i>
        <strong>{title}</strong>
      </div>
      <div className="cn-app-topbar-actions">
        {children}
        <ThemeToggle compact />
      </div>
    </header>
  );
}

export function PrivacyNote() {
  return (
    <p className="cn-privacy-note">
      <ShieldCheck size={14} />
      <Link to="/privacy">Invite-only rooms · Optional on-device AI · Privacy details</Link>
    </p>
  );
}

export function Modal({ title, eyebrow, children, onClose, wide = false, className = "" }) {
  const ref = useRef(),
    titleId = useId();
  useEffect(() => {
    const dialog = ref.current,
      prior = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      prior?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`cn-modal ${wide ? "wide" : ""} ${className}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="cn-modal-header">
        <div>
          {eyebrow && <div className="cn-eyebrow">{eyebrow}</div>}
          <h2 id={titleId}>{title}</h2>
        </div>
        <IconButton className="cn-close" aria-label="Close dialog" tooltip="Close dialog" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </div>
      <div className="cn-modal-body">{children}</div>
    </dialog>
  );
}

export function download(name, value, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([value], { type })),
    anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

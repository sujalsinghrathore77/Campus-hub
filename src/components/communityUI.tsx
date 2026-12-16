import {staticBuild} from "../config/staticDemo";
import {StaticDemoDrawer} from "../features/workspace/StaticDemoDrawer";
import { sharedMode, session } from "../services/shared/runtime";
import { ArrowLeft, ArrowRight, Bookmark, UsersRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useNavigationGuard } from "../app/providers/NavigationGuard";
import { community } from "../services/communityService";
import { Button, type Overlay } from "./ui";
export type Show = (overlay: Overlay | null) => void;
export function DemoToolbar({ show, staff = false, compact = false }: { show: Show; staff?: boolean; compact?: boolean }) {
  const { unsaved } = useNavigationGuard();
  const user = community.currentUser();
  const lead = community.leadMemberships().length > 0;
  const controls=staticBuild && <button className="plain" onClick={()=>show({title:"Demo controls",sheet:true,body:<StaticDemoDrawer/>})}>Demo controls</button>;
  if (staff) return <div className="demo-toolbar staff-demo-toolbar"><Link className="plain demo-user" to={sharedMode ? "/profile" : "/workspace"}><UsersRound size={13}/> {sharedMode ? session?.college.name : "Local demo"} · {user.name}</Link>{controls}<div id="staff-toolbar-actions"/><Link className="workspace-link" to={sharedMode ? "/profile" : "/workspace"}>Switch workspace</Link>{sharedMode&&<a href="/signout-with-chatgpt?return_to=/" target="_top">Sign out</a>}</div>;
  if (sharedMode)
    return (
      <div className="demo-toolbar">
        <span>
          {(session as { authMode?: string })?.authMode === "local-test"
            ? "Local test sign-in · "
            : ""}
          {session?.college.name} · {user.name}
        </span>
        <Link className={compact ? "workspace-link" : undefined} to={session?.bookingRole ? (session.bookingRole === "super-admin" ? "/admin/clubs" : session.bookingRole === "resource-admin" ? "/workflow/calendar" : "/workflow/queue") : lead ? "/club" : "/saved"}>
          {session?.bookingRole ? "Booking workspace" : lead ? "Club workspace" : "Saved"}
        </Link>
        <a className={compact ? "workspace-link" : undefined} href="/signout-with-chatgpt?return_to=/" target="_top">
          Sign out
        </a>
      </div>
    );
  return (
    <div className="demo-toolbar">
      <Link
        className="plain demo-user"
        to="/workspace"
        aria-label={`Local demo · ${user.name} · open demo workspace`}
        aria-disabled={unsaved || undefined}
        tabIndex={unsaved ? -1 : undefined}
        title={unsaved ? "Save your edits before switching demo roles" : "Open demo workspace"}
        onClick={e => { if (unsaved) e.preventDefault(); }}
      >
        <UsersRound size={13} /> Local demo · {user.name}
      </Link>
      {controls}
      {lead ? (
        <Link to="/club" className="workspace-link">
          Club workspace <ArrowRight size={12} />
        </Link>
      ) : (
        <Link className="workspace-link" to="/saved">
          <Bookmark size={13} /> Saved
        </Link>
      )}
    </div>
  );
}
export function PageHeader({
  title,
  eyebrow,
  back = "/",
  children,
}: {
  title: string;
  eyebrow?: string;
  back?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="community-header">
      <div className="community-title">
        <Link className="icon-button" to={back} aria-label="Back">
          <ArrowLeft size={18} />
        </Link>
        <div>
          {eyebrow && <p className="muted">{eyebrow}</p>}
          <h1>{title}</h1>
        </div>
      </div>
      {children}
    </header>
  );
}
export function InlineError({ error }: { error: string }) {
  return error ? (
    <p className="error form-error" role="alert">
      {error}
    </p>
  ) : null;
}
export function TextActionForm({
  label,
  submitLabel,
  max = 600,
  min = 1,
  initial = "",
  onSubmit,
}: {
  label: string;
  submitLabel: string;
  max?: number;
  min?: number;
  initial?: string;
  onSubmit: (text: string) => unknown | Promise<unknown>;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (value.trim().length < min) {
      setError(`Enter at least ${min} characters.`);
      return;
    }
    setBusy(true);
    try {
      await onSubmit(value.trim());
      setValue("");
      setError("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="text-action-form" onSubmit={submit}>
      <label>
        {label}
        <textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={max}
          required
          rows={3}
        />
      </label>
      <p className="muted char-count">
        {value.length}/{max}
      </p>
      <InlineError error={error} />
      <Button className="full" disabled={busy} type="submit">
        {submitLabel}
      </Button>
    </form>
  );
}
export function ConfirmationForm({
  label,
  onConfirm,
}: {
  label: string;
  onConfirm: (ack: boolean) => unknown | Promise<unknown>;
}) {
  const [ack, setAck] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="confirmation-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          await onConfirm(ack);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="check-label">
        <input
          type="checkbox"
          checked={ack}
          onChange={(e) => setAck(e.target.checked)}
          required
        />
        I meet the eligibility and agree to the entry rules.
      </label>
      <InlineError error={error} />
      <Button className="full" disabled={busy || !ack}>
        {label}
      </Button>
    </form>
  );
}

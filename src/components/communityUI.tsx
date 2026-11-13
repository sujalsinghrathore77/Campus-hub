import { sharedMode, session } from "../services/shared/runtime";
import { ArrowLeft, ArrowRight, Bookmark, UsersRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DevelopmentDiagnostics } from "../app/DevelopmentDiagnostics";
import { useCommunity } from "../app/providers/CommunityProvider";
import { useNavigationGuard } from "../app/providers/NavigationGuard";
import { demoUsers } from "../data/communityFixtures";
import { community } from "../services/communityService";
import { Badge, Button, type Overlay } from "./ui";
export type Show = (overlay: Overlay | null) => void;
export function DemoToolbar({ show }: { show: Show }) {
  const { refresh } = useCommunity();
  const { unsaved } = useNavigationGuard();
  const user = community.currentUser();
  const navigate = useNavigate();
  const lead = community.leadMemberships().length > 0;
  if (sharedMode)
    return (
      <div className="demo-toolbar">
        <span>
          {(session as { authMode?: string })?.authMode === "local-test"
            ? "Local test sign-in · "
            : ""}
          {session?.college.name} · {user.name}
        </span>
        <Link to={lead ? "/club" : "/saved"}>
          {lead ? "Club workspace" : "Saved"}
        </Link>
        <a href="/signout-with-chatgpt?return_to=/" target="_top">
          Sign out
        </a>
      </div>
    );
  return (
    <div className="demo-toolbar">
      <button
        className="plain demo-user"
        disabled={unsaved}
        title={
          unsaved ? "Save your edits before switching demo roles" : undefined
        }
        onClick={() =>
          show({
            title: "Demo role switch",
            sheet: true,
            body: (
              <>
                <p className="demo-disclaimer">
                  Device-local demo. Switching users is not secure
                  authorisation. All sample users share this browser; nothing is
                  published to other devices.
                </p>
                {import.meta.env.DEV && (
                  <DevelopmentDiagnostics
                    close={() => show(null)}
                    refresh={refresh}
                  />
                )}
                <div className="demo-user-list">
                  {demoUsers.map((u) => (
                    <button
                      key={u.id}
                      className={`card ${u.id === user.id ? "current-user" : ""}`}
                      onClick={() => {
                        try {
                          community.switchUser(u.id);
                          show(null);
                          navigate("/");
                        } catch (e) {
                          show({
                            title: "Could not switch",
                            body: <p>{(e as Error).message}</p>,
                          });
                        }
                      }}
                    >
                      <span>{u.label}</span>
                      {u.id === user.id && <Badge>Current</Badge>}
                    </button>
                  ))}
                </div>
              </>
            ),
          })
        }
      >
        <UsersRound size={13} /> Local demo · {user.name}
      </button>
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

import {demoInbox, readDemoNotice} from "../../services/workflow/demoInbox";
import {sharedMode, refreshShared} from "../../services/shared/runtime";
import {useCommunity} from "../../app/providers/CommunityProvider";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Badge, Button, Card, Modal, type Overlay } from "../../components/ui";
import { BusyStatus } from "../../components/BusyStatus";
import { accountClient } from "../../services/account/client";
import type {
  AccountProfile,
  NoticeItem,
} from "../../services/account/contracts";
import { studentName } from "../student/presentation";
import "../../styles/account.css";
export function NotificationsCentre() {
  const {state}=useCommunity();
  const [rows, setRows] = useState<NoticeItem[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState("");
  const lock = useRef(false);
  async function load(next = "") {
    setLoading(true);
    try {
      const p = sharedMode ? await accountClient.notices(next) : {items:demoInbox(state),nextCursor:null};
      setRows((old) =>
        next
          ? [...new Map([...old, ...p.items].map((x) => [x.id, x])).values()]
          : p.items,
      );
      setCursor(p.nextCursor);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="m5-page">
      <Link to="/home">Back to Home</Link>
      <h1>Notifications</h1>
      <p>Updates from your college and clubs.</p>
      {error && (
        <Card>
          <p role="alert">{error}</p>
          <Button onClick={() => void load()}>Try again</Button>
        </Card>
      )}
      {loading && !rows.length && <p role="status">Loading notifications…</p>}
      {!loading && !rows.length && !error && (
        <Card>
          <h2>You're all caught up</h2>
          <p>No notifications yet.</p>
        </Card>
      )}
      {rows.map((n) => (
        <Card key={n.id}>
          <div className="m5-card-top">
            <h2>{n.title}</h2>
            <Badge tone={n.read ? "neutral" : "indigo"}>
              {n.read ? "Read" : "Unread"}
            </Badge>
          </div>
          <p>{n.text}</p>
          <p className="muted">
            {new Date(n.createdAt).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
              dateStyle: "medium",
              timeStyle: "short",
            })}{" "}
            IST
          </p>
          <div className="m5-actions">
            <Link to={n.href}>View details</Link>
            {!n.read && (
              <Button
                className="secondary"
                disabled={!!saving}
                onClick={async () => {
                  if (lock.current) return;
                  lock.current = true;
                  setSaving(n.id);
                  try {
                    if(sharedMode){await accountClient.readNotice(n.id);await refreshShared();}else await readDemoNotice(n.id);
                    setRows((old) =>
                      old.map((x) =>
                        x.id === n.id ? { ...x, read: true } : x,
                      ),
                    );
                    setError("");
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    lock.current = false;
                    setSaving("");
                  }
                }}
              >
                {saving === n.id ? "Saving…" : "Mark read"}
              </Button>
            )}
          </div>
        </Card>
      ))}
      {cursor && (
        <Button disabled={loading} onClick={() => void load(cursor)}>
          {loading ? "Loading…" : "More notifications"}
        </Button>
      )}
    </div>
  );
}
export function DeletionConfirmation({
  complete,
  graceHours = 24,
}: {
  complete: () => void;
  graceHours?: number;
}) {
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  return (
    <form
      className="m5-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (lock.current || !confirmed) return;
        lock.current = true;
        setBusy(true);
        try {
          await accountClient.delete();
          complete();
        } catch (x) {
          setError((x as Error).message);
        } finally {
          lock.current = false;
          setBusy(false);
        }
      }}
    >
      <p>
        Your sign-in access ends immediately. Your profile details and
        notifications are removed, registrations are cancelled, and volunteer
        applications are withdrawn.
      </p>
      <p>
        Booking, event and audit history is kept. Personal details in audit
        entries are redacted. If you're the only club lead with open bookings or
        roles, hand over first.
      </p>
      <p>
        Finalisation takes up to {graceHours} hours. Access and profile removal
        happen now. This period does not restore withdrawn applications or
        registrations.
      </p>
      <label className="m5-checkbox">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I understand and want to delete my account.
      </label>
      {error && <p role="alert">{error}</p>}
      <Button className="danger" disabled={!confirmed || busy} type="submit">
        {busy ? "Deleting…" : "Delete my account"}
      </Button>
      <BusyStatus />
    </form>
  );
}
export function Profile({studentPolish = false}: {studentPolish?: boolean} = {}) {
  const [profile, setProfile] = useState<AccountProfile | null>(null),
    [error, setError] = useState(""),
    [overlay, setOverlay] = useState<Overlay | null>(null);
  async function load() {
    try {
      setProfile(await accountClient.profile());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="m5-page">
      <h1>Profile</h1>
      {error && (
        <Card>
          <p role="alert">{error}</p>
          <Button onClick={() => void load()}>Try again</Button>
        </Card>
      )}
      {!profile && !error && <p role="status">Loading your profile…</p>}
      {profile && (
        <>
          <Card>
            <h2>{studentPolish ? studentName(profile.name) : profile.name}</h2>
            <p>{profile.email}</p>
            <dl>
              <dt>College</dt>
              <dd>{profile.college}</dd>
              <dt>Department</dt>
              <dd>{profile.department || "Not provided by your college"}</dd>
              <dt>Year</dt>
              <dd>{profile.year || "Not provided by your college"}</dd>
            </dl>
            {profile.staffRole === "super-admin" && (
              <Link className="button secondary" to="/admin/clubs">
                College administration
              </Link>
            )}
          </Card>
          <Card>
            <h2>Volunteering summary</h2>
            <p>
              <strong>0 hours</strong> · 0 points
            </p>
            <p>Hours are added after verified attendance{studentPolish ? "." : ""}</p>
            <p>No certificates yet</p>
            <Link to="/volunteer">View volunteering</Link>
          </Card>
          <Card>
            <h2>{studentPolish ? "Account settings" : "Your account"}</h2>
            <div className="m5-link-list">
              <Link to="/notifications">Notifications</Link>
              <Link to="/privacy">Privacy policy</Link>
              <Link to="/terms">Terms</Link>
              {studentPolish ? <Button className="secondary" onClick={() => setOverlay({
                title: "Sign out?",
                sheet: true,
                body: <p>You’ll need to sign in again to access Campus Hub.</p>,
                actionLabel: "Sign out",
                action: () => window.location.assign("/signout-with-chatgpt?return_to=/sign-in"),
              })}>Sign out</Button> : <a href="/signout-with-chatgpt?return_to=/sign-in">Sign out</a>}
              <Button
                className="secondary danger-text"
                onClick={() =>
                  setOverlay({
                    title: "Delete account",
                    sheet: true,
                    body: (
                      <DeletionConfirmation
                        graceHours={profile.deletionGraceHours ?? 24}
                        complete={() =>
                          window.location.assign("/account-deleted")
                        }
                      />
                    ),
                  })
                }
              >
                Delete account
              </Button>
            </div>
          </Card>
        </>
      )}
      {overlay && <Modal overlay={overlay} close={() => setOverlay(null)} />}
    </div>
  );
}
export function PublicAccountPage() {
  const location = useLocation(),
    [overlay, setOverlay] = useState<Overlay | null>(null),
    [error, setError] = useState("");
  const deleted = location.pathname === "/account-deleted",
    privacy = location.pathname === "/privacy",
    terms = location.pathname === "/terms";
  return (
    <main className="m5-public">
      <Link to="/demo/">CampusEvent</Link>
      <h1>
        {deleted
          ? "Account deleted"
          : privacy
            ? "Privacy policy"
            : terms
              ? "Terms"
              : "Delete your CampusEvent account"}
      </h1>
      {deleted ? (
        <>
          <p>
            Your account access has ended. Profile details and notifications are
            removed, registrations cancelled and volunteer applications
            withdrawn.
          </p>
          <p>
            Booking and audit history is retained with personal audit details
            redacted.
          </p>
          <Link to="/demo/">Return to the demo</Link>
        </>
      ) : privacy || terms ? (
        <>
          <Badge>Draft · owner review required</Badge>
          <p>
            This is a placeholder for the college's{" "}
            {privacy ? "privacy policy" : "terms"}. The final document will
            replace it before a store release.
          </p>
          <Link to="/profile">Back to profile</Link>
        </>
      ) : (
        <>
          <p>
            You can request deletion here or from Profile in the app. Sign in
            with the account you want to delete.
          </p>
          <Card>
            <h2>What changes</h2>
            <p>
              Your profile details and notifications are removed. Registrations
              are cancelled and volunteer applications are withdrawn. Account
              access stops immediately.
            </p>
            <h2>What is kept</h2>
            <p>
              Booking, event and audit history is retained. Personal details in
              audit entries are redacted. Club leads with open work must hand
              over first.
            </p>
            <p>
              A short server-configured finalisation period applies. It is not
              an undo period for cancelled registrations or applications.
            </p>
          </Card>
          {error && <p role="alert">{error}</p>}
          <Button
            onClick={async () => {
              try {
                const profile = await accountClient.profile();
                setOverlay({
                  title: "Delete account",
                  sheet: true,
                  body: (
                    <DeletionConfirmation
                      graceHours={profile.deletionGraceHours ?? 24}
                      complete={() =>
                        window.location.assign("/account-deleted")
                      }
                    />
                  ),
                });
              } catch (e) {
                if ([401, 403].includes((e as { status?: number }).status ?? 0))
                  window.location.assign("/sign-in?return_to=/delete-account");
                else setError((e as Error).message);
              }
            }}
          >
            Start account deletion
          </Button>
          <Link to="/profile">Back to profile</Link>
        </>
      )}
      {overlay && <Modal overlay={overlay} close={() => setOverlay(null)} />}
      <BusyStatus />
    </main>
  );
}

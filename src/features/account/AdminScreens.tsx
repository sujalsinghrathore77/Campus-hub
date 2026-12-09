import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Badge, Button, Card } from "../../components/ui";
import { accountClient } from "../../services/account/client";
import type { AdminCommand, AdminPage } from "../../services/account/contracts";
const split = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
function ClubDecision({
  club,
  busy,
  save,
}: {
  club: AdminPage["clubs"][number];
  busy: boolean;
  save: (
    c: Omit<Extract<AdminCommand, { kind: "club" }>, "expectedRevision">,
  ) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  return (
    <Card>
      <div className="m5-card-top">
        <h2>{club.name}</h2>
        <Badge tone={club.verified ? "green" : "amber"}>
          {club.verified
            ? "Verified"
            : club.decision === "rejected"
              ? "Rejected"
              : "Awaiting verification"}
        </Badge>
      </div>
      <p>
        {club.coordinator} · {club.members} members
      </p>
      {club.reason && <p>Latest decision: {club.reason}</p>}
      <div className="m5-form">
        <label>
          Reason for {club.name}
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            required
          />
        </label>
      </div>
      <div className="m5-actions">
        <Button
          className="secondary"
          disabled={busy || reason.trim().length < 3}
          onClick={() =>
            void save({
              kind: "club",
              clubId: club.id,
              decision: "reject",
              reason,
            })
          }
        >
          Reject
        </Button>
        <Button
          disabled={busy || reason.trim().length < 3 || club.verified}
          onClick={() =>
            void save({
              kind: "club",
              clubId: club.id,
              decision: "verify",
              reason,
            })
          }
        >
          Verify
        </Button>
      </div>
    </Card>
  );
}
function StaffAssignment({
  data,
  busy,
  save,
}: {
  data: AdminPage;
  busy: boolean;
  save: (
    c: Omit<Extract<AdminCommand, { kind: "staff" }>, "expectedRevision">,
  ) => Promise<void>;
}) {
  const [user, setUser] = useState(data.users[0]?.id ?? ""),
    [role, setRole] = useState("none"),
    [clubs, setClubs] = useState(""),
    [departments, setDepartments] = useState(""),
    [venues, setVenues] = useState(""),
    [reason, setReason] = useState("");
  const member = data.users.find((x) => x.id === user);
  useEffect(() => {
    if (!member) return;
    setRole(member.role ?? "none");
    setClubs(member.clubs.join(", "));
    setDepartments(member.departments.join(", "));
    setVenues(member.venues.join(", "));
  }, [user, member?.role]);
  return (
    <Card>
      <h2>Staff role assignment</h2>
      <p>
        Choose an existing authenticated college member. Scope controls which
        requests they can access.
      </p>
      <form
        className="m5-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save({
            kind: "staff",
            userId: user,
            role: role === "none" ? null : (role as any),
            clubs: split(clubs),
            departments: split(departments),
            venues: split(venues),
            reason,
          });
        }}
      >
        <label>
          College member
          <select
            value={user}
            onChange={(e) => setUser(e.target.value)}
            required
          >
            {data.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} · {u.email}
              </option>
            ))}
          </select>
        </label>
        <label>
          Assigned role
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="none">No staff role</option>
            <option value="faculty">Faculty coordinator</option>
            <option value="hod">HOD</option>
            <option value="resource-admin">Resource admin</option>
            <option value="department-reviewer">Department reviewer</option>
            <option value="super-admin">Super admin</option>
          </select>
        </label>
        <label>
          Club scope
          <input
            value={clubs}
            onChange={(e) => setClubs(e.target.value)}
            placeholder="Club IDs separated by commas"
          />
        </label>
        <p className="muted">
          Available clubs:{" "}
          {data.clubs.map((c) => `${c.name} (${c.id})`).join(" · ") ||
            "None loaded"}
        </p>
        <label>
          Department scope
          <input
            value={departments}
            onChange={(e) => setDepartments(e.target.value)}
            placeholder="Departments separated by commas"
          />
        </label>
        <label>
          Venue scope
          <input
            value={venues}
            onChange={(e) => setVenues(e.target.value)}
            placeholder="Venue IDs separated by commas"
          />
        </label>
        <p className="muted">
          Available venues:{" "}
          {data.venues.map((v) => `${v.name} (${v.id})`).join(" · ") ||
            "None loaded"}
        </p>
        <label>
          Assignment reason
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={3}
            maxLength={500}
            required
          />
        </label>
        <Button disabled={busy || !user} type="submit">
          {busy ? "Saving…" : "Save staff assignment"}
        </Button>
      </form>
    </Card>
  );
}
function SettingsForm({
  data,
  busy,
  save,
}: {
  data: AdminPage;
  busy: boolean;
  save: (
    c: Omit<Extract<AdminCommand, { kind: "settings" }>, "expectedRevision">,
  ) => Promise<void>;
}) {
  const [domains, setDomains] = useState(data.settings.domains.join(", ")),
    [days, setDays] = useState(data.settings.expiryDays),
    [reminders, setReminders] = useState(
      data.settings.reminderMinutes.join(", "),
    ),
    [reason, setReason] = useState("");
  useEffect(() => {
    setDomains(data.settings.domains.join(", "));
    setDays(data.settings.expiryDays);
    setReminders(data.settings.reminderMinutes.join(", "));
  }, [data.settings.revision]);
  return (
    <Card>
      <h2>College settings</h2>
      <p>
        New requests use these settings. Existing requests keep their expiry and
        reminder times.
      </p>
      <form
        className="m5-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save({
            kind: "settings",
            domains: split(domains),
            expiryDays: days,
            reminderMinutes: split(reminders).map(Number),
            reason,
          });
        }}
      >
        <label>
          Allowed email domains
          <input
            value={domains}
            onChange={(e) => setDomains(e.target.value)}
            placeholder="college.example, students.college.example"
            required
          />
        </label>
        <p className="muted">
          Use lowercase domains without @ or wildcards. Keep a permitted domain
          for an active super admin.
        </p>
        <label>
          Request expires after (days)
          <input
            type="number"
            min={1}
            max={7}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            required
          />
        </label>
        <label>
          Remind before expiry (minutes)
          <input
            value={reminders}
            onChange={(e) => setReminders(e.target.value)}
            required
          />
        </label>
        <label>
          Settings change reason
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={3}
            maxLength={500}
            required
          />
        </label>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save college settings"}
        </Button>
      </form>
    </Card>
  );
}
function AuditLog() {
  const [rows, setRows] = useState<
      {
        id: string;
        actor: string;
        operation: string;
        reason: string;
        createdAt: string;
      }[]
    >([]),
    [cursor, setCursor] = useState<string | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load(c = "") {
    setBusy(true);
    try {
      const p = await accountClient.audit(c);
      setRows((old) => (c ? [...old, ...p.items] : p.items));
      setCursor(p.nextCursor);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      <h2>Administration audit log</h2>
      {error && <p role="alert">{error}</p>}
      {busy && !rows.length && <p role="status">Loading audit entries…</p>}
      {!busy && !rows.length && !error && (
        <Card>
          <p>No administration changes yet.</p>
        </Card>
      )}
      {rows.map((r) => (
        <Card key={r.id}>
          <h3>{r.operation}</h3>
          <p>{r.reason}</p>
          <p>
            {r.actor} ·{" "}
            {new Date(r.createdAt).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}{" "}
            IST
          </p>
        </Card>
      ))}
      {cursor && (
        <Button disabled={busy} onClick={() => void load(cursor)}>
          More audit entries
        </Button>
      )}
    </>
  );
}
export function Administration() {
  const location = useLocation(),
    page = location.pathname.split("/").at(-1) ?? "clubs";
  const [data, setData] = useState<AdminPage | null>(null),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(""),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function load() {
    try {
      setData(await accountClient.admin());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function save(
    c:
      | Omit<Extract<AdminCommand, { kind: "club" }>, "expectedRevision">
      | Omit<Extract<AdminCommand, { kind: "staff" }>, "expectedRevision">
      | Omit<Extract<AdminCommand, { kind: "settings" }>, "expectedRevision">,
  ) {
    if (!data || lock.current) return;
    lock.current = true;
    setBusy(true);
    setSaved("");
    try {
      await accountClient.saveAdmin({
        ...c,
        expectedRevision: data.revision,
      } as AdminCommand);
      setSaved(
        c.kind === "club"
          ? "Club decision saved."
          : c.kind === "staff"
            ? "Staff assignment saved."
            : "College settings saved.",
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function more(kind: "clubs" | "users" | "venues") {
    if (!data) return;
    const cursor =
      kind === "clubs"
        ? data.nextCursor
        : kind === "users"
          ? data.nextUsers
          : data.nextVenues;
    if (!cursor) return;
    setBusy(true);
    try {
      const p = await accountClient.admin({
        [kind === "clubs" ? "cursor" : kind]: cursor,
      });
      setData((old) =>
        old
          ? {
              ...old,
              [kind]: [
                ...new Map(
                  [...old[kind], ...p[kind]].map((x) => [x.id, x]),
                ).values(),
              ],
              [kind === "clubs"
                ? "nextCursor"
                : kind === "users"
                  ? "nextUsers"
                  : "nextVenues"]:
                p[
                  kind === "clubs"
                    ? "nextCursor"
                    : kind === "users"
                      ? "nextUsers"
                      : "nextVenues"
                ],
            }
          : p,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="m5-admin">
      <aside>
        <div className="m5-brand">CampusEvent</div>
        <nav aria-label="College administration">
          <NavLink to="/admin/clubs">Clubs</NavLink>
          <NavLink to="/admin/staff">Staff roles</NavLink>
          <Link to="/workflow/chains">Approval chains</Link>
          <NavLink to="/admin/settings">College settings</NavLink>
          <NavLink to="/admin/audit">Audit log</NavLink>
          <Link to="/profile">Profile</Link>
        </nav>
      </aside>
      <div className="m5-page">
        <header>
          <Badge>Super admin</Badge>
          <h1>College setup</h1>
        </header>
        {error && (
          <Card>
            <p role="alert">{error}</p>
            <Button className="secondary" onClick={() => void load()}>
              Refresh records
            </Button>
          </Card>
        )}
        {saved && <p role="status">{saved}</p>}
        {!data && !error && <p role="status">Loading college records…</p>}
        {data &&
          (page === "staff" ? (
            <>
              <StaffAssignment data={data} busy={busy} save={save} />
              {data.nextUsers && (
                <Button disabled={busy} onClick={() => void more("users")}>
                  More college members
                </Button>
              )}
              {data.nextVenues && (
                <Button disabled={busy} onClick={() => void more("venues")}>
                  More venues
                </Button>
              )}
              {data.nextCursor && (
                <Button disabled={busy} onClick={() => void more("clubs")}>
                  More clubs
                </Button>
              )}
            </>
          ) : page === "settings" ? (
            <SettingsForm data={data} busy={busy} save={save} />
          ) : page === "audit" ? (
            <AuditLog />
          ) : (
            <>
              <h2>Club verification</h2>
              {!data.clubs.length && (
                <Card>
                  <p>No clubs yet.</p>
                </Card>
              )}
              {data.clubs.map((c) => (
                <ClubDecision key={c.id} club={c} busy={busy} save={save} />
              ))}
              {data.nextCursor && (
                <Button disabled={busy} onClick={() => void more("clubs")}>
                  More clubs
                </Button>
              )}
            </>
          ))}
      </div>
    </div>
  );
}

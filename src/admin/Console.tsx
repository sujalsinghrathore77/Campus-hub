import Oversight from "./Oversight";
import Audit from "./Audit";
import Resources from "./Resources";
const ExistingTools = lazy(() => import("./ExistingTools"));
import Settings from "./Settings";
import { lazy, Suspense, useEffect, useState } from "react";
type Row = Record<string, string | number>;
type Page = { items: Row[]; next: string | null };
type Session = {
  sample: boolean;
  token: string;
  name: string;
  college: string;
  expires: string;
};
type Dashboard = {
  users: number;
  active: number;
  events: number;
  bookings: number;
  pending: number;
  applications: number;
  verification: number;
  waiting: number;
  reports: number;
  deletions: number;
  queued: number;
  days: { day: string; n: number }[];
};
const groups = [
  ["Overview", "Dashboard"],
  ["People", "Clubs", "People"],
  ["Resources", "Venues & resources", "Bookings"],
  ["Content", "Moderation", "Certificates", "Announcements"],
  ["System", "Settings", "Audit log"],
];
const slug = (label: string) =>
  label.toLowerCase().replace(" & ", "-").replaceAll(" ", "-");
const href = (page: string) =>
  page === "Dashboard" ? "/admin/" : "/admin/" + slug(page);
const url = new URL(location.href),
  section =
    url.pathname.replace(/^\/admin\/?/, "").replace(/\/$/, "") || "dashboard";
const title =
  groups.flatMap((g) => g.slice(1)).find((p) => slug(p) === section) ??
  (
    { chains: "Approval chains", mentors: "Mentor assignments" } as Record<
      string,
      string
    >
  )[section] ??
  "Coming next";
const group = groups.find((g) => g.slice(1).includes(title))?.[0];
const names: Record<string, string> = {
  faculty: "Faculty coordinator",
  hod: "HOD",
  "resource-admin": "Resource admin",
  "department-reviewer": "Reviewer",
  "super-admin": "Super admin",
  verify: "Verify club",
  reject: "Reject",
  archive: "Archive",
  "suspend-club": "Suspend club",
  coordinator: "Change faculty coordinator",
  "add-club": "Add club",
  "invite-staff": "Invite staff",
  "invite-lead": "Invite club lead",
  "remove-role": "Remove role",
  "suspend-student": "Suspend student",
  unsuspend: "Unsuspend student",
  resend: "Resend invite",
  revoke: "Revoke invite",
};
async function api<T>(path: string, token = "", body?: unknown): Promise<T> {
  const res = await fetch("/api/admin/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      "X-CampusEvent-CSRF": "same-origin",
      "X-Campus-Admin-Session": token,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok)
    throw Error(data.error?.message ?? "Could not load the console.");
  return data;
}
function Pill({ value }: { value: string }) {
  return <span className={"pill " + value.toLowerCase()}>{value}</span>;
}
function Action({ name, open }: { name: string; open: (key: string) => void }) {
  return <button onClick={() => open(name)}>{names[name]}</button>;
}
function Overview({ data: d }: { data: Dashboard }) {
  const needs = [
    ["Clubs waiting for verification", d.verification, "clubs?filter=pending"],
    ["Booking requests waiting over 48 hours", d.waiting, "bookings?filter=waiting"],
    ["Reported questions", d.reports, "moderation?filter=open"],
    ["Account deletion requests", d.deletions, "people?tab=deletions"],
  ];
  return (
    <>
      <div className="stats">
        {[
          ["Registered users", d.users],
          ["Active this week", d.active],
          ["Events published", d.events],
          ["Bookings this month", d.bookings],
          ["Volunteer applications", d.applications],
        ].map(([k, v]) => (
          <section key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
            {k === "Bookings this month" && <small>{d.pending} pending</small>}
          </section>
        ))}
      </div>
      <div className="columns">
        <section>
          <h2>Needs your attention</h2>
          {needs.map(([label, count, to]) => (
            <div className="row" key={label}>
              <span className="count">{count}</span>
              <strong>{label}</strong>
              <a href={"/admin/" + to}>Review</a>
            </div>
          ))}
        </section>
        <div className="stack">
          <section>
            <h2>Daily active users</h2>
            {d.days.length ? (
              <div className="chart">
                {d.days.map((x) => (
                  <div key={x.day}>
                    <b>{x.n}</b>
                    <i
                      style={{
                        height: Math.max(
                          5,
                          (65 * x.n) / Math.max(...d.days.map((y) => y.n)),
                        ),
                      }}
                    />
                    <small>{x.day.slice(5)}</small>
                  </div>
                ))}
              </div>
            ) : (
              <p>No activity recorded this week.</p>
            )}
          </section>
          <section>
            <h2>App health</h2>
            <div className="row">
              Notification jobs awaiting delivery <strong>{d.queued}</strong>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
function Form({
  action,
  row,
  save,
  close,
}: {
  action: string;
  row: Row | null;
  save: (x: Record<string, unknown>) => Promise<void>;
  close: () => void;
}) {
  const [role, setRole] = useState(url.searchParams.has("venue")?"resource-admin":"faculty"),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <section className="form">
      <h2>{names[action]}</h2>
      {row && <p>{row.name || row.email}</p>}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const f = Object.fromEntries(new FormData(e.currentTarget));
          setBusy(true);
          try {
            await save({
              ...f,
              id: row?.id ?? "",
              action: action.startsWith("invite-") ? "invite" : action,
              ...(action === "invite-lead"
                ? { role: "lead", scope: row?.id }
                : {}),
              confirm: f.confirm === "on",
            });
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {action === "add-club" && (
          <label>
            Club name
            <input required name="name" autoFocus maxLength={120} />
          </label>
        )}
        {["invite-staff", "invite-lead", "coordinator"].includes(action) && (
          <label>
            College email
            <input required name="email" type="email" autoFocus />
          </label>
        )}
        {action === "invite-staff" && (
          <>
            <label>
              Role
              <select
                name="role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                {[
                  "faculty",
                  "hod",
                  "resource-admin",
                  "department-reviewer",
                ].map((r) => (
                  <option key={r} value={r}>
                    {names[r]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {role === "resource-admin" ? "Venue ID" : "Department"}
              <input name="scope" defaultValue={role==="resource-admin"?url.searchParams.get("venue")??"":""} key={role} required />
            </label>
          </>
        )}
        {action === "invite-lead" && (
          <label>
            Replace existing lead (optional user ID)
            <input name="replace" />
          </label>
        )}
        <label>
          Reason
          <textarea name="reason" required maxLength={500} />
        </label>
        <label className="confirm">
          <input name="confirm" required type="checkbox" />
          Confirm this change
        </label>
        {err && <p role="alert">{err}</p>}
        <div className="actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Save change
          </button>
        </div>
      </form>
    </section>
  );
}
function Detail({
  row,
  tab,
  open,
  token,
}: {
  row: Row;
  tab: string;
  open: (s: string) => void;
  token: string;
}) {
  const [leads, setLeads] = useState<Row[]>([]),
    [error, setError] = useState(""),
    [cursor, setCursor] = useState<string | null>(null);
  useEffect(() => {
    if (tab !== "clubs") return;
    let current = true;
    api<Page>("console/leads?club=" + encodeURIComponent(row.id), token)
      .then((x) => {
        if (current) {
          setLeads(x.items);
          setCursor(x.next);
          setError("");
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [row, tab, token]);
  if (tab === "clubs" && row.status === "archived")
    return (
      <section>
        <h2>{row.name}</h2>
        <Pill value="Archived" />
        <p>Club history is retained.</p>
      </section>
    );
  return (
    <section>
      <h2>{row.name || row.email}</h2>
      {tab === "clubs" ? (
        <>
          <Pill value={String(row.status)} />
          <div className="row">
            Faculty coordinator <strong>{row.coordinator}</strong>
          </div>
          <Action name="coordinator" open={open} />
          <h3>Club leads</h3>
          {leads.map((x) => (
            <p key={x.id}>
              {x.name} · {x.email} · {x.id}
            </p>
          ))}
          {error && <p role="alert">{error}</p>}
          {!leads.length && !error && <p>No leads assigned.</p>}
          {cursor && (
            <button
              onClick={() =>
                api<Page>(
                  "console/leads?club=" +
                    encodeURIComponent(row.id) +
                    "&cursor=" +
                    encodeURIComponent(cursor),
                  token,
                )
                  .then((x) => {
                    setLeads([...leads, ...x.items]);
                    setCursor(x.next);
                  })
                  .catch((e) => setError(e.message))
              }
            >
              More leads
            </button>
          )}
          <div className="actions">
            {["invite-lead", "verify", "reject"].map((n) => (
              <Action key={n} name={n} open={open} />
            ))}
          </div>
          <div className="danger">
            <h3>Danger zone</h3>
            <p>
              Suspension hides club posts. Archiving keeps the club’s history.
            </p>
            <div className="actions">
              {["suspend-club", "archive"].map((n) => (
                <Action key={n} name={n} open={open} />
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <p>{row.email}</p>
          <div className="actions">
            {(tab === "invites"
              ? ["resend", "revoke"]
              : tab === "staff"
                ? ["remove-role"]
                : [row.active ? "suspend-student" : "unsuspend"]
            ).map((n) => (
              <Action key={n} name={n} open={open} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
export default function Console() {
  const [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState(""),
    [dashboard, setDashboard] = useState<Dashboard | null>(null),
    [rows, setRows] = useState<Row[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [selected, setSelected] = useState<Row | null>(null),
    [action, setAction] = useState(""),
    [filter, setFilter] = useState(url.searchParams.get("filter") || "all"),
    [search, setSearch] = useState(url.searchParams.get("q") || ""),
    [version, refresh] = useState(0),
    [busy, setBusy] = useState(true),
    [notice, setNotice] = useState("");
  const [tab, setTab] = useState(
    section === "people"
      ? ["students", "invites", "deletions"].find(
          (x) => x === url.searchParams.get("tab"),
        ) || "staff"
      : section === "audit-log"
        ? "audit"
        : section,
  );
  useEffect(() => {
    const existing = sessionStorage.getItem("campus-admin-session");
    api<Session>("session", existing ?? "", existing ? undefined : {})
      .then((s) => {
        sessionStorage.setItem("campus-admin-session", s.token);
        setSession(s);
      })
      .catch((e) => {
        setError(e.message);
        setBusy(false);
      });
  }, []);
  useEffect(() => {
    if (!session) return;
    const timeout = setTimeout(
      () => {
        setSession(null);
        setDashboard(null);
        setRows([]);
        setSelected(null);
        setBusy(false);
        setError("Your console session expired.");
      },
      Math.max(0, Date.parse(session.expires) - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [session]);
  const listed = ["clubs", "people"].includes(section);
  const query = (next = "") =>
    "console/" +
    tab +
    "?" +
    new URLSearchParams({ filter, q: search, cursor: next });
  useEffect(() => {
    if (!session) return;
    let current = true;
    setError("");
    setBusy(true);
    setRows([]);
    setCursor(null);
    setSelected(null);
    setAction(section==="people"&&url.searchParams.has("venue")&&!version?"invite-staff":"");
    (async () => {
      if (section === "dashboard") {
        const data = await api<Dashboard>("console/dashboard", session.token);
        if (current) setDashboard(data);
      } else if (listed) {
        const data = await api<Page>(query(), session.token);
        if (current) {
          setRows(data.items);
          setCursor(data.next);
          if (section === "clubs")
            setSelected(
              data.items.find((r) => r.status === "pending") ??
                data.items[0] ??
                null,
            );
        }
      }
    })()
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [session, tab, search, filter, version]);
  async function more() {
    if (!session || !cursor) return;
    setBusy(true);
    try {
      const p = await api<Page>(query(cursor), session.token);
      setRows([...rows, ...p.items]);
      setCursor(p.next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const doOpen = (key: string) => {
    setNotice("");
    setAction(key);
  };
  return (
    <div className="shell">
      <aside>
        <a className="brand" href="/admin/">
          <i />
          CampusEvent
        </a>
        <nav aria-label="Admin navigation">
          {groups.map(([group, ...links]) => (
            <div key={group}>
              <h2>{group}</h2>
              {links.map((p) => (
                <a
                  aria-current={title === p ? "page" : undefined}
                  key={p}
                  href={href(p)}
                >
                  {p}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <footer>
          {session?.name || "College administration"}
          <small>Super admin</small>
          {session?.sample && (
            <a href="/__preview/workspace">Switch preview role</a>
          )}
        </footer>
      </aside>
      <main>
        <header>
          <form action="/admin/people">
            <input type="hidden" name="tab" value="students" />
            <input
              aria-label="Search students"
              name="q"
              placeholder="Search students by name or email"
            />
          </form>
          {session?.sample && <span className="pill">Sample data</span>}
        </header>
        <p className="eyebrow">{group}</p>
        <div className="heading">
          <h1>{section==="venues-resources"?"Venues and resources":title}</h1>
          {session && ["clubs", "people"].includes(section) && (
            <button
              className="primary"
              onClick={() => {
                setSelected(null);
                doOpen(section === "clubs" ? "add-club" : "invite-staff");
              }}
            >
              {section === "clubs" ? "+ Add club" : "+ Invite staff"}
            </button>
          )}
        </div>
        {error && (
          <p role="alert">
            {error}{" "}
            <a
              href="/signin"
              onClick={() => sessionStorage.removeItem("campus-admin-session")}
            >
              Sign in
            </a>
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {busy && <p role="status">Loading…</p>}
        {session && section === "dashboard" && dashboard && (
          <Overview data={dashboard} />
        )}
        {session && listed && (
          <>
            <div className="filters">
              {(section === "clubs"
                ? ["all", "pending", "verified", "suspended"]
                : section === "people"
                  ? ["staff", "students", "invites", "deletions"]
                  : []
              ).map((key) => (
                <button
                  key={key}
                  aria-pressed={(section === "clubs" ? filter : tab) === key}
                  onClick={() =>
                    section === "clubs" ? setFilter(key) : setTab(key)
                  }
                >
                  {key === "deletions"
                    ? "Deletion requests"
                    : key[0].toUpperCase() + key.slice(1)}
                </button>
              ))}
            </div>
            {["clubs", "students", "staff"].includes(tab) && (
              <input
                className="search"
                aria-label="Filter list"
                placeholder={
                  tab === "clubs" ? "Search clubs" : "Search by name or email"
                }
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            <div className="columns">
              <section className="list">
                <table>
                  <caption>
                    {title} · {tab}
                  </caption>
                  <thead>
                    <tr>
                      {(tab === "clubs"
                        ? [
                            "Club",
                            "Coordinator",
                            "Club leads",
                            "Members",
                            "Status",
                          ]
                        : tab === "staff"
                          ? ["Name", "Role", "Scope", "Status"]
                          : tab === "students"
                            ? ["Name", "Email", "Status"]
                            : tab === "invites"
                              ? ["Email", "Role", "Scope"]
                              : tab === "deletions"
                                ? ["Account", "Finalization due"]
                                : tab === "audit"
                                  ? ["Action", "Reason", "Date"]
                                  : ["Booking", "Date", "Status"]
                      ).map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {["clubs", "staff", "students", "invites"].includes(
                            tab,
                          ) ? (
                            <button
                              className="pick"
                              onClick={() => {
                                setSelected(r);
                                setAction("");
                              }}
                            >
                              {r.name || r.email}
                            </button>
                          ) : (
                            r.name || r.operation || r.id
                          )}
                        </td>
                        {tab === "clubs" ? (
                          <>
                            <td>{r.coordinator}</td>
                            <td>
                              {r.lead_name || "Unassigned"}
                              {Number(r.lead_count) > 1
                                ? " +" + (Number(r.lead_count) - 1)
                                : ""}
                            </td>
                            <td>{r.members}</td>
                            <td>
                              <Pill value={String(r.status)} />
                            </td>
                          </>
                        ) : tab === "staff" ? (
                          <>
                            <td>{names[r.role]}</td>
                            <td>
                              {["departments", "clubs", "venues"]
                                .flatMap(
                                  (k) =>
                                    JSON.parse(
                                      String(r[k] || "[]"),
                                    ) as string[],
                                )
                                .join(", ") || "College"}
                            </td>
                            <td>{r.active ? "Active" : "Suspended"}</td>
                          </>
                        ) : tab === "students" ? (
                          <>
                            <td>{r.email}</td>
                            <td>{r.active ? "Active" : "Suspended"}</td>
                          </>
                        ) : tab === "invites" ? (
                          <>
                            <td>{names[r.role] || "Club lead"}</td>
                            <td>{r.scope}</td>
                          </>
                        ) : tab === "audit" ? (
                          <>
                            <td>{r.reason}</td>
                            <td>{String(r.created_at).slice(0, 10)}</td>
                          </>
                        ) : tab === "deletions" ? (
                          <td>{r.finalize_at}</td>
                        ) : (
                          <>
                            <td>{r.date}</td>
                            <td>{r.status}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!busy && !error && !rows.length && <p>No matching records.</p>}
                {cursor && (
                  <button disabled={busy} onClick={() => void more()}>
                    Load more
                  </button>
                )}
              </section>
              <div className="stack">
                {action ? (
                  <Form
                    key={action + selected?.id}
                    action={action}
                    row={selected}
                    close={() => setAction("")}
                    save={async (x) => {
                      await api("console/actions", session.token, x);
                      setNotice("Change saved.");
                      setAction("");
                      refresh(version + 1);
                    }}
                  />
                ) : selected ? (
                  <Detail
                    row={selected}
                    tab={tab}
                    open={doOpen}
                    token={session.token}
                  />
                ) : section === "people" ? (
                  <section>
                    <h2>About students</h2>
                    <p>
                      Students register with their college email. You can review
                      access and deletion requests here.
                    </p>
                  </section>
                ) : null}
                {tab === "deletions" && (
                  <a href="/delete-account">Account deletion process</a>
                )}
              </div>
            </div>
          </>
        )}
        {session && ["mentors", "chains"].includes(section) && (
          <Suspense fallback={<p>Loading…</p>}>
            <ExistingTools tool={section} />
          </Suspense>
        )}
        {session && (section==="bookings"||section==="moderation") && <Oversight token={session.token} section={section} />}
        {session && section === "audit-log" && <Audit token={session.token} />}
        {session && section === "venues-resources" && <Resources token={session.token} />}
        {session && section === "settings" && (
          <Settings token={session.token} />
        )}
        {session &&
          !listed &&
          !["dashboard", "mentors", "chains"].includes(section) &&
          !["settings","venues-resources","audit-log","bookings","moderation"].includes(section) && (
            <section>
              <h2>Coming next</h2>
              {section === "certificates" && (
                <p>
                  Certificate issuance is on hold with attendance verification.
                </p>
              )}
              {section === "venues-resources" && (
                <a href="/admin/chains">Manage existing approval chains</a>
              )}
              {section === "settings" && (
                <a href="/admin/mentors">Manage mentor assignments</a>
              )}
            </section>
          )}
      </main>
    </div>
  );
}

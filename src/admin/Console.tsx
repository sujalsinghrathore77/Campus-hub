import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import Insights from "./Insights";
import Oversight from "./Oversight";
import Audit from "./Audit";
import Resources from "./Resources";
const ExistingTools = lazy(() => import("./ExistingTools"));
import Settings from "./Settings";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { coordinatorChangeSignal } from "../services/shared/screenReads";
type Row = Record<string, string | number>;
type Page = { items: Row[]; next: string | null };
type InviteScopes = { departments: {id:string;label:string}[]; venues: {id:string;label:string}[] };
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
  ["Overview", "Dashboard", "Insights"],
  ["People", "Clubs", "People"],
  ["Resources", "Venues & resources", "Bookings"],
  ["Content", "Moderation", "Certificates", "Announcements"],
  ["System", "Settings", "Audit log"],
];
const slug = (label: string) =>
  label.toLowerCase().replace(" & ", "-").replaceAll(" ", "-");
const href = (page: string) =>
  page === "Dashboard" ? "/admin/" : "/admin/" + slug(page);
const names: Record<string, string> = {
  student: "Student",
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
  "invite-staff": "Invite a person",
  "invite-lead": "Invite club lead",
  "remove-lead": "Remove club leadership",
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
              <Link to={"/admin/" + to}>Review</Link>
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
function FacultySelector({ token, value, select }: {
  token: string;
  value: Row | null;
  select: (person: Row | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState<Page>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [attempt, retry] = useState(0);
  const generation = useRef(0);
  const read = (q: string, cursor = "") => api<Page>(
    "console/eligible-faculty?" + new URLSearchParams({q,cursor}), token,
  );
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      read(search).then(result => { if (current) setPage(result); })
        .catch(e => { if (current) setError(e.message); })
        .finally(() => { if (current) setBusy(false); });
    }, search ? 250 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [search, token, attempt]);
  const choices = page?.items ?? [];
  const options = value && !choices.some(person=>person.id===value.id) ? [value,...choices] : choices;
  const department = (person:Row) => (JSON.parse(String(person.departments)) as string[]).join(", ") || "Department unassigned";
  return <>
    <label>
      Search faculty by name or email
      <input type="search" autoFocus value={search} maxLength={100}
        onChange={e=>{generation.current++;setSearch(e.target.value);setPage(undefined);setError("");setBusy(true);}} />
    </label>
    <label>
      Faculty coordinator
      <select name="facultyMemberId" required value={String(value?.id ?? "")} style={{minWidth:0}}
        onChange={e=>select(options.find(person=>String(person.id)===e.target.value) ?? null)}>
        <option value="">Choose an active faculty coordinator</option>
        {options.map(person=><option key={person.id} value={person.id}>
          {person.name} · {person.email} · {department(person)} · Active
        </option>)}
      </select>
    </label>
    {value && <p style={{overflowWrap:"anywhere"}}><strong>{value.name}</strong><br/>{value.email}<br/>{department(value)} · Active</p>}
    {busy && <p role="status">Loading faculty coordinators…</p>}
    {error && <p role="alert">{error} <button type="button" onClick={()=>{setBusy(true);setError("");retry(n=>n+1);}}>Try again</button></p>}
    {!busy && !error && !choices.length && <p>No active faculty coordinators match this search.</p>}
    {page?.next && <button type="button" disabled={busy} onClick={async()=>{
      const cursor = page.next;
      if (!cursor) return;
      const request = generation.current;
      setBusy(true);
      setError("");
      try {
        const next = await read(search,cursor);
        if (generation.current === request) setPage({items:[...page.items,...next.items],next:next.next});
      } catch (e) {
        if (generation.current === request) setError((e as Error).message);
      } finally {
        if (generation.current === request) setBusy(false);
      }
    }}>Load more faculty</button>}
  </>;
}
function Form({
  action,
  row,
  save,
  close,
  clubId,
  adminToken,
}: {
  adminToken:string;
  clubId?: string;
  action: string;
  row: Row | null;
  save: (x: Record<string, unknown>) => Promise<void>;
  close: () => void;
}) {
  const [params] = useSearchParams();
  const [role, setRole] = useState(params.has("venue")?"resource-admin":"faculty"),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const [scopes,setScopes]=useState<InviteScopes>();
  const [faculty, setFaculty] = useState<Row | null>(null);
  const [scopeError,setScopeError]=useState("");
  const [scopeRetry,setScopeRetry]=useState(0);
  const gmailStaff=["faculty","hod","resource-admin"].includes(role);
  useEffect(()=>{
    if(action!=="invite-staff") return;
    let active=true;
    setScopeError("");
    api<InviteScopes>("console/invite-scopes",adminToken)
      .then(value=>{if(active)setScopes(value);})
      .catch(()=>{if(active)setScopeError("Could not load invitation scopes.");});
    return ()=>{active=false;};
  },[action,adminToken,scopeRetry]);
  const scopeChoices=role==="resource-admin" ? scopes?.venues : scopes?.departments;
  return (
    <section className="form">
      <h2>{names[action]}</h2>
      {row && <p>{row.name || row.email}</p>}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const f = Object.fromEntries(new FormData(e.currentTarget));
          if(action==="invite-staff" && !gmailStaff && /@gmail\.com$/i.test(String(f.email).trim())) {
            setErr(role==="student" ? "Student invitations require an allowed college email." : "This role requires an allowed college email.");
            return;
          }
          setBusy(true);
          try {
            await save({
              ...f,
              id: row?.id ?? "",
              action: action.startsWith("invite-") ? "invite" : action,
              ...(action === "invite-lead"
                ? { role: "lead", scope: row?.id }
                : {}),
              ...(action === "remove-lead" ? {scope:clubId} : {}),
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
        {action === "coordinator" && <FacultySelector token={adminToken} value={faculty} select={setFaculty}/>}
        {["invite-staff", "invite-lead"].includes(action) && (
          <label>
            {action === "invite-lead" ? "College email or Gmail" : gmailStaff ? "Email address" : "College email"}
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
                  "student",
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
            {role !== "student" && <label>
              {role === "resource-admin" ? "Venue" : "Department"}
              {scopeChoices ? <select name="scope" key={role} required
                defaultValue={role==="resource-admin"?params.get("venue")??"":""}>
                <option value="">Choose {role==="resource-admin"?"a venue":"a department"}</option>
                {scopeChoices.map(choice=><option key={choice.id} value={choice.id}>{choice.label}</option>)}
              </select> : null}
              {scopeChoices?.length===0 && <span>No eligible scope is configured.</span>}
            </label>}
            {role!=="student" && !scopes && (scopeError ? <p role="alert">{scopeError} <button type="button"
              onClick={()=>setScopeRetry(value=>value+1)}>Try again</button></p> : <p role="status">Loading invitation scopes…</p>)}
            {gmailStaff && <p>Use a college email or Gmail address. The invited Google account has seven days to accept a Gmail invitation.</p>}
          </>
        )}
        {action === "invite-lead" && <p>The invited Google account can activate this role within seven days.</p>}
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
        <button className="primary" disabled={busy || (action==="coordinator" && !faculty) || (action==="invite-staff" && role!=="student" && !scopeChoices?.length)}>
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
  open: (s: string, target?: Row) => void;
  token: string;
}) {
  const [leads, setLeads] = useState<Page | null>(null);
  const [invites, setInvites] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, retry] = useState(0);
  const path = (section: string, cursor = "") => "console/" + section + "?" +
    new URLSearchParams({club:String(row.id),cursor});
  useEffect(() => {
    if (tab !== "clubs" || row.status === "archived") return;
    let current = true;
    Promise.all([api<Page>(path("leads"),token),api<Page>(path("club-invites"),token)])
      .then(([assigned,pending]) => { if (current) { setLeads(assigned); setInvites(pending); } })
      .catch(err => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [row.id, row.status, tab, token, attempt]);
  async function more(section: string, page: Page, setPage: (value: Page)=>void) {
    if (!page.next || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await api<Page>(path(section,page.next),token);
      setPage({items:[...page.items,...next.items],next:next.next});
    } catch (err) { setError((err as Error).message); }
    finally { setLoadingMore(false); }
  }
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
          <p>{row.members} members</p>
          {error && <p role="alert">{error} <button onClick={()=>{setError("");retry(attempt+1);}}>Retry</button></p>}
          {!error && (!leads || !invites) && <p role="status">Loading club leads and invitations…</p>}
          <h3>Club leads</h3>
          {leads?.items.map(x => <div className="row" key={x.id}>
            <span>{x.name} · {x.email}</span>
            <button onClick={()=>open("remove-lead",x)}>Remove club leadership</button>
          </div>)}
          {leads?.items.length===0 && <p>No leads assigned.</p>}
          {leads?.next && <button disabled={loadingMore} onClick={()=>void more("leads",leads,setLeads)}>More leads</button>}
          <h3>Club lead invitations</h3>
          {invites?.items.map(x => <div className="row" key={x.id}>
            <span>{x.email} · <Pill value={String(x.state)} /></span>
            {x.state==="pending" && <button onClick={()=>open("revoke",x)}>Revoke invite</button>}
          </div>)}
          {invites?.items.length===0 && <p>No invitations.</p>}
          {invites?.next && <button disabled={loadingMore} onClick={()=>void more("club-invites",invites,setInvites)}>More invitations</button>}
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
  const { pathname, search } = useLocation();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
const section =
    pathname.replace(/^\/admin\/?/, "").replace(/\/$/, "") || "dashboard";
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
  useEffect(() => {
    const existing = sessionStorage.getItem("campus-admin-session");
    api<Session>("session", existing ?? "", existing ? undefined : {})
      .then((s) => {
        sessionStorage.setItem("campus-admin-session", s.token);
        setSession(s);
      })
      .catch((e) => {
        setError(e.message);

      });
  }, []);
  useEffect(() => {
    if (!session) return;
    const timeout = setTimeout(
      () => {
        setSession(null);


        setError("Your console session expired.");
      },
      Math.max(0, Date.parse(session.expires) - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [session]);
  return (
    <div className="shell">
      <aside>
        <Link className="brand" to="/admin/">
          <i />
          CampusEvent
        </Link>
        <nav aria-label="Admin navigation">
          {groups.map(([group, ...links]) => (
            <div key={group}>
              <h2>{group}</h2>
              {links.filter(p => p !== "Insights" || session?.sample).map((p) => (
                <Link
                  aria-current={title === p ? "page" : undefined}
                  key={p}
                  to={href(p)}
                >
                  {p}
                </Link>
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
      {session ? <ConsolePage key={pathname + search} session={session} section={section} title={title} group={group} /> :
        <main>{error ? <p role="alert">{error} <a href="/signin" onClick={() => sessionStorage.removeItem("campus-admin-session")}>Sign in</a></p> : <p role="status">Opening admin console…</p>}</main>}
    </div>
  );
}

function ConsolePage({session, section, title, group}: {session: Session; section: string; title: string; group?: string}) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const panel = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  const clubSelection = useRef(sessionStorage.getItem("campus-admin-club"));
  const [clubId, setClubId] = useState(clubSelection.current);
  const [actionTarget,setActionTarget] = useState<Row>();
  const [error, setError] = useState(""),
    [dashboard, setDashboard] = useState<Dashboard | null>(null),
    [rows, setRows] = useState<Row[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [selected, setSelected] = useState<Row | null>(null),
    [action, setAction] = useState(""),
    [filter, setFilter] = useState(params.get("filter") || "all"),
    [search, setSearch] = useState(params.get("q") || ""),
    [version, refresh] = useState(0),
    [busy, setBusy] = useState(true),
    [notice, setNotice] = useState("");
  const [tab, setTab] = useState(
    section === "people"
      ? ["students", "invites", "deletions"].find(
          (x) => x === params.get("tab"),
        ) || "staff"
      : section === "audit-log"
        ? "audit"
        : section,
  );
  const listed = ["clubs", "people"].includes(section);
  const query = (next = "") =>
    "console/" +
    tab +
    "?" +
    new URLSearchParams({ filter, q: search, cursor: next });
  useEffect(() => {
    if (!session) return;
    let current = true;
    generation.current++;
    setError("");
    setBusy(true);
    setRows([]);
    setCursor(null);
    setSelected(null);
    setAction(section==="people"&&params.has("venue")&&!version?"invite-staff":"");
    (async () => {
      if (section === "dashboard") {
        const data = await api<Dashboard>("console/dashboard", session.token);
        if (current) setDashboard(data);
      } else if (listed) {
        const data = await api<Page>(query(), session.token);
        if (!current) return;
        const wanted = clubSelection.current;
        if (tab === "clubs" && wanted && !data.items.some(item=>String(item.id)===wanted)) {
          const match = await api<Page>(query()+"&id="+encodeURIComponent(wanted), session.token);
          if (!current) return;
          if (match.items[0]) data.items.unshift(match.items[0]);
        }
        setRows(data.items);
        setCursor(data.next);
        if (tab === "clubs") setClubId(String((data.items.find(row=>String(row.id)===wanted) ?? data.items[0])?.id ?? ""));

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
      generation.current++;
    };
  }, [session, tab, search, filter, version]);
  async function more() {
    if (!session || !cursor) return;
    const requestGeneration = generation.current;
    setBusy(true);
    try {
      const p = await api<Page>(query(cursor), session.token);
      if (requestGeneration !== generation.current) return;
      setRows(current=>[...current,...p.items.filter(item=>!current.some(row=>row.id===item.id))]);
      setCursor(p.next);
    } catch (e) {
      if (requestGeneration === generation.current) setError((e as Error).message);
    } finally {
      if (requestGeneration === generation.current) setBusy(false);
    }
  }
  const active = tab === "clubs" ? rows.find(row=>String(row.id)===clubId) ?? null : selected;
  const selectClub = (row: Row) => {
    const id=String(row.id);
    clubSelection.current=id;
    sessionStorage.setItem("campus-admin-club",id);
    setClubId(id);
    setAction("");
    if (matchMedia("(max-width: 900px)").matches) {
      panel.current?.focus({preventScroll:true});
      panel.current?.scrollIntoView({block:"start"});
    }
  };
  const doOpen = (key: string, target?: Row) => {
    setActionTarget(target);
    setNotice("");
    setAction(key);
  };
  return (
      <main>
        {section !== "insights" && <>
        <header>
          <form action="/admin/people" onSubmit={event => {
            event.preventDefault();
            const query = new FormData(event.currentTarget).get("q");
            navigate("/admin/people?" + new URLSearchParams({tab: "students", q: String(query ?? "")}));
          }}>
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
              {section === "clubs" ? "+ Add club" : "+ Invite a person"}
            </button>
          )}
        </div>
        </>}
        {section === "insights" && (session.sample
          ? <Insights />
          : <p>Production insights are unavailable.</p>)}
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
                            "Faculty coordinator",
                            "Club leads",
                            "Members",
                            "Status",
                          ]
                        : tab === "staff"
                          ? ["Name", "Role", "Scope", "Status"]
                          : tab === "students"
                            ? ["Name", "Email", "Department", "Year", "Status"]
                            : tab === "invites"
                              ? ["Email", "Role", "Scope", "Status"]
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
                      <tr key={r.id}
                        className={tab==="clubs" ? (active?.id===r.id ? "club-row is-selected" : "club-row") : undefined}
                        onClick={tab==="clubs" ? ()=>selectClub(r) : undefined}>

                        <td>
                          {["clubs", "staff", "students", "invites"].includes(
                            tab,
                          ) ? (
                            <button
                              className="pick"
                              aria-pressed={tab==="clubs" ? active?.id===r.id : undefined}
                              aria-controls={tab==="clubs" ? "club-management" : undefined}
                              onClick={event => {
                                if (tab==="clubs") {
                                  event.stopPropagation();
                                  selectClub(r);
                                  return;
                                }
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
                            <td>{r.coordinator === "Unassigned" ? "No faculty coordinator" : r.coordinator}</td>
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
                            <td>{r.department || "—"}</td>
                            <td>{r.year || "—"}</td>
                            <td>{r.active ? "Active" : "Suspended"}</td>
                          </>
                        ) : tab === "invites" ? (
                          <>
                            <td>{names[r.role] || "Club lead"}</td>
                            <td>{r.scope}</td>
                            <td>{r.state==="expired" ? "Expired" : "Pending"}</td>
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
                {!busy && error && <button onClick={()=>refresh(current=>current+1)}>Retry list</button>}
                {!busy && !error && !rows.length && <p>No matching records.</p>}
                {cursor && (
                  <button disabled={busy} onClick={() => void more()}>
                    Load more
                  </button>
                )}
              </section>
              <div className="stack" ref={panel} id={tab==="clubs" ? "club-management" : undefined}
                tabIndex={tab==="clubs" ? -1 : undefined} aria-label={tab==="clubs" ? "Club management" : undefined}>
                {action ? (
                  <Form
                    key={action + active?.id + actionTarget?.id}
                    action={action}
                    adminToken={session.token}
                    row={actionTarget ?? active}
                    clubId={tab==="clubs" ? String(active?.id ?? "") : undefined}
                    close={() => setAction("")}
                    save={async (x) => {
                      await api("console/actions", session.token, x);
                      if (x.action === "coordinator") {
                        try { localStorage.setItem(coordinatorChangeSignal, crypto.randomUUID()); } catch { /* Focus and polling still refresh workflow. */ }
                      }
                      setNotice("Change saved.");
                      setAction("");
                      refresh(current=>current+1);
                    }}
                  />
                ) : active ? (
                  <Detail
                    key={tab+":"+active.id+":"+version}
                    row={active}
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
          !["dashboard", "insights", "mentors", "chains"].includes(section) &&
          !["settings","venues-resources","audit-log","bookings","moderation"].includes(section) && (
            <section>
              <h2>Coming next</h2>
              {section === "certificates" && (
                <p>
                  Certificate issuance is on hold with attendance verification.
                </p>
              )}
              {section === "venues-resources" && (
                <Link to="/admin/chains">Manage existing approval chains</Link>
              )}
              {section === "settings" && (
                <Link to="/admin/mentors">Manage mentor assignments</Link>
              )}
            </section>
          )}
      </main>
  );
}

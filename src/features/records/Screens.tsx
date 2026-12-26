import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Badge, Card, Modal } from "../../components/ui";
import { clubs } from "../../data/communityFixtures";
import { certificates } from "../../data/fixtures";
import { sharedMode } from "../../services/shared/runtime";
import {
  assign,
  choices,
  consent,
  record,
  roster,
  acknowledge,
  type Item,
} from "./service";
import { studentName, studentRecordDate } from "../student/presentation";
import "./records.css";

function useRead<T>(key: string, read: () => Promise<T>) {
  const [state, set] = useState<{ key: string; value?: T; error?: string }>();
  useEffect(() => {
    let active = true;
    read()
      .then((value) => active && set({ key, value }))
      .catch((e) => active && set({ key, error: e.message }));
    return () => {
      active = false;
    };
  }, [key]);
  return state?.key === key ? state : { key };
}
function useAction() {
  const [error, setError] = useState(""),
    [version, reload] = useState(0),
    [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      reload((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { error, version, busy, run };
}
function Status({ error }: { error?: string }) {
  return error ? <p role="alert">{error}</p> : <p role="status">Loading…</p>;
}
function Mark({ name }: { name: string }) {
  return (
    <span className="record-avatar">
      {name
        .split(" ")
        .map((w) => w[0])
        .slice(0, 2)
        .join("")}
    </span>
  );
}
const hours = (n: number) => Math.round((n / 60) * 10) / 10 + " h";
function Chip({
  title,
  selected,
  onClick,
}: {
  title: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={"chip " + (selected ? "selected" : "")}
      aria-pressed={selected}
      onClick={onClick}
    >
      {title}
    </button>
  );
}
export function Assignments() {
  const [assigned, tab] = useState(false),
    [after, page] = useState(""),
    [mentorAfter, mp] = useState(""),
    [selected, select] = useState<string[]>([]),
    [mentor, pick] = useState(""),
    [notice, say] = useState("");
  const action = useAction(),
    result = useRead(
      [assigned, after, mentorAfter, action.version].join(":"),
      () => choices(assigned, after, mentorAfter),
    ),
    v = result.value;
  return (
    <section className="records">
      <div className="faculty-chips">
        {["Unassigned", "Assigned"].map((s, i) => (
          <Chip
            key={s}
            title={s}
            selected={assigned === !!i}
            onClick={() => {
              tab(!!i);
              page("");
              select([]);
              say("");
            }}
          />
        ))}
      </div>
      {v ? (
        <>
          <Card>
            <label>
              Faculty mentor
              <select
                value={mentor || v.mentors[0]?.id || ""}
                onChange={(e) => pick(e.target.value)}
              >
                {v.mentors.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            {(v.mentorNext || mentorAfter) && (
              <button
                onClick={() => {
                  mp(v.mentorNext || "");
                  pick("");
                }}
              >
                More mentors
              </button>
            )}
          </Card>
          <Card>
            <h2>Students</h2>
            {v.students.map((s) => (
              <label className="record-line" key={s.id}>
                <span>
                  {s.name}
                  {s.mentor && (
                    <small>
                      Current mentor ·{" "}
                      {v.mentors.find((m) => m.id === s.mentor)?.name ??
                        s.mentor}
                    </small>
                  )}
                </span>
                <input
                  type="checkbox"
                  checked={selected.includes(s.id)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...selected, s.id]
                        : selected.filter((id) => id !== s.id),
                    )
                  }
                />
              </label>
            ))}
            {!v.students.length && <p>No students in this group.</p>}
          </Card>
          <button
            className="button"
            disabled={!selected.length || !v.mentors.length || action.busy}
            onClick={() =>
              action.run(async () => {
                await assign(selected, mentor || v.mentors[0].id);
                select([]);
                say("Mentor assignment saved.");
              })
            }
          >
            Assign selected students
          </button>
          {v.next && (
            <button
              onClick={() => {
                page(v.next!);
                select([]);
              }}
            >
              Next students
            </button>
          )}
          {after && (
            <button
              onClick={() => {
                page("");
                select([]);
              }}
            >
              First page
            </button>
          )}
        </>
      ) : (
        <Status error={result.error} />
      )}
      {notice && <p role="status">{notice}</p>}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}
export function MentorList() {
  const [filter, tab] = useState("All"),
    [search, find] = useState(""),
    [after, page] = useState("");
  const result = useRead(JSON.stringify([filter, search, after]), () =>
      roster(filter, search, after),
    ),
    v = result.value;
  return (
    <section className="records">
      <strong>{v?.total ?? "…"} students</strong>
      <input
        type="search"
        aria-label="Search by name or USN"
        placeholder="Search by name or USN"
        value={search}
        onChange={(e) => {
          find(e.target.value);
          page("");
        }}
      />
      {v && v.pending > 0 && (
        <button
          className="record-review"
          onClick={() => {
            tab("To confirm");
            page("");
          }}
        >
          {v.pending} attendance records to confirm <b>Review</b>
        </button>
      )}
      {sharedMode && (
        <small>Verified hours: 0 · Attendance coming later.</small>
      )}
      <div className="faculty-chips">
        {["All", "Active", "To confirm", "No activity"].map((s) => (
          <Chip
            key={s}
            title={v ? s + " " + v.counts[s] : s}
            selected={s === filter}
            onClick={() => {
              tab(s);
              page("");
            }}
          />
        ))}
      </div>
      {v ? (
        <>
          {v.rows.map((r) => (
            <Link
              className="record-person"
              to={"/workflow/mentees/" + r.id}
              key={r.id}
            >
              <Mark name={r.name} />
              <span>
                <strong>{r.name}</strong>
                <small>
                  {r.usn} · {r.events} events · {hours(r.minutes ?? 0)} verified
                </small>
              </span>
              <Badge
                tone={r.pending ? "amber" : r.events ? "green" : "neutral"}
              >
                {r.pending
                  ? r.pending + " to confirm"
                  : r.events
                    ? "On track"
                    : "No activity"}
              </Badge>
            </Link>
          ))}
          {!v.rows.length && <Card>No mentees match this view.</Card>}
          {v.next && (
            <button onClick={() => page(v.next!)}>Next students</button>
          )}
          {after && <button onClick={() => page("")}>First page</button>}
        </>
      ) : (
        <Status error={result.error} />
      )}
    </section>
  );
}
function Activity({ rows, studentPolish = false }: { rows: Item[]; studentPolish?: boolean }) {
  return (
    <>
      {rows.length ? (
        rows.map((r) => (
          <div
            className="record-line"
            key={[r.resultId ?? r.event_id, r.kind, r.status].join("|")}
          >
            <div>
              <b>{r.title}</b>
              <small>
                {r.kind} · {studentPolish ? studentRecordDate(r.day) : r.day || "Date unavailable"}
                {r.minutes !== undefined ? " · " + hours(r.minutes) : ""}
              </small>
            </div>
            <Badge
              tone={
                [
                  "Mentor acknowledged",
                  "Faculty confirmed",
                  "Accepted",
                ].includes(r.status)
                  ? "green"
                  : "indigo"
              }
            >
              {r.status}
            </Badge>
          </div>
        ))
      ) : (
        <p>{studentPolish ? "No activity yet. Register for events or volunteer to build your record." : "No activity in this view."}</p>
      )}
    </>
  );
}
function Shares({ inSheet = false, onChange }: { inSheet?: boolean; onChange?: () => void } = {}) {
  const [club, pick] = useState(clubs[0]?.id ?? "");
  const a = useAction(),
    v = useRead(club + a.version, () => consent(club));
  const fields = <>
      <label>
        Club
        <select value={club} onChange={(e) => pick(e.target.value)}>
          {clubs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {v.value !== undefined ? (
        <label className="record-line">
          Allow this club’s leads to view my summary
          <input
            type="checkbox"
            checked={v.value}
            disabled={a.busy}
            onChange={(e) => {
              const on = e.target.checked;
              void a.run(async () => { await consent(club, on); onChange?.(); });
            }}
          />
        </label>
      ) : (
        <Status error={v.error} />
      )}{" "}
      {v.value && (
        <p>
          Share this link with your club lead:{" "}
          <Link
            to={
              "/record?student=" +
              encodeURIComponent(sharedMode ? sharedUser() : demoUser()) +
              "&club=" +
              encodeURIComponent(club)
            }
          >
            Shared record
          </Link>
        </p>
      )}
      {a.error && <p role="alert">{a.error}</p>}
    </>;
  return inSheet ? <div className="records student-record-fields">{fields}</div> : (
    <details className="card">
      <summary>Share my record with a club</summary>
      {fields}
    </details>
  );
}

function StudentProfileRows() {
  const [open, setOpen] = useState<"certificates"|"sharing"|null>(null);
  const [version, refresh] = useState(0);
  const clubIds = clubs.map(club => club.id);
  const sharing = useRead(JSON.stringify([clubIds,version]), async () => {
    for (const id of clubIds) if (await consent(id)) return true;
    return false;
  });
  const summary = sharing.error ? "Status unavailable" : sharing.value === undefined ? "Checking…" :
    sharing.value ? "Shared" : "Not shared";
  const title = open === "certificates" ? "Certificates" : "Share my record with a club";
  return <>
    <button type="button" className="card student-profile-row" aria-haspopup="dialog" onClick={() => setOpen("certificates")}>
      <span><b>Certificates</b><small>None yet</small></span><ChevronRight size={18} aria-hidden="true"/>
    </button>
    <button type="button" className="card student-profile-row" aria-haspopup="dialog" onClick={() => setOpen("sharing")}>
      <span><b>Share my record with a club</b><small>{summary}</small></span><ChevronRight size={18} aria-hidden="true"/>
    </button>
    {open && <Modal close={() => setOpen(null)} overlay={{title,sheet:true,body:
      open === "certificates" ? <p>No certificates yet.</p> :
        clubIds.length ? <Shares inSheet onChange={() => refresh(value=>value+1)}/> : <p>No clubs are available for sharing yet.</p>
    }}/>}
  </>;
}
import { session } from "../../services/shared/runtime";
import { demoWorkspace } from "../../services/demo/workspaceSession";
const sharedUser = () => session?.user.id ?? "",
  demoUser = () => demoWorkspace.read().userId;
export function Contribution({
  mentor = false,
  full = false,
  studentPolish = false,
}: {
  mentor?: boolean;
  full?: boolean;
  studentPolish?: boolean;
}) {
  const { id } = useParams(),
    [q] = useSearchParams(),
    student = mentor ? (id ?? "") : (q.get("student") ?? ""),
    club = q.get("club") ?? "",
    [filter, tab] = useState("All"),
    [semester, setSem] = useState(""),
    [after, page] = useState(""),
    a = useAction();
  const res = useRead(
      JSON.stringify([student, club, filter, semester, after, a.version]),
      () => record(student, filter, semester, after, club),
    ),
    v = res.value;
  if (!v)
    return (
      <div className="records">
        <Status error={res.error} />
      </div>
    );
  const own = !mentor && !student,
    polish = own && studentPolish,
    name = polish ? studentName(v.name) : v.name,
    link = mentor
      ? "/workflow/mentees/" + encodeURIComponent(v.id) + "/record"
      : "/record",
    year = new Date().getFullYear();
  return (
    <section className="records">
      {!mentor && <h1>{full ? "Contribution record" : "Profile"}</h1>}
      {full ? (
        <>
          <Link to={mentor ? "/workflow/mentees/" + v.id : "/profile"}>
            Back to profile
          </Link>
          <h2>{name}</h2>
          <div className="faculty-chips">
            {["All", "Volunteering", "Registered", "Organised"].map((s) => (
              <Chip
                key={s}
                title={s}
                selected={filter === s}
                onClick={() => {
                  tab(s);
                  page("");
                }}
              />
            ))}
          </div>
          <label>
            Semester
            <select
              value={semester}
              onChange={(e) => {
                setSem(e.target.value);
                page("");
              }}
            >
              <option value="">All semesters</option>
              {v.semesters ? v.semesters.map(s=><option key={s.id} value={s.id}>{s.name}</option>) : Array.from({ length: 10 }, (_, i) => year + 1 - i).flatMap((y) =>
                ["01", "07"].map((m) => (
                  <option key={y + m} value={y + "-" + m + "-01"}>
                    {y} · {m === "01" ? "Jan–Jun" : "Jul–Dec"}
                  </option>
                )),
              )}
            </select>
          </label>
          <Card>
            <Activity rows={v.rows} studentPolish={polish} />
          </Card>
          {v.next && (
            <button onClick={() => page(v.next!)}>Next activity</button>
          )}
          {after && <button onClick={() => page("")}>First page</button>}
        </>
      ) : (
        <>
          {mentor && <Link to="/workflow/mentees">‹ Mentees</Link>}
          <Card>
            <div className="record-person">
              <Mark name={name} />
              <div>
                <h2>{name}</h2>
                <small>
                  {v.usn && v.usn + " · "}Year {v.year}
                  {!polish && v.department ? " · " + v.department : ""}
                </small>
                {polish && v.department && <small>{v.department}</small>}
              </div>
            </div>
            {own && (
              <div className="record-line">
                <span>Your mentor</span>
                {polish && !v.mentor ? <span className="muted">Not assigned yet</span> :
                  <b>{v.mentor ? (polish ? studentName(v.mentor) : v.mentor) : "Unassigned"}</b>}
              </div>
            )}
            {polish && v.studentProfile && (
              <>
                <div className="record-line"><span>College email</span><strong>{v.studentProfile.email}</strong></div>
                {v.studentProfile.phone && <div className="record-line"><span>Phone</span><strong>{v.studentProfile.phone}</strong></div>}
                {v.studentProfile.requestedMentor && !v.mentor &&
                  <div className="record-line"><span>Mentor preference</span><strong>{v.studentProfile.requestedMentor} (pending verification)</strong></div>}
                <a href="/auth/profile?edit=1" className="button secondary">Edit student profile</a>
              </>
            )}
          </Card>
          <div
            className={
              "record-stats " + (mentor ? "mentor-stats" : "student-stats")
            }
          >
            {[
              [hours(v.minutes), "Verified"],
              [v.events, "Events"],
              ...(mentor
                ? [
                    [
                      v.attendanceRate === undefined
                        ? "—"
                        : v.attendanceRate + "%",
                      "Attendance rate",
                    ],
                    [v.pending?.length ?? 0, "To confirm"],
                  ]
                : [[v.points, "Points"]]),
            ].map(([n, l]) => (
              <Card key={l}>
                <strong>{n}</strong>
                <small>{l}</small>
              </Card>
            ))}
          </div>
          {mentor && (
            <Card>
              <h2>To confirm</h2>
              {v.pending?.length ? (
                v.pending.map((r) => (
                  <div key={r.resultId ?? r.event_id}>
                    <p>
                      {r.title} · {hours(r.minutes ?? 0)} verified
                    </p>
                    <button
                      className="button secondary"
                      disabled={a.busy}
                      onClick={() =>
                        a.run(() => acknowledge(r.resultId!, v.id))
                      }
                    >
                      Confirm
                    </button>{" "}
                    <button
                      className="button"
                      disabled={a.busy}
                      onClick={() => a.run(() => acknowledge(r.event_id))}
                    >
                      Confirm all for this event
                    </button>
                  </div>
                ))
              ) : (
                <p>
                  {sharedMode
                    ? "Attendance coming later."
                    : "No results awaiting acknowledgment."}
                </p>
              )}
            </Card>
          )}
          <Card>
            <div className="record-line">
              <h2>{mentor ? "Recent activity" : "My activity"}</h2>
              <Link to={link}>View full record</Link>
            </div>
            <Activity rows={v.rows.slice(0, 4)} studentPolish={polish} />
          </Card>
          {own && (
            <>
              {sharedMode && (
                <small>
                  {polish ? "Hours are added after verified attendance." : "Attendance coming later. Verified hours and points are 0."}
                </small>
              )}
              {polish ? <StudentProfileRows /> : <>
              <details className="card">
                <summary>Certificates</summary>
                {sharedMode ? (
                  <p>Attendance coming later. No certificates yet.</p>
                ) : (
                  certificates.map((c) => (
                    <p key={c.id}>
                      {c.title} · {c.status}
                    </p>
                  ))
                )}
              </details>
              <Shares />
              </>}
              {sharedMode && (
                <Link to="/account/settings">Account settings</Link>
              )}
            </>
          )}
          <small>
            {mentor
              ? "Mentors see event summaries and verified time."
              : "Your assigned mentor can see your summary. Club leads need your permission."}
          </small>
        </>
      )}
      {a.error && <p role="alert">{a.error}</p>}
    </section>
  );
}

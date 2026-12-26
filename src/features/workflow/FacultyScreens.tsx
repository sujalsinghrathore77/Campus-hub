import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  Link,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { Badge, Card } from "../../components/ui";
import { attendance } from "../../services/attendance/service";
import { clubs, demoUsers } from "../../data/communityFixtures";
import { venues } from "../../data/fixtures";
import { addDays, hoursFor, todayIST } from "../bookings/bookingCalendar";
import {
  formatRange,
  formatTime,
  loadAvailability,
} from "../bookings/bookingService";
import { accountClient } from "../../services/account/client";
import { sharedMode, request } from "../../services/shared/runtime";
import {
  demoWorkspace,
  simulatedRoles,
} from "../../services/demo/workspaceSession";
import { scope, type WorkflowView } from "../../services/workflow/engine";
import { freshKey, useWorkflow, ist } from "./WorkflowScreens";
import { StaffSheet } from "./StaffChrome";
import type { ScheduleBlock } from "../../data/models";
import type { AvailabilityResponse } from "../../services/contracts/availability";
import { approvalVenues, assignmentHelp, facultyWithoutAssignments, freeIntervals, unassignedFaculty } from "./facultyCalendar";
import "./faculty.css";

export const pendingFor = (v: WorkflowView) =>
  v.requests.filter(
    (b) =>
      b.status === "pending" &&
      b.ownerId !== v.actor.id &&
      b.chain[b.step]?.role === v.actor.role && (!b.assignedReviewer || b.assignedReviewer===v.actor.id) &&
      scope(v.actor, b),
  );
const dateLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date + "T12:00:00+05:30").toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    ...options,
  });
function useDay(venue: string, date: string, clock: string) {
  const [result, set] = useState<{
    key: string;
    blocks: ScheduleBlock[];
    hours?: AvailabilityResponse["hours"];
    error?: string;
  }>();
  const [attempt,setAttempt]=useState(0);
  const key = venue + "/" + date;
  const demoClock=sharedMode ? null : clock;
  useEffect(() => {
    if(!venue || !date) return;
    let active = true;
    let controller:AbortController|undefined;
    async function load() {
      if(controller) return;
      controller=new AbortController();
      const timeout=AbortSignal.timeout(8_000);
      try {
        if(demoClock!==null) {
          const result=await loadAvailability(venue,date,Date.parse(demoClock));
          if(active) set({key,blocks:result.blocks});
        } else {
          const result=await request<AvailabilityResponse>("/api/bookings/availability?"+new URLSearchParams({venueId:venue,date}),
            undefined,false,AbortSignal.any([controller.signal,timeout]));
          if(active) set({key,blocks:result.blocks,hours:result.hours});
        }
      } catch(error) {
        if(active) set({key,blocks:[],error:timeout.aborted?"Availability took too long to load.":(error as Error).message});
      } finally {
        controller=undefined;
      }
    }
    void load();
    const events=demoClock===null ? ["focus","campusevent:booking-write"] : [];
    for(const event of events) window.addEventListener(event,load);
    const timer=demoClock===null ? window.setInterval(()=>{if(!document.hidden) void load();},30_000) : undefined;
    return () => {
      active = false;
      controller?.abort();
      clearInterval(timer);
      for(const event of events) window.removeEventListener(event,load);
    };
  }, [key,venue,date,demoClock,attempt]);
  return {day:result?.key===key ? result : undefined,retry:()=>{set(undefined);setAttempt(n=>n+1);}};
}
function FacultyVenueChips({options,venue,select}:{options:{id:string;name:string}[];venue:string;select:(id:string)=>void}) {
  const strip=useRef<HTMLDivElement>(null);
  const [scroll,setScroll]=useState({previous:false,next:false});
  const measure=()=>{
    const el=strip.current;
    if(el) setScroll({previous:el.scrollLeft>2,next:el.scrollLeft+el.clientWidth<el.scrollWidth-2});
  };
  useEffect(()=>{
    if(!strip.current) return;
    const observer=new ResizeObserver(measure);
    observer.observe(strip.current);
    measure();
    return ()=>observer.disconnect();
  },[options.length]);
  const move=(direction:number)=>strip.current?.scrollBy({left:direction*(strip.current.clientWidth-28),behavior:"smooth"});
  const chips=<div ref={strip} onScroll={measure} className="faculty-chips" role="group" aria-label="Venues">
      {options.map(x=><button type="button" key={x.id} className={"chip "+(x.id===venue?"selected":"")}
        aria-pressed={x.id===venue} onClick={()=>select(x.id)}>{x.name}</button>)}
    </div>;
  if(!sharedMode) return chips;
  return <div className="faculty-venue-scroll">{chips}
    {(scroll.previous||scroll.next)&&<div className="faculty-venue-arrows">
      {scroll.previous&&<button className="icon-button" aria-label="Show earlier venues" onClick={()=>move(-1)}><ChevronLeft size={16}/></button>}
      {scroll.next&&<button className="icon-button" aria-label="Show more venues" onClick={()=>move(1)}><ChevronRight size={16}/></button>}
    </div>}
  </div>;
}
export function FacultyCalendar() {
  const v = useWorkflow().view!;
  const firstPending = pendingFor(v)
    .filter((b) => b.date >= v.window.min && b.date <= v.window.max)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)[0];
  const options=sharedMode ? v.venues : venues;
  const [selectedVenue, setVenue] = useState(
      firstPending?.venueId ?? options[0]?.id ?? "",
    ),
    [date, setDate] = useState(firstPending?.date ?? v.window.min);
  const venue=options.find(x=>x.id===selectedVenue)?.id??options[0]?.id??"";
  const {day,retry} = useDay(venue, date, v.serverTime),
    requests = pendingFor(v).filter(
      (b) => b.venueId === venue && b.date === date,
    );
  const hours = day?.hours ?? v.venues.find((x) => x.id === venue)?.hours ?? hoursFor(venue),
    start = Math.min(hours.opens, ...(day?.blocks ?? []).map((b) => b.start)),
    end = Math.max(hours.closes, ...(day?.blocks ?? []).map((b) => b.end));
  return (
    <section className={"workflow-body faculty"+(sharedMode?" faculty-live-calendar":"")}>
      <div className="faculty-calendar-head">
        {!sharedMode && <div>
          <Badge>
            {v.actor.role === "hod" ? "HOD" : "Faculty coordinator"}
          </Badge>
          <h1>Calendar</h1>
        </div>}
        <Link
          className="button"
          to={"/workflow/book?" + new URLSearchParams({ venue, date })}
        >
          {sharedMode?"+ Book a venue":"+ Book venue"}
        </Link>
      </div>
      {sharedMode&&facultyWithoutAssignments(v)&&<Card><p>{unassignedFaculty}</p></Card>}
      {!venue&&sharedMode ? <Card><p>No venues are available in your booking scope.</p></Card> : <>
      <FacultyVenueChips options={options} venue={venue} select={setVenue}/>
      <label>
        Choose date
        <input
          type="date"
          min={v.window.min}
          max={v.window.max}
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
      </label>
      <div className="faculty-week">
        <button
          aria-label="Previous week"
          disabled={date <= v.window.min}
          onClick={() =>
            setDate(
              addDays(date, -7) < v.window.min
                ? v.window.min
                : addDays(date, -7),
            )
          }
        >
          ‹
        </button>
        {[-2, -1, 0, 1, 2].map((n) => {
          const d = addDays(date, n);
          return (
            <button
              key={d}
              disabled={d < v.window.min || d > v.window.max}
              aria-pressed={!n}
              onClick={() => setDate(d)}
            >
              {dateLabel(d, { weekday: "short" })}
              <b>{Number(d.slice(-2))}</b>
            </button>
          );
        })}
        <button
          aria-label="Next week"
          disabled={date >= v.window.max}
          onClick={() =>
            setDate(
              addDays(date, 7) > v.window.max ? v.window.max : addDays(date, 7),
            )
          }
        >
          ›
        </button>
      </div>
      {day?.error ? (
        <Card><p role="alert">{day.error}</p>{sharedMode&&<button className="button secondary" onClick={retry}>Try again</button>}</Card>
      ) : !day ? (
        sharedMode ? <Card className="faculty-availability-loading"><p role="status">Loading availability…</p>
          <div className="lead-booking-skeleton" aria-hidden="true"/></Card> : <p role="status">Loading availability…</p>
      ) : sharedMode && !day.blocks.length ? (
        <Card><p>No bookings for this venue on this day.</p>
          <p className="muted">Available during opening hours · {formatRange(hours.opens,hours.closes)} IST</p></Card>
      ) : (
        <section
          className="card faculty-timeline"
          aria-label="Day schedule, India Standard Time"
        >
          <div>
            {Array.from({ length: Math.ceil(end - start) + 1 }, (_, i) => (
              <small key={i}>{formatTime(start + i)}</small>
            ))}
          </div>
          <div className="faculty-track">
            {day.blocks.map((b, i) => {
              const waiting = requests.find(
                (r) => r.start === b.start && r.end === b.end,
              );
              return (
                <div
                  key={i}
                  className={
                    "faculty-period " + (waiting ? "awaiting" : b.kind)
                  }
                  style={{
                    top: ((b.start - start) / (end - start)) * 100 + "%",
                    height: ((b.end - b.start) / (end - start)) * 100 + "%",
                  }}
                >
                  <b>
                    {waiting
                      ? waiting.eventName + " · waiting on you"
                      : (b.kind === "booked"
                          ? "Confirmed"
                          : b.kind === "blocked"
                            ? "Blocked"
                            : "Held") +
                        " · " +
                        b.label.replace(/^(Held|Blocked|Confirmed) · /i, "")}
                  </b>{" "}
                  {formatRange(b.start, b.end)}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {sharedMode ? <>
        <ul className="faculty-legend" aria-label="Availability legend">
          <li data-kind="free">Available</li><li data-kind="held">Held · pending approval</li>
          <li data-kind="booked">Confirmed · reserved</li><li data-kind="blocked">Blocked · official event or exam</li>
        </ul>
        <small>Times in IST</small>
        {day && !day.error && !!day.blocks.length && <ul className="faculty-day-details" aria-label="Time slots">
          {[...freeIntervals(hours,day.blocks).map(slot=>({...slot,kind:"free",label:"Available"})),
            ...day.blocks.map(slot=>({...slot,label:slot.kind==="held"?"Held":slot.kind==="booked"?"Confirmed":slot.label}))
          ].sort((a,b)=>a.start-b.start).map((slot,i)=><li key={i} data-kind={slot.kind}>
            <strong>{slot.label}</strong><span>{formatRange(slot.start,slot.end)}</span>
          </li>)}
        </ul>}
      </> : <small>
        Held – pending approval · Confirmed – reserved · Blocked – official
        event or exam · Times in IST
      </small>}
      <Card>
        <h2>
          {requests.length} {requests.length === 1 ? "request" : "requests"}{" "}
          waiting on you
        </h2>
        {requests.map((b) => (
          <Link key={b.id} to={"/workflow/requests/" + b.id}>
            Review {b.eventName}
          </Link>
        ))}
        {!requests.length && <p>No reviews for this venue on this day.</p>}
      </Card>
      </>}
    </section>
  );
}
function decimal(value: string) {
  const [h, m] = value.split(":").map(Number);
  return h + m / 60;
}
export function FacultyBook() {
  const { view, busy, run, error } = useWorkflow(),
    v = view!;
  const [params] = useSearchParams(),
    navigate = useNavigate();
  const [kind, type] = useState<"club" | "department">("club"),
    [club, setClub] = useState(clubs.find((c) => c.verified)?.id ?? "");
  const [venue, setVenue] = useState(
      v.venues.find((x) => x.id === params.get("venue"))?.id ??
        v.venues[0]?.id ??
        "",
    ),
    [date, setDate] = useState(params.get("date") || addDays(v.window.min, 1));
  const [start, from] = useState("10:00"),
    [end, to] = useState("12:00"),
    [saved, setSaved] = useState(""),
    [message, setMessage] = useState("");
  const {day,retry} = useDay(venue, date, v.serverTime),
    selected = v.venues.find((x) => x.id === venue),
    s = decimal(start),
    e = decimal(end),
    h = selected?.hours ?? hoursFor(venue);
  const valid =
    date >= v.window.min &&
    date <= v.window.max &&
    s >= h.opens &&
    s < e &&
    e <= h.closes &&
    [s, e].every((x) => Number.isInteger((x - h.opens) / h.increment)) &&
    Date.parse(date + "T" + start + ":00+05:30") > Date.parse(v.serverTime);
  const available =
    day &&
    !day.error &&
    valid &&
    !day.blocks.some((b) => s < b.end && e > b.start);
  return (
    <form
      className="workflow-body faculty"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!available) {
          setMessage("Choose a free slot within the booking window.");
          return;
        }
        const f = new FormData(event.currentTarget);
        const id = await run({
          kind: "submit",
          key: freshKey(),
          bookFor: kind,
          clubId: kind === "club" ? club : "",
          venueId: venue,
          date,
          start: s,
          end: e,
          eventName: String(f.get("name")),
          purpose: String(f.get("purpose")),
          attendees: Number(f.get("count")),
          recruit: false,
        });
        if (id) setSaved(id);
      }}
    >
      <Card>
        <span>Book for</span>
        <div className="faculty-chips">
          {(["club", "department"] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={"chip " + (kind === k ? "selected" : "")}
              aria-pressed={kind === k}
              onClick={() => type(k)}
            >
              {k === "club" ? "Club event" : "Department event"}
            </button>
          ))}
        </div>
        {kind === "club" ? (
          <label>
            Verified club
            <select
              required
              value={club}
              onChange={(e) => setClub(e.target.value)}
            >
              {clubs
                .filter((c) => c.verified)
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        ) : (
          <p>{selected?.department} department</p>
        )}
      </Card>
      <label>
        Event name
        <input name="name" minLength={3} maxLength={100} required />
      </label>
      <label>
        Venue
        <select
          required
          value={venue}
          onChange={(e) => setVenue(e.target.value)}
        >
          {v.venues.map((x) => (
            <option value={x.id} key={x.id}>
              {x.name} · {x.capacity} seats
            </option>
          ))}
        </select>
      </label>
      <label>
        Date
        <input
          required
          type="date"
          value={date}
          min={v.window.min}
          max={v.window.max}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <div className="faculty-pair">
        {(
          [
            ["Start", start, from],
            ["End", end, to],
          ] as const
        ).map(([label, value, set]) => (
          <label key={label}>
            {label} time (IST)
            <input
              required
              type="time"
              step={h.increment * 3600}
              value={value}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        ))}
      </div>
      <div aria-live="polite">
        Availability{" "}
        <Badge tone={available ? "green" : "amber"}>
          {day?.error ||
            (!day
              ? "Checking…"
              : available
                ? "Free"
                : valid
                  ? "Unavailable"
                  : "Choose valid times")}
        </Badge>
      </div>
      {sharedMode&&day?.error&&<button type="button" className="button secondary" onClick={retry}>Try again</button>}
      <div className="faculty-pair">
        <label>
          Expected attendees
          <input
            name="count"
            type="number"
            required
            min={1}
            max={selected?.capacity}
          />
        </label>
        <label>
          Purpose
          <input name="purpose" required minLength={10} maxLength={600} />
        </label>
      </div>
      <Card>
        <h2>Approval route</h2>
        <p>
          Your own step is recorded as requested by you. Next:{" "}
          {selected?.steps
            .filter((x) => x.role !== v.actor.role)
            .map((x) => x.label)
            .join(", then ")}
          . The slot is held when you submit.
        </p>
      </Card>
      {(error || message) && <p role="alert">{error || message}</p>}
      <button className="button" disabled={busy}>
        Hold slot and request
      </button>
      {saved && (
        <StaffSheet
          title="Request sent, pending approval"
          close={() => navigate("/workflow/queue/history?tab=requested")}
        >
          <h2 tabIndex={-1}>Request sent, pending approval</h2>
          <Link className="button" to={"/workflow/requests/" + saved}>
            Open chain
          </Link>
        </StaffSheet>
      )}
    </form>
  );
}

type Row = {
  id: string;
  request: string;
  stamp: string;
  title: string;
  status: string;
  detail: string;
};
export function FacultyHistory() {
  const [params] = useSearchParams();
  const v = useWorkflow().view!,
    [tab, setTab] = useState(
      params.get("tab") === "requested" ? "requested" : "decisions",
    ),
    [cursor, page] = useState(""),
    [rows, setRows] = useState<Row[]>([]),
    [next, setNext] = useState<string | null>(null),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    fail("");
    const local = () => {
      const all: Row[] =
        tab === "decisions"
          ? v.audit
              .filter(
                (a) =>
                  a.actorId === v.actor.id &&
                  ["approve", "decline", "override"].includes(a.action),
              )
              .map((a) => ({
                id: a.id,
                request: a.requestId,
                title:
                  v.requests.find((b) => b.id === a.requestId)?.eventName ??
                  "Booking decision",
                stamp: a.occurredAt,
                status: a.action,
                detail: a.reason,
              }))
          : v.requests
              .filter((b) => b.ownerId === v.actor.id)
              .map((b) => ({
                id: b.id,
                request: b.id,
                title: b.eventName,
                stamp: b.createdAt,
                status: b.status,
                detail:
                  b.status === "pending"
                    ? (b.chain[b.step]?.label ?? "Awaiting assignment")
                    : "Review ended",
              }));
      const key = (r: Row) => r.stamp + "|" + r.id;
      const ordered = all
        .filter((r) => !cursor || key(r) < cursor)
        .sort((a, b) => key(b).localeCompare(key(a)));
      return {
        items: ordered.slice(0, 20),
        next: ordered.length > 20 ? key(ordered[19]) : null,
      };
    };
    (sharedMode
      ? request<{ items: Row[]; next: string | null }>(
          "/api/staff/history?" + new URLSearchParams({ tab, cursor }),
        )
      : Promise.resolve(local())
    )
      .then((r) => {
        if (active) {
          setRows((prev) =>
            cursor
              ? [
                  ...new Map(
                    [...prev, ...r.items].map((x) => [x.id, x]),
                  ).values(),
                ]
              : r.items,
          );
          setNext(r.next);
        }
      })
      .catch((e) => active && fail(e.message));
    return () => {
      active = false;
    };
  }, [tab, cursor, v]);
  return (
    <section className="workflow-body faculty">
      <div className="faculty-chips">
        {["decisions", "requested"].map((t) => (
          <button
            key={t}
            className={"chip " + (t === tab ? "selected" : "")}
            aria-pressed={t === tab}
            onClick={() => {
              if (t !== tab) {
                setRows([]);
                setNext(null);
                page("");
                setTab(t);
              }
            }}
          >
            {t === "decisions" ? "Decisions" : "Requested by me"}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : rows.length ? (
        rows.map((r) => (
          <Card key={r.id}>
            <Badge>{r.status}</Badge>
            <h2>{r.title}</h2>
            <p>
              {r.detail} · {ist(r.stamp)}
            </p>
            <Link to={"/workflow/requests/" + r.request}>Open chain</Link>
          </Card>
        ))
      ) : (
        <Card>
          {sharedMode && facultyWithoutAssignments(v) ? <p>{unassignedFaculty}</p> : tab === "decisions"
            ? "Your approvals and declines will appear here after you review a request."
            : "Venue requests you submit will appear here with their current approval step."}
        </Card>
      )}
      {next && (
        <button className="button secondary" onClick={() => page(next)}>
          Load more
        </button>
      )}
    </section>
  );
}

export function StaffProfile({
  role,
  view,
  mentees = 0,
}: {
  role: string;
  view?: WorkflowView | null;
  mentees?: number;
}) {
  const [decided, setDecided] = useState<number>();
  const [profile, set] = useState<{
      name: string;
      department: string;
      email: string;
    }>(),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    if (sharedMode)
      Promise.all([
        accountClient.profile(),
        request<{ count: number }>("/api/staff/decision-count"),
      ])
        .then(([p, d]) => {
          if (active) {
            set(p);
            setDecided(d.count);
          }
        })
        .catch((e) => active && fail(e.message));
    return () => {
      active = false;
    };
  }, []);
  const label = simulatedRoles.find((r) => r.id === role)?.label ?? role,
    name =
      profile?.name ??
      view?.actor.name ??
      demoUsers.find(
        (u) => u.id === "staff-department" && role === "department-reviewer",
      )?.name ??
      label;
  const month = todayIST(
    Date.parse(view?.serverTime ?? new Date().toISOString()),
  ).slice(0, 7);
  const [listCount, setCount] = useState(0);
  useEffect(() => {
    if (!sharedMode && role === "faculty") {
      try {
        setCount(
          attendance
            .load()
            .requests.filter((r) => r.kind === "list" && r.status === "sent")
            .length,
        );
      } catch (e) {
        fail((e as Error).message);
      }
    }
  }, [role]);
  const decisions =
    view?.audit.filter(
      (a) =>
        a.actorId === view.actor.id &&
        ["approve", "decline", "override"].includes(a.action) &&
        todayIST(Date.parse(a.occurredAt)).startsWith(month),
    ).length ?? 0;
  const faculty = role === "faculty";
  const department = profile?.department || view?.actor.departments.join(", ");
  const coordinated=sharedMode ? (view?.coordinatedClubs ?? []).map(c=>c.name).join(", ")
    : clubs.filter(c=>view?.actor.clubIds.includes(c.id)).map(c=>c.name).join(", ");
  const assignedVenues=view ? (sharedMode ? approvalVenues(view) : view.venues.filter(v=>v.steps.some(s=>s.role===role)))
    .map(v=>v.name).join(", ") : "";
  return (
    <section className={"workflow-body faculty"+(faculty?" faculty-profile":"")}>
      {error && <p role="alert">{error}</p>}
      <Card>
        <div className="faculty-person">
          <span className="staff-avatar">
            {name
              .split(" ")
              .map((w) => w[0])
              .slice(0, 2)
              .join("")}
          </span>
          <div>
            <h2>{name}</h2>
            <p>
              {faculty ? "Faculty" : label} · {department ? (faculty ? "Dept. of " : "") + department : "Department unassigned"}
            </p>
            <small>
              {profile?.email ?? (sharedMode ? "" : role + "@demo.example")}
            </small>
          </div>
        </div>
        <div style={faculty ? undefined : {display:"contents"}} className="profile-role-list"><Badge>{label}</Badge>
        {role === "faculty" && (sharedMode ? !!coordinated : !!view?.actor.clubIds.length) && (
          <Badge>Club coordinator</Badge>
        )}
        {mentees > 0 && <Badge>Mentor</Badge>}</div>
      </Card>
      <div className="faculty-counts">
        {[
          [view ? pendingFor(view).length : 0, "Waiting on you"],
          [sharedMode ? (decided ?? "—") : decisions, "Decisions this month"],
          [mentees, "Mentees"],
        ].map(([n, l]) => (
          <Card key={l}>
            <strong>{n}</strong>
            <small>{l}</small>
          </Card>
        ))}
      </div>
      <Card className={faculty?"profile-responsibilities":""}>
        <h2>Responsibilities</h2>{["hod","super-admin"].includes(role)&&<Link to="/workflow/assignments">Assign mentors</Link>}
        <p>
          <span>Clubs coordinated</span>{faculty ? null : " · "}<span>
          {coordinated || "None assigned"}
          </span>
        </p>
        <p>
          <span>Venues in my approval chain</span>{faculty ? null : " · "}<span>
          {assignedVenues || "None assigned"}
          </span>
        </p>
        {sharedMode && faculty && (!coordinated || !assignedVenues) &&
          <p className="faculty-assignment-help">{view&&facultyWithoutAssignments(view)?unassignedFaculty:assignmentHelp}</p>}
        {role === "faculty" || role === "hod" ? (
          <Link to="/workflow/attendance">
            <span>Attendance lists to confirm</span>{faculty ? null : " · "}<span>{listCount}</span>
          </Link>
        ) : (
          <p>Attendance lists to confirm · {listCount}</p>
        )}
        {sharedMode && role === "super-admin" && (
          <Link to="/admin/clubs">College administration</Link>
        )}
      </Card>
      <Card className={faculty?"profile-settings":""}>
        {(sharedMode
          ? [
              ["Notifications", "/notifications"],
              ["Privacy policy", "/privacy"],
              ["Terms of use", "/terms"],
              ["Delete account", "/delete-account"],
            ]
          : [
              ["Notifications", "/notifications"],
              ["Privacy policy", "/profile/privacy"],
              ["Terms of use", "/profile/terms"],
              ["Delete account", "/profile/delete-account"],
            ]
        ).map(([text, path]) => (
          <Link className="faculty-row" key={path} to={path}>
            {text}{faculty ? text !== "Delete account" && <span aria-hidden="true">›</span> : " ›"}
          </Link>
        ))}
      </Card>
      {sharedMode ? (view ? null : (
        <a
          className="button secondary"
          href="/signout-with-chatgpt?return_to=/sign-in"
        >
          Sign out
        </a>
      )) : (
        <Link
          className="button secondary"
          to="/workspace"
          onClick={() => demoWorkspace.select("student")}
        >
          Sign out of staff demo
        </Link>
      )}
    </section>
  );
}

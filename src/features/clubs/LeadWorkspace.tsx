import { acceptsRegistrations } from "../events/eventQueries";
import {BookingBell} from "../notifications/BookingBell";
import { useLeadVolunteerRoles, volunteering } from "../../services/volunteering/client";
import { useState, useEffect, useRef } from "react";
import {
  Link,
  NavLink,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ChevronRight,
  ChevronDown,
  CheckCircle2,
  ClipboardCheck,
  CalendarPlus,
  MessageCircle,
  Plus,
  House,
  CalendarDays,
  Briefcase,
  Heart,
} from "lucide-react";
import { community, eventCounts } from "../../services/communityService";
import { clubs } from "../../data/communityFixtures";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { clearSharedSession, sharedMode, session, serverNow } from "../../services/shared/runtime";
import { Attendance } from "../attendance/Attendance";
import { attendance } from "../../services/attendance/service";
import { StaffSheet } from "../workflow/StaffChrome";
import { Badge, Card } from "../../components/ui";
import { SharedPaging } from "../../components/SharedPaging";
import { LeadVenueBookings } from "../bookings/LeadVenueBookings";
import { ClubBookingList } from "../workflow/WorkflowScreens";
import { VolunteerLead } from "../volunteering/RealVolunteering";
import { AccessDenied } from "./AccessDenied";
import type { Show } from "../../components/communityUI";
import {eventEnded} from "../events/eventQueries";
import { LeadEventActions, leadEventFilters, matchesLeadEvent } from "./LeadEventActions";
import { loadPostEditor } from "../publishing/loadPostEditor";
import "./lead.css";
const tabs = [
  ["Overview", House],
  ["Events", CalendarDays],
  ["Bookings", Briefcase],
  ["Volunteers", Heart],
] as const;
export function LeadNav() {
  const [query] = useSearchParams();
  const selected = query.get("club");
  return (
    <nav className="bottom-nav" aria-label="Club navigation">
      {tabs.map(([label, Icon]) => (
        <NavLink
          key={label}
          to={
            "/club/" +
            label.toLowerCase() +
            (selected ? "?club=" + encodeURIComponent(selected) : "")
          }
        >
          <span>
            <Icon size={19} />
          </span>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
export function LeadWorkspace({ show }: { show: Show }) {
  const { state } = useCommunity(),
    location = useLocation(),
    navigate = useNavigate(),
    [q, setQ] = useSearchParams(),
    [sheet, setSheet] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [draftKey, setDraftKey] = useState(() => crypto.randomUUID());
  const enteringDraft = useRef(false);
  const allowed = community.leadMemberships(),
    member = allowed.find((m) => m.clubId === q.get("club")) ?? allowed[0];
  const [pending, setPending] = useState(0);
  const overview = location.pathname==="/club/overview";
  const overviewRoles=useLeadVolunteerRoles(member?.clubId??"",overview && !!member);
  useEffect(()=>{
    if (!sharedMode || !member || location.pathname!=="/club/events") return;
    const preload=()=>void loadPostEditor().catch(()=>{});
    const timer=window.setTimeout(preload,150);
    return ()=>window.clearTimeout(timer);
  },[location.pathname,member?.clubId]);
  useEffect(() => {
    if (!member || sharedMode) return;
    let active = true;
    const refresh = () => {
      volunteering
        .roles({ manage: "1", clubId: member.clubId })
        .then((p) => {
          if (active) setPending(p.pendingApplicants ?? 0);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    };
    refresh();
    window.addEventListener("campusevent:volunteer-change", refresh);
    return () => {
      active = false;
      window.removeEventListener("campusevent:volunteer-change", refresh);
    };
  }, [member?.clubId, location.pathname]);
  if (!member) return <AccessDenied />;
  const club = clubs.find((c) => c.id === member.clubId),
    events = state.events.filter((e) => e.details.clubId === member.clubId),
    page = location.pathname.split("/")[2] || "overview",
    tab = q.get("tab") ?? "roles",
    filter = q.get("status") ?? "All";
  function url(p: string) {
    return (
      "/club/" +
      p +
      (p.includes("?") ? "&" : "?") +
      "club=" +
      encodeURIComponent(member.clubId)
    );
  }
  const drafts = events.filter((e) => e.details.status === "draft"),
    questions = events.filter((e) => eventCounts(e, state).unanswered > 0);
  const applicants = state.volunteerApplications.filter(
    (a) => a.status === "applied" && events.some((e) => e.id === a.eventId),
  );
  const waiting = sharedMode ? overviewRoles.value?.pendingApplicants??0 : pending+applicants.length;
  const next = events
    .filter(
      (e) =>
        e.details.status === "published" &&
        (!sharedMode || acceptsRegistrations(e.details)) &&
        (!sharedMode || !e.details.leadArchivedAt) &&
        Date.parse(
          e.details.eventDate +
            "T" +
            (e.details.startTime || "00:00") +
            ":00+05:30",
        ) >= Date.now(),
    )
    .sort(
      (a, b) =>
        a.details.eventDate.localeCompare(b.details.eventDate) ||
        a.details.startTime.localeCompare(b.details.startTime),
    )[0];
  const now=serverNow();
  const ended=(event:typeof events[number])=>sharedMode && event.details.status==="published" && eventEnded(event,now);
  const matches = (e: (typeof events)[number], v: string) =>
    sharedMode ? matchesLeadEvent(e,v,now) : v === "All" ||
    (v === "Closed"
      ? e.details.status === "published" && e.details.registrationsClosed
      : v === "Drafts"
        ? e.details.status === "draft"
        : e.details.status === v.toLowerCase());
  async function post(kind?: "announcement") {
    if (sharedMode) {
      if (enteringDraft.current) return;
      enteringDraft.current = true;
      setSheet("");
      navigate("/club/posts/"+crypto.randomUUID()+"/edit?"+new URLSearchParams({newDraft:member.id,...(kind ? {kind} : {})}));
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const e = await community.createDraft(member.id, draftKey);
      setDraftKey(crypto.randomUUID());
      navigate("/club/posts/" + e.id + "/edit");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const stats = (e: (typeof events)[number]) => (
    <div className="lead-stats">
      {(["registered", "interested", "waitlisted"] as const).map((k) => (
        <div key={k}>
          <strong>{eventCounts(e, state)[k]}</strong>
          {k}
        </div>
      ))}
    </div>
  );
  const links = (e: (typeof events)[number]) => (
    <div className="compact-actions">
      <Link
        className="button"
        to={
          "/club/posts/" + e.id + (e.details.status === "draft" ? "/edit" : "")
        }
      >
        {e.details.status === "draft" ? "Finish and publish" : "Manage event"}
      </Link>
      <Link
        className="button secondary"
        to={
          e.details.status === "draft"
            ? "/events/" + e.id + "?preview=1"
            : "/club/posts/" + e.id + "/edit"
        }
      >
        {e.details.status === "draft" ? "Preview" : "Edit post"}
      </Link>
    </div>
  );
  let shifts: import("../../services/attendance/service").Shift[] = [];
  let attendanceError = "";
  try {
    if (!sharedMode && page === "overview")
      shifts = attendance.load().shifts.filter((s) => s.phase === "ended");
  } catch (e) {
    attendanceError = (e as Error).message;
  }
  return (
    <section className={`lead-stack lead-home ${sharedMode?"live-lead":""}`}>
      {!sharedMode && page==="overview" && <header className="lead-row">
        <button onClick={()=>setSheet("club")} className="plain lead-identity">
          <span className="avatar">{club?.initials}</span>
          <span><strong>{club?.name}</strong><Badge>Club lead</Badge> Switch club</span>
        </button>
        <BookingBell/>
      </header>}
      {sharedMode && page==="overview" && <h1 className="sr-only">Club overview</h1>}
      {sharedMode && !(page==="bookings" && q.get("venue") && q.get("step")!=="request") && (
        <header className="lead-row">
          {allowed.length===1 ? <div className="lead-identity">
            <span className="avatar">{club?.initials}</span><span><strong>{club?.name}</strong><Badge>Club lead</Badge></span>
          </div> : <button onClick={()=>setSheet("club")} className="plain lead-identity" aria-haspopup="dialog">
            <span className="avatar">{club?.initials}</span><span><strong>{club?.name}</strong><Badge>Club lead</Badge></span><ChevronDown size={16}/>
          </button>}
          <div className="lead-header-actions">
            <BookingBell/>
            <button className="icon-button" aria-label="Account menu" onClick={()=>setSheet("account")}>
              <span aria-hidden="true">{community.currentUser().name.trim().slice(0,1).toUpperCase()}</span>
            </button>
          </div>
        </header>
      )}
      {(!sharedMode || (page!=="overview" && page!=="bookings")) && <div className="lead-row">
        <h1>{tabs.find(([n]) => n.toLowerCase() === page)?.[0]}</h1>
        {page !== "overview" && (!sharedMode || page==="events" || page==="volunteers"&&tab!=="roles") && (
          <button className="button" onClick={() => setSheet(sharedMode && page==="events" ? "post" : "create")}>
            + {page === "events" ? "New post" : page === "bookings" ? "Book a venue" : "Volunteer call"}
          </button>
        )}
      </div>}
      {(error || attendanceError || overviewRoles.error) && (
        <p role="alert">{error || attendanceError || overviewRoles.error}</p>
      )}
      {page === "overview" && (
        <>
          <h2>Needs your attention</h2>
          <Card className="lead-attention">
            {waiting > 0 && (
              <Link to={url("volunteers?tab=applicants")}>
                {waiting} volunteer applicants
              </Link>
            )}
            {drafts.length > 0 && (
              <Link to={url("events?status=Drafts")}>
                <CalendarPlus size={22} />
                {drafts.length} drafts to finish
              </Link>
            )}
            {questions.map((e) => (
              <Link key={e.id} to={"/club/posts/" + e.id}>
                <MessageCircle size={22} />
                {eventCounts(e, state).unanswered} unanswered questions ·{" "}
                {e.title}
              </Link>
            ))}
            {shifts.map((s) => (
              <Link
                key={s.id}
                to={"/club/volunteers/attendance/" + s.id + "/review"}
              >
                <ClipboardCheck size={23} />
                <span>
                  <strong>{s.title}</strong>
                  <small>Attendance to submit</small>
                </span>
                <ChevronRight size={18} />
              </Link>
            ))}
            {!waiting &&
              !drafts.length &&
              !questions.length &&
              !shifts.length &&
              (sharedMode ? <p className="lead-empty-attention"><CheckCircle2 size={20} aria-hidden="true"/> You’re all caught up</p> : "You’re all caught up.")}
          </Card>
          <h2>Next event</h2>
          {next ? (
            <Card className="lead-feature">
              <Badge>Published</Badge>
              <h2>{next.title}</h2>
              <p>
                {next.details.eventDate} · {next.details.venueName}
              </p>
              {stats(next)}
              {links(next)}
            </Card>
          ) : (
            sharedMode ? <Card><p>No upcoming events</p><button className="button" disabled={busy} onClick={()=>void post()}>Event with registration</button></Card> : <Card>No upcoming published events.</Card>
          )}
          {sharedMode ? <div className="lead-row"><h2>Create</h2><button type="button" className="text-button"
            onClick={()=>setSheet("create")}>Create menu</button></div> : <h2>Create</h2>}
          <div className={"lead-create"+(sharedMode ? " shared-lead-create" : "")}>
            {sharedMode ? <>
              <button className="card" onClick={()=>void post("announcement")}><Plus size={18}/>Announcement</button>
              <button className="card" onClick={()=>void post()}><Plus size={18}/>Event with registration</button>
              <button className="card" onClick={()=>navigate(url("bookings"))}><Plus size={18}/>Book a venue</button>
              <button className="card" onClick={()=>navigate(url("volunteers?tab=roles&create=1"))}><Plus size={18}/>Volunteer call</button>
            </> : ["Post event", "Book venue", "Volunteer call"].map((x) => (
              <button
                key={x}
                className="card"
                onClick={() => setSheet("create")}
              >
                <Plus size={18} />
                {x}
              </button>
            ))}
          </div>
        </>
      )}
      {page === "events" && (
        <>
          <div className="lead-chips">
            {(sharedMode ? leadEventFilters : [
              "All",
              "Published",
              "Drafts",
              "Closed",
              "Cancelled",
              "Archived",
            ]).map((x) => (
              <button
                className={"chip " + (filter === x ? "selected" : "")}
                key={x}
                aria-pressed={sharedMode ? filter === x : undefined}
                onClick={() => setQ({ club: member.clubId, status: x })}
              >
                {x} {events.filter((e) => matches(e, x)).length}
              </button>
            ))}
          </div>
          {events
            .filter((e) => matches(e, filter))
            .sort((a,b)=>Number(ended(a))-Number(ended(b)))
            .map((e) => (
              <Card key={e.id}>
                <div className="lead-row">
                  <Badge
                    tone={ended(e) ? "neutral" : e.details.status === "published" ? "green" : "amber"}
                  >
                    {sharedMode && e.details.leadArchivedAt ? "Archived" : ended(e) ? "Ended" : e.details.status}
                  </Badge>
                  {sharedMode ? <div className="lead-event-card-actions"><small>{club?.name}</small>
                    <LeadEventActions event={e} now={now} show={show}/></div> : <small>{club?.name}</small>}
                </div>
                {sharedMode && <small>{acceptsRegistrations(e.details)?"Event with registration":"Announcement"}</small>}
                <h2>{e.title}</h2>
                <p>
                  {e.details.eventDate && new Date(e.details.eventDate+"T12:00:00+05:30")
                    .toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",weekday:"short",day:"numeric",month:"short"})}
                  {e.details.eventDate && (acceptsRegistrations(e.details) || e.venue) ? " · " : ""}
                  {!acceptsRegistrations(e.details) ? e.venue : e.details.venueName||"Venue to be confirmed"}
                </p>
                {e.details.linkedBookingId && (
                  <Badge tone="green">Venue confirmed</Badge>
                )}
                {e.details.status === "draft" ? (
                  <p>{sharedMode ? "Finish the post details, then publish. A poster is optional." : "Add a description and poster, then publish."}</p>
                ) : (
                  acceptsRegistrations(e.details) ? stats(e) : null
                )}
                {!sharedMode && links(e)}
              </Card>
            ))}
          {!events.some((e) => matches(e, filter)) && (sharedMode ? <Card><p>{filter==="All" ? "No events yet" : "No "+filter.toLowerCase()+(filter==="Drafts"?"":" events")}</p></Card> : <p>No matching posts.</p>)}
          <SharedPaging />
        </>
      )}
      {page === "bookings" && (sharedMode
        ? <LeadVenueBookings key={member.clubId} clubId={member.clubId} clubName={club?.name??"Your club"} show={show}/>
        : <ClubBookingList clubId={member.clubId}/>)}
      {page === "volunteers" && (
        <>
          <div className="lead-chips">
            {["roles", "applicants", "attendance"].map((x) => (
              <Link
                className={"chip " + (tab === x ? "selected" : "")}
                key={x}
                to={url("volunteers?tab=" + x)}
              >
                {x}
              </Link>
            ))}
          </div>
          {!sharedMode && tab === "applicants" && applicants.length>0 && <Card>
            {applicants.map(a=><p key={a.userId+a.eventId}>{a.role} · {a.status}</p>)}
          </Card>}
          {!sharedMode && tab === "roles" && events.some(e=>e.details.volunteerRole) && <Card>
            {events.filter(e=>e.details.volunteerRole).map(e=><p key={e.id}>{e.details.volunteerRole} · {e.title}</p>)}
          </Card>}
          {tab === "attendance" ? (
            <Attendance />
          ) : (
            <VolunteerLead
              key={member.clubId + tab}
              clubId={member.clubId}
              applicantsOnly={tab === "applicants"}
              show={show}
            />
          )}
        </>
      )}
      {sheet && (
        <StaffSheet
          title={
            sheet === "post" ? "New post" : sheet === "create"
              ? "What would you like to create?"
              : sheet==="account" ? "Account" : sheet==="signout" ? "Sign out?" : sheet==="profile" ? "Profile" : "Switch club"
          }
          close={() => setSheet("")}
        >
          <h2>
            {sheet === "post" ? "New post" : sheet === "create"
              ? "What would you like to create?"
              : sheet==="account" ? "Account" : sheet==="signout" ? "Sign out?" : sheet==="profile" ? "Profile" : "Switch club"}
          </h2>
          {sharedMode && (sheet==="post" || sheet==="create") ? <div className="lead-stack create-options">
            <button className="card" onClick={()=>void post("announcement")}><MessageCircle/><span><strong>Announcement</strong><small>Share news with the college.</small></span></button>
            <button className="card" onClick={()=>void post()}><CalendarDays/><span><strong>Event with registration</strong><small>Post an event that students can register for.</small></span></button>
            <Link className="card" to={url("bookings")}><Briefcase/><span><strong>Book a venue</strong><small>Request a space and approval.</small></span></Link>
            <button className="card" onClick={()=>{setSheet("");navigate(url("volunteers?tab=roles&create=1"));}}><Heart/><span><strong>Volunteer call</strong><small>Recruit volunteers for a published event.</small></span></button>
          </div> : sheet === "create" ? (
            <div className="lead-stack create-options">
              <button
                className="card"
                disabled={busy}
                onClick={() => void post()}
              >
                <CalendarDays />
                <span>
                  <strong>Post an event</strong>
                  <small>
                    Share details and a poster. Link a confirmed booking to show
                    Venue confirmed.
                  </small>
                </span>
              </button>
              <Link className="card" to={sharedMode ? "/club/bookings?club="+encodeURIComponent(member.clubId) : "/workflow/book"}>
                <Briefcase />
                <span>
                  <strong>Book a venue</strong>
                  <small>
                    Request a hall and hold the slot during approval.
                  </small>
                </span>
              </Link>
              <button
                className="card"
                onClick={() => {
                  setSheet("");
                  navigate(url("volunteers?tab=roles"));
                }}
              >
                <Heart />
                <span>
                  <strong>Volunteer call</strong>
                  <small>
                    Recruit volunteers for one of your published events.
                  </small>
                </span>
              </button>
              <button className="button secondary" onClick={() => setSheet("")}>
                Cancel
              </button>
            </div>
          ) : sheet==="account" ? <div className="lead-stack">
            <button className="button secondary" onClick={()=>setSheet("profile")}>Profile</button>
            {!session?.externalLeadOnly && <Link className="button secondary" to="/home">Student view</Link>}
            <button className="button secondary" onClick={()=>setSheet("signout")}>Sign out</button>
          </div> : sheet==="profile" ? <p>{community.currentUser().name} · Club lead</p>
          : sheet==="signout" ? <div className="lead-stack">
            <button className="button" onClick={()=>{clearSharedSession();window.location.assign("/signout-with-chatgpt");}}>Sign out</button>
            <button className="button secondary" onClick={()=>setSheet("account")}>Cancel</button>
          </div> : (
            <div className="lead-stack">
              {allowed.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setQ({ club: m.clubId });
                    setSheet("");
                  }}
                >
                  {clubs.find((c) => c.id === m.clubId)?.name}
                </button>
              ))}
              {!sharedMode && <Link to="/">Student view</Link>}
              {!sharedMode && (
                <>
                  <Link to="/workspace">Switch workspace</Link>
                  <Link to="/sample/srujana">Srujana poster preview</Link>
                </>
              )}
            </div>
          )}
        </StaffSheet>
      )}
    </section>
  );
}

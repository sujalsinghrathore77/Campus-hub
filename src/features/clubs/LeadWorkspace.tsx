import { volunteering } from "../../services/volunteering/client";
import { useState, useEffect } from "react";
import {
  Link,
  NavLink,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ChevronRight,
  ClipboardCheck,
  CalendarPlus,
  MessageCircle,
  Plus,
  House,
  CalendarDays,
  Briefcase,
  Heart,
  Bell,
} from "lucide-react";
import { community, eventCounts } from "../../services/communityService";
import { clubs } from "../../data/communityFixtures";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { sharedMode } from "../../services/shared/runtime";
import { Attendance } from "../attendance/Attendance";
import { attendance } from "../../services/attendance/service";
import { StaffSheet } from "../workflow/StaffChrome";
import { Badge, Card } from "../../components/ui";
import { SharedPaging } from "../../components/SharedPaging";
import { ClubBookingList } from "../workflow/WorkflowScreens";
import { VolunteerLead } from "../volunteering/RealVolunteering";
import { AccessDenied } from "./AccessDenied";
import type { Show } from "../../components/communityUI";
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
  const allowed = community.leadMemberships(),
    member = allowed.find((m) => m.clubId === q.get("club")) ?? allowed[0];
  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (!member) return;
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
  const waiting = pending + (sharedMode ? 0 : applicants.length);
  const next = events
    .filter(
      (e) =>
        e.details.status === "published" &&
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
  const matches = (e: (typeof events)[number], v: string) =>
    v === "All" ||
    (v === "Closed"
      ? e.details.status === "published" && e.details.registrationsClosed
      : v === "Drafts"
        ? e.details.status === "draft"
        : e.details.status === v.toLowerCase());
  async function post() {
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
  const notices = state.notifications.filter(
    (n) => n.userId === community.currentUser().id,
  );
  return (
    <section className="lead-stack lead-home">
      {page === "overview" && (
        <header className="lead-row">
          <button
            onClick={() => setSheet("club")}
            className="plain lead-identity"
          >
            <span className="avatar">{club?.initials}</span>
            <span>
              <strong>{club?.name}</strong>
              <Badge>Club lead</Badge> Switch club
            </span>
          </button>
          <button
            className="icon-button"
            aria-label={
              "Notifications" + (notices.some((n) => !n.read) ? ", unread" : "")
            }
            onClick={() =>
              sharedMode
                ? navigate("/notifications")
                : setSheet("notifications")
            }
          >
            <Bell size={20} />
          </button>
        </header>
      )}
      <div className="lead-row">
        <h1>{tabs.find(([n]) => n.toLowerCase() === page)?.[0]}</h1>
        {page !== "overview" && (
          <button className="button" onClick={() => setSheet("create")}>
            +{" "}
            {page === "events"
              ? "New post"
              : page === "bookings"
                ? "Book a venue"
                : "Volunteer call"}
          </button>
        )}
      </div>
      {(error || attendanceError) && (
        <p role="alert">{error || attendanceError}</p>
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
              "You’re all caught up."}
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
            <Card>No upcoming published events.</Card>
          )}
          <h2>Create</h2>
          <div className="lead-create">
            {["Post event", "Book venue", "Volunteer call"].map((x) => (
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
            {[
              "All",
              "Published",
              "Drafts",
              "Closed",
              "Cancelled",
              "Archived",
            ].map((x) => (
              <button
                className={"chip " + (filter === x ? "selected" : "")}
                key={x}
                onClick={() => setQ({ club: member.clubId, status: x })}
              >
                {x} {events.filter((e) => matches(e, x)).length}
              </button>
            ))}
          </div>
          {events
            .filter((e) => matches(e, filter))
            .map((e) => (
              <Card key={e.id}>
                <div className="lead-row">
                  <Badge
                    tone={e.details.status === "published" ? "green" : "amber"}
                  >
                    {e.details.status}
                  </Badge>
                  <small>{club?.name}</small>
                </div>
                <h2>{e.title}</h2>
                <p>
                  {new Date(
                    e.details.eventDate + "T12:00:00+05:30",
                  ).toLocaleDateString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}{" "}
                  · {e.details.venueName}
                </p>
                {e.details.linkedBookingId && (
                  <Badge tone="green">Venue confirmed</Badge>
                )}
                {e.details.status === "draft" ? (
                  <p>Add a description and poster, then publish.</p>
                ) : (
                  stats(e)
                )}
                {links(e)}
              </Card>
            ))}
          {!events.some((e) => matches(e, filter)) && <p>No matching posts.</p>}
          <SharedPaging />
        </>
      )}
      {page === "bookings" && (
        <>
          <ClubBookingList clubId={member.clubId} />
          <p>
            Students can view availability. Club leads, faculty and HOD can
            request a venue.
          </p>
        </>
      )}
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
            sheet === "create"
              ? "What would you like to create?"
              : sheet === "club"
                ? "Switch club"
                : "Notifications"
          }
          close={() => setSheet("")}
        >
          <h2>
            {sheet === "create"
              ? "What would you like to create?"
              : sheet === "club"
                ? "Switch club"
                : "Notifications"}
          </h2>
          {sheet === "create" ? (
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
              <Link className="card" to="/workflow/book">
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
          ) : sheet === "club" ? (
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
              <Link to={sharedMode ? "/home" : "/"}>Student view</Link>
              {!sharedMode && (
                <>
                  <Link to="/workspace">Switch workspace</Link>
                  <Link to="/sample/srujana">Srujana poster preview</Link>
                </>
              )}
            </div>
          ) : notices.length ? (
            notices.map((n) => <p key={n.id}>{n.title}</p>)
          ) : (
            <p>No notifications yet.</p>
          )}
        </StaffSheet>
      )}
    </section>
  );
}

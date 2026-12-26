import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { InlineError, PageHeader, type Show } from "../../components/communityUI";
import { SharedPaging } from "../../components/SharedPaging";
import { Badge, Button, Card } from "../../components/ui";
import type { EventPost, PostInput } from "../../data/models";
import { community } from "../../services/communityService";
import { serverNow, session } from "../../services/shared/runtime";
import { AccessDenied } from "../clubs/AccessDenied";
import { EventCard } from "../events/EventCard";
import { acceptsRegistrations, canManage, eventEnded, eventInstant, inputFromEvent } from "../events/eventQueries";
import { PostDetailsStep } from "./PostDetailsStep";
import { registrationIssues, registrationSettings, type PostIssue } from "./postValidation";
import { useUnsavedChanges } from "./useUnsavedChanges";

export function registrationLabel(event: EventPost) {
  return acceptsRegistrations(event.details) ? "Manage registration" : "Add registration";
}

export function RegistrationEditorRoute({show}: {show: Show}) {
  const {eventId} = useParams();
  const {state} = useCommunity();
  const event = state.events.find(row => row.id === eventId);
  const admin = session?.bookingRole === "super-admin";
  if (!event || (!admin && !canManage(event, community.currentUser().id))) return <AccessDenied/>;
  return <RegistrationEditor key={event.id} event={event} show={show} admin={admin}/>;
}

function RegistrationEditor({event, show, admin}: {event: EventPost; show: Show; admin: boolean}) {
  const d = event.details;
  const enabled = acceptsRegistrations(d);
  const now = serverNow();
  const ended = eventEnded(event, now);
  const editable = !d.leadArchivedAt && (d.status === "draft" || d.status === "published" && !ended);
  const post = "/club/posts/" + encodeURIComponent(event.id);
  const details = "/events/" + encodeURIComponent(event.id);
  const back = admin && !canManage(event, community.currentUser().id) ? details : post + "/edit";
  const [values, setValues] = useState(() => {
    const input = inputFromEvent(event);
    if (!enabled) {
      input.registrationOpensAt = new Date(now).toISOString();
      const start = eventInstant(input.eventDate,input.startTime);
      if (input.startTime && start > now) input.registrationClosesAt = new Date(start).toISOString();
    }
    return input;
  });
  const [saved, setSaved] = useState(() => JSON.stringify(values));
  const [revision, setRevision] = useState(d.revision);
  const [issues, setIssues] = useState<PostIssue[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [filter, setFilter] = useState("all");
  const lock = useRef(false);
  const dirty = JSON.stringify(values) !== saved;
  const unsavedDialog = useUnsavedChanges(dirty || busy, true);
  const set = <K extends keyof PostInput>(field: K, value: PostInput[K]) => {
    setValues(current => {
      const next = {...current, [field]:value};
      if (!enabled && (field === "eventDate" || field === "startTime")) {
        const time = eventInstant(next.eventDate,next.startTime);
        const old = eventInstant(current.eventDate,current.startTime);
        if (next.startTime && Number.isFinite(time) &&
            (!current.registrationClosesAt || Date.parse(current.registrationClosesAt) === old))
          next.registrationClosesAt = new Date(time).toISOString();
      }
      return next;
    });
    setIssues(current => current.filter(issue => issue.field !== field));
    setNotice("");
    setError("");
  };
  async function run(action: () => EventPost | Promise<EventPost>, message: string, changesForm = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await action();
      setRevision(result.details.revision);
      if (changesForm) {
        const input = inputFromEvent(result);
        setValues(input);
        setSaved(JSON.stringify(input));
      }
      setNotice(message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function save() {
    const next = registrationIssues(values,serverNow(),!!d.linkedBookingId && event.venueBooking?.status==="confirmed");
    setIssues(next);
    if (next.length) {
      setError("Check the highlighted registration settings.");
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-field="'+next[0].field+'"]')?.focus());
      return;
    }
    void run(() => community.configureRegistration(event.id, registrationSettings(values), revision),
      enabled ? "Registration settings saved." : d.status === "draft"
        ? "Registration added to this draft. Students can register after it is published."
        : "Registration added to the original post.", true);
  }
  function changeStatus(action: "pause" | "reopen" | "close") {
    void run(() => community.setRegistrationState(event.id, action, revision),
      action === "pause" ? "Registration paused." : action === "close" ? "Registration closed." : "Registration reopened.");
  }
  const previewEvent = {
    ...event,
    date:values.eventDate,
    time:values.startTime,
    venue:values.venueMode === "tbc" ? "Venue to be confirmed" : values.venueName,
    details:{...d,...values,registrationEnabled:true as const,registrationsClosed:enabled && d.registrationsClosed},
  };
  const registrations = enabled ? community.registrants(event.id)
    .filter(row => filter === "all" || row.status === filter) : [];
  return <div className="community-page post-editor">
    {unsavedDialog}
    <PageHeader title={registrationLabel(event)} eyebrow={event.club} back={back}/>
    <div className="editor-content">
      <Card className="editor-section">
        <h2>{event.title}</h2>
        {enabled && <Badge tone={d.registrationsClosed || ended ? "amber" : "green"}>
          {d.status === "draft" ? "Draft · registration enabled" :
            d.status !== "published" || ended || now >= Date.parse(d.registrationClosesAt) ? "Registration closed" :
            d.registrationsPaused ? "Registration paused" : d.registrationsClosed ? "Registration closed" :
            now < Date.parse(d.registrationOpensAt) ? "Registration opening soon" : "Registration open"}
        </Badge>}
        {!enabled && <p>Add registration to this post. Its poster, content and link stay the same.</p>}
        {enabled && editable && d.status === "published" && <div className="compact-actions">
          {d.registrationsClosed || now >= Date.parse(d.registrationClosesAt) ?
            <Button className="secondary" disabled={busy || dirty} onClick={() => changeStatus("reopen")}>Reopen registration</Button> :
            <Button className="secondary" disabled={busy || dirty} onClick={() => changeStatus("pause")}>Pause registration</Button>}
          {(!d.registrationsClosed || d.registrationsPaused) && <Button className="secondary" disabled={busy || dirty}
            onClick={() => changeStatus("close")}>Close registration</Button>}
          {dirty && <p className="muted">Save your settings before changing registration status.</p>}
        </div>}
        {enabled && <a className="text-button" href="#registration-participants">View participants</a>}
      </Card>
      <InlineError error={error}/>
      {notice && <p className="save-notice" role="status">{notice}</p>}
      {editable && <>
        <Button className="secondary full" aria-expanded={preview} onClick={() => setPreview(!preview)}>
          {preview ? "Hide student preview" : "Preview as student"}
        </Button>
        {preview && <EventCard event={previewEvent} show={show} preview/>}
        <PostDetailsStep values={values} set={set} busy={busy} clubName={event.club} onNext={save}
          linkedVenue={event.venueBooking} linkedBookingId={d.linkedBookingId} issues={issues} registrationOnly/>
      </>}
      {enabled && <Card className="management-card registrants-card">
        <h2 id="registration-participants">Registration list</h2>
        <label>Registration status
          <select value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="registered">Registered</option>
            <option value="waitlisted">Waitlisted</option>
            <option value="cancelled">Cancelled by student</option>
            <option value="event-cancelled">Event cancelled</option>
          </select>
        </label>
        {registrations.length ? <ul className="registration-list">
          {registrations.map(row => <li key={row.id}><strong>{row.name}</strong>
            <Badge tone={row.status === "registered" ? "green" : "amber"}>{row.status}</Badge></li>)}
        </ul> : <p className="small-empty">No matching registrations.</p>}
        <SharedPaging details/>
      </Card>}
      {d.status === "published" && <Link className="text-button" to={details}>Open published post</Link>}
    </div>
  </div>;
}

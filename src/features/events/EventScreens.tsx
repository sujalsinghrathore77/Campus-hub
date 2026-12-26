import {RealVolunteerRoles} from '../volunteering/RealVolunteering';
import { serverNow, session, sharedMode } from "../../services/shared/runtime";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { PageHeader, type Show } from "../../components/communityUI";
import { Card } from "../../components/ui";
import { historicalSrujana } from "../../data/communityFixtures";
import { acceptsRegistrations, canManage, community, eventEnded } from "../../services/communityService";
import { EventCard } from "./EventCard";
export function HistoricalSample({ show }: { show: Show }) {
  if (sharedMode)
    return (
      <div className="event-detail">
        <PageHeader title="Historical sample" />
        <p>Open the local demo to view sample artwork.</p>
        <a href="/demo/sample/srujana">View demo sample</a>
      </div>
    );
  return (
    <div className="event-detail">
      <PageHeader
        title="Srujana design preview"
        eyebrow="Historical sample · not an upcoming event"
      />
      <div className="feed">

        <EventCard event={historicalSrujana} show={show} preview />
      </div>
    </div>
  );
}

export function EventDetail({ show, studentPolish = false }: { show: Show; studentPolish?: boolean }) {
  const { eventId } = useParams();
  const [query] = useSearchParams();
  const { state } = useCommunity();
  const user = community.currentUser();
  let event;
  try {
    event = community.getEvent(eventId ?? "", query.get("preview") === "1" || sharedMode && query.get("view") === "lead");
  } catch (e) {
    return (
      <div className="community-page">
        <PageHeader title="Event unavailable" />
        <Card className="empty-state">
          <p>{(e as Error).message}</p>
          <p className="muted">
            {sharedMode
              ? "This event may be private, archived or unavailable to your college account. Refresh to check current access."
              : "Device-local posts and posters are available only in the browser where they were created. A shared URL does not transfer that data."}
          </p>
          <Link to={sharedMode ? "/home" : "/"}>Back to feed</Link>
        </Card>
      </div>
    );
  }
  const leadView = sharedMode && query.get("view")==="lead" && canManage(event,user.id);
  const preview = query.get("preview") === "1" && canManage(event, user.id);
  return (
    <div className="event-detail">
      <PageHeader
        title={preview ? "Student preview" : "Event details"}
        back={leadView ? "/club/events" : preview ? `/club/posts/${event.id}/edit` : sharedMode ? "/home" : "/"}
        eyebrow={preview ? "Same card as the student feed" : undefined}
      />
      {preview && (
        <p className="preview-notice">
          Preview only. Student actions are disabled.
        </p>
      )}
      <div className="feed">
        {sharedMode && session?.bookingRole === "super-admin" && !preview && !leadView &&
          event.details.status === "published" && !eventEnded(event,serverNow()) &&
          <Link className="button link-button" to={`/club/posts/${encodeURIComponent(event.id)}/edit?registration=1`}>
            {acceptsRegistrations(event.details) ? "Manage registration" : "Add registration"}
          </Link>}
        <EventCard
          event={state.events.find((e) => e.id === event!.id)!}
          show={show}
          preview={preview || leadView}
          detail={!preview}
          studentPolish={studentPolish && !preview}
        />
        {sharedMode&&!preview&&!leadView&&<RealVolunteerRoles eventId={event.id} show={show}/>}
      </div>
    </div>
  );
}

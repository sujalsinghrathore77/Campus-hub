import { Link } from "react-router-dom";
import { useState } from "react";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { ConfirmationForm, type Show } from "../../components/communityUI";
import { Badge, Button, Card } from "../../components/ui";
import type { EventPost } from "../../data/models";
import {
  community,
  eventCounts,
  registrationAvailability,
  eventEnded,
} from "../../services/communityService";
import { readableDate, readableTime } from "../events/EventCard";
import { CompactEvent, CompactCall } from "./CompactCards";
/** Original compact demo cards. All extended event actions remain on their detail routes. */
export function DemoFeedCard({
  event,
  show,
}: {
  event: EventPost;
  show: Show;
}) {
  const { state } = useCommunity(),
    user = community.currentUser(),
    d = event.details;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const availability = registrationAvailability(event, state, user.id),
    counts = eventCounts(event, state);
  const applied = state.volunteerApplications.some(
    (a) => a.eventId === event.id && a.userId === user.id,
  );
  const own = state.registrations.find(
    (r) => r.eventId === event.id && r.userId === user.id,
  );
  function register() {
    show({
      title: availability.waitlist
        ? "Join the waitlist?"
        : "Confirm registration",
      sheet: true,
      body: (
        <>
          <p>
            <strong>{event.title}</strong>
          </p>
          <p>
            {readableDate(d.eventDate)} · {readableTime(d.startTime)}
            <br />
            {event.venue}
          </p>
          <p>
            {d.eligibility} · {d.entryRules}
          </p>
          <p className="muted">
            Device-local demo. No real place or payment is reserved.
          </p>
          <ConfirmationForm
            label={
              availability.waitlist
                ? "Confirm waitlist"
                : "Confirm registration"
            }
            onConfirm={async (ack) => {
              const result = await community.register(event.id, ack);
              show({
                title:
                  result.status === "waitlisted"
                    ? "You’re on the waitlist"
                    : "You’re registered",
                body: (
                  <p>
                    Your demo registration is saved for {user.name} on this
                    device.
                  </p>
                ),
              });
            }}
          />
        </>
      ),
    });
  }
  async function apply() {
    if (busy) return;
    setBusy(true);
    try {
      await community.applyVolunteer(event.id);
      setError("");
      show({
        title: "Application saved",
        body: (
          <p>
            Your demo application is now Applied. Attendance, verified hours and
            certificates are not awarded by applying.
          </p>
        ),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const time = `${readableDate(d.eventDate)} · ${readableTime(d.startTime)}${d.endTime ? " – " + readableTime(d.endTime) : ""}`;
  if (event.id === "robo") {
    const filled =
        3 +
        state.volunteerApplications.filter((a) => a.eventId === event.id)
          .length,
      total = d.volunteerPlaces ?? 5;
    return <CompactCall id={event.id} title={event.title} when={time} venue={event.venue}
      header={{club:event.club, initials:event.initials, byline:"Verified club · demo", status:"Volunteers needed"}}
      filled={Math.min(filled,total)} total={total} credit={d.volunteerHours + " hrs credit + certificate"} error={error}
      action={<Button
          className="dark full"
          disabled={busy || applied || eventEnded(event)}
          onClick={apply}
        >
          {applied
            ? "Applied"
            : eventEnded(event)
              ? "Applications closed"
              : "Apply to volunteer"}
        </Button>} />;
  }
  if (event.id === "alumni")
    return (
      <Card className="preview-card demo-feed-card">
        <div className="club-row">
          <div className="avatar">{event.initials}</div>
          <div className="club-copy">
            <h3>{event.club}</h3>
            <p className="muted">
              <Link to={`/events/${event.id}`}>{event.title}</Link> ·{" "}
              {readableDate(d.eventDate)}
            </p>
          </div>
          <Badge tone="amber">Event</Badge>
        </div>
      </Card>
    );
  return <CompactEvent id={event.id} title={event.title} when={readableDate(d.eventDate) + " · " + readableTime(d.startTime)}
    venue={event.venue} going={counts.registered} poster={d.posterId} alt={d.posterAlt}
    header={{club:event.club, initials:event.initials, byline:"Verified club · demo", status:"Event"}}
    action={<Button disabled={!availability.allowed} onClick={register}>{own?.status === "registered" ? "Registered" : availability.label}</Button>} />;
}

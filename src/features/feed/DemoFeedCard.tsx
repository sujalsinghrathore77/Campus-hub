import { Link, useNavigate } from "react-router-dom";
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
import { PosterImage } from "../publishing/PosterImage";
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
    navigate = useNavigate(),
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
    return (
      <Card className="recruit-card demo-feed-card">
        <div className="club-row">
          <div className="avatar dark-lime">{event.initials}</div>
          <div className="club-copy">
            <h3>{event.club}</h3>
            <p className="muted">Verified club · demo</p>
          </div>
          <Badge tone="dark-lime">Volunteers needed</Badge>
        </div>
        <div className="detail-title">
          <h2>
            <Link to={`/events/${event.id}`}>{event.title}</Link>
          </h2>
          <p>
            {time} · {event.venue}
          </p>
        </div>
        <div>
          <div className="capacity-labels">
            <span>
              {Math.min(filled, total)} of {total} filled
            </span>
            <span>{d.volunteerHours} hrs credit + certificate</span>
          </div>
          <div
            className="capacity-bar"
            role="progressbar"
            aria-label="Volunteer places filled"
            aria-valuenow={Math.min(filled, total)}
            aria-valuemin={0}
            aria-valuemax={total}
          >
            <span
              style={{ width: `${Math.min(100, (filled / total) * 100)}%` }}
            />
          </div>
        </div>
        <Button
          className="dark full"
          disabled={busy || applied || eventEnded(event)}
          onClick={apply}
        >
          {applied
            ? "Applied"
            : eventEnded(event)
              ? "Applications closed"
              : "Apply to volunteer"}
        </Button>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </Card>
    );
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
  return (
    <Card className="event-card demo-feed-card">
      <div className="club-row">
        <div className="avatar">{event.initials}</div>
        <div className="club-copy">
          <h3>{event.club}</h3>
          <p className="muted">Verified club · demo</p>
        </div>
        <Badge>Event</Badge>
      </div>
      <button
        className="event-poster"
        aria-label={`Open ${event.title}`}
        onClick={() => navigate(`/events/${event.id}`)}
      >
        {d.posterId ? (
          <PosterImage id={d.posterId} alt={d.posterAlt || event.title} />
        ) : (
          <>
            <span className="art-indigo" />
            <span className="art-lime" />
            <h2>{event.title}</h2>
          </>
        )}
      </button>
      <div className="event-footer">
        <div>
          <strong>
            {readableDate(d.eventDate)} · {readableTime(d.startTime)}
          </strong>
          <p className="muted">
            {event.venue} · {counts.registered} going
          </p>
        </div>
        <Button disabled={!availability.allowed} onClick={register}>
          {own?.status === "registered" ? "Registered" : availability.label}
        </Button>
      </div>
    </Card>
  );
}

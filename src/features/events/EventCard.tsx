import { CompactEvent } from "../feed/CompactCards";
import {assetUrl} from "../../config/staticDemo";
import { serverNow, sharedMode, modeBase } from "../../services/shared/runtime";
import {
  ArrowRight,
  Bookmark,
  Heart,
  MessageCircle,
  Share2,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { ConfirmationForm, type Show } from "../../components/communityUI";
import { Badge, Button, Card } from "../../components/ui";
import { clubs } from "../../data/communityFixtures";
import type { EventPost } from "../../data/models";
import {
  acceptsRegistrations,
  community,
  eventCounts,
  eventEnded,
  registrationAvailability,
} from "../../services/communityService";
import { CompanySheet } from "../company/CompanySheet";
import { QuestionsSheet } from "../discussions/QuestionsSheet";
import { postAge, studentName } from "../student/presentation";
import { PosterImage } from "../publishing/PosterImage";
function eligibilityLabel(rule: string) {
  if (rule === "year-1") return "First-year students only";
  if (rule === "club-members") return "Organising club members only";
  return "All college students";
}
export function readableDate(date: string) {
  if (!date) return "Date to be confirmed";
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    weekday: "short",
    timeZone: "Asia/Kolkata",
  });
}
export function readableTime(time: string) {
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h >= 12 ? "PM" : "AM"}`;
}
function postTime(value: string | null) {
  if (!value) return "Draft preview";
  const diff = Date.now() - Date.parse(value);
  if (diff < 0) return "Seeded demo post";
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
}
const ClubHeading=sharedMode?"h2":"h3";
export function EventCard({
  event,
  show,
  compact = false,
  preview = false,
  detail = false,
  studentPolish = false,
}: {
  event: EventPost;
  show: Show;
  compact?: boolean;
  preview?: boolean;
  detail?: boolean;
  studentPolish?: boolean;
}) {
  const { state } = useCommunity();
  const user = community.currentUser();
  const d = event.details;
  const announcementPost = sharedMode && d.postKind === "announcement";
  const announcement = announcementPost && !acceptsRegistrations(d);
  const club = clubs.find((c) => c.id === d.clubId)!;
  const [expanded, setExpanded] = useState(detail);
  const counts = eventCounts(event, state);
  const interested = state.interests.some(
    (r) => r.eventId === event.id && r.userId === user.id,
  );
  const saved = state.saved.some(
    (r) => r.eventId === event.id && r.userId === user.id,
  );
  const followed = state.follows.some(
    (f) => f.clubId === d.clubId && f.userId === user.id,
  );
  const now = studentPolish ? serverNow() : undefined;
  const validPreview = sharedMode && preview && d.status==="draft" &&
    Number.isFinite(Date.parse(d.registrationOpensAt)) && Number.isFinite(Date.parse(d.registrationClosesAt));
  const availability = registrationAvailability(validPreview ? {...event,details:{...d,status:"published"}} : event, state, user.id, now);
  const registrationLabel = announcementPost
    ? ({Register:"Register now", "Opens soon":"Registration opening soon", "On waitlist":"Waitlisted"}[availability.label] ?? availability.label)
    : availability.label;
  const ended = studentPolish && availability.label === "Event ended";
  const posted = studentPolish ? postAge(d.publishedAt, now) : postTime(d.publishedAt);
  const endedPill = ended ? <span className="badge neutral student-ended" role="status" aria-disabled="true">Event ended</span> : null;
  const registration = state.registrations.find(
    (r) => r.userId === user.id && r.eventId === event.id,
  );
  const applied = state.volunteerApplications.some(
    (a) => a.userId === user.id && a.eventId === event.id,
  );
  const updates = state.updates.filter((u) => u.eventId === event.id);
  const latest =
    updates
      .filter((u) => ["time", "venue", "cancellation"].includes(u.kind))
      .at(-1) ?? updates.at(-1);
  const pinned = state.questions.find(
    (q) =>
      q.id === d.pinnedQuestionId && q.reply && !q.deletedAt && !q.hiddenReason,
  );
  const run = async (fn: () => unknown | Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      show({
        title: "Could not complete action",
        body: <p>{(e as Error).message}</p>,
      });
    }
  };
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
            <strong>Eligibility:</strong> {d.eligibility || (sharedMode ? eligibilityLabel(d.eligibilityRule) : "")}
          </p>
          <p>
            <strong>Entry:</strong> {d.entryRules || (sharedMode ? "No additional entry rules" : "")}
          </p>
          <p>
            {d.pricing === "paid"
              ? `Paid · ${d.fee}. No payment is collected here.`
              : "Free entry"}
          </p>
          <p className="demo-note">
            {sharedMode
              ? "Interest is separate from registration. A waitlist entry does not reserve a place."
              : "Device-local demo. Interest is separate from registration. A waitlist entry does not reserve a place."}
          </p>
          <ConfirmationForm
            label={
              availability.waitlist
                ? "Confirm waitlist"
                : "Confirm registration"
            }
            onConfirm={async (ack) => {
              const r = await community.register(event.id, ack);
              show({
                title:
                  r.status === "waitlisted"
                    ? "You’re on the waitlist"
                    : "You’re registered",
                body: (
                  <p>
                    Your{" "}
                    {r.status === "waitlisted"
                      ? "waitlist entry"
                      : "registration"}{" "}
                    {sharedMode
                      ? `is saved to ${studentPolish ? studentName(user.name) : user.name}’s shared account.`
                      : `is saved for ${user.name} on this device. No real venue or event place is reserved.`}
                  </p>
                ),
              });
            }}
          />
        </>
      ),
    });
  }
  if (!announcementPost && compact && !d.posterId) return <CompactEvent id={event.id} title={event.title} when={readableDate(d.eventDate) + " · " + readableTime(d.startTime)}
    venue={event.venue || "Venue to be confirmed"} going={event.sharedCounts?.registered} studentPolish={studentPolish} poster={d.posterId} alt={d.posterAlt}
    header={{shared:true, club:club.name, initials:club.initials, byline:(club.verified ? "Verified club · " : "") + posted, status:d.status === "cancelled" ? "Cancelled" : "Event"}}
    action={endedPill ?? <Button disabled={!availability.allowed} onClick={register}>{registrationLabel}</Button>} />;
  const questions = () =>
    show({
      title: "Ask club",
      sheet: true,
      body: <QuestionsSheet eventId={event.id} show={show} />,
    });
  const share = () =>
    show({
      title: announcement ? "Share announcement" : "Share event",
      sheet: true,
      body: <ShareEvent eventId={event.id} title={event.title} studentPolish={studentPolish} />,
    });
  return (
    <Card
      className={`social-event-card ${(d.posterId || event.id === "techfest") && !detail ? "compact-poster-card" : ""} ${detail ? "detail-card" : ""} ${event.id === "robo" ? "recruit-social-card" : ""} ${d.status === "cancelled" ? "cancelled-card" : ""}`}
    >
      <div className="social-club-row">
        <div className="avatar">{club.initials}</div>
        <div className="social-club-copy">
          <ClubHeading className={sharedMode?"real-club-heading":undefined}>{club.name}</ClubHeading>
          <p className="muted">
            {club.verified
              ? sharedMode
                ? "Verified club · "
                : "Verified club (demo) · "
              : ""}
            {d.historicalDemo && !studentPolish ? "Historical demo · October 2026" : posted}
          </p>
        </div>
        <button
          className="follow-button"
          disabled={preview}
          aria-pressed={followed}
          onClick={() =>
            run(async () => await community.setFollow(club.id, !followed))
          }
        >
          {followed ? "Following" : "Follow"}
        </button>
      </div>
      {preview && (
        <Badge tone="amber">
          {d.status === "published"
            ? "Student preview · actions disabled"
            : "Student preview · not published"}
        </Badge>
      )}
      {(d.status === "cancelled" || d.cancellationReason) && (
        <div className="event-cancellation" role="status">
          <strong>Event cancelled</strong>
          <p>{d.cancellationReason}</p>
          <p>
            {sharedMode
              ? "Registrations have been retained in your account history."
              : "Registrations have been retained in your demo history."}
          </p>
        </div>
      )}
      {d.status === "archived" && <Badge tone="amber">Archived event</Badge>}
      {(d.posterId || event.id === "techfest") && (
        <figure className="event-figure">
          {d.posterId ? (
            <PosterImage id={d.posterId} alt={d.posterAlt || "Event poster"} />
          ) : (
            <img
              className="poster-image"
              src={assetUrl("techfest-poster.svg")}
              alt="TechFest Opening Night, near-black poster with indigo and lime circles"
            />
          )}
          <figcaption>
            {d.posterSample && (
              <span className="historical-art-label">
                Historical sample artwork · October
              </span>
            )}
            <button
              className="text-button"
              onClick={() =>
                show({
                  title: "Full poster",
                  sheet: true,
                  body: (
                    <figure>
                      {d.posterId ? (
                        <PosterImage
                          id={d.posterId}
                          alt={d.posterAlt || "Event poster"}
                          full
                        />
                      ) : (
                        <img
                          className="full-poster"
                          src={assetUrl("techfest-poster.svg")}
                          alt="TechFest Opening Night, indigo and lime artwork"
                        />
                      )}
                      <figcaption>
                        {d.posterAlt || "TechFest Opening Night"}
                      </figcaption>
                    </figure>
                  ),
                })
              }
            >
              View full poster
            </button>
          </figcaption>
        </figure>
      )}
      <div className="social-event-body">
        <p className="event-category">
          {d.posterSample ? "Historical demo artwork · " : ""}
          {d.category}
        </p>
        <h2 className="social-event-title">
          {preview ? (
            event.title
          ) : (
            <Link to={`/events/${event.id}`}>{event.title}</Link>
          )}
        </h2>
        {(!announcement || d.eventDate || event.venue) && <p className="event-meta">
          <strong>
            {!announcement || d.eventDate ? readableDate(d.eventDate) : ""}{!announcement || d.startTime ? " · "+readableTime(d.startTime) : ""}
            {d.endTime ? ` – ${readableTime(d.endTime)}` : ""}
          </strong>
          <br />
          {event.venue}
        </p>}
        {!announcement && <div className="entry-badges">
          {d.linkedBookingId&&d.venueState!=="changed"&&event.venueBooking?.status==="confirmed"&&<Badge tone="green">Venue confirmed</Badge>}
          <Badge tone={d.pricing === "paid" ? "amber" : "green"}>
            {d.historicalDemo
              ? "Historical sample"
              : d.pricing === "paid"
                ? `Paid · ${d.fee}`
                : "Free"}
          </Badge>
          <span>{d.eligibility || (sharedMode ? eligibilityLabel(d.eligibilityRule) : "")}</span>
        </div>}
        <p className={`user-copy event-caption${d.linkedBookingId && d.venueState === "changed" ? " has-venue-change" : ""}`}>
          {d.linkedBookingId && d.venueState === "changed" && (
            <span className="event-venue-notice" role="status">
              <Badge tone="amber">Venue changed</Badge><br />
              {d.venueChangedReason} New registrations are paused.
            </span>
          )}
          {announcementPost ? d.description : d.caption}
        </p>
        {!announcement && expanded && (
          <div className="expanded-details">
            {!announcementPost && <p className="user-copy">{d.description}</p>}
            {(!announcementPost || d.entryRules) && <p>
              <strong>Entry rules:</strong> {d.entryRules}
            </p>}
            {(!announcementPost || d.contact) && <p>
              <strong>Organiser help:</strong> {d.contact}
            </p>}
            <p className="muted">
              Registrations: {displayTimestamp(d.registrationOpensAt)} –{" "}
              {displayTimestamp(d.registrationClosesAt)} IST
            </p>
            {d.capacity !== null && (
              <p className="muted">
                Capacity {d.capacity} ·{" "}
                {d.waitlistEnabled ? "Waitlist enabled" : "No waitlist"}
              </p>
            )}
          </div>
        )}
        {!announcement && <button
          className="text-button read-more"
          aria-expanded={detail ? expanded : undefined}
          aria-haspopup={detail ? undefined : "dialog"}
          onClick={() =>
            detail
              ? setExpanded(!expanded)
              : show({
                  title: "Event information",
                  sheet: true,
                  body: (
                    <>
                      <p>
                        <strong>{event.title}</strong>
                      </p>
                      {!announcementPost && <p className="user-copy">{d.caption}</p>}
                      <p className="user-copy">{d.description}</p>
                      <p>
                        <strong>Eligibility:</strong> {d.eligibility || (sharedMode ? eligibilityLabel(d.eligibilityRule) : "")}
                      </p>
                      {(!announcementPost || d.entryRules) && <p>
                        <strong>Entry rules:</strong> {d.entryRules}
                      </p>}
                      {(!announcementPost || d.contact) && <p>
                        <strong>Help:</strong> {d.contact}
                      </p>}
                      <p className="muted">
                        Registration: {displayTimestamp(d.registrationOpensAt)}{" "}
                        – {displayTimestamp(d.registrationClosesAt)} IST
                      </p>
                      {d.capacity !== null && (
                        <p className="muted">
                          Capacity {d.capacity} ·{" "}
                          {d.waitlistEnabled
                            ? "Waitlist enabled"
                            : "No waitlist"}
                        </p>
                      )}
                    </>
                  ),
                })
          }
        >
          {detail ? (expanded ? "Show less" : "Read more") : "Details"}
        </button>}
        {!announcement && <p className="social-counts">
          <strong>{counts.interested} interested</strong>
          <span>
            {counts.registered} registered
            {counts.waitlisted > 0 ? ` · ${counts.waitlisted} waitlisted` : ""}
          </span>
        </p>}
        <div className="social-actions">
          {!announcement && <button
            disabled={preview || d.status !== "published"}
            aria-pressed={interested}
            className={interested ? "is-active" : ""}
            onClick={() =>
              run(
                async () => await community.setInterest(event.id, !interested),
              )
            }
          >
            <Heart size={17} fill={interested ? "currentColor" : "none"} />
            Interested
          </button>}
          <button disabled={preview} onClick={questions}>
            <MessageCircle size={17} />
            Ask club
          </button>
          <button
            disabled={preview}
            aria-pressed={saved}
            className={saved ? "is-active" : ""}
            onClick={() =>
              run(async () => await community.setSaved(event.id, !saved))
            }
          >
            <Bookmark size={17} fill={saved ? "currentColor" : "none"} />
            {saved ? "Saved" : "Save"}
          </button>
          <button disabled={preview} onClick={share}>
            <Share2 size={17} />
            Share
          </button>
        </div>
        {!announcement && (endedPill ?? <Button
          className="full main-registration"
          disabled={preview || !availability.allowed}
          onClick={register}
        >
          {registrationLabel}
        </Button>)}
        {!announcement && <p className="interest-note">Interest does not reserve a place.</p>}
        {!preview &&
          registration &&
          ["registered", "waitlisted"].includes(registration.status) && (
            <button
              className="text-button full cancel-registration"
              onClick={() =>
                show({
                  title:
                    registration.status === "waitlisted"
                      ? "Leave the waitlist?"
                      : "Cancel registration?",
                  body: (
                    <p>
                      Your record will remain in account history. If
                      registrations are open, the next eligible waitlisted
                      student can receive the place.
                    </p>
                  ),
                  actionLabel: "Confirm cancellation",
                  action: () =>
                    run(async () => {
                      await community.cancelRegistration(event.id);
                      show({
                        title: "Registration cancelled",
                        body: (
                          <p>
                            {sharedMode
                              ? "Your cancellation is saved to your account."
                              : "Your cancellation is saved on this device."}
                          </p>
                        ),
                      });
                    }),
                })
              }
            >
              {registration.status === "waitlisted"
                ? "Leave waitlist"
                : "Cancel registration"}
            </button>
          )}
        {!sharedMode && d.volunteerRole && (
          <div className="post-volunteer">
            <strong>{d.volunteerRole} volunteers</strong>
            <p className="muted">
              {d.volunteerPlaces} places · {d.volunteerHours} hrs
              {d.volunteerCertificate ? " + certificate" : ""}
            </p>
            {event.id === "robo" && (
              <>
                <div className="capacity-labels">
                  <span>3 of 5 filled</span>
                  <span>4 hrs credit + certificate</span>
                </div>
                <div
                  className="capacity-bar"
                  role="meter"
                  aria-label="Volunteer places filled"
                  aria-valuemin={0}
                  aria-valuemax={5}
                  aria-valuenow={3}
                >
                  <span />
                </div>
              </>
            )}
            <Button
              className="dark full"
              disabled={preview || applied || d.status !== "published"}
              onClick={() =>
                show({
                  title: "Apply to volunteer?",
                  body: (
                    <>
                      <p>
                        {d.volunteerRole} · {event.title}
                      </p>
                      <p>
                        This saves an application and does not award verified
                        hours or a certificate.
                      </p>
                    </>
                  ),
                  actionLabel: "Confirm application",
                  action: () =>
                    run(async () => {
                      await community.applyVolunteer(event.id);
                      show({
                        title: "Application sent",
                        body: (
                          <p>
                            {sharedMode
                              ? "Your application is now Applied."
                              : "Your demo application is now Applied."}
                          </p>
                        ),
                      });
                    }),
                })
              }
            >
              {applied ? "Applied" : "Apply to volunteer"}
            </Button>
          </div>
        )}
        {latest && (
          <button
            className={`plain pinned-update ${latest.kind === "cancellation" ? "cancel-update" : ""}`}
            onClick={() =>
              show({
                title: "Organiser update",
                sheet: true,
                body: (
                  <>
                    <Badge>{latest.kind}</Badge>
                    <p className="user-copy">{latest.text}</p>
                  </>
                ),
              })
            }
          >
            <Badge tone={latest.kind === "cancellation" ? "red" : "indigo"}>
              Organiser {latest.kind === "general" ? "update" : latest.kind}
            </Badge>
            <p className="user-copy">{latest.text}</p>
          </button>
        )}
        {pinned && (
          <button
            className="pinned-answer plain"
            disabled={preview}
            onClick={questions}
          >
            <Badge tone="green">Pinned organiser answer</Badge>
            {detail && (
              <>
                <p>
                  <strong>{pinned.text}</strong>
                </p>
                <p className="user-copy">{pinned.reply!.text}</p>
              </>
            )}
          </button>
        )}
        {!preview && d.status === "published" && !eventEnded(event) && (
          <div className="group-plan">
            <span>Make it a group plan</span>
            <button
              className="text-button company-link"
              aria-label="Find company"
              onClick={() =>
                show({
                  title: "Find company",
                  sheet: true,
                  body: <CompanySheet eventId={event.id} />,
                })
              }
            >
              Find company <ArrowRight size={13} />
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}
export function displayTimestamp(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Not set";
}
function ShareEvent({ eventId, title, studentPolish }: { eventId: string; title: string; studentPolish: boolean }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `${window.location.origin}${modeBase}/events/${encodeURIComponent(eventId)}`;
  async function copy() {
    setBusy(true);
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Event link copied.");
    } catch {
      setMessage("Copy is unavailable. Select and copy the event link below.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="share-event">
      <p>{title}</p>
      <p className="muted">
        {studentPolish
          ? "Anyone you share this with needs to sign in with a college account."
          : sharedMode
          ? "This link opens the shared event. The recipient must sign in and have access to this college pilot."
          : "This link opens the event route. Device-local posts are available only in the browser where they were published; it will not transmit a draft or poster to another device."}
      </p>
      {typeof navigator.share === "function" && (
        <Button
          className="full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await navigator.share({ title, url });
              setMessage("Share menu closed.");
            } catch (e) {
              if ((e as Error).name !== "AbortError")
                setMessage("Native share is unavailable. Use Copy link.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Open native share menu
        </Button>
      )}
      <label>
        Event link
        <input
          aria-label="Event link"
          value={url}
          readOnly
          onFocus={(e) => e.target.select()}
        />
      </label>
      <Button className="full" disabled={busy} onClick={copy}>
        Copy link
      </Button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

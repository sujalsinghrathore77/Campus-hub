import { demoUsers, memberships } from "../../data/communityFixtures";
import type { CommunityState, EventPost, PostInput } from "../../data/models";
export function eventInstant(date: string, time: string) {
  const clock = time || "23:59";
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)
  )
    return NaN;
  const instant = Date.parse(`${date}T${clock}:00+05:30`);
  // Date.parse normalises impossible calendar dates; reject those explicitly.
  return Number.isFinite(instant) &&
    new Date(instant + 330 * 60_000).toISOString().slice(0, 16) ===
      `${date}T${clock}`
    ? instant
    : NaN;
}
export function acceptsRegistrations(details: Pick<EventPost["details"], "postKind" | "registrationEnabled">) {
  return details.postKind !== "announcement" || details.registrationEnabled === true;
}
export function eventEnded(event: EventPost, now = Date.now()) {
  return (
    acceptsRegistrations(event.details) && eventInstant(event.details.eventDate, event.details.endTime || "23:59") <=
    now
  );
}
export function inputFromEvent(event: EventPost): PostInput {
  const d = event.details;
  return {
    title: event.title,
    ...(d.registrationEnabled ? {registrationEnabled:d.registrationEnabled} : {}),
    ...(d.postKind ? {postKind:d.postKind} : {}),
    ...(d.announcementAudience ? {announcementAudience:d.announcementAudience} : {}),
    category: d.category,
    caption: d.caption,
    description: d.description,
    eventDate: d.eventDate,
    startTime: d.startTime,
    endTime: d.endTime,
    venueMode: d.venueMode,
    venueName: d.venueName,
    bookingId: d.bookingId,
    eligibilityRule: d.eligibilityRule,
    eligibility: d.eligibility,
    entryRules: d.entryRules,
    pricing: d.pricing,
    fee: d.fee,
    registrationOpensAt: d.registrationOpensAt,
    registrationClosesAt: d.registrationClosesAt,
    capacity: d.capacity,
    waitlistEnabled: d.waitlistEnabled,
    contact: d.contact,
    posterId: d.posterId,
    posterAlt: d.posterAlt,
    posterSample: d.posterSample,
    volunteerRole: d.volunteerRole,
    volunteerPlaces: d.volunteerPlaces,
    volunteerHours: d.volunteerHours,
    volunteerCertificate: d.volunteerCertificate,
  };
}
export function eventCounts(event: EventPost, state: CommunityState) {
  if (event.sharedCounts) return event.sharedCounts;
  return {
    interested:
      event.details.seedInterestedCount +
      state.interests.filter((r) => r.eventId === event.id).length,
    registered:
      event.details.seedRegistrationCount +
      state.registrations.filter(
        (r) => r.eventId === event.id && r.status === "registered",
      ).length,
    waitlisted: state.registrations.filter(
      (r) => r.eventId === event.id && r.status === "waitlisted",
    ).length,
    unanswered: state.questions.filter(
      (q) =>
        q.eventId === event.id && !q.deletedAt && !q.hiddenReason && !q.reply,
    ).length,
  };
}
export function canManage(
  event: EventPost,
  userId: string,
  assigned = memberships,
) {
  return assigned.some(
    (m) =>
      m.userId === userId &&
      m.clubId === event.details.clubId &&
      m.role === "lead",
  );
}
export function eligible(
  event: EventPost,
  userId: string,
  users = demoUsers,
  assigned = memberships,
) {
  const user = users.find((u) => u.id === userId);
  if (!user) return false;
  return event.details.eligibilityRule === "year-1"
    ? user.year === 1
    : event.details.eligibilityRule === "club-members"
      ? assigned.some(
          (m) => m.userId === userId && m.clubId === event.details.clubId,
        )
      : true;
}
export function registrationAvailability(
  event: EventPost,
  state: CommunityState,
  userId: string,
  now = Date.now(),
  users = demoUsers,
  assigned = memberships,
): { label: string; allowed: boolean; waitlist: boolean } {
  const d = event.details;
  if (!acceptsRegistrations(d)) return {label:"Announcements do not take registrations",allowed:false,waitlist:false};
  const own = state.registrations.find(
    (r) => r.userId === userId && r.eventId === event.id,
  );
  if(d.venueState==="changed"||(d.linkedBookingId&&event.venueBooking?.status!=="confirmed"&&!eventEnded(event,now)))return {label:"Venue changed",allowed:false,waitlist:false};
  if (d.status === "cancelled" || d.cancellationReason)
    return { label: "Event cancelled", allowed: false, waitlist: false };
  if (eventEnded(event, now))
    return { label: "Event ended", allowed: false, waitlist: false };
  if (own?.status === "registered")
    return { label: "Registered", allowed: false, waitlist: false };
  if (own?.status === "waitlisted")
    return { label: "On waitlist", allowed: false, waitlist: true };
  if (
    d.status !== "published" ||
    d.registrationsClosed ||
    now >= Date.parse(d.registrationClosesAt)
  )
    return { label: d.registrationsPaused && now < Date.parse(d.registrationClosesAt) ? "Registration paused" : "Registration closed", allowed: false, waitlist: false };
  if (now < Date.parse(d.registrationOpensAt))
    return { label: "Opens soon", allowed: false, waitlist: false };
  if (!eligible(event, userId, users, assigned))
    return { label: "Not eligible", allowed: false, waitlist: false };
  if (d.capacity !== null && eventCounts(event, state).registered >= d.capacity)
    return {
      label: d.waitlistEnabled ? "Join waitlist" : "Event full",
      allowed: d.waitlistEnabled,
      waitlist: d.waitlistEnabled,
    };
  return { label: "Register", allowed: true, waitlist: false };
}
export function publicEvents(state: CommunityState, userId: string) {
  return state.events.filter(
    (e) =>
      e.details.status === "published" ||
      ((e.details.status === "cancelled" || e.details.status === "archived") &&
        state.registrations.some(
          (r) =>
            r.eventId === e.id &&
            r.userId === userId &&
            r.status !== "cancelled",
        )),
  );
}
export function selectFeedEvents(
  state: CommunityState,
  userId: string,
  filter = "All",
  query = "",
  savedOnly = false,
) {
  // Saved is a personal collection, independent of the last Home filter.
  if (savedOnly) filter = "All";
  const builtinOrder = [
    "techfest",
    "robo",
    "alumni",
    "srujana-historical-sample",
  ];
  const text = query.trim().toLowerCase();
  return publicEvents(state, userId)
    .filter(
      (event) =>
        (!savedOnly ||
          state.saved.some(
            (s) => s.userId === userId && s.eventId === event.id,
          )) &&
        (filter !== "Following" ||
          state.follows.some(
            (f) => f.userId === userId && f.clubId === event.details.clubId,
          )) &&
        (filter !== "Club events" || event.type === "event") &&
        (filter !== "Volunteer calls" ||
          Boolean(event.details.volunteerRole)) &&
        `${event.title} ${event.club} ${event.venue} ${event.details.caption}`
          .toLowerCase()
          .includes(text),
    )
    .sort((a, b) => {
      const aIndex = builtinOrder.indexOf(a.id),
        bIndex = builtinOrder.indexOf(b.id);
      if (aIndex < 0 && bIndex < 0)
        return (
          Date.parse(b.details.publishedAt ?? b.details.createdAt) -
          Date.parse(a.details.publishedAt ?? a.details.createdAt)
        );
      if (aIndex < 0) return -1;
      if (bIndex < 0) return 1;
      return aIndex - bIndex;
    });
}

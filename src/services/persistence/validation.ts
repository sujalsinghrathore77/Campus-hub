import { blankDetails, blankInput } from "../../data/communityFixtures";
import type { CommunityState, DemoState } from "../../data/models";
type RecordValue = Record<string, unknown>;
const record = (v: unknown): v is RecordValue =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string";
const number = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const nullableText = (v: unknown) => v === null || text(v);
const bool = (v: unknown) => typeof v === "boolean";
const oneOf =
  (...values: unknown[]) =>
  (v: unknown) =>
    values.includes(v);
const shape = (
  value: unknown,
  fields: Record<string, (v: unknown) => boolean>,
): boolean =>
  record(value) &&
  Object.entries(fields).every(([key, check]) => check(value[key]));
const unique = (rows: RecordValue[], key: (r: RecordValue) => unknown) =>
  new Set(rows.map(key)).size === rows.length;
export function validLegacyState(value: unknown): value is DemoState {
  return (
    record(value) &&
    Array.isArray(value.registrations) &&
    value.registrations.every(text) &&
    Array.isArray(value.applications) &&
    value.applications.every((a) =>
      shape(a, { eventId: text, role: text, status: oneOf("applied") }),
    ) &&
    Array.isArray(value.bookings) &&
    value.bookings.every(
      (b) =>
        shape(b, {
          id: text,
          venueId: text,
          eventName: text,
          date: text,
          start: number,
          end: number,
          recruit: bool,
          status: oneOf("pending"),
          createdAt: text,
        }) &&
        b.start >= 0 &&
        b.end <= 24 &&
        b.end > b.start,
    )
  );
}
const userEvent = { userId: text, eventId: text };
const stamp = { createdAt: text };
const schemas: Record<string, Record<string, (v: unknown) => boolean>> = {
  interests: userEvent,
  saved: userEvent,
  company: { ...userEvent, ...stamp },
  follows: { userId: text, clubId: text },
  registrations: {
    ...userEvent,
    ...stamp,
    id: text,
    changedAt: text,
    status: oneOf("registered", "waitlisted", "cancelled", "event-cancelled"),
  },
  questions: {
    ...userEvent,
    ...stamp,
    id: text,
    text,
    deletedAt: nullableText,
    hiddenReason: nullableText,
    reply: (v) =>
      v === null || shape(v, { userId: text, clubId: text, text, ...stamp }),
  },
  reports: { id: text, questionId: text, userId: text, reason: text, ...stamp },
  updates: {
    id: text,
    eventId: text,
    clubId: text,
    kind: oneOf("general", "time", "venue", "deadline", "cancellation"),
    text,
    ...stamp,
  },
  notifications: {
    ...userEvent,
    id: text,
    title: text,
    text,
    read: bool,
    ...stamp,
  },
  connections: {
    id: text,
    eventId: text,
    fromUserId: text,
    toUserId: text,
    status: oneOf("pending", "accepted", "declined", "blocked"),
    ...stamp,
  },
  blocks: { userId: text, blockedUserId: text },
  volunteerApplications: { ...userEvent, role: text, status: oneOf("applied") },
};
function validEvent(value: unknown): boolean {
  if (
    !shape(value, {
      id: text,
      title: text,
      club: text,
      initials: text,
      venue: text,
      date: text,
      time: text,
      type: oneOf("event", "volunteer"),
    }) ||
    !record(value)
  )
    return false;
  const details = value.details;
  if (!record(details)) return false;
  if (details.postKind !== undefined && details.postKind !== "announcement") return false;
  if (details.announcementAudience !== undefined && (details.postKind !== "announcement" || !oneOf("college","club-members")(details.announcementAudience))) return false;
  if ((details.registrationEnabled !== undefined && details.registrationEnabled !== true) ||
      (details.registrationsPaused !== undefined && details.registrationsPaused !== true)) return false;
  const template = blankDetails("", "", "");
  for (const [key, expected] of Object.entries(template)) {
    const actual = details[key];
    if (["posterId", "pinnedQuestionId", "publishedAt"].includes(key)) {
      if (!nullableText(actual)) return false;
    } else if (
      ["capacity", "volunteerPlaces", "volunteerHours"].includes(key)
    ) {
      if (actual !== null && (!number(actual) || actual <= 0)) return false;
    } else if (
      typeof actual !== typeof expected ||
      (typeof actual === "number" && !number(actual))
    )
      return false;
  }
  return (
    oneOf("draft", "published", "cancelled", "archived")(details.status) &&
    oneOf("tbc", "external", "booking")(details.venueMode) &&
    oneOf("all-students", "year-1", "club-members")(details.eligibilityRule) &&
    oneOf("free", "paid")(details.pricing) &&
    number(details.revision) &&
    Number.isInteger(details.revision) &&
    details.revision >= 0 &&
    number(details.seedInterestedCount) &&
    details.seedInterestedCount >= 0 &&
    number(details.seedRegistrationCount) &&
    details.seedRegistrationCount >= 0
  );
}
export function validCommunityState(value: unknown): value is CommunityState {
  if (
    !record(value) ||
    value.schemaVersion !== 2 ||
    !number(value.revision) ||
    !Number.isInteger(value.revision) ||
    value.revision < 0 ||
    !bool(value.legacyImported)
  )
    return false;
  if (
    !Array.isArray(value.events) ||
    !value.events.every(validEvent) ||
    !unique(value.events, (r) => r.id)
  )
    return false;
  return Object.entries(schemas).every(([key, fields]) => {
    const rows = value[key];
    if (!Array.isArray(rows) || !rows.every((r) => shape(r, fields)))
      return false;
    if (
      [
        "interests",
        "saved",
        "company",
        "volunteerApplications",
        "registrations",
      ].includes(key)
    )
      return unique(rows, (r) => JSON.stringify([r.userId, r.eventId]));
    if (key === "follows")
      return unique(rows, (r) => JSON.stringify([r.userId, r.clubId]));
    if (key === "blocks")
      return unique(rows, (r) => JSON.stringify([r.userId, r.blockedUserId]));
    return !("id" in fields) || unique(rows, (r) => r.id);
  });
}

export function validPostInput(value: unknown): boolean {
  if (!record(value)) return false;
  if (value.postKind !== undefined && value.postKind !== "announcement") return false;
  if (value.announcementAudience !== undefined && (value.postKind !== "announcement" || !oneOf("college","club-members")(value.announcementAudience))) return false;
  if (value.registrationEnabled !== undefined && value.registrationEnabled !== true) return false;
  return Object.entries(blankInput()).every(([key, expected]) => {
    const actual = value[key];
    if (key === "posterId") return nullableText(actual);
    if (["capacity", "volunteerPlaces", "volunteerHours"].includes(key))
      return actual === null || number(actual);
    return typeof actual === typeof expected;
  });
}
/** Schema paths only. No saved values are included in diagnostics. */
export function communityIssue(value: unknown): string {
  if (!record(value)) return "root";
  if (!Array.isArray(value.events)) return "events";
  for (const event of value.events) {
    if (validEvent(event)) continue;
    if (!record(event) || !record(event.details)) return "events.details";
    for (const [key, expected] of Object.entries(blankDetails("", "", ""))) {
      const actual = event.details[key];
      if (["posterId", "pinnedQuestionId", "publishedAt"].includes(key)) {
        if (!nullableText(actual)) return `events.details.${key}`;
      } else if (
        ["capacity", "volunteerPlaces", "volunteerHours"].includes(key)
      ) {
        if (actual !== null && (!number(actual) || actual <= 0))
          return `events.details.${key}`;
      } else if (typeof actual !== typeof expected)
        return `events.details.${key}.type-${typeof actual}`;
    }
    return "events.status-or-fields";
  }
  for (const [key, fields] of Object.entries(schemas)) {
    const rows = value[key];
    if (!Array.isArray(rows)) return key;
    for (const row of rows) {
      if (!record(row)) return `${key}.record`;
      for (const [field, check] of Object.entries(fields))
        if (!check(row[field])) return `${key}.${field}`;
    }
  }
  return "schema-or-duplicate-records";
}

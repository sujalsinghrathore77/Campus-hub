import {
  clubs,
  defaultUserId,
  demoUsers,
  initialCommunity,
  memberships,
  blankDetails,
  blankInput,
  includeFeedCatalog,
} from "./communityData";
import { STORAGE_KEY } from "./service";
import type {
  CommunityState,
  EventPost,
  PostInput,
  Registration,
  UpdateKind,
  Membership,
  EventQuestion,
  VolunteerApplication,
} from "./models";
export const COMMUNITY_KEY = "campusevent.community.v2";
export const DEMO_USER_KEY = "campusevent.demo-user.v1";
export const COMMUNITY_CHANGED = "campusevent:community-change";
type StorageLike = Pick<Storage, "getItem" | "setItem">;
const clone = <T>(value: T): T => structuredClone(value);
export function eventInstant(date: string, time: string) {
  return Date.parse(`${date}T${time || "23:59"}:00+05:30`);
}
export function eventEnded(event: EventPost, now = Date.now()) {
  return (
    eventInstant(event.details.eventDate, event.details.endTime || "23:59") <=
    now
  );
}
export function inputFromEvent(event: EventPost): PostInput {
  const d = event.details;
  return {
    title: event.title,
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
export function canManage(event: EventPost, userId: string) {
  return memberships.some(
    (m) =>
      m.userId === userId &&
      m.clubId === event.details.clubId &&
      m.role === "lead",
  );
}
export function eligible(event: EventPost, userId: string) {
  const user = demoUsers.find((u) => u.id === userId);
  if (!user) return false;
  return event.details.eligibilityRule === "year-1"
    ? user.year === 1
    : event.details.eligibilityRule === "club-members"
      ? memberships.some(
          (m) => m.userId === userId && m.clubId === event.details.clubId,
        )
      : true;
}
export function registrationAvailability(
  event: EventPost,
  state: CommunityState,
  userId: string,
  now = Date.now(),
): { label: string; allowed: boolean; waitlist: boolean } {
  const d = event.details;
  const own = state.registrations.find(
    (r) => r.userId === userId && r.eventId === event.id,
  );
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
    return { label: "Registration closed", allowed: false, waitlist: false };
  if (now < Date.parse(d.registrationOpensAt))
    return { label: "Opens soon", allowed: false, waitlist: false };
  if (!eligible(event, userId))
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
    "srujana-historical-sample",
    "techfest",
    "robo",
    "alumni",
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

export class CommunityService {
  constructor(
    private storage: StorageLike,
    readonly key = COMMUNITY_KEY,
    private now: () => number = Date.now,
    private changed: () => void = () => {},
  ) {}
  currentUser() {
    return (
      demoUsers.find(
        (u) => u.id === this.storage.getItem(`${this.key}:user`),
      ) ?? demoUsers.find((u) => u.id === defaultUserId)!
    );
  }
  switchUser(userId: string) {
    if (!demoUsers.some((u) => u.id === userId))
      throw new Error("Choose a known demo user.");
    this.writeRaw(`${this.key}:user`, userId);
    this.changed();
  }
  leadMemberships(): Membership[] {
    return memberships.filter(
      (m) => m.userId === this.currentUser().id && m.role === "lead",
    );
  }
  private stamp() {
    return new Date(this.now()).toISOString();
  }
  read(): CommunityState {
    const raw = this.storage.getItem(this.key);
    if (!raw) {
      let legacy: string[] = [];
      let legacyApplications: VolunteerApplication[] = [];
      try {
        const old = JSON.parse(this.storage.getItem(STORAGE_KEY) ?? "{}");
        legacyApplications = Array.isArray(old.applications)
          ? old.applications.filter(
              (a: VolunteerApplication) =>
                a && typeof a.eventId === "string" && a.status === "applied",
            )
          : [];
        legacy = Array.isArray(old.registrations)
          ? old.registrations.filter(
              (id: unknown): id is string => typeof id === "string",
            )
          : [];
      } catch {
        /* Do not modify malformed legacy storage. */
      }
      return initialCommunity(legacy, legacyApplications);
    }
    try {
      const state = JSON.parse(raw) as CommunityState;
      if (
        state.schemaVersion !== 2 ||
        !Number.isInteger(state.revision) ||
        ![
          "events",
          "interests",
          "saved",
          "follows",
          "registrations",
          "questions",
          "reports",
          "updates",
          "notifications",
          "company",
          "connections",
          "blocks",
          "volunteerApplications",
        ].every((k) => Array.isArray(state[k as keyof CommunityState]))
      )
        throw new Error();
      return includeFeedCatalog(state);
    } catch {
      throw new Error(
        "Saved community data could not be read. It has been preserved. Export or repair it before continuing; nothing was reset.",
      );
    }
  }
  private writeRaw(key: string, value: string) {
    try {
      this.storage.setItem(key, value);
    } catch {
      throw new Error(
        "Could not save on this device. Check browser storage and retry; no action was completed.",
      );
    }
  }
  private mutate<T>(fn: (state: CommunityState) => T): T {
    const state = clone(this.read());
    const result = fn(state);
    state.revision += 1;
    this.writeRaw(this.key, JSON.stringify(state));
    this.changed();
    return result;
  }
  private find(state: CommunityState, eventId: string) {
    const e = state.events.find((x) => x.id === eventId);
    if (!e) throw new Error("This event was not found.");
    return e;
  }
  private managed(state: CommunityState, eventId: string) {
    const e = this.find(state, eventId);
    if (!canManage(e, this.currentUser().id))
      throw new Error(
        "Only an authorised lead for this club can manage this event.",
      );
    return e;
  }
  getEvent(eventId: string, preview = false) {
    const s = this.read();
    const e = this.find(s, eventId);
    if (preview && canManage(e, this.currentUser().id)) return e;
    if (!publicEvents(s, this.currentUser().id).some((p) => p.id === eventId))
      throw new Error("This event is unavailable to this student.");
    return e;
  }
  private touch(e: EventPost) {
    e.details.updatedAt = this.stamp();
    e.details.revision += 1;
  }
  createDraft(membershipId: string, requestId: string) {
    return this.mutate((state) => {
      const membership = this.leadMemberships().find(
        (m) => m.id === membershipId,
      );
      if (!membership)
        throw new Error("You do not have a lead membership for this club.");
      const existing = state.events.find((e) => e.id === requestId);
      if (existing) {
        this.managed(state, existing.id);
        return existing;
      }
      const club = clubs.find((c) => c.id === membership.clubId)!;
      const event: EventPost = {
        id: requestId,
        type: "event",
        title: "Untitled event",
        club: club.name,
        initials: club.initials,
        venue: "Venue to be confirmed",
        date: "",
        time: "",
        details: blankDetails(club.id, membership.userId, this.stamp()),
      };
      state.events.push(event);
      return event;
    });
  }
  validatePost(
    input: PostInput,
    state = this.read(),
    publishing = true,
  ): string[] {
    const errors: string[] = [];
    if (!input.title.trim() || input.title.trim() === "Untitled event")
      errors.push("Add an event title.");
    const limits: [string, string, number][] = [
      ["Title", input.title, 120],
      ["Caption", input.caption, 240],
      ["Description", input.description, 5000],
      ["Eligibility", input.eligibility, 500],
      ["Entry rules", input.entryRules, 500],
      ["Contact", input.contact, 300],
      ["Alt text", input.posterAlt, 300],
      ["Venue", input.venueName, 160],
      ["Volunteer role", input.volunteerRole, 100],
    ];
    limits.forEach(([name, value, max]) => {
      if (value.length > max)
        errors.push(`${name} must be ${max} characters or fewer.`);
    });
    if (
      input.capacity !== null &&
      (!Number.isInteger(input.capacity) ||
        input.capacity < 1 ||
        input.capacity > 100000)
    )
      errors.push("Capacity must be a whole number from 1 to 100,000.");
    if (
      !["free", "paid"].includes(input.pricing) ||
      !["all-students", "year-1", "club-members"].includes(
        input.eligibilityRule,
      ) ||
      !["tbc", "external", "booking"].includes(input.venueMode)
    )
      errors.push("Choose valid entry and venue options.");
    if (!publishing)
      return errors.filter((e) => !e.startsWith("Add an event title"));
    if (
      !input.category.trim() ||
      !input.caption.trim() ||
      !input.description.trim()
    )
      errors.push("Add a category, caption and full description.");
    const start = eventInstant(input.eventDate, input.startTime);
    const end = eventInstant(input.eventDate, input.endTime || "23:59");
    if (
      !input.eventDate ||
      !input.startTime ||
      !Number.isFinite(start) ||
      start <= this.now()
    )
      errors.push(
        "Choose a future event date and start time. Historical samples stay in preview.",
      );
    if (input.endTime && (!Number.isFinite(end) || end <= start))
      errors.push("The event end must be after its start on the same day.");
    const open = Date.parse(input.registrationOpensAt);
    const close = Date.parse(input.registrationClosesAt);
    if (
      !Number.isFinite(open) ||
      !Number.isFinite(close) ||
      close <= open ||
      close > start ||
      close <= this.now()
    )
      errors.push(
        "Set registration opening and closing times, closing after opening and no later than the event start.",
      );
    if (
      !input.eligibility.trim() ||
      !input.entryRules.trim() ||
      !input.contact.trim()
    )
      errors.push(
        "Add eligibility, entry rules and organiser help information.",
      );
    if (
      input.pricing === "paid" &&
      (!input.fee.trim() || input.fee.length > 80)
    )
      errors.push(
        "Add a fee label (up to 80 characters); payments are not processed here.",
      );
    if (
      input.posterSample &&
      !/demo|sample|historical/i.test(`${input.title} ${input.caption}`)
    )
      errors.push(
        "Historical sample artwork may be published only in a clearly labelled demo or historical post.",
      );
    if (input.posterId && !input.posterAlt.trim())
      errors.push("Add descriptive alt text for your poster.");
    if (input.venueMode === "external" && !input.venueName.trim())
      errors.push(
        "Name the off-campus or online venue, or choose Venue to be confirmed.",
      );
    if (
      input.venueMode === "external" &&
      /auditorium|seminar|library|campus|block\s|lab|sports ground|indoor court/i.test(
        input.venueName,
      )
    )
      errors.push(
        "Campus spaces must be linked to an approved booking or shown as Venue to be confirmed.",
      );
    if (input.venueMode === "booking")
      errors.push(
        "Campus booking approval is pending in this demo. Choose Venue to be confirmed to publish without a confirmed venue.",
      );
    if (
      input.volunteerRole.trim() &&
      (!input.volunteerPlaces ||
        !Number.isInteger(input.volunteerPlaces) ||
        input.volunteerPlaces < 1 ||
        !input.volunteerHours ||
        input.volunteerHours <= 0)
    )
      errors.push(
        "Add valid volunteer places and hours, or remove the optional volunteer role.",
      );
    void state;
    return errors;
  }
  saveDraft(eventId: string, input: PostInput, expectedRevision: number) {
    // Ignore client-supplied identity/lifecycle/count fields; membership owns them.
    input = Object.fromEntries(
      Object.keys(blankInput()).map((key) => [
        key,
        input[key as keyof PostInput],
      ]),
    ) as unknown as PostInput;
    return this.mutate((state) => {
      const event = this.managed(state, eventId);
      if (!["draft", "published"].includes(event.details.status))
        throw new Error("Cancelled or archived posts cannot be edited.");
      if (event.details.revision !== expectedRevision)
        throw new Error(
          "This post changed in another tab. Reload the latest version before saving. Your unsaved form is still here.",
        );
      const errors = this.validatePost(
        input,
        state,
        event.details.status === "published",
      );
      if (errors.length) throw new Error(errors.join(" "));
      if (
        input.capacity !== null &&
        input.capacity < eventCounts(event, state).registered
      )
        throw new Error(
          "Capacity cannot be lower than existing registrations.",
        );
      const previous = clone(event);
      const { title, ...details } = input;
      Object.assign(event.details, details);
      event.title = title.trim() || "Untitled event";
      event.venue =
        input.venueMode === "tbc"
          ? "Venue to be confirmed"
          : input.venueMode === "booking"
            ? "Venue approval pending"
            : input.venueName.trim();
      event.date = input.eventDate;
      event.time = input.startTime;
      this.touch(event);
      if (event.details.status === "published") {
        const timeChanged = ["eventDate", "startTime", "endTime"].some(
          (k) =>
            previous.details[k as keyof typeof previous.details] !==
            event.details[k as keyof typeof event.details],
        );
        const venueChanged = ["venueMode", "venueName", "bookingId"].some(
          (k) =>
            previous.details[k as keyof typeof previous.details] !==
            event.details[k as keyof typeof event.details],
        );
        if (timeChanged)
          this.addUpdate(
            state,
            event,
            "time",
            `Event time changed to ${input.eventDate}, ${input.startTime}${input.endTime ? `–${input.endTime}` : ""} (IST).`,
          );
        if (venueChanged)
          this.addUpdate(
            state,
            event,
            "venue",
            `Venue update: ${event.venue}.`,
          );
        if (
          previous.details.registrationClosesAt !== details.registrationClosesAt
        )
          this.addUpdate(
            state,
            event,
            "deadline",
            `Registration deadline updated to ${new Date(details.registrationClosesAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.`,
          );
        this.promote(state, event);
      }
      return event;
    });
  }
  publish(eventId: string) {
    return this.mutate((state) => {
      const e = this.managed(state, eventId);
      if (e.details.status === "published") return e;
      if (e.details.status !== "draft")
        throw new Error("Only a draft can be published.");
      const errors = this.validatePost(inputFromEvent(e), state);
      if (errors.length) throw new Error(errors.join(" "));
      e.details.status = "published";
      e.details.publishedAt = this.stamp();
      this.touch(e);
      return e;
    });
  }
  lifecycle(
    eventId: string,
    action: "close" | "cancel" | "archive",
    reason = "",
  ) {
    return this.mutate((state) => {
      const e = this.managed(state, eventId);
      if (action === "close") {
        if (e.details.status !== "published")
          throw new Error("Only a published event has open registrations.");
        e.details.registrationsClosed = true;
      }
      if (action === "cancel") {
        if (e.details.status === "cancelled") return;
        if (e.details.status !== "published")
          throw new Error("Only a published event can be cancelled.");
        this.requireText(reason, 5, 500, "cancellation reason");
        e.details.status = "cancelled";
        e.details.cancellationReason = reason.trim();
        this.addUpdate(state, e, "cancellation", reason.trim());
        state.registrations
          .filter(
            (r) =>
              r.eventId === eventId &&
              ["registered", "waitlisted"].includes(r.status),
          )
          .forEach((r) => {
            r.status = "event-cancelled";
            r.changedAt = this.stamp();
          });
        state.company = state.company.filter((c) => c.eventId !== eventId);
        state.connections
          .filter((c) => c.eventId === eventId && c.status === "pending")
          .forEach((c) => {
            c.status = "declined";
          });
      }
      if (action === "archive") {
        e.details.status = "archived";
        e.details.registrationsClosed = true;
      }
      this.touch(e);
    });
  }
  private assertPublic(state: CommunityState, eventId: string) {
    const e = this.find(state, eventId);
    if (
      !publicEvents(state, this.currentUser().id).some((p) => p.id === eventId)
    )
      throw new Error("This event is not available.");
    return e;
  }
  private setUserEvent(
    field: "interests" | "saved",
    eventId: string,
    value: boolean,
  ) {
    this.mutate((state) => {
      const e = this.assertPublic(state, eventId);
      if (field === "interests" && e.details.status !== "published")
        throw new Error("Interest is closed for this event.");
      const userId = this.currentUser().id;
      state[field] = state[field].filter(
        (r) => r.userId !== userId || r.eventId !== eventId,
      );
      if (value) state[field].push({ userId, eventId });
    });
  }
  applyVolunteer(eventId: string) {
    this.mutate((s) => {
      const e = this.assertPublic(s, eventId);
      if (
        !e.details.volunteerRole ||
        e.details.status !== "published" ||
        eventEnded(e, this.now())
      )
        throw new Error("Volunteer applications are closed.");
      const userId = this.currentUser().id;
      if (
        !s.volunteerApplications.some(
          (a) => a.eventId === eventId && a.userId === userId,
        )
      )
        s.volunteerApplications.push({
          userId,
          eventId,
          role: e.details.volunteerRole,
          status: "applied",
        });
    });
  }
  setInterest(eventId: string, value: boolean) {
    this.setUserEvent("interests", eventId, value);
  }
  setSaved(eventId: string, value: boolean) {
    this.setUserEvent("saved", eventId, value);
  }
  setFollow(clubId: string, value: boolean) {
    this.mutate((state) => {
      if (!clubs.some((c) => c.id === clubId))
        throw new Error("Club not found.");
      const userId = this.currentUser().id;
      state.follows = state.follows.filter(
        (f) => f.userId !== userId || f.clubId !== clubId,
      );
      if (value) state.follows.push({ userId, clubId });
    });
  }
  register(eventId: string, acknowledgeRules: boolean) {
    return this.mutate((state) => {
      const e = this.assertPublic(state, eventId);
      const userId = this.currentUser().id;
      const existing = state.registrations.find(
        (r) => r.eventId === eventId && r.userId === userId,
      );
      if (existing && ["registered", "waitlisted"].includes(existing.status))
        return existing;
      const available = registrationAvailability(e, state, userId, this.now());
      if (!available.allowed) throw new Error(available.label);
      if (!acknowledgeRules)
        throw new Error("Confirm you meet the eligibility and entry rules.");
      const status = available.waitlist ? "waitlisted" : "registered";
      const registration: Registration = existing ?? {
        id: `${eventId}:${userId}`,
        eventId,
        userId,
        status,
        createdAt: this.stamp(),
        changedAt: this.stamp(),
      };
      registration.status = status;
      registration.createdAt = this.stamp();
      registration.changedAt = this.stamp();
      if (!existing) state.registrations.push(registration);
      return registration;
    });
  }
  cancelRegistration(eventId: string) {
    this.mutate((state) => {
      const e = this.find(state, eventId);
      const r = state.registrations.find(
        (x) => x.eventId === eventId && x.userId === this.currentUser().id,
      );
      if (!r || !["registered", "waitlisted"].includes(r.status)) return;
      r.status = "cancelled";
      r.changedAt = this.stamp();
      this.promote(state, e);
    });
  }
  private promote(state: CommunityState, e: EventPost) {
    if (
      e.details.status !== "published" ||
      e.details.registrationsClosed ||
      eventEnded(e, this.now()) ||
      this.now() >= Date.parse(e.details.registrationClosesAt)
    )
      return;
    const waiting = state.registrations
      .filter((r) => r.eventId === e.id && r.status === "waitlisted")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const r of waiting) {
      if (
        e.details.capacity !== null &&
        eventCounts(e, state).registered >= e.details.capacity
      )
        break;
      if (!eligible(e, r.userId)) continue;
      r.status = "registered";
      r.changedAt = this.stamp();
      this.notify(
        state,
        r.userId,
        e,
        "A place is yours",
        "You were promoted from the waitlist. This is a device-local demo registration.",
      );
    }
  }
  registrants(eventId: string, query = "") {
    const s = this.read();
    this.managed(s, eventId);
    return s.registrations
      .filter((r) => r.eventId === eventId)
      .map((r) => ({
        ...r,
        name: demoUsers.find((u) => u.id === r.userId)?.name ?? "Demo student",
      }))
      .filter((r) =>
        `${r.name} ${r.status}`.toLowerCase().includes(query.toLowerCase()),
      );
  }
  questions(eventId: string, moderation = false) {
    const s = this.read();
    if (moderation) this.managed(s, eventId);
    else this.assertPublic(s, eventId);
    return s.questions.filter(
      (q) =>
        q.eventId === eventId &&
        !q.deletedAt &&
        (moderation || !q.hiddenReason),
    );
  }
  private requireText(text: string, min: number, max: number, label: string) {
    if (
      typeof text !== "string" ||
      text.trim().length < min ||
      text.trim().length > max
    )
      throw new Error(`Enter a ${label} between ${min} and ${max} characters.`);
  }
  ask(eventId: string, text: string) {
    return this.mutate((state) => {
      const e = this.assertPublic(state, eventId);
      if (e.details.status !== "published")
        throw new Error("Questions are closed for this event.");
      this.requireText(text, 1, 600, "question");
      const userId = this.currentUser().id;
      if (
        state.questions.filter(
          (q) =>
            q.userId === userId && Date.parse(q.createdAt) > this.now() - 60000,
        ).length >= 5
      )
        throw new Error("Please wait a minute before asking another question.");
      const duplicate = state.questions.find(
        (q) =>
          q.userId === userId &&
          q.eventId === eventId &&
          q.text === text.trim() &&
          !q.deletedAt &&
          Date.parse(q.createdAt) > this.now() - 5000,
      );
      if (duplicate) return duplicate;
      const q: EventQuestion = {
        id: crypto.randomUUID(),
        eventId,
        userId,
        text: text.trim(),
        createdAt: this.stamp(),
        reply: null,
        deletedAt: null,
        hiddenReason: null,
      };
      state.questions.push(q);
      return q;
    });
  }
  deleteQuestion(questionId: string) {
    this.mutate((s) => {
      const q = s.questions.find((q) => q.id === questionId);
      if (!q || q.userId !== this.currentUser().id)
        throw new Error("You can delete only your own questions.");
      q.deletedAt = this.stamp();
    });
  }
  reply(questionId: string, text: string) {
    this.mutate((s) => {
      const q = s.questions.find((q) => q.id === questionId);
      if (!q || q.deletedAt || q.hiddenReason)
        throw new Error("Question unavailable.");
      const e = this.managed(s, q.eventId);
      this.requireText(text, 1, 1000, "reply");
      q.reply = {
        userId: this.currentUser().id,
        clubId: e.details.clubId,
        text: text.trim(),
        createdAt: this.stamp(),
      };
    });
  }
  pin(questionId: string | null, eventId: string) {
    this.mutate((s) => {
      const e = this.managed(s, eventId);
      if (
        questionId &&
        !s.questions.some(
          (q) =>
            q.id === questionId &&
            q.eventId === eventId &&
            q.reply &&
            !q.deletedAt &&
            !q.hiddenReason,
        )
      )
        throw new Error("Only a visible answered question can be pinned.");
      e.details.pinnedQuestionId = questionId;
      this.touch(e);
    });
  }
  report(questionId: string, reason: string) {
    this.mutate((s) => {
      const q = s.questions.find((q) => q.id === questionId);
      if (!q || q.deletedAt || q.hiddenReason)
        throw new Error("Question unavailable.");
      this.assertPublic(s, q.eventId);
      this.requireText(reason, 5, 500, "report reason");
      const userId = this.currentUser().id;
      if (
        !s.reports.some(
          (r) => r.questionId === questionId && r.userId === userId,
        )
      )
        s.reports.push({
          id: crypto.randomUUID(),
          questionId,
          userId,
          reason: reason.trim(),
          createdAt: this.stamp(),
        });
    });
  }
  hide(questionId: string, reason: string) {
    this.mutate((s) => {
      const q = s.questions.find((q) => q.id === questionId);
      if (!q || q.deletedAt) throw new Error("Question unavailable.");
      const e = this.managed(s, q.eventId);
      this.requireText(reason, 5, 500, "moderation reason");
      q.hiddenReason = reason.trim();
      if (e.details.pinnedQuestionId === questionId)
        e.details.pinnedQuestionId = null;
    });
  }
  private notify(
    s: CommunityState,
    userId: string,
    e: EventPost,
    title: string,
    text: string,
  ) {
    s.notifications.push({
      id: crypto.randomUUID(),
      userId,
      eventId: e.id,
      title,
      text,
      createdAt: this.stamp(),
      read: false,
    });
  }
  private addUpdate(
    s: CommunityState,
    e: EventPost,
    kind: UpdateKind,
    text: string,
  ) {
    const last = s.updates.filter((u) => u.eventId === e.id).at(-1);
    if (last?.kind === kind && last.text === text) return;
    s.updates.push({
      id: crypto.randomUUID(),
      eventId: e.id,
      clubId: e.details.clubId,
      kind,
      text,
      createdAt: this.stamp(),
    });
    if (["time", "venue", "cancellation"].includes(kind))
      s.registrations
        .filter(
          (r) =>
            r.eventId === e.id &&
            (r.status === "registered" ||
              (kind === "cancellation" && r.status === "waitlisted")),
        )
        .forEach((r) =>
          this.notify(
            s,
            r.userId,
            e,
            `${e.title}: ${kind === "cancellation" ? "cancelled" : `${kind} update`}`,
            text,
          ),
        );
  }
  postUpdate(eventId: string, kind: UpdateKind, text: string) {
    this.mutate((s) => {
      const e = this.managed(s, eventId);
      if (e.details.status !== "published")
        throw new Error("Only published events accept updates.");
      if (kind !== "general" && kind !== "deadline")
        throw new Error(
          "Use Edit post for time, venue or deadline changes, or Cancel event for a cancellation.",
        );
      this.requireText(text, 1, 1000, "update");
      this.addUpdate(s, e, kind, text.trim());
      this.touch(e);
    });
  }
  readNotification(id: string) {
    this.mutate((s) => {
      const n = s.notifications.find(
        (n) => n.id === id && n.userId === this.currentUser().id,
      );
      if (!n) throw new Error("Notification unavailable.");
      n.read = true;
    });
  }
  setCompany(eventId: string, visible: boolean) {
    this.mutate((s) => {
      const e = this.assertPublic(s, eventId);
      if (
        visible &&
        (e.details.status !== "published" || eventEnded(e, this.now()))
      )
        throw new Error("Company matching is closed for this event.");
      const userId = this.currentUser().id;
      s.company = s.company.filter(
        (c) => c.eventId !== eventId || c.userId !== userId,
      );
      if (visible) s.company.push({ eventId, userId, createdAt: this.stamp() });
      else
        s.connections
          .filter(
            (c) =>
              c.eventId === eventId &&
              (c.fromUserId === userId || c.toUserId === userId),
          )
          .forEach((c) => {
            if (c.status === "pending" || c.status === "accepted")
              c.status = "declined";
          });
    });
  }
  companyPeople(eventId: string) {
    const s = this.read();
    this.assertPublic(s, eventId);
    const userId = this.currentUser().id;
    if (!s.company.some((c) => c.eventId === eventId && c.userId === userId))
      return [];
    return s.company
      .filter(
        (c) =>
          c.eventId === eventId &&
          c.userId !== userId &&
          !s.blocks.some(
            (b) =>
              (b.userId === userId && b.blockedUserId === c.userId) ||
              (b.userId === c.userId && b.blockedUserId === userId),
          ),
      )
      .map((c) => ({
        userId: c.userId,
        name: demoUsers.find((u) => u.id === c.userId)?.name ?? "Demo student",
      }));
  }
  requestConnection(eventId: string, toUserId: string) {
    this.mutate((s) => {
      const userId = this.currentUser().id;
      const e = this.assertPublic(s, eventId);
      if (e.details.status !== "published" || eventEnded(e, this.now()))
        throw new Error("Company matching is closed.");
      if (
        userId === toUserId ||
        ![userId, toUserId].every((id) =>
          s.company.some((c) => c.eventId === eventId && c.userId === id),
        )
      )
        throw new Error("Both students must opt in to company visibility.");
      if (
        s.blocks.some(
          (b) =>
            (b.userId === userId && b.blockedUserId === toUserId) ||
            (b.userId === toUserId && b.blockedUserId === userId),
        )
      )
        throw new Error("Connection requests are blocked.");
      const existing = s.connections.find(
        (c) =>
          c.eventId === eventId &&
          ((c.fromUserId === userId && c.toUserId === toUserId) ||
            (c.fromUserId === toUserId && c.toUserId === userId)),
      );
      if (existing) return;
      s.connections.push({
        id: crypto.randomUUID(),
        eventId,
        fromUserId: userId,
        toUserId,
        status: "pending",
        createdAt: this.stamp(),
      });
    });
  }
  respondConnection(
    requestId: string,
    response: "accepted" | "declined" | "blocked",
  ) {
    this.mutate((s) => {
      const r = s.connections.find((c) => c.id === requestId);
      const userId = this.currentUser().id;
      if (!r || r.toUserId !== userId || r.status !== "pending")
        throw new Error("This pending request is not addressed to you.");
      if (
        !s.company.some((c) => c.eventId === r.eventId && c.userId === userId)
      )
        throw new Error("Opt in before accepting a connection.");
      if (response === "accepted") {
        const event = this.assertPublic(s, r.eventId);
        if (
          event.details.status !== "published" ||
          eventEnded(event, this.now())
        )
          throw new Error("Company matching is closed for this event.");
        if (
          ![r.fromUserId, r.toUserId].every((id) =>
            s.company.some((c) => c.eventId === r.eventId && c.userId === id),
          )
        )
          throw new Error(
            "Both students must still opt in to company visibility.",
          );
      }
      r.status = response;
      if (
        response === "blocked" &&
        !s.blocks.some(
          (b) => b.userId === userId && b.blockedUserId === r.fromUserId,
        )
      )
        s.blocks.push({ userId, blockedUserId: r.fromUserId });
    });
  }
  blockUser(otherId: string) {
    this.mutate((s) => {
      const userId = this.currentUser().id;
      if (otherId === userId || !demoUsers.some((u) => u.id === otherId))
        throw new Error("Choose another demo user.");
      if (
        !s.blocks.some(
          (b) => b.userId === userId && b.blockedUserId === otherId,
        )
      )
        s.blocks.push({ userId, blockedUserId: otherId });
      s.connections
        .filter(
          (c) =>
            (c.fromUserId === userId && c.toUserId === otherId) ||
            (c.fromUserId === otherId && c.toUserId === userId),
        )
        .forEach((c) => {
          c.status = "blocked";
        });
    });
  }
  connectionDetails(requestId: string) {
    const s = this.read();
    const userId = this.currentUser().id;
    const r = s.connections.find((c) => c.id === requestId);
    if (
      !r ||
      r.status !== "accepted" ||
      ![r.fromUserId, r.toUserId].includes(userId) ||
      ![r.fromUserId, r.toUserId].every((id) =>
        s.company.some((c) => c.eventId === r.eventId && c.userId === id),
      )
    )
      throw new Error(
        "Connection details require mutual acceptance and active visibility.",
      );
    const event = this.assertPublic(s, r.eventId);
    if (event.details.status !== "published" || eventEnded(event, this.now()))
      throw new Error("Company matching is closed for this event.");
    const otherId = r.fromUserId === userId ? r.toUserId : r.fromUserId;
    const name =
      demoUsers.find((u) => u.id === otherId)?.name ?? "Demo student";
    return `${name} · sample user. You both accepted an introduction for this event. Arrange a public meeting point in person; no phone or email is shared in this demo.`;
  }
}
export const community = new CommunityService(
  {
    getItem: (k) => localStorage.getItem(k),
    setItem: (k, v) => localStorage.setItem(k, v),
  },
  COMMUNITY_KEY,
  Date.now,
  () => window.dispatchEvent(new Event(COMMUNITY_CHANGED)),
);

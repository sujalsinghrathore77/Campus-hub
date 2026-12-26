import {decorateBooking,linkedInputErrors,type BookingContext} from "./bookingEvents/domain";
import {demoData} from "./persistence/demoData";
import {readWorkflow} from "./workflow/demoStore";
import { decodeDemoSession } from "./demo/workspaceSession";
import { communityFacade, serverNow } from "./shared/runtime";
import {
  blankDetails,
  blankInput,
  clubs,
  defaultUserId,
  demoUsers,
  memberships,
} from "../data/communityFixtures";
import type {
  CommunityState,
  DemoUser,
  Club,
  EventPost,
  Membership,
  PostInput,
  Registration,
  UpdateKind,
} from "../data/models";
import { createCompanyOperations } from "../features/company/companyService";
import { createDiscussionOperations } from "../features/discussions/discussionService";
import {
  acceptsRegistrations,
  canManage,
  eligible,
  eventCounts,
  eventEnded,
  inputFromEvent,
  publicEvents,
  registrationAvailability,
} from "../features/events/eventQueries";
import { registrationFields, registrationIssues, sharedPostIssues, validatePostInput, type RegistrationSettings } from "../features/publishing/postValidation";
import { validPostInput } from "./persistence/validation";
import { appError } from "../lib/errors";
import type { CommunityPort } from "./communityPort";
import {
  readStorage,
  writeStorage,
} from "./persistence/browserStorage";
import { COMMUNITY_KEY, readCommunity } from "./persistence/communityStorage";
export * from "../features/events/eventQueries";
export { COMMUNITY_KEY } from "./persistence/communityStorage";

export const DEMO_USER_KEY = "campusevent.demo-user.v1";
export const COMMUNITY_CHANGED = "campusevent:community-change";
type StorageLike = Pick<Storage, "getItem" | "setItem">;
const clone = <T>(value: T): T => structuredClone(value);
export class CommunityService {
  private readonly operationsContext: CommunityPort = {
    users: () => this.directory?.users ?? demoUsers,
    read: () => this.read(),
    mutate: (fn) => this.mutate(fn),
    currentUser: () => this.currentUser(),
    stamp: () => this.stamp(),
    now: () => this.now(),
    assertPublic: (s, id) => this.assertPublic(s, id),
    managed: (s, id) => this.managed(s, id),
    touch: (e) => this.touch(e),
    requireText: (text, min, max, label) =>
      this.requireText(text, min, max, label),
  };
  private readonly companyOperations = createCompanyOperations(
    this.operationsContext,
  );
  setCompany = this.companyOperations.setCompany;
  companyPeople = this.companyOperations.companyPeople;
  requestConnection = this.companyOperations.requestConnection;
  respondConnection = this.companyOperations.respondConnection;
  blockUser = this.companyOperations.blockUser;
  connectionDetails = this.companyOperations.connectionDetails;
  private readonly discussionOperations = createDiscussionOperations(
    this.operationsContext,
  );
  questions = this.discussionOperations.questions;
  ask = this.discussionOperations.ask;
  deleteQuestion = this.discussionOperations.deleteQuestion;
  reply = this.discussionOperations.reply;
  pin = this.discussionOperations.pin;
  report = this.discussionOperations.report;
  hide = this.discussionOperations.hide;

  constructor(
    private storage: StorageLike,
    readonly key = COMMUNITY_KEY,
    private now: () => number = Date.now,
    private changed: () => void = () => {},
    private directory?: {
      users: DemoUser[];
      clubs: Club[];
      memberships: Membership[];
    },
    private bookingContext?:()=>BookingContext,
    private registrationAdmin = false,
  ) {}
  currentUser() {
    const list = this.directory?.users ?? demoUsers;
    const selected = list.find(
      (u) => u.id === (this.directory ? readStorage(this.storage, `${this.key}:user`) : decodeDemoSession(readStorage(this.storage, `${this.key}:user`)).userId),
    );
    if (this.directory && !selected)
      throw appError(
        "PERMISSION",
        "The authenticated account is unavailable.",
        "account",
        "currentUser",
      );
    return selected ?? demoUsers.find((u) => u.id === defaultUserId)!;
  }
  switchUser(userId: string) {
    if (this.directory)
      throw appError(
        "PERMISSION",
        "Role switching is unavailable for shared accounts.",
        "account",
        "switchUser",
      );
    if (!demoUsers.some((u) => u.id === userId))
      throw appError(
        "VALIDATION",
        "Choose a known demo user.",
        "community",
        "switchUser",
      );
    this.writeRaw(`${this.key}:user`, userId);
    this.changed();
  }
  leadMemberships(): Membership[] {
    return (this.directory?.memberships ?? memberships).filter(
      (m) => m.userId === this.currentUser().id && m.role === "lead",
    );
  }
  private stamp() {
    return new Date(this.now()).toISOString();
  }
  read(): CommunityState {
    const state=readCommunity(this.storage, this.key, !this.directory);
    const context=this.bookingContext?.();if(context)state.events=state.events.map(e=>decorateBooking(e,context));
    return state;
  }
  private writeRaw(key: string, value: string) {
    writeStorage(this.storage, key, value);
  }
  private mutate<T>(fn: (state: CommunityState) => T): T {
    const state = clone(this.read());
    const result = fn(state);
    for(const e of state.events)delete e.venueBooking;
    state.revision += 1;
    this.writeRaw(this.key, JSON.stringify(state));
    this.changed();
    return result;
  }
  private find(state: CommunityState, eventId: string) {
    const e = state.events.find((x) => x.id === eventId && !x.details.draftDeletedAt);
    if (!e)
      throw appError(
        "NOT_FOUND",
        "This event was not found.",
        "community",
        "find",
      );
    return e;
  }
  private managed(state: CommunityState, eventId: string) {
    const e = this.find(state, eventId);
    if (!canManage(e, this.currentUser().id, this.directory?.memberships))
      throw appError(
        "PERMISSION",
        "Only an authorised lead for this club can manage this event.",
        "community",
        "managed",
      );
    return e;
  }
  getEvent(eventId: string, preview = false) {
    const s = this.read();
    const e = this.find(s, eventId);
    if (
      preview &&
      canManage(e, this.currentUser().id, this.directory?.memberships)
    )
      return e;
    if (!publicEvents(s, this.currentUser().id).some((p) => p.id === eventId))
      throw appError(
        "NOT_FOUND",
        "This event is unavailable to this student.",
        "community",
        "getEvent",
      );
    return e;
  }
  private touch(e: EventPost) {
    e.details.updatedAt = this.stamp();
    e.details.revision += 1;
  }
  createDraft(membershipId: string, requestId: string, input?: PostInput) {
    if(requestId.startsWith("booking-event-"))throw appError("VALIDATION","Booking event IDs are assigned by the server.","community","createDraft");
    const draft = this.mutate((state) => {
      const membership = this.leadMemberships().find(
        (m) => m.id === membershipId,
      );
      if (!membership)
        throw appError(
          "PERMISSION",
          "You do not have a lead membership for this club.",
          "community",
          "createDraft",
        );
      const existing = state.events.find((e) => e.id === requestId);
      if (existing) {
        this.managed(state, existing.id);
        if (existing.details.clubId !== membership.clubId)
          throw appError("CONFLICT","This draft ID is in use for a different club.","community","createDraft");
        return existing;
      }
      const club = (this.directory?.clubs ?? clubs).find(
        (c) => c.id === membership.clubId,
      )!;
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
    return input && draft.details.revision === 0 ? this.saveDraft(draft.id,input,0) : draft;
  }
  validatePost(
    input: PostInput,
    state = this.read(),
    publishing = true,
  ): string[] {
    const linked=state.events.find(e=>e.details.linkedBookingId&&e.details.linkedBookingId===input?.bookingId);
    const context=this.bookingContext?.();
    const errors=validatePostInput(input,state,publishing && !this.directory,this.now(),!!linked&&!!context);
    if(this.directory && publishing) errors.push(...sharedPostIssues(input,this.now(),!!linked&&!!context).map(issue=>issue.message));
    if(linked&&context)errors.push(...linkedInputErrors(linked,input,context,publishing));
    return errors;
  }
  saveDraft(eventId: string, input: PostInput, expectedRevision: number) {
    if (!input || typeof input !== "object")
      throw appError(
        "VALIDATION",
        "Check the post fields. Your saved post was not changed.",
        "community",
        "saveDraft",
      );
    // Ignore client-supplied identity/lifecycle/count fields; membership owns them.
    const {postKind:kind,announcementAudience}=input;
    input = Object.fromEntries(
      Object.keys(blankInput()).map((key) => [
        key,
        input[key as keyof PostInput],
      ]),
    ) as unknown as PostInput;
    if (kind !== undefined) input.postKind = kind;
    if (announcementAudience !== undefined) input.announcementAudience=announcementAudience;
    return this.mutate((state) => {
      const event = this.managed(state, eventId);
      if (!["draft", "published"].includes(event.details.status))
        throw appError(
          "CONFLICT",
          "Cancelled or archived posts cannot be edited.",
          "community",
          "saveDraft",
        );
      if (event.details.revision !== expectedRevision)
        throw appError(
          "CONFLICT",
          "This post changed in another tab. Reload the latest version before saving. Your unsaved form is still here.",
          "community",
          "saveDraft",
        );
      if ((input.postKind !== undefined && !this.directory) ||
          (event.details.status === "published" && event.details.postKind !== input.postKind) ||
          (event.details.postKind === "announcement" && input.postKind !== "announcement") ||
          (event.details.linkedBookingId && input.postKind === "announcement"))
        throw appError("VALIDATION","This post type cannot be changed.","community","saveDraft");
      if (event.details.registrationEnabled) input.registrationEnabled = true;
      if (!acceptsRegistrations(input)) input = {...input, caption:"",
        registrationOpensAt:"",registrationClosesAt:"",capacity:null,waitlistEnabled:false,pricing:"free",fee:"",
        eligibility:"",entryRules:"",contact:"",volunteerRole:"",volunteerPlaces:null,volunteerHours:null,volunteerCertificate:false};
      if(!event.details.linkedBookingId&&input.venueMode==="booking"&&event.details.status==="published")throw appError("VALIDATION","Campus booking approval is pending. Open the generated booking draft instead.","community","saveDraft");
      const errors = this.validatePost(
        input,
        state,
        event.details.status === "published",
      );
      if (errors.length)
        throw appError(
          "VALIDATION",
          errors.join(" "),
          "community",
          "saveDraft",
        );
      if (
        input.capacity !== null &&
        input.capacity < eventCounts(event, state).registered
      )
        throw appError(
          "VALIDATION",
          "Capacity cannot be lower than existing registrations.",
          "community",
          "saveDraft",
        );
      if(event.details.linkedBookingId){
        const errors=linkedInputErrors(event,input,this.bookingContext?.()??{bookings:[],venues:[]},event.details.status==="published");
        if(errors.length)throw appError("VALIDATION",errors.join(" "),"community","saveDraft");
        const b=this.bookingContext?.().bookings.find(b=>b.id===event.details.linkedBookingId);input={...input,capacity:input.capacity??b?.attendees??event.details.capacity};
      }
      const previous = clone(event);
      const { title, ...details } = input;
      Object.assign(event.details, details);
      if (!acceptsRegistrations(input)) event.details.registrationsClosed = true;
      event.title = title.trim() || "Untitled event";
      event.venue =
        input.venueMode === "tbc"
          ? (acceptsRegistrations(input) ? "Venue to be confirmed" : "")
          : input.venueMode === "booking"
            ? event.details.linkedBookingId?input.venueName:"Venue approval pending"
            : input.venueName.trim();
      event.date = input.eventDate;
      event.time = input.startTime;
      this.touch(event);
      if (event.details.status === "published" && acceptsRegistrations(input)) {
        this.registrationScheduleUpdates(state, event, previous);
        this.promote(state, event);
      }
      return event;
    });
  }
  private registrationScheduleUpdates(state: CommunityState, event: EventPost, previous: EventPost) {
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
        `Event time changed to ${event.date}, ${event.time}${event.details.endTime ? `–${event.details.endTime}` : ""} (IST).`,
      );
    if (venueChanged)
      this.addUpdate(
        state,
        event,
        "venue",
        `Venue update: ${event.venue}.`,
      );
    if (
      previous.details.registrationClosesAt !== event.details.registrationClosesAt
    )
      this.addUpdate(
        state,
        event,
        "deadline",
        `Registration deadline updated to ${new Date(event.details.registrationClosesAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.`,
      );
  }
  private registrationEvent(state: CommunityState, eventId: string) {
    return this.registrationAdmin ? this.find(state, eventId) : this.managed(state, eventId);
  }
  configureRegistration(eventId: string, settings: RegistrationSettings, expectedRevision: number) {
    return this.mutate((state) => {
      const event = this.registrationEvent(state, eventId);
      const previous = clone(event);
      const d = event.details;
      const operation = "configureRegistration";
      if (!this.directory || !["draft", "published"].includes(d.status) || d.leadArchivedAt ||
          (acceptsRegistrations(d) && d.status === "published" && eventEnded(event, this.now())))
        throw appError("CONFLICT", "Registration cannot be changed for this post.", "community", operation);
      if (d.revision !== expectedRevision)
        throw appError("CONFLICT", "This post changed. Reload the latest version before saving your registration settings.", "community", operation);

      const fields = Object.fromEntries(registrationFields.filter(field => Object.hasOwn(settings,field))
        .map(field => [field,settings[field]]));
      const input = { ...inputFromEvent(event), ...fields };
      if (!validPostInput(input))
        throw appError("VALIDATION", "Check the registration fields and try again.", "community", operation);
      const context = this.bookingContext?.() ?? {bookings:[],venues:[]};
      const issues = registrationIssues(input, this.now(), !!d.linkedBookingId).map(issue => issue.message);
      if (d.linkedBookingId) issues.push(...linkedInputErrors(event, input, context, d.status === "published"));
      const booking = d.linkedBookingId ? context.bookings.find(row => row.id === d.linkedBookingId) : undefined;
      const capacity = input.capacity ?? booking?.attendees ?? null;
      if (capacity !== null && capacity < eventCounts(event, state).registered)
        issues.push("Capacity cannot be lower than existing registrations.");
      if (issues.length) throw appError("VALIDATION", issues.join(" "), "community", operation);

      const enabling = !acceptsRegistrations(d);
      Object.assign(d, fields, {capacity});
      if (enabling) {
        d.registrationEnabled = true;
        d.registrationsClosed = false;
      }
      event.date = input.eventDate;
      event.time = input.startTime;
      event.venue = input.venueMode === "tbc" ? "Venue to be confirmed" : input.venueName.trim();
      if (d.status === "published" && !enabling) {
        this.registrationScheduleUpdates(state, event, previous);
        this.promote(state, event);
      }
      this.touch(event);
      return event;
    });
  }
  setRegistrationState(eventId: string, action: "pause" | "reopen" | "close", expectedRevision: number) {
    return this.mutate((state) => {
      const event = this.registrationEvent(state, eventId);
      const d = event.details;
      const operation = "setRegistrationState";
      if (!this.directory || d.status !== "published" || !acceptsRegistrations(d) || eventEnded(event, this.now()))
        throw appError("CONFLICT", "Registration can only be managed for an active published event.", "community", operation);
      if (d.revision !== expectedRevision)
        throw appError("CONFLICT", "This post changed. Reload it before changing registration status.", "community", operation);
      if (action === "reopen") {
        const issues = registrationIssues(inputFromEvent(event), this.now(), !!d.linkedBookingId);
        if (issues.length)
          throw appError("VALIDATION", "Update the registration dates or settings before reopening.", "community", operation);
      }
      d.registrationsClosed = action !== "reopen";
      if (action === "pause") d.registrationsPaused = true;
      else delete d.registrationsPaused;
      this.promote(state, event);
      this.touch(event);
      return event;
    });
  }
  publish(eventId: string) {
    return this.mutate((state) => {
      const e = this.managed(state, eventId);
      if(e.details.linkedBookingId){const errors=linkedInputErrors(e,inputFromEvent(e),this.bookingContext?.()??{bookings:[],venues:[]},true);if(errors.length)throw appError("CONFLICT",errors.join(" "),"community","publish");}
      if (e.details.status === "published") return e;
      if (e.details.status !== "draft")
        throw appError(
          "CONFLICT",
          "Only a draft can be published.",
          "community",
          "publish",
        );
      if(!e.details.linkedBookingId&&e.details.venueMode==="booking")throw appError("VALIDATION","Campus booking approval is pending. Open the generated booking draft instead.","community","publish");
      const errors = this.validatePost(inputFromEvent(e), state);
      if (errors.length)
        throw appError("VALIDATION", errors.join(" "), "community", "publish");
      e.details.status = "published";
      e.details.publishedAt = this.stamp();
      if(e.details.registrationOpensAt===e.details.createdAt)e.details.registrationOpensAt=e.details.publishedAt;
      if(!this.directory)for(const f of state.follows.filter(f=>f.clubId===e.details.clubId))this.notify(state,f.userId,e,"New event: "+e.title,e.club+" posted an event.");
      this.touch(e);
      return e;
    });
  }
  lifecycle(
    eventId: string,
    action: "close" | "cancel" | "archive" | "delete-draft",
    reason = "",
  ) {
    return this.mutate((state) => {
      const e = this.managed(state, eventId);
      if (action === "delete-draft") {
        if (e.details.status !== "draft" || e.details.publishedAt || String(e.details.revision) !== reason)
          throw appError("CONFLICT","Only the current version of an unpublished draft can be deleted. Refresh and try again.","community","lifecycle");
        e.details.draftDeletedAt = this.stamp();
      }
      if (action === "close") {
        if (e.details.status !== "published" || !acceptsRegistrations(e.details))
          throw appError(
            "CONFLICT",
            "Only a published event has open registrations.",
            "community",
            "lifecycle",
          );
        e.details.registrationsClosed = true;
        delete e.details.registrationsPaused;
      }
      if (action === "cancel") {
        if (e.details.status === "cancelled") return;
        if (e.details.status !== "published")
          throw appError(
            "CONFLICT",
            "Only a published event can be cancelled.",
            "community",
            "lifecycle",
          );
        if (this.directory && eventEnded(e,this.now()))
          throw appError("CONFLICT","This event has ended. Archive it to organize your events.","community","lifecycle");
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
        if (this.directory) {
          if (e.details.status !== "cancelled" && !(e.details.status === "published" && eventEnded(e,this.now())))
            throw appError("CONFLICT","Only ended or cancelled events can be archived.","community","lifecycle");
          e.details.leadArchivedAt = this.stamp();
        } else {
          e.details.status = "archived";
          e.details.registrationsClosed = true;
        }
      }
      this.touch(e);
    });
  }
  private assertPublic(state: CommunityState, eventId: string) {
    const e = this.find(state, eventId);
    if (
      !publicEvents(state, this.currentUser().id).some((p) => p.id === eventId)
    )
      throw appError(
        "NOT_FOUND",
        "This event is not available.",
        "community",
        "assertPublic",
      );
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
        throw appError(
          "CONFLICT",
          "Interest is closed for this event.",
          "community",
          "setUserEvent",
        );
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
        throw appError(
          "CONFLICT",
          "Volunteer applications are closed.",
          "community",
          "applyVolunteer",
        );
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
      if (!(this.directory?.clubs ?? clubs).some((c) => c.id === clubId))
        throw appError(
          "NOT_FOUND",
          "Club not found.",
          "community",
          "setFollow",
        );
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
      const available = registrationAvailability(
        e,
        state,
        userId,
        this.now(),
        this.directory?.users,
        this.directory?.memberships,
      );
      if (!available.allowed)
        throw appError("CONFLICT", available.label, "community", "register");
      if (!acknowledgeRules)
        throw appError(
          "VALIDATION",
          "Confirm you meet the eligibility and entry rules.",
          "community",
          "register",
        );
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
      !acceptsRegistrations(e.details) ||
      e.details.registrationsClosed ||
      e.details.venueState === "changed" ||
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
      if (
        !eligible(
          e,
          r.userId,
          this.directory?.users,
          this.directory?.memberships,
        )
      )
        continue;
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
    this.registrationEvent(s, eventId);
    return s.registrations
      .filter((r) => r.eventId === eventId)
      .map((r) => ({
        ...r,
        name:
          (this.directory?.users ?? demoUsers).find((u) => u.id === r.userId)
            ?.name ?? "Demo student",
      }))
      .filter((r) =>
        `${r.name} ${r.status}`.toLowerCase().includes(query.toLowerCase()),
      );
  }
  private requireText(text: string, min: number, max: number, label: string) {
    if (
      typeof text !== "string" ||
      text.trim().length < min ||
      text.trim().length > max
    )
      throw appError(
        "VALIDATION",
        `Enter a ${label} between ${min} and ${max} characters.`,
        "community",
        "requireText",
      );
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
        throw appError(
          "VALIDATION",
          "Only published events accept updates.",
          "community",
          "postUpdate",
        );
      if ((kind !== "general" && kind !== "deadline") || (kind === "deadline" && !acceptsRegistrations(e.details)))
        throw appError(
          "VALIDATION",
          "Use Edit post for time, venue or deadline changes, or Cancel event for a cancellation.",
          "community",
          "postUpdate",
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
      if (!n)
        throw appError(
          "NOT_FOUND",
          "Notification unavailable.",
          "community",
          "readNotification",
        );
      n.read = true;
    });
  }
}
const localCommunity = new CommunityService(
  demoData,
  COMMUNITY_KEY,
  Date.now,
  () => window.dispatchEvent(new Event(COMMUNITY_CHANGED)),
  undefined,
  ()=>{const s=readWorkflow();return {bookings:s?.requests??[],venues:s?.venues??[]};},
);

export const community = communityFacade(localCommunity, (session) => {
  const key = "shared.cache";
  const storage = {
    getItem: (name: string) =>
      name === `${key}:user` ? session.user.id : JSON.stringify(session.state),
    setItem: () => {
      throw new Error("Shared writes require the server.");
    },
  };
  return new CommunityService(storage, key, serverNow, () => {}, {
    users: session.users,
    clubs: session.clubs,
    memberships: session.memberships,
  },()=>({bookings:session.state.events.flatMap(e=>e.venueBooking?[{...e.venueBooking,start:Number(e.venueBooking.startTime.slice(0,2))+Number(e.venueBooking.startTime.slice(3))/60,end:Number(e.venueBooking.endTime.slice(0,2))+Number(e.venueBooking.endTime.slice(3))/60,attendees:e.details.capacity??1}]:[]),venues:session.venues}),session.bookingRole === "super-admin");
});

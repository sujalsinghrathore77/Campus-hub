import { beforeEach, describe, expect, it } from "vitest";
import { blankInput } from "../data/communityFixtures";
import type { EventPost, PostInput } from "../data/models";
import { STORAGE_KEY } from "../features/bookings/bookingService";
import {
  CommunityService,
  eventCounts,
  inputFromEvent,
  publicEvents,
  registrationAvailability,
  selectFeedEvents,
} from "./communityService";
class MemoryStorage {
  data = new Map<string, string>();
  fail = false;
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.fail) throw new Error("Quota");
    this.data.set(k, v);
  }
}
const QA_KEY = "campusevent.qa.unit.community";
let storage: MemoryStorage;
let api: CommunityService;
let now: number;
const valid: PostInput = {
  ...blankInput(),
  title: "Maker Night",
  caption: "Build something together.",
  description: "A local demo workshop with students.",
  category: "Workshop",
  eventDate: "2026-12-01",
  startTime: "17:00",
  endTime: "19:00",
  eligibility: "AIT students",
  entryRules: "Bring a student ID.",
  contact: "Ask the club.",
  registrationOpensAt: "2026-11-01T09:00:00+05:30",
  registrationClosesAt: "2026-12-01T16:00:00+05:30",
  capacity: 1,
};
function user(id: string) {
  api.switchUser(id);
}
function draft(input: Partial<PostInput> = {}): EventPost {
  user("lead-ieee");
  const e = api.createDraft("membership-ieee", `qa-${crypto.randomUUID()}`);
  return api.saveDraft(e.id, { ...valid, ...input }, 0);
}
function published(input: Partial<PostInput> = {}): EventPost {
  const e = draft(input);
  api.publish(e.id);
  return api.read().events.find((x) => x.id === e.id)!;
}
beforeEach(() => {
  storage = new MemoryStorage();
  now = Date.parse("2026-11-12T06:00:00Z");
  api = new CommunityService(storage, QA_KEY, () => now);
});
describe("additive migration and durable local writes", () => {
  it("imports legacy registration/application for the original demo user without altering bookings or source records", () => {
    const legacy = JSON.stringify({
      registrations: ["techfest"],
      applications: [
        { eventId: "robo", role: "Stage manager", status: "applied" },
      ],
      bookings: [{ id: "keep-this-record" }],
    });
    storage.setItem(STORAGE_KEY, legacy);
    const s = api.read();
    expect(s.registrations[0].userId).toBe("student-asha");
    expect(s.volunteerApplications[0].userId).toBe("student-asha");
    api.setSaved("techfest", true);
    expect(storage.getItem(STORAGE_KEY)).toBe(legacy);
    expect(
      new CommunityService(storage, QA_KEY, () => now).read().saved,
    ).toHaveLength(1);
  });
  it("preserves malformed community data rather than resetting it", () => {
    storage.setItem(QA_KEY, "{bad");
    expect(() => api.read()).toThrow(/preserved/);
    expect(storage.getItem(QA_KEY)).toBe("{bad");
  });
  it("does not silently replace unsupported schema versions", () => {
    storage.setItem(QA_KEY, JSON.stringify({ schemaVersion: 99 }));
    expect(() => api.read()).toThrow(/preserved/);
  });
  it("fails a write without persisting half a mutation and retries without duplicates", () => {
    const e = published();
    user("student-asha");
    const before = storage.getItem(QA_KEY);
    storage.fail = true;
    expect(() => api.register(e.id, true)).toThrow(/no action/);
    expect(storage.getItem(QA_KEY)).toBe(before);
    storage.fail = false;
    api.register(e.id, true);
    api.register(e.id, true);
    expect(
      api.read().registrations.filter((r) => r.eventId === e.id),
    ).toHaveLength(1);
  });
  it("persists the selected user and scopes personal state independently", () => {
    api.setSaved("techfest", true);
    api.setFollow("ieee", true);
    api.setInterest("techfest", true);
    user("student-ravi");
    expect(
      api.read().saved.filter((s) => s.userId === api.currentUser().id),
    ).toHaveLength(0);
    api.setSaved("alumni", true);
    expect(
      new CommunityService(storage, QA_KEY, () => now).currentUser().id,
    ).toBe("student-ravi");
    expect(api.read().saved).toHaveLength(2);
  });
});
describe("membership permissions on service actions", () => {
  it("rejects ordinary student draft creation and forged membership selection", () => {
    expect(() => api.createDraft("membership-ieee", "bad")).toThrow(
      /membership/,
    );
    user("lead-ieee");
    expect(() => api.createDraft("membership-robotics", "bad")).toThrow(
      /membership/,
    );
  });
  it("derives club identity from membership and ignores injected identity/status fields", () => {
    const e = draft();
    const next = {
      ...valid,
      clubId: "robotics",
      authorId: "student-ravi",
      status: "published",
      seedRegistrationCount: 500,
    } as PostInput;
    api.saveDraft(e.id, next, e.details.revision);
    const saved = api.read().events.find((p) => p.id === e.id)!;
    expect(saved.details.clubId).toBe("ieee");
    expect(saved.details.authorId).toBe("lead-ieee");
    expect(saved.details.status).toBe("draft");
    expect(saved.details.seedRegistrationCount).toBe(0);
  });
  it("rejects another lead editing, publishing, closing, cancelling, archiving, updating or reading registrants", () => {
    const e = draft();
    user("lead-robotics");
    expect(() => api.saveDraft(e.id, valid, e.details.revision)).toThrow(
      /authorised/,
    );
    expect(() => api.publish(e.id)).toThrow(/authorised/);
    for (const action of ["close", "cancel", "archive"] as const)
      expect(() => api.lifecycle(e.id, action, "Wrong club")).toThrow(
        /authorised/,
      );
    expect(() => api.postUpdate(e.id, "general", "Hello")).toThrow(
      /authorised/,
    );
    expect(() => api.registrants(e.id)).toThrow(/authorised/);
  });
  it("rejects student registration-list access and organiser mutations directly", () => {
    const e = published();
    user("student-asha");
    expect(() => api.registrants(e.id)).toThrow(/authorised/);
    expect(() => api.saveDraft(e.id, valid, e.details.revision)).toThrow(
      /authorised/,
    );
    expect(() => api.postUpdate(e.id, "general", "Hello")).toThrow(
      /authorised/,
    );
  });
  it("allows preview only to a managing lead before publication", () => {
    const e = draft();
    expect(api.getEvent(e.id, true).id).toBe(e.id);
    user("student-ravi");
    expect(() => api.getEvent(e.id, true)).toThrow(/unavailable/);
  });
});
describe("post lifecycle and validation", () => {
  it("restores a saved draft including poster reference and publishes to the feed", () => {
    const e = draft({
      posterId: "qa-poster",
      posterAlt: "Maker Night sample artwork",
    });
    const restored = new CommunityService(storage, QA_KEY, () => now)
      .read()
      .events.find((p) => p.id === e.id)!;
    expect(restored.details.posterId).toBe("qa-poster");
    expect(
      publicEvents(api.read(), api.currentUser().id).some((p) => p.id === e.id),
    ).toBe(false);
    api.publish(e.id);
    api.publish(e.id);
    expect(
      publicEvents(api.read(), api.currentUser().id).filter(
        (p) => p.id === e.id,
      ),
    ).toHaveLength(1);
  });
  it("rejects stale editor revisions without overwriting the latest post", () => {
    const e = draft();
    api.saveDraft(e.id, { ...valid, title: "First save" }, e.details.revision);
    expect(() =>
      api.saveDraft(
        e.id,
        { ...valid, title: "Stale save" },
        e.details.revision,
      ),
    ).toThrow(/another tab/);
    expect(api.read().events.find((p) => p.id === e.id)!.title).toBe(
      "First save",
    );
  });
  it.each([
    { title: "" },
    { description: "" },
    { caption: "" },
    { eventDate: "2026-10-01" },
    { startTime: "" },
    { endTime: "16:00" },
    { registrationClosesAt: "2026-12-02T09:00:00+05:30" },
    { capacity: 0 },
    { pricing: "paid" as const, fee: "" },
    { posterId: "missing-alt", posterAlt: "" },
  ])("rejects invalid publication %j", (change) => {
    const errors = api.validatePost({ ...valid, ...change });
    expect(errors.length).toBeGreaterThan(0);
  });
  it("keeps pending campus booking unconfirmed and blocks publishing", () => {
    const e = draft({ venueMode: "booking", bookingId: "seed-ece" });
    expect(e.venue).toBe("Venue approval pending");
    expect(() => api.publish(e.id)).toThrow(/approval/);
  });
  it("does not allow a campus room to bypass booking approval as an external venue", () => {
    expect(
      api
        .validatePost({
          ...valid,
          venueMode: "external",
          venueName: "Main Auditorium",
        })
        .join(" "),
    ).toMatch(/approved booking/);
  });
  it("supports TBC and off-campus venues, free and fee-labelled events", () => {
    expect(api.validatePost(valid)).toEqual([]);
    expect(
      api.validatePost({
        ...valid,
        venueMode: "external",
        venueName: "Online",
        pricing: "paid",
        fee: "₹100",
      }),
    ).toEqual([]);
  });
  it("archives without deleting registrations or the post", () => {
    const e = published();
    user("student-asha");
    api.register(e.id, true);
    user("lead-ieee");
    api.lifecycle(e.id, "archive");
    expect(api.read().events.some((p) => p.id === e.id)).toBe(true);
    expect(api.read().registrations.some((r) => r.eventId === e.id)).toBe(true);
    expect(api.registrants(e.id)).toHaveLength(1);
  });
});
describe("interest, registration and waitlists", () => {
  it("prevents duplicate interests and toggles them independently of registration", () => {
    const e = published();
    user("student-asha");
    api.setInterest(e.id, true);
    api.setInterest(e.id, true);
    expect(
      eventCounts(api.read().events.find((p) => p.id === e.id)!, api.read())
        .interested,
    ).toBe(1);
    expect(api.read().registrations).toHaveLength(0);
    api.setInterest(e.id, false);
    expect(api.read().interests).toHaveLength(0);
  });
  it("enforces acknowledgement, eligibility, registration windows and ended events", () => {
    const e = published({ eligibilityRule: "year-1" });
    user("student-asha");
    expect(() => api.register(e.id, true)).toThrow(/Not eligible/);
    user("student-ravi");
    expect(() => api.register(e.id, false)).toThrow(/Confirm/);
    now = Date.parse("2026-10-01T00:00:00Z");
    expect(() => api.register(e.id, true)).toThrow(/Opens soon/);
    now = Date.parse("2026-12-01T11:00:00Z");
    expect(() => api.register(e.id, true)).toThrow(/closed/);
    now = Date.parse("2026-12-01T18:00:00Z");
    expect(() => api.register(e.id, true)).toThrow(/ended/);
  });
  it("enforces club-member eligibility from memberships", () => {
    const e = published({ eligibilityRule: "club-members" });
    user("student-ravi");
    expect(() => api.register(e.id, true)).toThrow(/Not eligible/);
    user("student-asha");
    expect(api.register(e.id, true).status).toBe("registered");
  });
  it("enforces capacity, idempotence and ordered waitlist promotion", () => {
    const e = published();
    user("student-asha");
    api.register(e.id, true);
    api.register(e.id, true);
    user("student-ravi");
    now += 1000;
    expect(api.register(e.id, true).status).toBe("waitlisted");
    user("student-meera");
    now += 1000;
    api.register(e.id, true);
    user("student-asha");
    api.cancelRegistration(e.id);
    const records = api.read().registrations;
    expect(records.find((r) => r.userId === "student-ravi")!.status).toBe(
      "registered",
    );
    expect(records.find((r) => r.userId === "student-meera")!.status).toBe(
      "waitlisted",
    );
    expect(
      api.read().notifications.some((n) => n.userId === "student-ravi"),
    ).toBe(true);
  });
  it("rejects full events with waitlisting disabled", () => {
    const e = published({ waitlistEnabled: false });
    user("student-asha");
    api.register(e.id, true);
    user("student-ravi");
    expect(() => api.register(e.id, true)).toThrow(/full/);
  });
  it("does not promote when registrations are manually closed", () => {
    const e = published();
    user("student-asha");
    api.register(e.id, true);
    user("student-ravi");
    api.register(e.id, true);
    user("lead-ieee");
    api.lifecycle(e.id, "close");
    user("student-asha");
    api.cancelRegistration(e.id);
    expect(
      api.read().registrations.find((r) => r.userId === "student-ravi")!.status,
    ).toBe("waitlisted");
    expect(
      registrationAvailability(
        api.read().events.find((p) => p.id === e.id)!,
        api.read(),
        "student-meera",
        now,
      ).label,
    ).toBe("Registration closed");
  });
  it("retains cancellation records, closes waitlists, notifies and preserves visibility for registered students", () => {
    const e = published();
    user("student-asha");
    api.register(e.id, true);
    user("student-ravi");
    api.register(e.id, true);
    user("lead-ieee");
    api.lifecycle(e.id, "cancel", "Venue unavailable");
    const s = api.read();
    expect(
      s.registrations.filter((r) => r.eventId === e.id).map((r) => r.status),
    ).toEqual(["event-cancelled", "event-cancelled"]);
    expect(s.notifications.filter((n) => n.eventId === e.id)).toHaveLength(2);
    user("student-asha");
    expect(api.getEvent(e.id).details.status).toBe("cancelled");
    user("student-meera");
    expect(() => api.register(e.id, true)).toThrow();
  });
  it("prevents capacity reductions below existing registrations", () => {
    const e = published({ capacity: 2 });
    user("student-asha");
    api.register(e.id, true);
    user("student-ravi");
    api.register(e.id, true);
    user("lead-ieee");
    const latest = api.read().events.find((p) => p.id === e.id)!;
    expect(() =>
      api.saveDraft(
        e.id,
        { ...inputFromEvent(latest), capacity: 1 },
        latest.details.revision,
      ),
    ).toThrow(/lower/);
  });
});
describe("questions, organiser replies and updates", () => {
  it("stores student wording verbatim as text, validates limits and deduplicates retries", () => {
    const e = published();
    user("student-asha");
    const q = api.ask(e.id, "<script>alert(1)</script>");
    api.ask(e.id, "<script>alert(1)</script>");
    expect(api.questions(e.id)).toHaveLength(1);
    expect(q.text).toBe("<script>alert(1)</script>");
    expect(() => api.ask(e.id, "  ")).toThrow();
    expect(() => api.ask(e.id, "x".repeat(601))).toThrow();
  });
  it("enforces author-only deletion and club-only replies, hiding and pinning", () => {
    const e = published();
    user("student-asha");
    const q = api.ask(e.id, "Can beginners attend?");
    user("student-ravi");
    expect(() => api.deleteQuestion(q.id)).toThrow(/own/);
    expect(() => api.reply(q.id, "Yes")).toThrow(/authorised/);
    user("lead-robotics");
    expect(() => api.reply(q.id, "Yes")).toThrow(/authorised/);
    expect(() => api.hide(q.id, "Wrong club")).toThrow(/authorised/);
    expect(() => api.pin(q.id, e.id)).toThrow(/authorised/);
    user("lead-ieee");
    api.reply(q.id, "Yes, everyone is welcome.");
    api.pin(q.id, e.id);
    expect(api.read().questions[0].text).toBe("Can beginners attend?");
    expect(
      api.read().events.find((p) => p.id === e.id)!.details.pinnedQuestionId,
    ).toBe(q.id);
  });
  it("pins only one visible answered question and removes hidden/deleted content from public results", () => {
    const e = published();
    user("student-asha");
    const q = api.ask(e.id, "First question");
    const q2 = api.ask(e.id, "Second question");
    user("lead-ieee");
    expect(() => api.pin(q.id, e.id)).toThrow(/answered/);
    api.reply(q.id, "First answer");
    api.reply(q2.id, "Second answer");
    api.pin(q.id, e.id);
    api.pin(q2.id, e.id);
    expect(
      api.read().events.find((p) => p.id === e.id)!.details.pinnedQuestionId,
    ).toBe(q2.id);
    expect(() => api.hide(q2.id, "")).toThrow(/reason/);
    api.hide(q2.id, "Duplicate question");
    user("student-asha");
    api.deleteQuestion(q.id);
    expect(api.questions(e.id)).toHaveLength(0);
  });
  it("records reports without granting student moderation rights", () => {
    const e = published();
    user("student-asha");
    const q = api.ask(e.id, "A question");
    expect(() => api.report(q.id, "")).toThrow(/reason/);
    api.report(q.id, "Off topic content");
    api.report(q.id, "Off topic content");
    expect(api.read().reports).toHaveLength(1);
    expect(() => api.questions(e.id, true)).toThrow(/authorised/);
  });
  it("applies a local question throttle and rejects oversized organiser replies", () => {
    const e = published();
    user("student-asha");
    for (let i = 0; i < 5; i++) api.ask(e.id, `Question ${i}`);
    expect(() => api.ask(e.id, "Question six")).toThrow(/minute/);
    user("lead-ieee");
    expect(() =>
      api.reply(api.read().questions[0].id, "x".repeat(1001)),
    ).toThrow();
  });
  it("creates time and venue updates and user-scoped notifications on published edits", () => {
    const e = published({ capacity: 5 });
    user("student-asha");
    api.register(e.id, true);
    user("lead-ieee");
    const latest = api.read().events.find((p) => p.id === e.id)!;
    api.saveDraft(
      e.id,
      {
        ...inputFromEvent(latest),
        startTime: "18:00",
        endTime: "20:00",
        venueMode: "external",
        venueName: "Online",
      },
      latest.details.revision,
    );
    const s = api.read();
    expect(s.updates.map((u) => u.kind)).toEqual(["time", "venue"]);
    expect(s.notifications).toHaveLength(2);
    expect(s.notifications.every((n) => n.userId === "student-asha")).toBe(
      true,
    );
    user("student-ravi");
    expect(() => api.readNotification(s.notifications[0].id)).toThrow(
      /unavailable/,
    );
  });
  it("does not duplicate unchanged update retries or notify unregistered students", () => {
    const e = published();
    api.postUpdate(e.id, "general", "Bring a notebook");
    api.postUpdate(e.id, "general", "Bring a notebook");
    expect(api.read().updates).toHaveLength(1);
    expect(api.read().notifications).toHaveLength(0);
  });
});
describe("consent-based find company", () => {
  it("shows only opted-in sample users after the viewer opts in", () => {
    const e = published();
    user("student-ravi");
    api.setCompany(e.id, true);
    user("student-asha");
    expect(api.companyPeople(e.id)).toEqual([]);
    api.setCompany(e.id, true);
    expect(api.companyPeople(e.id).map((p) => p.name)).toEqual(["Ravi"]);
    expect(
      api.companyPeople(e.id).some((p) => p.userId === "student-meera"),
    ).toBe(false);
  });
  it("requires both opt-ins and explicit recipient acceptance before introduction details", () => {
    const e = published();
    user("student-asha");
    expect(() => api.requestConnection(e.id, "student-ravi")).toThrow(/opt in/);
    api.setCompany(e.id, true);
    user("student-ravi");
    api.setCompany(e.id, true);
    user("student-asha");
    api.requestConnection(e.id, "student-ravi");
    api.requestConnection(e.id, "student-ravi");
    const r = api.read().connections[0];
    expect(api.read().connections).toHaveLength(1);
    expect(() => api.connectionDetails(r.id)).toThrow(/mutual/);
    expect(() => api.respondConnection(r.id, "accepted")).toThrow(/addressed/);
    user("student-ravi");
    api.respondConnection(r.id, "accepted");
    expect(api.connectionDetails(r.id)).toMatch(/both accepted/);
    user("student-meera");
    expect(() => api.connectionDetails(r.id)).toThrow(/mutual/);
  });
  it("supports declining, blocking further requests and revoking introductions on leave", () => {
    const e = published();
    user("student-asha");
    api.setCompany(e.id, true);
    user("student-ravi");
    api.setCompany(e.id, true);
    user("student-asha");
    api.requestConnection(e.id, "student-ravi");
    let r = api.read().connections[0];
    user("student-ravi");
    api.respondConnection(r.id, "accepted");
    api.setCompany(e.id, false);
    expect(() => api.connectionDetails(r.id)).toThrow(/mutual/);
    api.setCompany(e.id, true);
    api.blockUser("student-asha");
    user("student-asha");
    expect(() => api.requestConnection(e.id, "student-ravi")).toThrow(
      /blocked/,
    );
    expect(api.companyPeople(e.id)).toEqual([]);
    r = api.read().connections[0];
    expect(r.status).toBe("blocked");
  });
  it("allows declining and makes no registration or contact records", () => {
    const e = published();
    user("student-asha");
    api.setCompany(e.id, true);
    user("student-ravi");
    api.setCompany(e.id, true);
    user("student-asha");
    api.requestConnection(e.id, "student-ravi");
    user("student-ravi");
    api.respondConnection(api.read().connections[0].id, "declined");
    expect(api.read().connections[0].status).toBe("declined");
    expect(api.read().registrations).toEqual([]);
  });
});

describe("historical artwork and retained lifecycle history", () => {
  it("requires a clear demo label when publishing historical sample artwork", () => {
    expect(
      api
        .validatePost({
          ...valid,
          posterSample: true,
          posterId: "sample",
          posterAlt: "Historical October sample",
          title: "Live music",
          caption: "A concert",
        })
        .join(" "),
    ).toMatch(/Historical sample/);
    expect(
      api.validatePost({
        ...valid,
        posterSample: true,
        posterId: "sample",
        posterAlt: "Historical October sample",
        title: "Historical demo concert",
      }),
    ).toEqual([]);
  });
  it("retains cancellation state after archival for registered students", () => {
    const e = published();
    user("student-asha");
    api.register(e.id, true);
    user("lead-ieee");
    api.lifecycle(e.id, "cancel", "Venue unavailable");
    api.lifecycle(e.id, "archive");
    user("student-asha");
    const retained = api.getEvent(e.id);
    expect(retained.details.cancellationReason).toBe("Venue unavailable");
    expect(
      registrationAvailability(retained, api.read(), "student-asha", now).label,
    ).toBe("Event cancelled");
  });
  it("publishes deadline reminders without altering time or sending notifications", () => {
    const e = published();
    api.postUpdate(
      e.id,
      "deadline",
      "Registration closes on 1 December at 4 PM IST.",
    );
    expect(api.read().updates.at(-1)?.kind).toBe("deadline");
    expect(api.read().notifications).toHaveLength(0);
  });
});

describe("completed student feed", () => {
  it("includes the original three posts plus the historical Srujana card", () => {
    expect(
      selectFeedEvents(api.read(), "student-asha").map((e) => e.id),
    ).toEqual(["techfest", "robo", "alumni", "srujana-historical-sample"]);
  });
  it("adds the historical card to existing storage without resetting data or rewriting on read", () => {
    const old = api.read();
    old.events = old.events.filter((e) => e.id !== "srujana-historical-sample");
    old.events[0].title = "Preserve my existing title";
    old.saved = [{ userId: "student-asha", eventId: "techfest" }];
    const raw = JSON.stringify(old);
    storage.setItem(QA_KEY, raw);
    const restored = api.read();
    expect(restored.events.find((e) => e.id === "techfest")?.title).toBe(
      "Preserve my existing title",
    );
    expect(restored.saved).toEqual(old.saved);
    expect(
      restored.events.filter((e) => e.id === "srujana-historical-sample"),
    ).toHaveLength(1);
    expect(storage.getItem(QA_KEY)).toBe(raw);
    api.setSaved("srujana-historical-sample", true);
    expect(
      api.read().events.filter((e) => e.id === "srujana-historical-sample"),
    ).toHaveLength(1);
  });
  it("keeps historical registration closed while save, interest and following work", () => {
    const id = "srujana-historical-sample";
    const event = api.getEvent(id);
    expect(event.details.historicalDemo).toBe(true);
    expect(
      registrationAvailability(event, api.read(), "student-asha", now).label,
    ).toBe("Event ended");
    expect(() => api.register(id, true)).toThrow(/ended/);
    api.setSaved(id, true);
    api.setInterest(id, true);
    api.setFollow("srujana-sample", true);
    expect(
      selectFeedEvents(api.read(), "student-asha", "Following").map(
        (e) => e.id,
      ),
    ).toEqual([id]);
    expect(eventCounts(event, api.read()).interested).toBe(1);
  });
  it("filters club events and volunteer calls without losing the original role card", () => {
    expect(
      selectFeedEvents(api.read(), "student-asha", "Club events").map(
        (e) => e.id,
      ),
    ).toEqual(["techfest", "alumni", "srujana-historical-sample"]);
    expect(
      selectFeedEvents(api.read(), "student-asha", "Volunteer calls").map(
        (e) => e.id,
      ),
    ).toEqual(["robo"]);
  });
  it("searches the combined feed by title, club and venue and respects per-user saved state", () => {
    expect(
      selectFeedEvents(api.read(), "student-asha", "All", "srujana"),
    ).toHaveLength(1);
    expect(
      selectFeedEvents(api.read(), "student-asha", "All", "Robotics")[0].id,
    ).toBe("robo");
    expect(
      selectFeedEvents(api.read(), "student-asha", "All", "Main Auditorium")[0]
        .id,
    ).toBe("techfest");
    api.setSaved("srujana-historical-sample", true);
    expect(
      selectFeedEvents(api.read(), "student-asha", "All", "", true)[0].id,
    ).toBe("srujana-historical-sample");
    expect(
      selectFeedEvents(api.read(), "student-ravi", "All", "", true),
    ).toEqual([]);
  });
  it("puts newly published posts ahead of the seeded feed", () => {
    const event = published();
    expect(selectFeedEvents(api.read(), "student-asha")[0].id).toBe(event.id);
  });
});

describe("completion audit edge cases", () => {
  it("keeps Saved independent of the Home Following filter", () => {
    api.setSaved("techfest", true);
    api.setFollow("srujana-sample", true);
    expect(
      selectFeedEvents(api.read(), "student-asha", "Following").map(
        (e) => e.id,
      ),
    ).toEqual(["srujana-historical-sample"]);
    expect(
      selectFeedEvents(api.read(), "student-asha", "Following", "", true).map(
        (e) => e.id,
      ),
    ).toEqual(["techfest"]);
  });
  it("opens at the opening instant and closes at the closing instant", () => {
    const event = published({ capacity: 5 });
    user("student-asha");
    now = Date.parse(valid.registrationOpensAt);
    expect(
      registrationAvailability(event, api.read(), "student-asha", now).allowed,
    ).toBe(true);
    now = Date.parse(valid.registrationClosesAt);
    expect(() => api.register(event.id, true)).toThrow(/closed/);
    expect(
      api.read().registrations.filter((r) => r.eventId === event.id),
    ).toHaveLength(0);
  });
  it("does not promote a waiting student at the exact closing deadline", () => {
    const event = published();
    user("student-asha");
    api.register(event.id, true);
    user("student-ravi");
    api.register(event.id, true);
    now = Date.parse(valid.registrationClosesAt);
    user("student-asha");
    api.cancelRegistration(event.id);
    expect(
      api.read().registrations.find((r) => r.userId === "student-ravi")?.status,
    ).toBe("waitlisted");
  });
  it("rejects accepting a pending introduction after the event ends", () => {
    const event = published();
    user("student-asha");
    api.setCompany(event.id, true);
    user("student-ravi");
    api.setCompany(event.id, true);
    user("student-asha");
    api.requestConnection(event.id, "student-ravi");
    const request = api.read().connections[0];
    user("student-ravi");
    now = Date.parse("2026-12-01T13:30:00Z");
    expect(() => api.respondConnection(request.id, "accepted")).toThrow(
      /closed/,
    );
    expect(api.read().connections[0].status).toBe("pending");
  });
  it("stops revealing a mutual introduction when its event ends", () => {
    const event = published();
    user("student-asha");
    api.setCompany(event.id, true);
    user("student-ravi");
    api.setCompany(event.id, true);
    user("student-asha");
    api.requestConnection(event.id, "student-ravi");
    const request = api.read().connections[0];
    user("student-ravi");
    api.respondConnection(request.id, "accepted");
    expect(api.connectionDetails(request.id)).toMatch(/both accepted/);
    now = Date.parse("2026-12-01T13:30:00Z");
    expect(() => api.connectionDetails(request.id)).toThrow(/closed/);
  });
  it("adds a poster to a published text post without changing registrations", () => {
    const event = published();
    user("student-asha");
    api.register(event.id, true);
    user("lead-ieee");
    const current = api.read().events.find((e) => e.id === event.id)!;
    const changed = api.saveDraft(
      event.id,
      {
        ...inputFromEvent(current),
        posterId: "qa-later-poster",
        posterAlt: "Workshop artwork with student projects.",
      },
      current.details.revision,
    );
    expect(changed.details.posterId).toBe("qa-later-poster");
    expect(
      api.read().registrations.find((r) => r.eventId === event.id)?.status,
    ).toBe("registered");
  });
});

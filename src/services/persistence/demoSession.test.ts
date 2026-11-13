import { expect, it } from "vitest";
import { initialiseDemoSession } from "./demoSession";
import { COMMUNITY_KEY } from "./communityStorage";
import { STORAGE_KEY } from "./legacyStorage";
import { CommunityService } from "../communityService";
import { registrationAvailability } from "../../features/events/eventQueries";
class Storage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}
it("seeds usable future events, applications and holds in a fresh demo even years later", () => {
  const storage = new Storage(),
    now = Date.parse("2030-12-30T09:00:00+05:30");
  initialiseDemoSession(storage, now);
  const api = new CommunityService(storage, COMMUNITY_KEY, () => now),
    event = api.getEvent("techfest");
  expect(event.details.eventDate).toBe("2031-01-01");
  expect(
    registrationAvailability(event, api.read(), "student-asha", now).allowed,
  ).toBe(true);
  api.register(event.id, true);
  api.applyVolunteer("robo");
  expect(api.read().registrations).toHaveLength(1);
  expect(api.read().volunteerApplications).toHaveLength(1);
  expect(JSON.parse(storage.getItem(STORAGE_KEY)!).bookings[0].date).toBe(
    "2031-01-03",
  );
});
it("never reseeds existing events, actions or bookings on refresh or a later day", () => {
  const storage = new Storage(),
    now = Date.parse("2030-12-30T09:00:00+05:30");
  initialiseDemoSession(storage, now);
  const state = JSON.parse(storage.getItem(COMMUNITY_KEY)!);
  state.events[0].title = "My edited title";
  storage.setItem(COMMUNITY_KEY, JSON.stringify(state));
  const before = new Map(storage.data);
  initialiseDemoSession(storage, now + 30 * 86400000);
  expect(storage.data).toEqual(before);
});
it("does not reset corrupt existing data or hide an unsuccessful seed write", () => {
  const storage = new Storage();
  storage.setItem(COMMUNITY_KEY, "{broken");
  storage.setItem(STORAGE_KEY, "{preserve");
  initialiseDemoSession(storage);
  expect(storage.getItem(COMMUNITY_KEY)).toBe("{broken");
  expect(storage.getItem(STORAGE_KEY)).toBe("{preserve");
  const failing = {
    getItem: () => null,
    setItem: () => {
      throw new Error("quota");
    },
  };
  expect(() => initialiseDemoSession(failing)).toThrow(/Could not save/);
});

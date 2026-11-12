import { describe, expect, it } from "vitest";
import { initialCommunity } from "../../data/communityFixtures";
import { seedBooking } from "../../data/fixtures";
import { AppError } from "../../lib/errors";
import { CommunityService } from "../communityService";
import { readStorage, writeStorage, type StoragePort } from "./browserStorage";
import { readCommunity } from "./communityStorage";
import { readLegacy, STORAGE_KEY } from "./legacyStorage";
class Memory implements StoragePort {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}
const KEY = "qa.reliability";
function stored() {
  const storage = new Memory();
  storage.setItem(KEY, JSON.stringify(initialCommunity()));
  return storage;
}
describe("record validation and non-destructive reads", () => {
  it.each([
    (s: ReturnType<typeof initialCommunity>) => {
      s.events[0].details = null as never;
    },
    (s: ReturnType<typeof initialCommunity>) => {
      s.events[0].details.status = "invalid" as never;
    },
  ])("rejects damaged event records without writes", (damage) => {
    const storage = stored(),
      state = initialCommunity();
    damage(state);
    const bytes = JSON.stringify(state);
    storage.setItem(KEY, bytes);
    expect(() => readCommunity(storage, KEY)).toThrowError(AppError);
    expect(storage.getItem(KEY)).toBe(bytes);
  });
  it.each([
    "registrations",
    "questions",
    "notifications",
    "connections",
  ] as const)("rejects malformed %s entries", (key) => {
    const storage = stored(),
      state = initialCommunity();
    (state[key] as unknown[]).push({ id: "incomplete" });
    const bytes = JSON.stringify(state);
    storage.setItem(KEY, bytes);
    expect(() => readCommunity(storage, KEY)).toThrow(/preserved/);
    expect(storage.getItem(KEY)).toBe(bytes);
  });
  it("rejects duplicate user/event registrations instead of changing counts", () => {
    const storage = stored(),
      state = initialCommunity();
    const row = {
      id: "r1",
      userId: "student-asha",
      eventId: "techfest",
      status: "registered" as const,
      createdAt: "2026-11-12T06:00:00Z",
      changedAt: "2026-11-12T06:00:00Z",
    };
    state.registrations = [row, { ...row, id: "r2" }];
    storage.setItem(KEY, JSON.stringify(state));
    expect(() => readCommunity(storage, KEY)).toThrow(/preserved/);
  });
  it("rejects a malformed booking inside otherwise valid arrays", () => {
    const storage = new Memory();
    const bytes = JSON.stringify({
      registrations: [],
      applications: [],
      bookings: [{ ...seedBooking, end: "20" }],
    });
    storage.setItem(STORAGE_KEY, bytes);
    expect(() => readLegacy(storage)).toThrow(/preserved/);
    expect(storage.getItem(STORAGE_KEY)).toBe(bytes);
  });
  it("preserves supported v2 bytes exactly during an additive catalog read", () => {
    const storage = stored(),
      before = storage.getItem(KEY);
    readCommunity(storage, KEY);
    expect(storage.getItem(KEY)).toBe(before);
  });
});
it("migrates missing optional v2 artwork flags without rewriting stored bytes", () => {
  const storage = new Memory(),
    old = initialCommunity();
  for (const event of old.events) {
    delete (event.details as Partial<typeof event.details>).posterSample;
    delete (event.details as Partial<typeof event.details>).historicalDemo;
  }
  const bytes = JSON.stringify(old);
  storage.setItem(KEY, bytes);
  const migrated = readCommunity(storage, KEY);
  expect(migrated.events[0].details.posterSample).toBe(false);
  expect(migrated.events[0].details.historicalDemo).toBe(false);
  expect(storage.getItem(KEY)).toBe(bytes);
});
describe("stable errors at integration boundaries", () => {
  it("uses safe read/write codes without exposing browser exception content", () => {
    const denied = {
      getItem() {
        throw new Error("private browser path");
      },
      setItem() {
        throw new Error("private quota data");
      },
    };
    for (const [action, code] of [
      [() => readStorage(denied, KEY), "STORAGE_READ"],
      [() => writeStorage(denied, KEY, "private draft"), "STORAGE_WRITE"],
    ] as const) {
      try {
        action();
        throw new Error("Expected failure");
      } catch (e) {
        expect(e).toBeInstanceOf(AppError);
        expect(e).toMatchObject({ code, context: { feature: "persistence" } });
        expect(JSON.stringify(e)).not.toMatch(/private/);
      }
    }
  });
  it("rejects organiser operations directly with permission codes", () => {
    const api = new CommunityService(new Memory(), KEY);
    expect(() => api.lifecycle("techfest", "close")).toThrowError(
      expect.objectContaining({ code: "PERMISSION" }),
    );
  });
  it("rejects malformed post input without losing the saved draft", () => {
    const storage = new Memory(),
      api = new CommunityService(storage, KEY);
    api.switchUser("lead-ieee");
    const draft = api.createDraft("membership-ieee", "qa-shape");
    const before = storage.getItem(KEY);
    expect(() =>
      api.saveDraft(draft.id, { title: 42 } as never, 0),
    ).toThrowError(expect.objectContaining({ code: "VALIDATION" }));
    expect(storage.getItem(KEY)).toBe(before);
  });
});

it("rejects null API input with a validation code instead of a runtime crash", () => {
  const api = new CommunityService(new Memory(), KEY);
  expect(() => api.saveDraft("qa-shape", null as never, 0)).toThrowError(
    expect.objectContaining({ code: "VALIDATION" }),
  );
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apply,
  formatRange,
  formatTime,
  readState,
  register,
  scheduleFor,
  STORAGE_KEY,
  submitBooking,
  validateBooking,
} from "./bookingService";
const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => storage.set(k, v),
});
const input = {
  venueId: "main-auditorium",
  date: "2026-11-14",
  start: 16,
  end: 20,
  eventName: "TechFest",
  recruit: true,
};
beforeEach(() => {
  storage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-12T03:30:00Z"));
});
afterEach(() => vi.useRealTimers());
describe("device-local demo actions", () => {
  it("persists registrations without duplicates", () => {
    register("techfest");
    register("techfest");
    expect(readState().registrations).toEqual(["techfest"]);
  });
  it("persists applications without duplicates", () => {
    apply("robo");
    apply("robo");
    expect(readState().applications).toHaveLength(1);
  });
  it("reports malformed saved data without replacing it with seed records", () => {
    storage.set(STORAGE_KEY, "{broken");
    expect(() => readState()).toThrow(/preserved/);
    expect(storage.get(STORAGE_KEY)).toBe("{broken");
  });
  it("submits a pending request and rejects duplicate overlapping requests", async () => {
    const { booking } = await submitBooking(input);
    expect(booking.status).toBe("pending");
    expect(readState().bookings.at(-1)?.eventName).toBe("TechFest");
    expect(() => submitBooking(input)).toThrow(/overlaps/);
  });
  it("includes submitted requests only in the corresponding venue/date schedule", async () => {
    const { state } = await submitBooking(input);
    expect(scheduleFor(input.venueId, input.date, state.bookings)).toHaveLength(
      3,
    );
    expect(scheduleFor("ana", input.date, state.bookings)).toHaveLength(2);
    expect(
      scheduleFor(input.venueId, "2026-11-15", state.bookings),
    ).toHaveLength(0);
  });
});
describe("booking validation", () => {
  it("permits boundaries directly after a blocked slot", () =>
    expect(validateBooking(input, [])).toBeNull());
  it.each([
    [11, 12, "Chess Club"],
    [12.5, 13.5, "Chess Club"],
    [15, 17, "Semester exam"],
  ])("rejects occupied %s–%s", (start, end, label) =>
    expect(
      validateBooking({ ...input, start: Number(start), end: Number(end) }, []),
    ).toContain(label),
  );
  it("rejects a fully booked day", () =>
    expect(validateBooking({ ...input, date: "2026-11-16" }, [])).toContain(
      "Campus programme",
    ));
  it.each([
    [18, 17],
    [9, 9],
    [8, 10],
    [19, 21],
    [NaN, 20],
  ])("rejects invalid range %s–%s", (start, end) =>
    expect(validateBooking({ ...input, start, end }, [])).toMatch(
      /start before/,
    ),
  );
  it("requires a nonblank event name", () =>
    expect(validateBooking({ ...input, eventName: "  " }, [])).toBe(
      "Enter an event name.",
    ));
  it("rejects unknown venues or dates", () => {
    expect(validateBooking({ ...input, venueId: "missing" }, [])).toMatch(
      /venue/,
    );
    expect(validateBooking({ ...input, date: "2027-03-01" }, [])).toMatch(
      /90 days/,
    );
  });
  it("formats noon, midnight and half-hours correctly", () => {
    expect(formatTime(12.5)).toBe("12:30 PM");
    expect(formatTime(16, true)).toBe("4:00 PM");
    expect(formatTime(9.5)).toBe("9:30 AM");
    expect(formatRange(16, 20)).toBe("4 – 8 PM");
    expect(formatRange(11, 13)).toBe("11 AM – 1 PM");
  });
});

it("preserves malformed legacy data when a new action tries to save", () => {
  storage.set(STORAGE_KEY, "{broken");
  expect(() => apply("robo")).toThrow(/preserved/);
  expect(storage.get(STORAGE_KEY)).toBe("{broken");
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedBooking } from "../../data/fixtures";
import type { Booking } from "../../data/models";
import {
  addDays,
  BOOKING_RULES,
  bookingWindow,
  calendarDates,
  currentHourIST,
  dateError,
  formatBookingDate,
  navigateWeek,
  todayIST,
  validDate,
} from "./bookingCalendar";
import {
  availableSlots,
  dayAvailability,
  findNextAvailable,
  loadAvailability,
  readState,
  STORAGE_KEY,
  submitBooking,
  validateBooking,
} from "./bookingService";
const now = Date.parse("2026-11-12T09:45:01Z"); // 15:15:01 IST
const storage = new Map<string, string>();
let failed = false;
const hold = (date: string, start = 9, end = 20, venueId = "ana"): Booking => ({
  ...seedBooking,
  id: `${venueId}-${date}-${start}`,
  date,
  start,
  end,
  venueId,
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  storage.clear();
  failed = false;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failed) throw new Error("Quota");
      storage.set(key, value);
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe("calendar navigation and booking window", () => {
  it("navigates next week and back by full calendar date", () => {
    expect(navigateWeek("2026-11-12", 1, now)).toBe("2026-11-19");
    expect(navigateWeek("2026-11-19", -1, now)).toBe("2026-11-12");
  });
  it.each([
    ["2026-12-28", 7, "2027-01-04"],
    ["2027-01-30", 2, "2027-02-01"],
    ["2027-02-28", 1, "2027-03-01"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2028-02-29", 1, "2028-03-01"],
  ])("crosses boundaries from %s", (date, delta, expected) =>
    expect(addDays(date, delta)).toBe(expected),
  );
  it("accepts a calendar jump anywhere inside the window", () => {
    expect(dateError("2027-01-01", now)).toBeNull();
    expect(formatBookingDate("2027-01-01")).toContain("2027");
    expect(calendarDates(now)).toContain("2027-01-01");
  });
  it("uses IST midnight, not UTC midnight", () => {
    expect(todayIST(Date.parse("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
    expect(currentHourIST(now)).toBeCloseTo(15.25 + 1 / 3600);
  });
  it("includes exactly today through the configured horizon and rejects either side", () => {
    const { min, max } = bookingWindow(now);
    expect(calendarDates(now)).toHaveLength(BOOKING_RULES.horizonDays + 1);
    expect(dateError(min, now)).toBeNull();
    expect(dateError(max, now)).toBeNull();
    expect(dateError(addDays(min, -1), now)).toMatch(/Past/);
    expect(dateError(addDays(max, 1), now)).toMatch(/90 days/);
    expect(navigateWeek(min, -1, now)).toBe(min);
    expect(navigateWeek(max, 1, now)).toBe(max);
  });
  it("rejects impossible February dates", () => {
    expect(validDate("2027-02-29")).toBe(false);
    expect(validDate("2028-02-29")).toBe(true);
    expect(dateError("2026-02-31", now)).toMatch(/valid/);
  });
});
describe("date-specific availability and suggested slots", () => {
  it("isolates holds by full date and venue and never repeats historical fixtures", () => {
    const rows = [hold("2026-12-01")];
    expect(dayAvailability("ana", "2026-12-01", rows, now).fullyBooked).toBe(
      true,
    );
    expect(dayAvailability("mech", "2026-12-01", rows, now).status).toBe(
      "Free",
    );
    expect(dayAvailability("ana", "2026-12-02", rows, now).status).toBe("Free");
    expect(dayAvailability("ana", "2027-01-14", rows, now).blocks).toEqual([]);
  });
  it("derives a fully booked day from multiple adjacent holds", () => {
    const rows = [hold("2026-12-01", 9, 14), hold("2026-12-01", 14, 20)];
    expect(dayAvailability("ana", "2026-12-01", rows, now).status).toBe(
      "Fully booked",
    );
    expect(availableSlots("ana", "2026-12-01", 1, rows, now)).toEqual([]);
  });
  it("distinguishes partially booked days and allows adjacent starts", () => {
    const rows = [hold("2026-12-01", 9, 16)];
    expect(dayAvailability("ana", "2026-12-01", rows, now).status).toBe(
      "Partly booked",
    );
    expect(availableSlots("ana", "2026-12-01", 4, rows, now)[0]).toEqual({
      date: "2026-12-01",
      start: 16,
      end: 20,
    });
    expect(
      validateBooking(
        {
          venueId: "ana",
          date: "2026-12-01",
          start: 15.5,
          end: 17,
          eventName: "QA",
        },
        rows,
        now,
      ),
    ).toMatch(/overlaps/);
  });
  it("blocks elapsed starts today and rounds to the next valid increment", () => {
    const input = {
      venueId: "ana",
      date: todayIST(now),
      start: 15,
      end: 16,
      eventName: "QA",
    };
    expect(validateBooking(input, [], now)).toMatch(/passed/);
    expect(availableSlots("ana", input.date, 1, [], now)[0].start).toBe(15.5);
    expect(validateBooking({ ...input, start: 15.5 }, [], now)).toBeNull();
    expect(validateBooking({ ...input, start: 15.75 }, [], now)).toMatch(
      /30 minute/,
    );
  });
  it("has no remaining slots after closing without inventing a booking", () => {
    const late = Date.parse("2026-11-12T15:00:00Z");
    expect(availableSlots("ana", "2026-11-12", 0.5, [], late)).toEqual([]);
    expect(dayAvailability("ana", "2026-11-12", [], late).status).toBe("Free");
  });
  it("respects venue hours and increments from configuration", () => {
    BOOKING_RULES.venueHours.ana = { opens: 10, closes: 17, increment: 1 };
    try {
      expect(
        availableSlots("ana", "2026-12-01", 2, [], now).at(-1)?.start,
      ).toBe(15);
      expect(
        validateBooking(
          {
            venueId: "ana",
            date: "2026-12-01",
            start: 15.5,
            end: 16.5,
            eventName: "QA",
          },
          [],
          now,
        ),
      ).toMatch(/60 minute/);
    } finally {
      delete BOOKING_RULES.venueHours.ana;
    }
  });
  it("finds a later date that fits the requested duration", () => {
    const rows = [hold("2026-12-01"), hold("2026-12-02", 9, 18)];
    expect(findNextAvailable("ana", "2026-12-01", 4, rows, now)).toEqual({
      date: "2026-12-03",
      start: 9,
      end: 13,
    });
  });
  it("returns no result if the entire remaining horizon is full", () => {
    const rows = calendarDates(now).map((d) => hold(d));
    expect(findNextAvailable("ana", todayIST(now), 1, rows, now)).toBeNull();
    expect(findNextAvailable("ana", todayIST(now), 12, [], now)).toBeNull();
  });
});
describe("fresh availability and safe persistence", () => {
  const input = {
    venueId: "ana",
    date: "2026-12-01",
    start: 16,
    end: 20,
    eventName: "QA next week",
    recruit: false,
  };
  it("rechecks current holds and prevents duplicate submissions", async () => {
    expect((await loadAvailability("ana", input.date, now)).status).toBe(
      "Free",
    );
    submitBooking(input);
    expect(() => submitBooking(input)).toThrow(/overlaps/);
    expect(
      readState().bookings.filter((b) => b.date === input.date),
    ).toHaveLength(1);
  });
  it("preserves old booking dates and other records when saving a future hold", () => {
    const before = readState();
    submitBooking(input);
    expect(readState().bookings[0]).toEqual(before.bookings[0]);
    expect(readState().bookings[0].date).toBe("2026-11-17");
  });
  it("never reports a successful hold on failed persistence and retries safely", () => {
    failed = true;
    expect(() => submitBooking(input)).toThrow(/Could not save/);
    expect(storage.get(STORAGE_KEY)).toBeUndefined();
    failed = false;
    submitBooking(input);
    expect(readState().bookings).toHaveLength(2);
  });
  it("rejects unavailable storage rather than returning stale availability", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("Denied");
      },
    });
    await expect(
      loadAvailability("ana", input.date, now),
    ).rejects.toMatchObject({ code: "STORAGE_READ" });
  });
});

it("does not allow a start that passed by a millisecond", () => {
  const instant = Date.parse("2026-11-12T10:30:00Z"); // 16:00 IST
  const input = {
    venueId: "ana",
    date: "2026-11-12",
    start: 16,
    end: 18,
    eventName: "QA",
  };
  expect(validateBooking(input, [], instant)).toBeNull();
  expect(validateBooking(input, [], instant + 1)).toMatch(/passed/);
});
it("persists valid configured opening hours without changing the saved schema", () => {
  BOOKING_RULES.venueHours.ana = { opens: 8, closes: 22, increment: 0.5 };
  try {
    submitBooking({
      venueId: "ana",
      date: "2026-12-01",
      start: 8,
      end: 10,
      eventName: "QA extended hours",
      recruit: false,
    });
    expect(readState().bookings.at(-1)?.start).toBe(8);
    expect(readState().bookings[0]).toEqual(seedBooking);
  } finally {
    delete BOOKING_RULES.venueHours.ana;
  }
});

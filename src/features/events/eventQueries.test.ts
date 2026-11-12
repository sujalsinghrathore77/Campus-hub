import { describe, expect, it } from "vitest";
import { seedEvents } from "../../data/communityFixtures";
import { eventEnded, eventInstant } from "./eventQueries";
describe("IST event instants", () => {
  it("uses Asia/Kolkata independently of the machine timezone", () => {
    expect(eventInstant("2026-11-14", "17:00")).toBe(
      Date.parse("2026-11-14T11:30:00Z"),
    );
  });
  it.each([
    ["2026-02-31", "17:00"],
    ["2026-13-01", "17:00"],
    ["2026-11-14", "25:00"],
    ["2026-11-14", "17:60"],
    ["invalid", "17:00"],
  ])("rejects an impossible date/time %s %s", (date, time) => {
    expect(eventInstant(date, time)).toBeNaN();
  });
  it("ends at the exact event end, with controlled time", () => {
    const event = seedEvents()[0],
      end = eventInstant(event.details.eventDate, event.details.endTime);
    expect(eventEnded(event, end - 1)).toBe(false);
    expect(eventEnded(event, end)).toBe(true);
  });
});

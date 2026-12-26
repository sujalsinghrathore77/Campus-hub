import { describe, expect, it } from "vitest";
import { pastHomeEvent, postAge, studentName, studentRecordDate } from "./presentation";

describe("student display formatting", () => {
  it("shows ages in minutes, hours or days without substituting the calendar date", () => {
    const now = Date.parse("2026-12-24T10:00:00+05:30");
    expect(postAge("2026-12-19T10:00:00+05:30", now)).toBe("5d ago");
    expect(postAge("2026-12-24T07:59:00+05:30", now)).toBe("2h ago");
    expect(postAge("2026-12-24T09:56:59+05:30", now)).toBe("3m ago");
    expect(postAge("2026-12-24T10:00:01+05:30", now)).toBe("Just now");
    expect(postAge(null, now)).toBe("Post time unavailable");
    expect(postAge("invalid", now)).toBe("Post time unavailable");
  });

  it("title-cases all-capitals names without changing mixed-case names", () => {
    expect(studentName("ASHA RAO")).toBe("Asha Rao");
    expect(studentName("ÉLODIE O’NEILL-RÃO")).toBe("Élodie O’Neill-Rão");
    expect(studentName("McKenzie D’Souza")).toBe("McKenzie D’Souza");
    expect(studentName("")).toBe("");
  });

  it("displays activity dates and handles missing or invalid dates", () => {
    expect(studentRecordDate("2026-12-24")).toBe("24 Dec 2026");
    expect(studentRecordDate("2026-02-31")).toBe("Date unavailable");
    expect(studentRecordDate("")).toBe("Date unavailable");
  });

  it("moves an event out of the current feed only after 24 hours in IST", () => {
    const event = {eventDate:"2026-12-23",endTime:"17:30"};
    const boundary = Date.parse("2026-12-24T17:30:00+05:30");
    expect(pastHomeEvent(event, boundary)).toBe(false);
    expect(pastHomeEvent(event, boundary+1)).toBe(true);
    expect(pastHomeEvent({eventDate:"",endTime:""}, boundary)).toBe(false);
  });
});

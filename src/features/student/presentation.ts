import type { EventDetails } from "../../data/models";
import { eventInstant } from "../events/eventQueries";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function postAge(timestamp: string | null, now = Date.now()) {
  const posted = timestamp ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(posted)) return "Post time unavailable";
  const age = now - posted;
  if (age < MINUTE) return "Just now";
  if (age < HOUR) return `${Math.floor(age / MINUTE)}m ago`;
  if (age < DAY) return `${Math.floor(age / HOUR)}h ago`;
  return `${Math.floor(age / DAY)}d ago`;
}

export function studentName(name: string) {
  if (name !== name.toLocaleUpperCase("en-IN")) return name;
  return name.toLocaleLowerCase("en-IN").replace(/(^|[\s'’\-])\p{L}/gu,
    initial => initial.toLocaleUpperCase("en-IN"));
}

export function studentRecordDate(date: string) {
  const instant = eventInstant(date, "12:00");
  if (!Number.isFinite(instant)) return "Date unavailable";
  return new Date(instant).toLocaleDateString("en-IN", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
  });
}

export function pastHomeEvent(details: Pick<EventDetails, "eventDate" | "endTime">, now: number) {
  return now - eventInstant(details.eventDate, details.endTime) > DAY;
}

import { dates, fixtureSchedule, venues } from "../../data/fixtures";
import type { Booking, ScheduleBlock } from "../../data/models";
import { appError } from "../../lib/errors";
import {
  readLegacy,
  saveLegacy as save,
} from "../../services/persistence/legacyStorage";
export { STORAGE_KEY } from "../../services/persistence/legacyStorage";
export const readState = readLegacy;
export function register(eventId: string) {
  const s = readState();
  if (!s.registrations.includes(eventId)) s.registrations.push(eventId);
  return save(s);
}
export function apply(eventId: string) {
  const s = readState();
  if (!s.applications.some((a) => a.eventId === eventId))
    s.applications.push({ eventId, role: "Stage manager", status: "applied" });
  return save(s);
}
export function scheduleFor(
  venueId: string,
  date: string,
  bookings: Booking[],
): ScheduleBlock[] {
  return [
    ...fixtureSchedule(venueId, date),
    ...bookings
      .filter((b) => b.venueId === venueId && b.date === date)
      .map((b) => ({
        start: b.start,
        end: b.end,
        label: `Held · ${b.eventName}`,
        kind: "held" as const,
      })),
  ];
}
export function validateBooking(
  booking: Pick<Booking, "start" | "end" | "eventName" | "venueId" | "date">,
  bookings: Booking[],
): string | null {
  const { start, end, eventName, venueId, date } = booking;
  if (
    !venues.some((v) => v.id === venueId) ||
    !dates.some((d) => d.date === date)
  )
    return "Choose an available venue and demo date.";
  if (!eventName.trim()) return "Enter an event name.";
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 9 ||
    end > 20 ||
    end <= start
  )
    return "Choose a start before the end, between 9 AM and 8 PM.";
  const conflict = scheduleFor(venueId, date, bookings).find(
    (b) => start < b.end && end > b.start,
  );
  return conflict
    ? `This time overlaps ${conflict.label.replace(/^(Held|Blocked|Booked) · /, "")}. Choose a free time.`
    : null;
}
export function submitBooking(
  input: Omit<Booking, "id" | "status" | "createdAt">,
) {
  const state = readState();
  const error = validateBooking(input, state.bookings);
  if (error)
    throw appError(
      error.startsWith("This time overlaps") ? "CONFLICT" : "VALIDATION",
      error,
      "bookings",
      "submitBooking",
    );
  const booking: Booking = {
    ...input,
    eventName: input.eventName.trim(),
    id: crypto.randomUUID(),
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  state.bookings.push(booking);
  return { state: save(state), booking };
}
export function formatTime(hour: number, minutes = false) {
  return `${Math.floor(hour) % 12 || 12}${hour % 1 === 0.5 ? ":30" : minutes ? ":00" : ""} ${hour >= 12 ? "PM" : "AM"}`;
}
export function approvalText(chain: string[]) {
  return chain.join(", then ");
}

export function formatRange(start: number, end: number) {
  const first = formatTime(start);
  return `${start >= 12 === end >= 12 ? first.replace(/ (AM|PM)$/, "") : first} – ${formatTime(end)}`;
}

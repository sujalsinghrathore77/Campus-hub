import { fixtureSchedule, seedBooking, venues, dates } from "./data";
import type { DemoState, Booking, ScheduleBlock } from "./models";
export const STORAGE_KEY = "campusevent.demo.v1";
const fresh = (): DemoState => ({
  registrations: [],
  applications: [],
  bookings: [seedBooking],
});
export function readState(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fresh();
    const data = JSON.parse(raw) as DemoState;
    if (
      !Array.isArray(data.registrations) ||
      !Array.isArray(data.applications) ||
      !Array.isArray(data.bookings)
    )
      return fresh();
    return {
      registrations: data.registrations.filter((id) => typeof id === "string"),
      applications: data.applications.filter(
        (a) => a && typeof a.eventId === "string" && a.status === "applied",
      ),
      bookings: data.bookings.filter(
        (b) =>
          b &&
          venues.some((v) => v.id === b.venueId) &&
          typeof b.date === "string" &&
          Number.isFinite(b.start) &&
          Number.isFinite(b.end) &&
          typeof b.eventName === "string" &&
          b.status === "pending",
      ),
    };
  } catch {
    return fresh();
  }
}
function save(state: DemoState) {
  const existing = localStorage.getItem(STORAGE_KEY);
  if (existing) {
    try {
      const old = JSON.parse(existing);
      if (
        !Array.isArray(old.registrations) ||
        !Array.isArray(old.applications) ||
        !Array.isArray(old.bookings)
      )
        throw new Error();
    } catch {
      throw new Error(
        "Existing booking and application data could not be read. It has been preserved; repair it before saving new actions.",
      );
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    throw new Error(
      "Your browser could not save this demo action. Enable local storage and try again.",
    );
  }
  return state;
}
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
  if (error) throw new Error(error);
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

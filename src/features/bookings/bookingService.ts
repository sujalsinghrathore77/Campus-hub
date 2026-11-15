import { workflowOccupancy } from "../../services/workflow/demoStore";
import { createDemoAvailabilityAdapter, createSharedAvailabilityAdapter } from "../../services/availabilityAdapters";
import {
  sharedMode,
  session,
  request,
  refreshShared,
  acknowledge,
} from "../../services/shared/runtime";
import { fixtureSchedule, venues } from "../../data/fixtures";
import type { Booking, ScheduleBlock } from "../../data/models";
import { appError } from "../../lib/errors";
import {
  readLegacy,
  saveLegacy as save,
} from "../../services/persistence/legacyStorage";
import {
  addDays,
  bookingWindow,
  dateError,
  earliestStart,
  hoursFor,
  timeOptions,
} from "./bookingCalendar";
export { STORAGE_KEY } from "../../services/persistence/legacyStorage";
export const readState = () =>
  sharedMode
    ? (session?.bookings ?? {
        bookings: [],
        registrations: [],
        applications: [],
      })
    : readLegacy();
const schedules = new Map<string, ScheduleBlock[]>();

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
  if (sharedMode) return schedules.get(`${venueId}:${date}`) ?? [];
  return [
    ...fixtureSchedule(venueId, date),
    ...workflowOccupancy(venueId,date),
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
  now = Date.now(),
): string | null {
  const { start, end, eventName, venueId, date } = booking;
  if (!venues.some((v) => v.id === venueId))
    return "Choose an available venue.";
  const dateIssue = dateError(date, now);
  if (dateIssue) return dateIssue;
  const { opens, closes, increment } = hoursFor(venueId);
  if (!eventName.trim()) return "Enter an event name.";
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < opens ||
    end > closes ||
    !Number.isInteger((start - opens) / increment) ||
    !Number.isInteger((end - opens) / increment) ||
    end <= start
  )
    return `Choose a start before the end, between ${formatTime(opens)} and ${formatTime(closes)}, in ${increment * 60} minute steps.`;
  if (start < earliestStart(venueId, date, now))
    return "This start time has already passed today. Choose a later time.";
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
  if (sharedMode)
    return (async () => {
      const result = await request<{ booking: Booking }>(
        "/api/bookings",
        input,
        true,
      );
      await refreshShared();
      acknowledge("/api/bookings", input);
      return { booking: result.booking, state: readState() };
    })();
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
  const minute = Math.round((hour % 1) * 60);
  return `${Math.floor(hour) % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : minutes ? ":00" : ""} ${hour >= 12 ? "PM" : "AM"}`;
}
export function approvalText(chain: string[]) {
  return chain.join(", then ");
}

export function formatRange(start: number, end: number) {
  const first = formatTime(start);
  return `${start >= 12 === end >= 12 ? first.replace(/ (AM|PM)$/, "") : first} – ${formatTime(end)}`;
}

export interface AvailableSlot {
  date: string;
  start: number;
  end: number;
}
export function availableSlots(
  venueId: string,
  date: string,
  duration: number,
  bookings: Booking[],
  now = Date.now(),
): AvailableSlot[] {
  const { closes, increment } = hoursFor(venueId);
  if (
    dateError(date, now) ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Number.isInteger(duration / increment)
  )
    return [];
  return timeOptions(venueId)
    .filter(
      (start) =>
        start >= earliestStart(venueId, date, now) &&
        start + duration <= closes &&
        !scheduleFor(venueId, date, bookings).some(
          (b) => start < b.end && start + duration > b.start,
        ),
    )
    .map((start) => ({ date, start, end: start + duration }));
}
export function dayAvailability(
  venueId: string,
  date: string,
  bookings: Booking[],
  _now = Date.now(),
) {
  if (sharedMode && !schedules.has(`${venueId}:${date}`))
    return {
      blocks: [] as ScheduleBlock[],
      status: "Check dates",
      fullyBooked: false,
    };
  const { opens, closes, increment } = hoursFor(venueId),
    blocks = scheduleFor(venueId, date, bookings);
  const free = timeOptions(venueId).filter(
    (start) =>
      start + increment <= closes &&
      !blocks.some((b) => start < b.end && start + increment > b.start),
  );
  const occupied = blocks.some((b) => b.start < closes && b.end > opens);
  const status = !free.length
    ? "Fully booked"
    : occupied
      ? "Partly booked"
      : "Free";
  return { blocks, status, fullyBooked: !free.length };
}
let failNextAvailability = false;
export function simulateNextAvailabilityFailure() {
  if (import.meta.env.DEV) failNextAvailability = true;
}
/** Promise boundary can be replaced with a remote availability adapter. Always read fresh local holds. */
export async function loadAvailability(
  venueId: string,
  date: string,
  now = Date.now(),
) {
  if (sharedMode) {
    const result = await createSharedAvailabilityAdapter(request).load({venueId,date});
    schedules.set(`${venueId}:${date}`, result.blocks);
    return {
      ...dayAvailability(venueId, date, [], now),
      bookings: readState().bookings,
    };
  }
  if (import.meta.env.DEV && failNextAvailability) {
    failNextAvailability = false;
    throw appError(
      "STORAGE_READ",
      "Availability could not be loaded. Retry before sending a request.",
      "bookings",
      "availability",
    );
  }
  const result = await createDemoAvailabilityAdapter(() => readState().bookings, () => now, (v,d) => workflowOccupancy(v,d)).load({venueId,date});
  const state = readState();
  return {
    ...dayAvailability(venueId, date, state.bookings, now),
    blocks: result.blocks,
    bookings: state.bookings,
  };
}
export function findNextAvailable(
  venueId: string,
  fromDate: string,
  duration: number,
  bookings: Booking[],
  now = Date.now(),
): AvailableSlot | null {
  const { min, max } = bookingWindow(now);
  if (dateError(fromDate, now) || !Number.isFinite(duration) || duration <= 0)
    return null;
  for (
    let date = fromDate < min ? min : fromDate;
    date <= max;
    date = addDays(date, 1)
  ) {
    const slot = availableSlots(venueId, date, duration, bookings, now)[0];
    if (slot) return slot;
  }
  return null;
}

export async function findNextShared(
  venueId: string,
  fromDate: string,
  duration: number,
) {
  const { max } = bookingWindow();
  for (let date = fromDate; date <= max; date = addDays(date, 1)) {
    await loadAvailability(venueId, date);
    const slot = availableSlots(venueId, date, duration, [])[0];
    if (slot) return slot;
  }
  return null;
}

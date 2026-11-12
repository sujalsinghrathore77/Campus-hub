/** All demo venue rules live here; venue overrides can be added without UI changes. */
export const BOOKING_RULES = {
  horizonDays: 90,
  timeZone: "Asia/Kolkata",
  defaultHours: { opens: 9, closes: 20, increment: 0.5 },
  venueHours: {} as Record<
    string,
    { opens: number; closes: number; increment: number }
  >,
};
export const hoursFor = (venueId: string) =>
  BOOKING_RULES.venueHours[venueId] ?? BOOKING_RULES.defaultHours;
function calendarValue(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const [year, month, day] = date.split("-").map(Number);
  const value = Date.UTC(year, month - 1, day, 12);
  return new Date(value).toISOString().slice(0, 10) === date ? value : NaN;
}
export function validDate(date: string) {
  return Number.isFinite(calendarValue(date));
}
/** UTC is used only for arithmetic on numeric calendar components, never to parse local midnight. */
export function addDays(date: string, days: number): string {
  return new Date(calendarValue(date) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function todayIST(now = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BOOKING_RULES.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (key: string) => parts.find((p) => p.type === key)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export function bookingWindow(now = Date.now()) {
  const min = todayIST(now);
  return { min, max: addDays(min, BOOKING_RULES.horizonDays) };
}
export function dateError(date: string, now = Date.now()): string | null {
  const { min, max } = bookingWindow(now);
  if (!validDate(date)) return "Choose a valid calendar date.";
  if (date < min)
    return "Past dates cannot be booked. Choose today or a later date.";
  if (date > max)
    return `Bookings open up to ${BOOKING_RULES.horizonDays} days ahead, through ${formatBookingDate(max)}.`;
  return null;
}
export function calendarDates(now = Date.now()): string[] {
  const { min } = bookingWindow(now);
  return Array.from({ length: BOOKING_RULES.horizonDays + 1 }, (_, i) =>
    addDays(min, i),
  );
}
export function navigateWeek(
  date: string,
  direction: -1 | 1,
  now = Date.now(),
) {
  const { min, max } = bookingWindow(now),
    next = addDays(date, direction * 7);
  return next < min ? min : next > max ? max : next;
}
export function formatBookingDate(
  date: string,
  options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  },
) {
  return new Intl.DateTimeFormat("en-IN", {
    ...options,
    timeZone: BOOKING_RULES.timeZone,
  }).format(calendarValue(date));
}
export function currentHourIST(now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BOOKING_RULES.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (key: string) => Number(parts.find((p) => p.type === key)!.value);
  return (
    get("hour") +
    get("minute") / 60 +
    get("second") / 3600 +
    (now % 1000) / 3_600_000
  );
}
export function earliestStart(venueId: string, date: string, now = Date.now()) {
  const { opens, increment } = hoursFor(venueId);
  return Math.max(
    opens,
    date === todayIST(now)
      ? Math.ceil(currentHourIST(now) / increment) * increment
      : opens,
  );
}
export function timeOptions(venueId: string) {
  const { opens, closes, increment } = hoursFor(venueId);
  return Array.from(
    { length: Math.round((closes - opens) / increment) + 1 },
    (_, i) => opens + increment * i,
  );
}

> This document describes the preserved local demo under `/demo/`. For the shared-account implementation and current verification status, see [architecture.md](architecture.md), [pilot-setup.md](pilot-setup.md) and the latest CHECKLIST entry.

# Booking calendar

The booking screens retain the original visual design, pending-approval flow and `campusevent.demo.v1` records. No saved date is shifted or rewritten by this upgrade.

## Calendar and booking rules

`src/features/bookings/bookingCalendar.ts` owns `BOOKING_RULES`: a 90-day horizon, Asia/Kolkata timezone, and default demo venue hours of 9 AM–8 PM in 30-minute steps. `venueHours` supports explicit venue overrides. The window includes today through today + 90 days. Historical screenshot dates/schedules remain labelled fixtures in `data/fixtures.ts`; they never become a repeating future calendar.

Calendar dates are full `YYYY-MM-DD` values. Calendar arithmetic uses numeric date components and UTC noon only as an arithmetic representation; no date-only string is parsed as browser-local or UTC midnight. Today and display formatting use Asia/Kolkata. Week navigation clamps to the window and handles February, leap years and year boundaries.

## Interaction

- Month/year heading, discoverable Previous/Next week arrows, Today shortcut and accessible calendar sheet provide direct navigation.
- The horizontal date strip supports touch/trackpad scrolling. A navigation/calendar choice scrolls its selected date into view.
- The native date input has min/max bounds with an explanation, plus an inline error for a manually entered invalid date.
- Time choices survive date changes. Today's elapsed starts are disabled, including immediately after a start boundary. The service rechecks the current time before saving.
- Availability is keyed by venue and full date, combining only that date's fixtures and local pending holds. Free/Partly booked/Fully booked derive from the opening-hour schedule, including adjacent holds covering a whole day. Elapsed hours alone are not mislabelled as bookings.
- Fully occupied days remain visible, show “No available slots on this date”, omit the selection block and disable submission. After closing time, the same no-slots state explains that today's hours have passed.
- Conflicting selections are dashed/red and explicitly invalid. Available alternatives match the requested duration. Find next available date searches the remaining window; a result must be explicitly applied and reviewed before submission. A missing result suggests shortening duration or choosing another venue.
- Availability loading/errors remove the old timetable and block submission. Retry reloads fresh local holds. The adapter is a Promise boundary suitable for future server integration.
- The sticky request control remains reachable on smaller screens. Conflicts, missing name, invalid ranges, unavailable schedules and pending writes disable it. Save failure retains input and does not show success.

## Service and persistence boundaries

`bookingService.ts` owns schedule merging, overlap checks, interval-aligned alternatives, next-slot search and final save validation. Adjacent end/start boundaries do not overlap. The saved-data validator permits calendar-hour values without tying old records to today's venue rules; business validation enforces the current venue configuration on new requests. The existing schema/key and all old records remain intact.

Local state cannot coordinate reservations atomically across devices or tabs. A saved pending request is not a real venue reservation. Approval, attendance and unrelated panels remain deferred.

## Verification

The final suite passed **138 tests across six files**, including 24 new booking-calendar cases. Coverage includes week navigation/back, direct calendar values, month/year/February/leap boundaries, IST midnight, horizon endpoints, elapsed-time precision, per-venue rules, schedule isolation, full/partial/adjacent/overlapping holds, duration search/no result, duplicate prevention, denied storage, failed saves/retry and preservation of existing bookings. Original date-sensitive booking tests now use controlled time.

Browser QA used only labelled `localhost:5180` records: next-week ANA request saved as **19 November 2026, 4–8 PM**, refresh restored it, and the original ECE/other QA requests remained. Calendar jumps across December/January, bounds, Today, horizontal scroll, week arrows, selected-date visibility, fully booked Nov 16, suggested next slot, elapsed-time options, failed availability/retry and failed save/retry were exercised. No normal-preview or hosted records were reset.

358px, 390px and 1280px desktop checks found no horizontal page overflow; the request button stayed inside the surface. Escape returned focus to the time control. A clean normal-preview reload had no new console errors. Expected deliberate failure diagnostics are separate.

Development-only **Local demo → Development diagnostics → Fail next availability load** arms one failed schedule load; navigate to another date to exercise it, then use Retry availability. The existing Fail next save control verifies the save path. These controls are absent from production UI.

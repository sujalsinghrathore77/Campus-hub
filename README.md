# CampusEvent

A React + TypeScript + Vite student app matching the supplied four-screen mockup. The bundled DM Sans font and original colour values come from the reference HTML. The CSS recreates its geometric artwork; no network font or image service is needed.

## Run

Requires Node.js 20.19+ or 22.12+ (verified with Node 26).

```sh
npm install
npm run dev
```

Open the Local URL printed by Vite. For a production build, run `npm run build`; serve `dist/` with an SPA fallback to `index.html`.

```sh
npm run typecheck
npm test
npm run build
```

## Screens and behaviour

- `/`: home feed, event/volunteer filters, title/club/venue search, notification and detail sheets, registration and application confirmations.
- `/book`: venue categories, capacities and availability, coming-soon notices, pending request summary and request history sheet.
- `/book/:venueId/slot`: venue-specific details and approval chain, fixed November demo dates, half-hour time picker, duration, conflict validation, event name, recruitment preference and local booking submission.
- `/volunteer`: seeded hours, points, next shift and certificate sheets. Check-in says “Attendance check-in is coming later.”

Profile is a minimal coming-later sheet. The slot screen follows the reference with its own back button and bottom request action; the other three screens have a fixed bottom navigation. Browser back is supported.

## Demo state and boundaries

Registrations, applications and booking requests are stored in `localStorage` under `campusevent.demo.v1`. Duplicate registrations/applications are prevented, and pending requests block conflicting requests on this device. Data access is behind `src/service.ts`; typed fixtures are in `src/data.ts` and models in `src/models.ts`.

The initial ECE request, notifications, events, venues, hours, points, shift and certificates are seeded demo content. The request date/time labels intentionally follow the supplied fixtures rather than today's date. Hours and points stay unchanged when applying, registering or booking.

Booking does not reserve a real venue. Recruitment saves a preference only; no volunteer post or approval process runs. Data is neither secured by this app nor shared between users, and clearing browser storage removes saved actions. Storage is scoped to each origin, so localhost and the hosted app have independent state. No authentication, database, attendance verification, QR scanning, camera/location/biometric permissions, device registration or certificate approval is implemented.

## Verification

- TypeScript check and production build passed.
- 18 Vitest tests passed: persistence, duplicate prevention, malformed storage recovery, pending request schedules, range/name validation, held/blocked/booked conflicts, venue/date validation and time formatting.
- Browser walkthrough passed: all routes and browser back, feed/category filters, club/venue search, notifications, reload persistence for registration/application/bookings, dynamic venue details/approvals, date schedules, invalid and overlapping times, half-hour duration, event name requirement, recruitment toggle and booking confirmation/request history.
- Verified unchanged 34h/280 points, certificate list/details, Profile placeholder and deferred attendance message.
- Captured and visually compared all four screens at 358 × 774; checked 320px and 414px layouts, scrolling and fixed navigation. Minor rendering differences can occur across browsers and OS font rasterizers.
- The device/fingerprint helper wording is retained from the reference. Its action only displays the deferred attendance message.

Reference captures are supplied beside this project as `01-home.png` through `04-volunteer.png`. Additional captures show a local booking confirmation and 320px layouts.

## Structure

`src/App.tsx` contains the screen components and routing. `src/components.tsx` provides reusable buttons, cards, badges, chips, navigation, dialogs and sheets. `src/styles.css` holds shared design tokens, responsive rules and reference-specific layouts. The font license is in `public/fonts/OFL.txt`.

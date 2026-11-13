> This document describes the preserved local demo under `/demo/`. For the shared-account implementation and current verification status, see [architecture.md](architecture.md), [pilot-setup.md](pilot-setup.md) and the latest CHECKLIST entry.

# CampusEvent

A React + TypeScript + Vite student app with club-lead publishing. The original Book a space, Pick a slot and Volunteer hub remain available. The feed follows the supplied social-post reference with a compact, uncropped poster beside the event summary, inline actions and an easily reached registration button. Full artwork and longer information open on demand.

## Open and run

Requires Node.js 20.19+ or 22.12+. No environment variables, external credentials or paid services are required.

```sh
npm install
npm run dev -- --port 5180
```

Open the Local URL printed by Vite, normally `http://127.0.0.1:5180/`.

```sh
npm run typecheck
npm test
npm run build
```

Serve `dist/` with an SPA fallback to `index.html` for deep links.

## Try publishing

1. Open the visibly labelled **Local demo** switch and choose **Isha · IEEE lead** or **Arjun · Robotics lead**. Students do not have workspace controls.
2. Open **Club workspace → Create post**. Club identity comes from the selected user's seeded lead membership.
3. Complete **Post details → Poster & preview → Confirmation**. Save drafts at any point; saved drafts and posters survive refresh.
4. Publish to the local feed. Switch to a student to follow, express interest, save, ask questions, register or join a waitlist.
5. Use **Manage event** to search registrations, reply and pin answers, post updates, edit details, close registration, cancel with a reason or archive.

A pending campus booking cannot become a confirmed venue or be published as one. Choose **Venue to be confirmed** to publish without claiming venue approval. Approval controls remain outside this phase. Paid events display a fee label only; no payment processing exists.

## Completed Home feed

Home includes Live at Srujana (clearly labelled historical demo), TechFest Opening Night, the Robotics volunteer call and Alumni Talk Series. Existing saved records receive the additional catalog item without resetting data or rewriting on read. The historical event supports follow, save, interest, questions and sharing, but its registration remains ended and company matching is closed. TechFest uses the same compact poster/summary layout with the original geometric artwork. All four filter chips fit on mobile; search has clear/Escape controls, and tapping Home returns the feed to the top.

## Routes

- `/`: student feed with search, All / Club events / Volunteer calls / Following filters and notifications.
- `/saved`: the current demo user's saved events.
- `/sample/srujana`: compact, read-only historical artwork preview, available without creating or publishing a post.
- `/events/:id`: shareable event route; a fresh page load resolves records stored in this browser.
- `/club`: membership-scoped drafts, published, closed, cancelled and archived posts.
- `/club/posts/:id/edit`: three-step editor and student preview.
- `/club/posts/:id`: management, counts, questions and registration list.
- `/book`, `/book/:venueId/slot`, `/volunteer`: original space and volunteer flows.

Profile remains a minimal coming-later sheet. Attendance check-in says “Attendance check-in is coming later.” No attendance marking, QR scanning, biometric checks, device registration, credits or certificate approval has been added.

## Persistence and migration

- Original data stays under `campusevent.demo.v1`. Existing bookings keep their original device-wide behaviour and are not moved, reset or deleted.
- New community state uses schema version 2 under `campusevent.community.v2`. Registrations, interests, saved events, follows, volunteer applications and notifications include a demo user ID. The selected demo user is stored at `campusevent.community.v2:user`.
- On the first community write, existing registration/application records are copied additively to the original default student, Asha. The legacy source is left intact. Unsupported/corrupt community data is preserved and blocks writes rather than being reset. Malformed legacy data is also protected from overwrites.
- Uploaded images are blobs in IndexedDB database `campusevent.posters.v1`, object store `posters`; localStorage stores references and alt text, not base64 images. JPEG, PNG and WebP file signatures, size (8 MB), decoding and decoded dimensions (40 million pixels) are checked. Replaced assets are removed only after checking that no post/draft references them.
- Poster alt text can be entered before choosing an image, including when adding the first poster to a published text-only event. Saved events always opens independently of the last Home filter.
- Form fields are persisted by **Save draft**, **Save changes**, moving between editor steps, or successful poster replacement. Unsaved typing is not an autosave feature. Navigation/reload warns before losing edits; save before switching demo roles. Stale editor revisions are rejected so another tab's newer post is not overwritten.
- All event and registration times are entered/displayed in IST (`Asia/Kolkata`). Registration eligibility, windows, capacity, waitlisting, ordered promotion and cancellation are checked in the service layer. Registration is closed at the exact closing time, including waitlist promotion. Repeated registrations and actions are idempotent. Cancelled records are retained; registered students can still see cancellation reasons, including after archival.

## Historical poster sample

The supplied Srujana JPEG is bundled unchanged in `public/srujana-historical-sample.jpeg`. The editor's **Use Srujana historical sample poster** action copies it into IndexedDB and labels it as historical artwork. Its printed Saturday 24 October, 3 PM is not treated as an upcoming real event and does not populate or imply venue, eligibility or approval information. Publishing historical sample artwork requires a clear demo/historical label in the post. Past event dates cannot be newly published.

## Demo boundaries

This is **device-local**, not a genuinely shared backend. The demo role switch is not secure authorisation. Membership checks are exercised on every organiser service mutation and registration-list access, but browser code and storage can be modified by the device owner. A production backend must authenticate users and enforce permissions, uniqueness, capacity and rate limits atomically on the server.

Local publishing is visible only to the labelled sample users in the same origin/browser. A shared URL does not transfer a custom post or poster to another device. The existing private Sites gate restricts hosting access; it does not provide app-level club permissions. Hosting access is unchanged.

Notifications are local in-app records only. No real emails, push notifications, WhatsApp messages or other messages are sent. Find company exposes only explicitly opted-in sample names, requires recipient acceptance before introduction details, and supports decline, block and leaving. New acceptance and introduction access stop when the event ends or is no longer published. It creates no chat and exposes no phone numbers, emails or registration lists. No “friends interested” data is invented.

The original seeded clubs/events, hours, points, shifts and certificates are labelled demo content. Applying, registering or publishing does not alter the 34h / 280-point volunteer summary or issue certificates. Each browser origin has separate storage: `localhost`, `127.0.0.1` and the hosted site do not share state.

## Checks and evidence

See `CHECKLIST.md` for the baseline, checks actually run, browser journeys, observed failures/fixes and remaining limitations. Tests use isolated memory storage and a QA IndexedDB database; browser QA uses `http://localhost:5180` with clearly labelled QA records, separate from the live site's data and the normal `127.0.0.1` preview. Existing user records were not reset or deleted.

The implementation is arranged under `src/app`, `src/components`, `src/features`, `src/services/persistence`, `src/data`, `src/styles` and `src/lib`. Start with [architecture](docs/architecture.md), [user flows](docs/flows.md) and [debugging](docs/debugging.md). The bundled DM Sans license is in `public/fonts/OFL.txt`.

Saved records are runtime-validated, including nested records and status values. Missing optional artwork flags from earlier v2 records migrate additively in memory; reads never rewrite them. Malformed booking data now reports an explicit error instead of displaying fresh seeds. The application includes a retryable screen error boundary, explicit not-found screen and development-only failure controls in the Local demo sheet. All of these preserve saved data.

## Navigable booking calendar

Booking now supports week arrows, a swipeable date strip, Today and a calendar jump within a rolling 90-day IST window. Full days hide the proposed event and disable submission; conflicts offer duration-matched alternatives and a next-date search. Availability and saving are rechecked using the venue/full date, while existing requests keep their original dates. See [booking behaviour and checks](docs/booking.md).

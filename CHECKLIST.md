# CampusEvent publishing phase — verification record

## Baseline (12 November 2026, Asia/Kolkata)

- [x] Inspected existing React/TypeScript/Vite app, models, persistence, routes and tests.
- [x] Baseline type check, 18/18 tests and production build passed. No pre-existing failures.
- [x] Inspected existing Sites identity and owner-only audience; no access changes or public publication.

## Completed implementation

- [x] Labelled demo users and memberships; club-lead dashboard and service checks for every organiser mutation and registration-list access.
- [x] Three-step post editor, partial drafts, refresh restoration, student preview, publish, edit, close, cancel with reason and archive.
- [x] Campus booking approval remains pending; linked unapproved venues cannot be published as confirmed. TBC is explicit.
- [x] JPEG/PNG/WebP MIME/signature, size, decode and pixel checks; IndexedDB blobs, editable alt text, replace/remove, refresh persistence and reference-aware cleanup.
- [x] Compact poster/summary card based on the approved HTML reference; inline actions, visible main registration control, on-demand full artwork/details and pinned answers.
- [x] Supplied Srujana artwork preserved, clearly historical, with a read-only `/sample/srujana` route. No venue, eligibility, fee or approval information inferred for that sample.
- [x] User-scoped interests, saved events, follows, Following filter, share/copy link and direct event routes.
- [x] Eligibility/windows/capacity/uniqueness, waitlisting, ordered promotion and cancellations. Cancelled registrations and reasons remain in history, including after archival.
- [x] Questions, own-question deletion, organiser replies, one pinned answer, reasoned reports/hiding and escaped text rendering.
- [x] Organiser announcements/deadline reminders, automatic time/venue updates and local registration notifications.
- [x] Consent-based company visibility, requests, mutual introductions, decline, block and leaving. No contact details, public registrant lists or general chat.
- [x] Searchable management records and separate interest/registration/waitlist/unanswered counts.
- [x] Additive legacy registration/application migration for the original demo student; existing bookings and original storage preserved. Corrupt/unsupported saved data is not reset.
- [x] README updated with run instructions, storage/migration, sample usage, backend limitations and testing separation. No environment variables required.

## Checks actually run

- [x] Final `npm run typecheck`: passed.
- [x] Final `npm test`: **79/79 passed**, across 3 test files, including the original 18 tests.
- [x] Final `npm run build`: passed (Vite production build).
- [x] Browser: create/save draft, uploaded poster + details surviving refresh, student preview and local publication into the feed.
- [x] Browser: follow/Following, interested/save, registration, counts after refresh, question submission, organiser reply/pin, registration search, wrong-club and ordinary-student management denial.
- [x] Browser: copy link, fresh shared event-route reload, capacity → waitlist → cancellation → promotion, closed registration state, event cancellation with retained registrations and cancellation notification.
- [x] Browser: time and venue editing created the corresponding local notifications for the registered student.
- [x] Browser: company visibility absent before consent, two opt-ins, request, no introduction before acceptance, mutual acceptance and revocation after leaving. Decline/block and direct unauthorised access also covered by service tests.
- [x] Browser: real portrait PNG, square JPEG and landscape WebP uploads, including after signature validation; invalid decode/type errors left the prior poster usable. Removal and replacement before publication verified.
- [x] Browser: 358px, 390px and 1280px desktop layouts; no page-wide overflow, contained artwork, long title/caption wrapping, fixed navigation and scrollable editor controls.
- [x] Browser: full-poster view fits the small-screen sheet, Escape closes it; keyboard controls used throughout. Form controls now have distinct names and helper descriptions.
- [x] Browser regression: booking submission/reload plus retained original ECE request, volunteer application/reload, unchanged **34h / 280 points**, and the deferred attendance message.
- [x] Browser console inspection: no errors in the completed walkthrough.
- [x] Local preview left running at `http://127.0.0.1:5180/`; historical design preview at `/sample/srujana`.

Tests used memory storage and a QA IndexedDB database. Browser mutations used labelled QA records at `http://localhost:5180`, separate from the live site's records and normal `127.0.0.1` preview. No real user records were reset or deleted to make checks pass.

## Visual evidence

- `phase2-srujana-final-358.png`: complete historical card, original 1024×1536 poster shown at 104×156, main CTA ends at y=542, fixed navigation starts at y=697. No scrolling is needed to reach the card's main action.
- `phase2-compact-feed-358.png`: long-title student feed card; registration action above navigation.
- `phase2-editor-390.png`, `phase2-full-poster.png`, `phase2-desktop.png`: editor, accessible artwork view and centred desktop layout.
- `phase2-organiser-answer.png`, `phase2-company-consent.png`, `phase2-notifications.png`: interaction evidence.

## Observed failures and fixes

- Dependency installer first rejected an out-of-sync lockfile; regenerated it and reran installation successfully.
- Browser testing exposed native date/time values not committing via input events; corrected handlers and verified saved values after refresh.
- Route changes dismissed newly shown confirmation sheets; role switching now closes its own sheet, and publication confirmation precedes explicit management navigation.
- Adding the historical sample initially omitted its route, causing an unused-import type-check failure; route added and final checks passed.
- Corrupt legacy data previously could be overwritten by a new action; writes now reject that case while preserving the original bytes, with a regression test.

All implementation-caused check failures above are resolved.

## Remaining limitations / integration boundaries

- **Local-only demo, not shared backend data.** Role switching is not secure authentication; local membership checks are not server-enforced security. Production needs authenticated server validation and atomic capacity/uniqueness/rate controls.
- **No external delivery.** Notifications and introductions stay local. No real messages, emails, push notifications or payments are sent.
- **Attendance remains deferred.** No QR, biometrics, device registration, attendance credit, certificate approval or hour/point changes.
- **Sharing limitation:** event links resolve locally stored custom posts only in the browser/origin containing that data; they do not transfer blobs or records across devices.
- **Verification boundary:** native OS sharing was not dispatched to an external recipient; its copy-link fallback was tested. Browser storage-denial/retry logic and asset reference preservation were exercised with isolated service/IndexedDB tests.
- Small browser/OS font-rasterisation differences can remain. There are no missing credentials blocking this completed demo fallback.

## Saved version and hosting blocker

- [x] Source pushed and saved as Sites version 2, source commit `2b647d2e8a0a6d67b3279a1e3e2d2621c9a424a5`, with matching production-build archive.
- [x] Native version inspection confirmed the source and archive were saved successfully.
- [ ] **Blocked — private deployment:** Sites' private deployment operation returned an internal error. Reconciliation confirmed version 2 has no deployment ID. The existing hosted build remains unchanged; no access settings were changed and nothing was published publicly.
- [x] Updated local preview continues serving HTTP 200 at `http://127.0.0.1:5180/sample/srujana`.
- A final review snapshot includes this hosting result. Private deployment can be retried against the saved version once Sites accepts publishing again; the native operation reported no application-specific failure.

## Home feed completion — 12 November 2026

- [x] Added Srujana directly to Home alongside TechFest, the Robotics volunteer recruitment card and E-Cell. It remains explicitly historical and registration says Event ended.
- [x] Additive catalog upgrade for existing community records; no storage reset or writes during reads. Existing post edits, saved records, bookings and applications are preserved.
- [x] Follow, interest, save, sharing and direct routes also work for the historical demo. No company matching or new registration is offered for the past event.
- [x] TechFest now uses the compact poster/summary layout with the original geometric artwork recreated as an SVG. Robotics retains its lime card, 3-of-5 capacity meter, credit wording and application action.
- [x] All four filters fit on mobile; clear-search/Escape and an end-of-feed state are present. Home navigation returns the feed to its top.
- [x] Final type check and production build passed; **85/85 tests passed**. Six new tests cover the combined feed, additive upgrade, historical registration rejection, following, search, saved-user isolation and ordering of newly published posts.
- [x] Browser checks on isolated localhost: full four-post feed, Club events / Volunteer calls / Following, venue search, clear search, saved-state persistence and historical deep link/back navigation passed.
- [x] At 358px, 390px and 320px there is no page-wide overflow and all filter chips are visible. Main Srujana action ends at y=563, above navigation at y=697 in the reference 358×774 capture (`feed-complete-358.png`).
- [x] Fresh reload renders all four cards without new console errors. A transient development hot-reload context error was observed in retained logs; full reload resolved it. SVG formatting needed an explicit HTML parser; formatting and all application checks then passed.
- [x] Updated local feed remains running at `http://127.0.0.1:5180/`. Attendance remains deferred and community data remains device-local.

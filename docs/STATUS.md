# CampusEvent status

Updated 16 December 2026, Asia/Kolkata.

## Shared student Home

1. The local seed used DemoFeedCard and shared event records used EventCard. Both now delegate the compact event presentation to CompactEvent.
2. Local calls used demo recruitment markup and shared RoleCard used a separate layout. Both now use CompactCall with their own application handlers.
3. Shared Home used real-mode control sizes and a separate volunteer section. It now uses the demo Home geometry, feed container, chips and navigation styles.
4. Shared cards map the club, verification, poster and server counts. Credit appears only when supplied. Shared shifts use IST and full or closed calls show one muted status.
5. Shared Home had a visible refresh link and a tall identity strip. Home now keeps automatic refresh and a compact toolbar with Saved and Sign out.

The preview seeds a future TechFest, an open usher call and a filled rehearsal role with accepted membership. A preview reset regenerates round IST shifts and future deadlines. Rehearsal moved from today to three days ahead so its application deadline can also be in the future.

Local verification: typecheck passed and 85 tests passed across preview, preview reliability, community service and volunteering. The 390×844 Playwright comparison used the existing club-redesign Home baseline and the fixed demo clock (1794718800000), with zero changed pixels. Shared Home as Asha passed axe, registration and application persisted after reload, and Home had no horizontal overflow or clipped bottom navigation at 358, 390 and 1280px. The shared preview identity warning remains visible. Captures are ../home-demo-390.png and ../home-shared-390.png.

Other screens inspected, without visual edits: Book uses shared availability and a different venue inventory; Volunteer shows zero contributions and no certificates for Asha; Profile includes the real account settings and attendance state; event detail lacks the demo poster link for the posterless TechFest. No hosted or PostgreSQL checks. AGENTS.md was absent.

## Admin bookings oversight and moderation

Bookings and Moderation are available in the separate super-admin console. The dashboard links to requests waiting over 48 hours and open reported questions. Bookings support filters, keyset pagination and approval history. The console sends one reminder per request every 24 hours, reassigns the current step to eligible staff and cancels through the existing booking transition. Cancelling releases the slot and records notices for the club, requester and prior approvers. The workflow still requires staff to make their own approval decisions.

Moderation uses existing student question reports. Administrators can remove, keep, warn and restore. Students see the removal reason in place of the question. The original question is retained and question-linked notifications are hidden while it is removed. Reports have a per-user rate limit. Both features record audited actions with a reason and confirmation. Announcements and Certificates stay Coming next. Attendance remains on hold.

- `npm run typecheck` passed.
- `npx vitest run server/admin-console.test.ts server/accounts.test.ts server/integration.test.ts server/workflow.integration.test.ts server/booking-events.integration.test.ts server/preview/preview.test.ts server/preview/reliability.test.ts server/targeted-retirement.test.ts src/services/communityService.test.ts` passed 180 tests in nine files. The existing bounded-query fixture now uses unique venue names to comply with the resource migration.
- `npx playwright test -c admin-oversight.playwright.config.ts` passed both the 1280px and 390px journeys with axe and overflow checks. Each viewport resets its isolated data so it can exercise the 24-hour reminder policy independently.
- SQLite migration ran. PostgreSQL migration and hosted delivery remain unverified. No hosted changes or push.

## Admin resources, settings and audit — 16 December 2026

The separate /admin console now includes /admin/venues-resources, /admin/settings and /admin/audit-log. At that milestone, bookings oversight, moderation, announcements and certificates were Coming next. Attendance is on hold.

Resource changes use the college super-admin session. Configure a versioned chain and invite a resource admin from the saved card. Newly seeded preview faculty and HOD cover their ISE department so new ISE halls can use their chain. The resource admin remains venue-scoped. College operator setup preserves manual venue edits.

Blocks cover inclusive IST dates. Review and confirm either keep or cancel. Kept requests can progress under a block without changing their slot. Cancellation reuses overrides, booking notices and event reconciliation. Archive preserves history and requires resolving or explicitly cancelling outstanding requests, including pending holds. Review is bounded to 31 days per block and 100 affected requests. Above that limit, resolve smaller groups first. Sports slots remain Coming soon.

Settings cover the college profile, domains, departments, semesters, expiry, reminders, maximum duration and the 1–90 day horizon. Configured semesters drive shared contribution filters. Preview checks domains at sign-in. The hosted identity adapter supplies a trusted identity on each request without a session-start signal, so it still rechecks domains per request. Admin audit pages are keyset paginated. Filtered CSV streams in batches of 100 to a 5,000-row cap. Older records without stored snapshots cannot show prior values.

### Local verification

- npm run typecheck — passed after correcting the settings result types and preview stream adapter.
- npx vitest run server/admin-console.test.ts server/accounts.test.ts server/contributions.test.ts server/workflow.integration.test.ts server/booking-events.integration.test.ts server/integration.test.ts server/preview/preview.test.ts server/preview/reliability.test.ts — 116 passed in 8 files. Initial query-budget failures were fixed by sharing the profile read and removing the extra semester query. Existing last-super-admin removal and suspension tests passed.
- npx playwright test -c admin-resources.playwright.config.ts — 2 passed in 17.0 s at 1280 and 390. Created a resource, saved Faculty → HOD, submitted a club request via HTTP, reviewed and cancelled it in a block, archived and restored, saved settings and filtered audit details. Axe and overflow checks passed for the tested screens and dialogs.
- SQLite migration ran locally. PostgreSQL migration, hosted identity, real delivery, pixel parity, and a full 5,000-row export were not exercised. Preview build still reports mixed imports, large chunks and runtime font resolution. No deployment or push.

## Prior admin console milestone

The starting checkout was main at ab11f4d. AGENTS.md and docs/STATUS.md were absent when work began. The execution report and existing services were read.

Implemented /admin as a separate HTML entry and Vite target. The normal student bundle has no import of the console. build:admin produces dist-admin; the Worker packaging and shared preview include it separately. Future mobile packaging should use the default Vite target. The mobile super-admin route displays the desktop-console link.

Dashboard counts are database aggregates. Active-user tracking starts when this migration is installed. Preview values carry Sample data. Health displays queued notification jobs, without invented uptime or latency. Clubs and People use keyset pages of 20 records. Add, verify, reject, suspend, archive, coordinator assignment, staff/lead invitations, replacement leads, role removal, student suspension/restoration and audit are implemented. Students have no detail-edit action. Suspension/archive retain records and hide club content. Role invitations activate on matching authenticated bootstrap, or matching preview selection. Invite/resend create in-app notices for existing accounts. Outbound email remains unavailable.

Console sessions expire after 15 minutes and are checked server-side alongside current college membership and super-admin role. Destructive forms require a reason and explicit confirmation. Existing college configuration cannot overwrite assignments once console administration starts. Administration notifications reuse the bounded outbox.

Settings and existing approval-chain/mentor tools remain accessible. Venues, moderation, certificates and announcements have Coming next pages where functionality is pending. Attendance remains on hold.

## Verification

- npm run typecheck — passed.
- npx vitest run server/admin-console.test.ts server/accounts.test.ts server/integration.test.ts server/preview/preview.test.ts server/preview/reliability.test.ts server/volunteering.test.ts server/booking-events.integration.test.ts server/workflow.integration.test.ts — 124 tests passed across 8 files on the final rerun.
- npx playwright test -c admin.playwright.config.ts — 2 passed at 1280 and 390 pixels in 22.8 seconds on the final rerun. Club verification, faculty/lead invites and student suspension exercised. Axe and overflow assertions passed.
- Additive SQLite migration executed through the tests. PostgreSQL migration supplied, execution unverified.
- Preview builds exercised separate UI outputs. Full Worker production packaging, mobile packaging, hosted deployment and outbound email were not run.
- Existing Vite mixed-import/chunk-size warnings remain. Preview build reports a self-hosted font path resolved at runtime.
- Browser coverage does not establish visual pixel equality to the supplied designs.
- No push or hosted changes.

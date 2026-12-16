# CampusEvent status

Updated 16 December 2026, Asia/Kolkata.

## Admin resources, settings and audit — 16 December 2026

The separate /admin console now includes /admin/venues-resources, /admin/settings and /admin/audit-log. Bookings oversight, moderation, announcements and certificates remain Coming next. Attendance is on hold.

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

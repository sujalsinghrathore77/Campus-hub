# CampusEvent status

Updated 16 December 2026, Asia/Kolkata.

## Admin console milestone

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

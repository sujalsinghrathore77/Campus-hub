# Campus Hub product and implementation

Campus Hub coordinates campus events, venue requests, volunteering and approvals at Acharya Institute of Technology. Shared records connect students, organisers and staff. The review data and fictional identities belong only to the demo and private preview.

| Role | Existing surfaces and responsibilities |
|---|---|
| Student | Home and event detail, register/waitlist, follow/save, ask a club, notifications, availability/calendar, volunteer applications and shifts, profile, contribution record and sharing consent. Current policy lets students view venue availability; privileged requesters submit holds. |
| Club member | Student access plus club affiliation; membership alone grants no lead authority. |
| Club lead | Club overview and attention queue, post editor and posters, event lifecycle, bookings/tracker, volunteer calls, applicants, response counts and student questions. Attendance controls in the simulated experience are deferred for production. |
| Faculty coordinator | Scoped approvals and declines, calendar and booking, decision and request history, profile and mentees when assigned. Mentors receive summaries only. |
| HOD | Department-scoped approval steps, calendar, booking, history, profile and mentor assignment. |
| Resource admin | Venue calendar, final approval, blocking and priority overrides with reasons and notices. |
| Department reviewer | Simulated attendance list and evidence preview. No shared reviewer login fixture or verified real attendance workflow. |
| Super admin | Mobile handoff to separate /admin/ console. Dashboard, Insights (working tree), Clubs, People/invites, resources, bookings oversight, moderation, settings and audit. Announcements and Certificates remain placeholders. |

## Cross-role paths

Lead publishes → followers receive an in-app notice → student registers or joins the waitlist → lead sees counts. Lead publishes a volunteer call → student applies → lead accepts → student sees the assigned shift and notification. A permitted requester holds a venue → reviewers act in the venue's ordered chain → club tracks reasons and final status. Oversight actions do not grant authority to approve on another reviewer's behalf. HOD/super admin assign mentors; record visibility is scoped by ownership, mentorship or explicit club consent. These are implemented paths with varying local coverage, not evidence of a live production journey.

## Three execution environments

| Environment | Persistence, identity and limitations |
|---|---|
| Public static demo | Browser-local storage/IndexedDB, simulated role selector, bundled posters and offline shell. No cross-device synchronization. Super admin lands on a handoff. The console calls authenticated admin APIs and cannot simply be copied into the static build. |
| Private shared preview | Node and SQLite, optionally file-backed, isolated Preview College and server sessions for selectable fixtures. Shared actions can reach other sessions. Private LAN only; anyone with access can choose privileged fixtures. |
| Real application target | Same-origin Worker serves app, admin and API. Current hosted identity code expects trusted Sites dispatch. D1 and object storage bindings are defined. PostgreSQL adapter exists separately; use evidence before changing databases. Firebase production identity and release are pending. Real attendance hours/credits must never be synthesized. |

## Where to work

- src/app/App.tsx and src/config/reviewEntry.ts select routes and review entry. src/features/account/SignIn.tsx and src/services/account/client.ts implement the current sign-in handoff.
- server/auth/identity.ts resolves identity and account membership; server/http/api.ts dispatches shared calls. server/services/accounts.ts and adminConsole.ts cover account and administration operations.
- server/services/community.ts, assets.ts and volunteering.ts own publishing, media and applications. bookings.ts and workflow.ts own holds and decisions. contributions.ts handles derived records. All of these live in server/services/.
- server/data/targeted/ and server/jobs/ implement bounded reads, delivery and scheduled work. server/data/postgres/ contains the optional adapter. server/preview/ is the fixture environment.
- vite.admin.config.ts, src/admin/ and scripts/build-worker.mjs define the separate admin bundle and its inclusion in the Worker. scripts/build-demo.mjs and static-demo/sw-template.js define the isolated static build.
- For details see docs/architecture.md, docs/flows.md, docs/volunteering.md, docs/contribution-record.md, docs/staff-role-boundary.md and docs/button-audit.md. Historical visual differences and local coverage are in docs/STATUS.md; outstanding production risks are in DEVELOPMENT_STATUS.md.

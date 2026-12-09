# Architecture

Current M5 additions are in the final section: shared account/admin screens, minimal staff acknowledgements and native PNG/axe verification. Earlier milestone sections retain their historical limitations; later sections explicitly supersede them. No hosted M5 changes were made.

The existing React/TypeScript feature structure and compact mobile design remain. Shared mode adds one Sites Worker, one D1 database and one R2 bucket. This avoids separate paid infrastructure and a competing authentication stack. The previous local experience remains under `/demo/` with its original localStorage keys and IndexedDB database.

## Boundaries

| Path | Responsibility |
| --- | --- |
| `src/app`, `src/components`, `src/features` | Existing routes, presentation, forms and feature controllers; writes await their adapter. |
| `src/services/shared/runtime.ts` | Shared request boundary, timeout/retry keys, server-safe cached directory, refresh and pagination. No local fallback. |
| `src/services/communityService.ts` | Reused domain validation, publication/registration business rules; receives an explicit server directory instead of demo roles. |
| `src/services/persistence` | Preserved local storage/IndexedDB adapters, plus protected shared poster requests. |
| `server/http` | Thin authenticated request routing, bounded body parsing, CSRF/security headers, safe errors and request IDs. |
| `server/auth` | Identity from trusted Sites dispatch and database college admission. |
| `server/services` | Community, booking, poster, safe projection, introductions and controlled operator setup. |
| `server/db` | Scoped reads, row differences, guarded atomic commits and idempotency receipts. |
| `db/schema.ts`, `drizzle/` | Versioned schema, relationships, indexes and concurrency triggers. |
| `server/dev`, `server/testing` | Local-only cookie simulation, file bucket and real SQLite adapter/test seeds; excluded from Worker bundle. |
| `scripts/build-worker.mjs` | Embeds built frontend assets in Worker ESM, packages schema-only migrations and the original project identity. |

```mermaid
flowchart LR
 UI[React shared screens] --> API[Same-origin Worker API]
 Dispatch[Sites validated visitor identity] --> API
 API --> Policy[College admission and club assignments]
 Policy --> Rules[Domain services]
 Rules --> DB[D1 guarded transactions]
 API --> Files[R2 protected assets]
 Demo[Explicit /demo screens] --> Local[Original localStorage and IndexedDB]
```

## Identity and authorisation

Sites dispatch validates its secure session and injects a stable Site-local user ID, email and optional name. Production does not implement OAuth callbacks or accept browser-submitted identities. Sign-in/out are normal top-level navigation to dispatch-owned routes; the intended same-origin destination is retained.

College access is separate: active database membership, exact invitation or explicitly configured domain. The initial pilot has an exact invitation and no guessed domain. Disabled memberships cannot regain access through an old invitation. New users receive no club assignments. Every mutation reloads server membership and scopes records to the account's college. Leads manage only assigned clubs. Controlled assignment requires the already-authenticated user ID, matching recorded email, active college membership and a real club. There is no public promotion endpoint.

Permissions remain enforced when client buttons/state are manipulated. Session projections contain only visible events, the requester's personal actions, organiser-only registrants and moderation records, and display names justified by visible activity. Student email is never placed in a shared directory. Introduction access rechecks mutual consent and event status on the server.

## Data and concurrency

The schema has colleges/users/memberships/clubs, events/assets, registrations/waitlists, personal actions, questions/moderation, updates/notifications, company opt-ins/connections/blocks, volunteer applications, venues/approval configuration, bookings, mutation receipts and audit records. Foreign keys and college-composite identity keys prevent cross-college references; uniqueness covers personal actions and user/event registration. Explicit lifecycle timestamps/statuses remain distinct from attendance and approvals.

D1 `batch()` supplies the atomic write boundary. The service reads a consistent college snapshot in one batch, runs domain rules with server time and the actual directory, then writes only changed rows. The first commit statement inserts a revision guard: a trigger checks/increments the college revision. A conflict rolls back the entire batch and reloads/retries up to five times. Membership/resource changes also increment this revision, invalidating stale permissions. The mutation receipt and audit record commit with the change; replaying an ID returns its original result, while changing its payload produces a conflict.

Concurrent registration therefore cannot allocate two final places. Waitlist insert order uses committed revision and stable row ID; promotion and cancellation are one commit. Additional SQL capacity/status triggers provide defense in depth. Capacity reductions below registered commitments are refused.

Bookings validate college venue, opening hours/increments, 90-day horizon and elapsed IST time using server time. Active intervals are start-inclusive/end-exclusive. Both service validation and SQL INSERT/UPDATE triggers reject overlaps. Expired rows are excluded without relying on cleanup. Ownership, pending status, expiry and approval decisions cannot come from clients. Cancellation is scoped and retry-safe. Milestone C adds the separately scoped staff approval service below.

This reuses the proven domain aggregate for a **small pilot**. Internal reads still load the college aggregate and serialize unrelated college mutations. Public responses are bounded; this does not make internal query cost constant. Before wider rollout, replace aggregate reads with targeted event/venue transactions, bound fan-out notification work, benchmark D1/Worker limits and define retention. Do not call this production-ready on test results alone.

## Assets, validation and recovery

Server uploads check ownership before decoding, MIME/signature, decoded validity, size and pixel limits. Identifiers and R2 keys are server-generated. JPEG/PNG/WebP decoders run in the Worker; animated WebP is rejected. A metadata commit failure removes its newly staged object. Unknown interrupted uploads are retained for operator review; requests never run a destructive orphan sweep. Asset retirement shares the revision guard with event edits, preventing a concurrent save from referencing a retired image. R2 read responses use private cache headers and current visibility checks.

The client keeps inputs on failures, reuses uncertain write IDs and refreshes after successful writes. Shared editor recovery stores only editable fields under a per-user/event sessionStorage key. Recovery is not automatic publication/import or proof of ownership. Every recovered submission is revalidated server-side. Network failures never select the demo adapter.

The shared experience never reads local demo records for import. Browser fixture arrays are replaced only by a safe shared directory within that page's memory. A full navigation to `/demo/` creates the original local fixture context. Keys `campusevent.demo.v1`, `campusevent.community.v2` and `campusevent.posters.v1` are preserved unchanged.

## Release boundary

### M1 demo workspace and contracts (historical baseline)

`/demo/workspace` is registered only in demo mode. The existing Local demo toolbar label is now a link, with the same visual classes and height. Eight simulated roles are exposed through a labelled native select. Student/member open the populated student routes; lead opens the existing IEEE dashboard/editor. Faculty, HOD, resource admin, department reviewer and super admin open clearly labelled, read-only examples under `/demo/workspace/:role`. No approval operation, staff assignment or chain edit is implemented.

`services/demo/workspaceSession.ts` owns simulated session persistence. The existing `campusevent.community.v2:user` key accepts its legacy plain user ID or a versioned envelope containing role, demo user ID and original student ID. One atomic write changes the envelope before notifying subscribers. Community events, personal actions, booking keys and poster storage are never rewritten by switching. Existing plain IDs remain readable. Storage failures are visible; corrupt envelopes are retained. Shared CommunityService instances use the server directory and plain server identity and never decode this envelope. Query parameters do not select identities.

`services/contracts/availability.ts` defines the first live service boundary. Demo and shared adapters implement one load contract. Shared uses the existing request transport and HTTP availability route; its errors are surfaced to Slot's existing error/retry state, with no local fallback. Existing typed storage errors remain intact. The identical four-case contract runs against the local adapter and real HTTP API backed by isolated SQLite: free, held, adjacent and unavailable. A separate API test rejects role spoofing through query parameters and confirms no staff approval endpoint exists.

`services/contracts/staff.ts` defines pending queue, details, chain history and decision inputs/results/errors for Milestone C. It also holds concise shift, evidence, notification and audit shapes. These are contracts, not implemented hosted staff services. Identity, role, college, chain order and server timestamps are excluded from decision input. Server requirements are recorded in `backend-must-enforce.md`.

Touched workspace/editor screens contain no direct network/storage calls. Per-tab draft recovery and bundled sample fetching now live in services. Existing booking listener cleanup was already correct; it is extracted to `bookingSubscriptions.ts` and tested across cleanup/remount: one storage/community event invokes one refresh and none after final cleanup.

Exercised locally: bare URL, saved registration/application, workspace, lead dashboard, create/edit/save/reload draft, Faculty, HOD, all other previews, member affiliation, return to original student, direct preview links, refresh and Back. Native select Space/Down/Return and Tab/Enter navigation were exercised. 358/390/1280 layouts have no horizontal overflow; selected controls have visible focus and clear the bottom nav. After private publication, the existing authenticated hosted browser passed Alumni registration, local draft save/reload, workspace/lead/Faculty/HOD/Student navigation and retained registration after reload, with no console warnings/errors. All 26 hosted table pages were identical before/after. A fresh local demo origin repeated the core journey; a new private-provider login was not repeated in M1. Deployment IDs are in CHECKLIST.md.

Student visual comparisons use retained M0 compiled assets and M1 assets on one isolated origin with one fixed clock (2026-11-14T10:00Z), identical saved records including the review draft, Registered/Applied state, selected date and viewport. Eight decoded-image comparisons are zero-diff. Initial pre-edit captures are also retained. The old historical 358px Home 78-pixel variance was not reproduced; its cause is not claimed fixed. The clock harness is workspace scratch only and is not packaged or deployed.

Build output is `dist/server/index.js`, with embedded React assets and migrations in `dist/.openai/drizzle/`. Sites provisions D1/R2 and applies pending migrations before Worker upload. Do not edit applied SQL/journal history; append migrations, inspect deployment state after failures and restore backups through an operator-reviewed procedure. No application request executes DDL.

Local tests use a real isolated SQLite database plus a test bucket; browser development uses a persistent local SQLite/file bucket and explicitly simulated cookies. Neither verifies the real provider or Cloudflare runtime. Production bundle smoke checks also run locally. Hosted identity, D1/R2 and two separate real viewers require separate verification.


## M2 booking approval workflow

`services/workflow/engine.ts` is the deterministic command/permission/maintenance domain. `client.ts` selects the device-only adapter or existing authenticated HTTP transport. `contractAdapter.ts` implements the M1 staff queue/details/history/decision contracts over either adapter. Screens call these services; they do not read browser storage or fetch APIs directly. New staff calendar/chain routes have an independent wide shell; student routes retain their existing shell and 90-day picker. Club-specific metadata is collected before entering that same picker.

Demo workflow storage is `campusevent.booking-workflow.v1`, separate from original student/community/poster records. Atomic JSON writes plus browser Web Locks serialize decisions; a failed storage write leaves the original workflow intact. Distinct Faculty, HOD, Resource and Super identities share one underlying local state. Clock controls affect booking expiry only and are labelled simulation. Published TechFest and original Registered/Applied actions are preserved. Demo records are never uploaded.

The shared adapter derives actor/college/club from authenticated server records and `workflow_staff`. `/api/workflow` accepts only allowlisted commands, expected revision, step and stable key, never client identity/time/status. Commands share the existing college compare-and-swap transaction guard. Booking, versioned chain, official block, immutable detailed audit, club notice and retry receipt changes commit together. Concurrent stale decisions reload; replaying a successful key returns success without advancing again. The M1 contract queue is paged; internal college aggregates remain a small-pilot limitation.

Migration `0003_booking_approvals.sql` is additive: staff assignments, versioned chains, blocks, detailed audit and notices. It extends INSERT and UPDATE overlap checks to live pending holds and confirmed bookings, and validates official blocks in both directions. Intervals are [start,end). Confirmed bookings remain blocking beyond original hold expiry. Terminal requests cannot be reactivated. Existing pending rows retain their dates/expiry; chain snapshots are backfilled only after real venue chains exist. Club association is inferred only from one unambiguous existing server lead membership. Missing club, purpose or attendees requires operator verification before approval; records are not reset or silently approved.

`CAMPUS_STAFF_CONFIG` is optional operator-only assignment/bootstrap configuration. Users must already have matching authenticated IDs/emails and active college membership; unknown accounts receive no role. Chain configuration bootstraps absent chains only and cannot undo editor versions. Existing real college has no staff accounts/venue details configured; no live assignments were guessed.

Maintenance uses server time and configured `HOLD_TTL_MINUTES`/`BOOKING_REMINDER_MINUTES`. Each threshold emits at most one in-app notice; expiry is terminal and audited. SQL excludes elapsed holds even without an open queue. Session/availability/workflow reads catch up maintenance, and the Worker exports a scheduled sweep. No hosted cron binding is configured or verified: unattended reminder materialization remains a deployment follow-up. No outbound delivery is claimed.

M2 local browser evidence covers the full three-step auditorium chain, two-step seminar chain, rejection reason validation, cancellation, expiry mid-review, confirmation beyond original expiry, explicit priority override and chain versioning while old requests retain snapshots. Isolated SQLite/HTTP tests cover assignment/college/club boundaries, concurrent decisions/retries, overlap/adjacency, direct UPDATE protection and transactional rollback of audit/notice failures. Controlled student captures retain Registered/Applied state and fixed 15 Nov 2026 clock; all eight layout pairs at 358/390 are identical on the same free date. A separate occupied-date comparison records the intentional calendar label change from free to partly for the newly confirmed 22 Nov booking. Evidence is in parent `milestone-c/`.

At the historical M2 boundary, event draft/publication linkage was deferred. M3 below implements that linkage; attendance, credit review and outbound messages stay deferred.

Post-publication M2: existing authenticated owner-private browser passed bare entry, lead submission, Faculty/HOD/Resource confirmation, tracker refresh, calendar/editor, direct link/Back and return to saved student action. All 26 original hosted table pages unchanged and five new tables empty. New named auditorium request left pending Faculty. No browser Network HAR captured; demo facade fetch-spy and shared-row comparison are the isolation evidence. Provider sign-in and hosted multi-staff accounts remain unverified.


## M3 booking-to-event pipeline

See [booking-events.md](booking-events.md) for contracts, state transitions and operator job instructions. A pure reconciliation function is shared by demo and server adapters. A confirmed booking creates one reserved-ID draft owned by its original club; a college-scoped database unique index prevents duplicate links. The existing college CAS transaction commits the booking, draft, rich audit and notifications together. Linked venue/time is immutable in the editor and service/database checks; capacity is bounded by the actual venue. Publication and receipt replay recheck current permissions and confirmation. Shared venue metadata is derived in projection from database columns, and never accepted as a client flag.

Cancellation/override/expiry before event end sets the linked event’s venue state to changed, preserves all registrations, pauses new ones and notifies current leads/registrants once. The publication lifecycle remains separate, so a published changed event stays visible with its explanation. Unlinked events are not adopted by a matching name or client-supplied booking ID. Existing unlinked TBC posts and legacy demo publication state are retained.

The demo uses an atomic two-aggregate envelope only after its first linked transition, preserving original keys as backups. Community/workflow operations share a Web Lock and storage adapter; failed writes leave no orphan event or half-advanced booking. These identities and persistence are simulated and never authorities for shared roles.

Site MCP exposes a college-scoped reminder writer and readback. Its operator-pinned verified maintenance principal is distinct from staff approval roles. The new maintenance_runs table records successful calls. Platform scheduling and unattended execution require separate evidence; saving a cloud task alone is not treated as verification. No outbound delivery or attendance is added.

M3 private publication is MCP-ready, but the already-installed CampusEvent plugin's tools are not exposed in the implementation chat. The supported install helper reports already_installed; discovery exposes neither run_booking_reminders nor booking_reminder_status. A new chat or reconnect through Plugins → Personal → Created by you is needed before verifying the hosted writer, reading its persisted run and creating a linked schedule. No cloud schedule or unattended run is claimed. The manually runnable reminder job and local Worker authorization/write/readback tests are available meanwhile.

The deployed demo journey exercised request → Faculty/HOD/Resource → linked draft → saved editor/sample poster/preview/publication → student registration → priority override → Venue changed and one notification. The first screenshot review found the new notice inheriting the poster grid column; its follow-up correction places the reason in the existing full-width caption area and removes clipping for this new state only. Frozen legacy cards retain their layout. All 31 pre-existing hosted table pages remain row-for-row identical after the demo journey, and the additive maintenance_runs table has no hosted run yet. Hosted multi-account staff verification remains blocked by absent assignments and real venue setup. Evidence and final release provenance are in parent milestone-d/REPORT.md.


## Scale milestone — 8 December 2026

The deployed private Worker remains D1-backed. Postgres is an opt-in **Node server** adapter, with no browser database/provider selector. `Env.DATA` is a server-created hot-data port; current Sites does not instantiate it. `server/data/postgres/connection.ts` validates provider, TLS and pool configuration. A selected but missing adapter returns CONFIGURATION rather than falling back to demo. The local development server keeps explicitly simulated authentication and must not be exposed as a hosted sign-in implementation.

`PostgresDatabase` implements the existing prepared-statement/batch boundary, translates the known compatibility statements, and provides native transactions. All existing tests run with services using this asynchronous adapter against isolated container Postgres; a synchronous worker is fixture setup/assertion support only. Native repositories cover event feed, venue/day availability, owner/club bookings, assigned staff queues, event registrations and private notifications with bounded/keyset reads. `sessionPage` builds the frozen session protocol from bounded queries, with own actions retained and scoped directories; its nested `detailOffset` remains a compatibility API. `/api/data/*` exposes native keyset reads without editing frozen screens.

Native registration locks one event and uses a DB-maintained counter and monotonic queue. Database triggers also protect compatibility writers. `[start,end)` exclusions, composite foreign keys and unique links protect booking overlap, membership scope, one registration/user/event and one event/booking. Staff commands reuse the M2 domain validator inside a venue-scoped transaction; no automatic approval. Legacy holds preserve their original created time and remain unapprovable until required club/purpose/attendance details are verified. The old aggregate community operations remain compatibility debt: publishing/lifecycle/discussion/social changes and the D1 branch still use snapshots. College revision triggers intentionally protect mixed old/native writers; retiring that shared write lock requires a later explicit contract release.

Venue-change notifications enqueue one outbox row. Audience history freezes eligibility at enqueue time, including recipients who later cancel; leads are frozen separately. Bounded workers bulk-insert recipients and advance cursors atomically, deduplicate by job/user, and use SKIP LOCKED. Deadline jobs use partial indexes, unique reminder receipts and bounded transactions. No browser request must drain all 5,000 recipients. Host scheduling of `scripts/scale/jobs.mjs` is not configured/verified yet.

Public native feed/availability caches have a 3s TTL, bounded memory and transactionally updated college epochs for invalidation across instances. Private session/count/notification data is not cached across users. Pending-hold expiry may remain pessimistically visible until TTL/job; the DB still decides the winner. Reads used for decisions stay on the primary. Poster originals retain their stable IDs/alt text; two bounded PNG variants use the same ownership checks, immutable keys and private 1-day browser caching. Withdrawn access cannot purge an already cached browser copy instantly.

See `adr/0004-postgres-scale.md`, `scale.md` and `scale-runbook.md` for measured results, limits, hosted blockers, migration/rollback and alerts. No hosted data migration or new paid account was performed. No M4 volunteering/attendance work started.

## Compatibility-retirement follow-up — 8 December 2026

The previous scale section above is historical. Runtime aggregate reads are now replaced by scoped mutation contexts and independently paged session/workflow projections; see [the exact inventory](compatibility-retirement.md). Test-only aggregate oracles moved under `server/testing`. Targeted common services still use the prepared adapter and college CAS; neither is falsely described as removed. All specified broadcast/lifecycle/venue fan-outs and bulk promotion continuations use the leased transactional outbox on both engines. Worker scheduled dispatch now drains D1 deliveries as well as maintaining due holds. Hosted jobs remain unconfigured.

A constrained local HTTP model uses four short-lived Node processes with two client connections each, sharing five PgBouncer backend connections; it is not the current D1 hosting pool. Staging/runtime/identity choices and all unsupplied owner inputs are [BLOCKED](staging-readiness.md). No M4, attendance or Android changes are included. Student JSX/styles are unchanged; report the measured Home358 exception rather than calling the UI freeze pixel-identical.

## 9 December rate/guard follow-up

Authenticated HTTP mutation and upload quotas are keyed by server-derived user ID; posting retains a separate abuse bucket. Unauthenticated trusted-IP traffic has a protected generous ceiling/campus override. See [rate-policy.md](rate-policy.md). No browser storage or role selector changes hosted permissions.

Node Postgres community writes enter an async-local transaction with actor/peer and event locks before reading the scoped model, lock checked membership/role/asset metadata, and commit receipt/audit/domain state together. D1 retains its existing CAS. The rollback configuration and retained compatibility revision/cache contention are detailed in [scoped-community-guard.md](scoped-community-guard.md). No frozen client source or asset changed this milestone. Local evidence and limits are in the9December report; [nat-contention-evidence.md](nat-contention-evidence.md) declares the constrained HTTP model.


## M4 real volunteering — 9 December 2026

M4 is now implemented locally; earlier “no M4” statements above describe prior milestones. Shared-mode role/application recruitment is a separate strict service/API and additive SQL model on both engines. Event/student guards, database capacity/overlap constraints, atomic receipts/audit and bounded keyset reads protect it. Lifecycle notifications use the existing transactional outbox, with decision-specific kinds and multi-role event-recipient dedupe. Demo services, keys and screens retain their behavior. The shared-only UI is in RealVolunteering; network calls live in its adapter, and both refresh subscriptions are released on unmount. See [volunteering.md](volunteering.md) for exact contracts and local review setup. Attendance and awards remain on hold; no implementation or attendance tables were added. Hosted deployment and actual provider sign-in are unverified.


## M5 account and administration boundary

This section supersedes historical small-pilot aggregate and manual-only staff statements above. Targeted-query retirement remains in compatibility-retirement.md. M5 adds `services/account` contracts/client, shared-only sign-in, notifications/profile/deletion and super-admin screens, and `server/services/accounts.ts`. Demo entry/storage/student components retain their original branches. New route components use lazy imports and existing tokens; no demo data is uploaded.

Workflow POST now returns committed ids/status/revision/step instead of awaiting the staff projection. The client applies that result, then separately reloads the existing bounded GET projection. D1 and PostgreSQL keep authority/audit/receipt atomicity. Old id-only PostgreSQL receipts are upgraded through a bounded lookup; roles are rechecked before replay. The generic shared transport coalesces identical in-flight writes and retries only typed503 UNAVAILABLE with valid Retry-After: four total attempts, same key/body, jitter, max8-second delay and a45-second request-abort timer (a wait already in progress can add at most8 seconds before the aborted fetch is observed). Inputs/pending key survive exhaustion; the shared-only busy status is visible.

Account/admin reads are keyset-paged (20 rows plus one lookahead; each notification source independently bounded). Server-derived membership/super-admin authority controls club verification, existing-user scoped role assignment and domain/booking-policy settings. Revision guards reject stale concurrent admin edits. Audit and bounded administration-outbox delivery commit with changes. New requests snapshot settings; missing legacy policy is resolved from captured prior configuration rather than rewritten to a new policy. A due-indexed reminder schedule and bounded finalization jobs integrate with existing maintenance entry points, without configuring hosting.

`/api/auth/options` exposes only readiness for the optional trusted `CAMPUS_GOOGLE_SIGNIN_PATH` same-origin gateway path. No independent Google provider is configured. The local Playwright fixture provides signed synthetic identities; its test-only handoff is excluded from the Worker. `/delete-account` is public at the application router, while the private hosting gate remains unchanged. See account-deletion.md for retained history, constraints and grace semantics.

M5 browser verification uses Playwright Chromium, fresh native contexts and lossless PNG, replacing the old JPEG-only capture limitation. See ui-freeze-capture.md. Local SQLite/Postgres/HTTP and browser evidence is distinct from unrun hosted Google, public deployment and CI checks.

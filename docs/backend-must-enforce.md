# Backend must enforce

## M1 implemented boundary

- Demo simulation is available only under the explicit demo router. Its session is browser-local and never an authority for hosted roles. Shared identity comes from trusted Sites dispatch and server membership records. Modified localStorage, role query parameters and client directory changes must confer no server privilege.
- Shared requests use the existing authenticated API transport and safe errors; availability failure cannot select a demo adapter. Screens retain an explicit error/retry state. No approval endpoint, auto-approval or staff role grant was added in M1.
- Current booking holds retain server time, Asia/Kolkata display policy, venue/college scope and database start-inclusive/end-exclusive overlap protection. No schema, migration, hold reset, audience expansion or runtime role configuration is part of this milestone.
- Contract tests exercise the real availability API through HTTP with an isolated migrated SQLite database. They cover a free interval, conflicting active hold, adjacency and service unavailability. A query-parameter spoof test returns the actual student's empty club memberships and rejects a staff approval endpoint. This is not hosted two-user/Cloudflare approval verification.
- Post-publication verification used the existing authenticated owner-private browser. Its demo registration, local draft save/reload and role-preview journey left all rows in all 26 hosted tables identical. No real staff assignments were created. This verifies observed demo isolation, not implementation of the future staff permissions below. Fresh demo storage was also exercised on an independent local origin; M1 did not repeat provider sign-in in a new private context.

## Milestone C enforced and exercised in isolated SQLite

- Queue/details/history projections must derive allowed college, venue, club and current chain step from server records, not request parameters. HOD sees only venues whose captured chain requires HOD.
- Version ordered approval chains per venue as editable server data. Capture a chain version/ordered steps for each request. Edits apply only to new requests; existing pending holds enter the queue non-destructively.
- Require an active assigned staff membership at the correct step. Reject wrong/skipped/stale steps, expired requests and conflicting concurrent decisions. Recheck expiry against server time and commit through an atomic revision guard.
- Decision input is booking ID, step ID, approve/decline, reason, expected revision and stable idempotency key. Never accept actor, role, college, approved status or decision time from the browser.
- Every approve, decline and override commits actor ID, server timestamp, action and reason in an append-only audit record in the same transaction. No success response before commit; retry keys must preserve uncertain outcomes.
- Final resource approval must recheck database availability. Blocks/priority overrides require scoped staff authority, concurrency-safe writes, explicit reasons and an in-app notification to affected clubs. Delivery failures must not masquerade as success.
- Preserve cross-college and cross-club isolation, bounded queue/history pagination, direct-link access checks and explicit unavailable/offline states. Do not leak other users' private booking names or identities through availability.
- Volunteer shift, attendance evidence, credit review and certificate contracts are placeholders only. No simulated hours, attendance evidence, points or certificate can be imported as verified shared data. Attendance collection, payments and outbound email/push stay deferred.

Contracts: `src/services/contracts/staff.ts`. M1 read-only examples: `src/services/demo/workspacePreviews.ts`. Role persistence: `src/services/demo/workspaceSession.ts`.


M2 evidence: 228 passing tests, including real HTTP/SQLite approval journeys and malicious identity fields, wrong role/club/venue/department/college, stale step/revision, concurrent decisions and same-key replay. Audit and override-notification failure injection verifies full rollback. Database INSERT/UPDATE guards test active hold/confirmation/block conflicts and adjacent endpoints. Audit rows reject UPDATE/DELETE. Shared failures never select the demo adapter.

Hosted boundary: operator staff assignments and real venue details are absent, so no live staff journey is claimed. New tables are additive and empty until configured. The aggregate service is pilot-sized; replace internal aggregate loading before wider rollout. SQL deadline filtering releases expired capacity without a queue visit. A scheduled Worker sweep is implemented/tested locally, but no cloud cron is configured: unattended reminder creation has not been verified. In-app notices are records, not email/push delivery.

Operator configuration: set `CAMPUS_STAFF_CONFIG` with `collegeId`, `assignments` (existing `userId`, matching `email`, role, `departments`, `venues`, `clubs`) and optional initial `chains` (`venueId`, ordered steps of id/label/role). Role null explicitly revokes an existing assignment. Verify account IDs from authenticated records, exact venue/club IDs and college membership before deployment. Do not use demo IDs or guess staff emails. Chain bootstrap is insert-only; later changes belong to the versioned editor. Required configuration failures remain visible.


## Postgres scale boundary — 8 December 2026

- Server records still determine identity, active college access, lead memberships and staff scope. Role/query/storage fields from the browser never select `Env.DATA` or grant hosted permissions. Replays recheck scope before returning privileged results.
- PostgreSQL `booking_no_overlap` is a partial GiST exclusion on college/venue/date and a start-inclusive, end-exclusive range. Expired pending rows are explicitly released before submissions / by indexed maintenance. The predicate does not pretend `now()` is immutable. Venue row locks serialize official blocks with booking commands.
- Registration capacity is checked under the event lock and backed by `event_inventory`; a DB trigger keeps counts correct for native and compatibility writers. Committed queue order is monotonic, user/event uniqueness is enforced, cancellation promotes the next currently eligible active member once, and replay keys reject changed inputs.
- Approval snapshots, expected revisions, required decline/override reasons, audits and club notices remain transactional. Audit rows cannot be edited/deleted through ordinary writes. Legacy holds are retained and require operator verification, never automatic approval.
- Outbox audience history retains the membership that existed at enqueue, avoiding cancellation/rejoin races while batches run. Notification insertion and cursor advancement commit together. Jobs have bounded batches, indexed due queries, SKIP LOCKED and idempotent threshold receipts.
- Rate limits are atomic in the database, hashes replace raw identity/IP keys, and trusted-edge IP headers must be overwritten by the edge. Streaming size limits and request IDs apply at the HTTP API. A missing selected provider or unavailable database remains an explicit error.
- Scope and ownership checks apply equally to poster variants. Alt text stays on the existing event contract. Private cache headers do not make draft posters public. Cached copies have a 1-day revocation delay on that browser.

Local tests/load/drills are evidence for the local adapter only. Keep cutover blocked until hosted authentication, object transfer, staging, alerts and operational checks pass. Existing aggregate community writers and the D1 hourly sweep remain debt; do not remove compatibility revision protection while they remain. See `scale-runbook.md` for the gated migration and rollback steps.

## Retirement follow-up

- Runtime list reads must scope permissions before keyset pagination; request/detail/directory cursors do not grant access. Retired positive detail offsets are rejected, not silently replayed.
- Outbox enqueue and authoritative state commit together. Lease ownership is rechecked within the batch. Failed delivery leaves the job retryable and does not report delivery success; job/user keys deduplicate retries.
- Audience cutoffs and lead history are DB-owned. Pending pre-007 PG jobs preserve their audience and existing notices across migration. Cancellation and promotion continuations are bounded, repeatable workers.
- Exactly one canonical PG expiry audit/notice comes from the DB trigger; the common adapter does not also persist the domain's duplicate expiry evidence. SQLite continues using the common transaction.
- Pool wait/connection failures produce typed retryable 503s with request IDs; unrelated server faults remain errors. A failed pagination request must stay visible rather than return a truncated successful queue.
- Synthetic cookie authentication in `server/scale/httpInstance.ts` is loopback-only test infrastructure. Never publish it or the local dev sign-in entrypoint. Hosted Node trusted identity/IP propagation remains BLOCKED pending the staging design.

## NAT and scoped-command enforcement (9 December)

- HTTP quotas use trusted server identity, never body/query college/user/role. Authenticated120mutations/min,5uploads/min and20posting actions/min remain bounded per user; existing hourly checks remain. Reads600/user/min. Unauthenticated trusted-IP default6000/min; protected exact-IP override is validated and bounded. Invalid configuration fails visibly.
- Postgres scoped community execution locks actors/peers in sorted order and the affected event, re-reads permissions under membership/club-role locks, and persists stable receipt/audit inside the same transaction. Raw write failures roll back. Concurrent membership revocation waits, and subsequent commands are denied. Asset metadata share locks protect publication validation.
- Retain native booking/request/venue locks, exclusion/capacity constraints, old-writer revision/cache signals and D1 CAS. The measured scoped guard is not permission to remove compatibility coordination. High-concurrency p95 remains a reported limitation.
- [Rate configuration](rate-policy.md), [transaction/remaining paths](scoped-community-guard.md), [CI blocker](ci-readiness.md); synthetic tests only.


## M4 recruitment enforcement — 9 December

- Actor/college and lead authority come from server records. Strict commands reject client identity/role/club fields; replay rechecks authority. Only owning-club leads manage roles/private applicants. Published visibility and server deadlines are authoritative.
- Composite college keys/FKs, unique student/role application, derived accepted count and atomic event/student guards prevent overfill. PostgreSQL exclusion and D1-compatible triggers reject overlapping active accepted [start,end) reservations. Cancellation releases scheduling reservations but retains application history. No attendance/award state is created.
- Role/application/audit/receipt/outbox commit together. Event venue/mode/booking/window/lifecycle changes pause recruitment. Jobs retain the outbox uniqueness constraint, and event-change recipients deduplicate across roles without dropping another student or later venue change.
- Bounded keyset reads and capped HTTP body/admission remain mandatory. Typed overload failures stay visible. Create/edit retain posting abuse quotas. Capacity test and query-bound evidence are in [volunteering.md](volunteering.md); no production-capacity claim follows from local retries.


## M5 account/admin enforcement

- Tombstoned users cannot regain access through invitations, bootstrap, old cookies or queued notice delivery. Deletion uses the trusted identity and atomically disables memberships, cancels registrations, withdraws scheduling applications, removes personal fields/notices, and redacts (retains) audit rows. Sole lead with open work and last super admin are blocked. Guard exceptions allow only deletion redaction, never arbitrary history edits. See account-deletion.md.
- Super-admin commands re-read active server membership and role, require a reason and expected admin revision, and accept only allowlisted fields. User/club/venue scopes must belong to the same college. Two admins cannot silently overwrite one revision; receipt IDs include actor identity. Last active super and last domain-eligible super cannot be removed. Department reviewer is assignment metadata only; no reviewer decisions/attendance work exists.
- Unverified clubs cannot publish posts or create/edit recruitment roles, including receipt-replay entry paths. Verification/rejection commits audit and bounded in-app lead notice delivery. No outbound email/push.
- Settings validate1–20 domains, expiry1–7 days and1–5 reminder thresholds within expiry. First managed save captures old reminder configuration; later saves cannot change existing request policy. No hardcoded backfill of pending request JSON.
- Notifications combine private event/system/own-club booking notices via bounded keysets. Read commands check ownership. Profile fields come from server records; real hours/points remain0 and certificates empty.
- Optional Google path is trusted deployment configuration, never a client-supplied provider URL/identity. An unconfigured provider produces a visible error. No new hosted provider or public Site access is implied by these routes.
- Staff command acknowledgement and its receipt include committed id/status/revision. GET refresh is separate; no projected success can conceal a failed commit.503 retry keeps one key and one in-flight submission, with bounded attempts/deadline and visible exhaustion.

## Club lead redesign permission matrix

| Actor | Availability | Submit a venue request | Review attendance |
|---|---|---|---|
| Student or club member | Read the venue calendar | Denied by the API | No |
| Assigned club lead | Read | Only for their own club | Demo notes, exception requests and submission |
| Faculty coordinator | Read | On behalf of a verified club, within assigned venue and department or club scope | Demo exception decisions and list review |
| HOD | Read | On behalf of a verified club within assignment | No |
| Resource admin | Assigned calendar | No new requester grant | No |

The workflow stores the staff requester on the booking. It records the requester's applicable step as “requested by” and skips that step. Other assigned steps still require decisions. The requester cannot decide the request, including after a role change. An optional field on the stored booking carries the skipped step ID. Existing bookings retain their existing chains. A staff-requested confirmed booking can generate a draft for an assigned club lead. If there are several leads, the database selects the lowest user ID for reproducibility. No lead is assigned automatically.

Attendance uses separate browser-local demo storage. Shared Attendance reads the existing managed volunteer roles endpoint. Server-side attendance verification, exceptions, hours, credits and certificates are outside this milestone.

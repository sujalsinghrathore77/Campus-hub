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

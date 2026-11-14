# Backend must enforce

## M1 implemented boundary

- Demo simulation is available only under the explicit demo router. Its session is browser-local and never an authority for hosted roles. Shared identity comes from trusted Sites dispatch and server membership records. Modified localStorage, role query parameters and client directory changes must confer no server privilege.
- Shared requests use the existing authenticated API transport and safe errors; availability failure cannot select a demo adapter. Screens retain an explicit error/retry state. No approval endpoint, auto-approval or staff role grant was added in M1.
- Current booking holds retain server time, Asia/Kolkata display policy, venue/college scope and database start-inclusive/end-exclusive overlap protection. No schema, migration, hold reset, audience expansion or runtime role configuration is part of this milestone.
- Contract tests exercise the real availability API through HTTP with an isolated migrated SQLite database. They cover a free interval, conflicting active hold, adjacency and service unavailability. A query-parameter spoof test returns the actual student's empty club memberships and rejects a staff approval endpoint. This is not hosted two-user/Cloudflare approval verification.

## Milestone C requirements — not yet implemented

- Queue/details/history projections must derive allowed college, venue, club and current chain step from server records, not request parameters. HOD sees only venues whose captured chain requires HOD.
- Version ordered approval chains per venue as editable server data. Capture a chain version/ordered steps for each request. Edits apply only to new requests; existing pending holds enter the queue non-destructively.
- Require an active assigned staff membership at the correct step. Reject wrong/skipped/stale steps, expired requests and conflicting concurrent decisions. Recheck expiry against server time and commit through an atomic revision guard.
- Decision input is booking ID, step ID, approve/decline, reason, expected revision and stable idempotency key. Never accept actor, role, college, approved status or decision time from the browser.
- Every approve, decline and override commits actor ID, server timestamp, action and reason in an append-only audit record in the same transaction. No success response before commit; retry keys must preserve uncertain outcomes.
- Final resource approval must recheck database availability. Blocks/priority overrides require scoped staff authority, concurrency-safe writes, explicit reasons and an in-app notification to affected clubs. Delivery failures must not masquerade as success.
- Preserve cross-college and cross-club isolation, bounded queue/history pagination, direct-link access checks and explicit unavailable/offline states. Do not leak other users' private booking names or identities through availability.
- Volunteer shift, attendance evidence, credit review and certificate contracts are placeholders only. No simulated hours, attendance evidence, points or certificate can be imported as verified shared data. Attendance collection, payments and outbound email/push stay deferred.

Contracts: `src/services/contracts/staff.ts`. M1 read-only examples: `src/services/demo/workspacePreviews.ts`. Role persistence: `src/services/demo/workspaceSession.ts`.

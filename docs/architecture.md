# Architecture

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

Bookings validate college venue, opening hours/increments, 90-day horizon and elapsed IST time using server time. Active intervals are start-inclusive/end-exclusive. Both service validation and a SQL insert trigger reject overlaps. Expired rows are excluded without relying on cleanup. Ownership, pending status, expiry and approval decisions cannot come from clients. Cancellation is scoped and retry-safe. No staff approval mutation exists.

This reuses the proven domain aggregate for a **small pilot**. Internal reads still load the college aggregate and serialize unrelated college mutations. Public responses are bounded; this does not make internal query cost constant. Before wider rollout, replace aggregate reads with targeted event/venue transactions, bound fan-out notification work, benchmark D1/Worker limits and define retention. Do not call this production-ready on test results alone.

## Assets, validation and recovery

Server uploads check ownership before decoding, MIME/signature, decoded validity, size and pixel limits. Identifiers and R2 keys are server-generated. JPEG/PNG/WebP decoders run in the Worker; animated WebP is rejected. A metadata commit failure removes its newly staged object. Unknown interrupted uploads are retained for operator review; requests never run a destructive orphan sweep. Asset retirement shares the revision guard with event edits, preventing a concurrent save from referencing a retired image. R2 read responses use private cache headers and current visibility checks.

The client keeps inputs on failures, reuses uncertain write IDs and refreshes after successful writes. Shared editor recovery stores only editable fields under a per-user/event sessionStorage key. Recovery is not automatic publication/import or proof of ownership. Every recovered submission is revalidated server-side. Network failures never select the demo adapter.

The shared experience never reads local demo records for import. Browser fixture arrays are replaced only by a safe shared directory within that page's memory. A full navigation to `/demo/` creates the original local fixture context. Keys `campusevent.demo.v1`, `campusevent.community.v2` and `campusevent.posters.v1` are preserved unchanged.

## Release boundary

Build output is `dist/server/index.js`, with embedded React assets and migrations in `dist/.openai/drizzle/`. Sites provisions D1/R2 and applies pending migrations before Worker upload. Do not edit applied SQL/journal history; append migrations, inspect deployment state after failures and restore backups through an operator-reviewed procedure. No application request executes DDL.

Local tests use a real isolated SQLite database plus a test bucket; browser development uses a persistent local SQLite/file bucket and explicitly simulated cookies. Neither verifies the real provider or Cloudflare runtime. Production bundle smoke checks also run locally. Hosted identity, D1/R2 and two separate real viewers require separate verification.

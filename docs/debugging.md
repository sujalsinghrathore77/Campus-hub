# Running and debugging

Use Node 26 and `npm ci`. Run `npm run dev:server` and `npm run dev` in separate terminals. The frontend is `http://127.0.0.1:5180/`; the loopback API is port 8787. A second frontend bound to `::1` permits separate host cookies at `localhost:5180`. Do not expose the development API to the network: it deliberately offers simulated identities.

`npm run db:local` applies only pending local migrations. Development startup also applies pending migrations and inserts isolated test seeds only when their test college is absent. Data and uploaded files persist in `.local-data/`. Nothing resets the existing browser demo. Do not delete local databases as routine debugging.

```sh
npm run typecheck
npm test
npm run build
npm run test:worker
```

Automated integration tests use fresh in-memory SQLite databases with foreign keys and real transactions; an HTTP listener test exercises concurrent requests over fetch. Frontend tests retain the original browser-storage/IndexedDB coverage. Worker smoke executes the built ESM, covering asset routes, session projection, permission failure and a persistent write. None of these tests writes production records.

## Diagnostics

Local server output appears in its terminal. Hosted Worker logs are available through Sites. Error responses contain a safe code, message and `X-Request-ID`; copy the reference from the visible message and search logs for that exact ID. Logs include operation category, code, status and exception type without submitted text, account email, cookie, secret or poster contents. Validation/permission tests intentionally log failures.

| Symptom | Check |
| --- | --- |
| 401 AUTH_REQUIRED | Use the top-level sign-in link; dispatch owns the hosted session. A service bypass token is not a visitor identity. |
| 403 COLLEGE_ACCESS_REQUIRED | Real authenticated account must match an exact invitation or configured domain; check active membership. The configured college email may differ from the owner's ChatGPT account. Never substitute a typed email as identity. |
| 403 PERMISSION | Check the authenticated Site-local ID and controlled club assignment. Role switching exists only in `/demo/`. |
| 503 CONFIGURATION | Confirm D1/R2 bindings, migration deployment and server runtime variables. Shared failures do not fall back to demo. |
| 409 RETRY_CONFLICT / SLOT_CONFLICT | Another account changed the record/slot. Refresh availability or reconcile the event revision. Retry uncertain writes with the original key. |
| IDEMPOTENCY_CONFLICT | One request ID was reused for different input. Preserve keys for retries, generate a new key for a new intent. |
| Poster missing | Check college/event visibility and R2 metadata/object. A draft image is private to its assigned leads. Shared uploads accept still images up to 8 MB/4 million pixels; local demo allows 40 million pixels. |
| Invalid upload or storage failure | Original poster stays referenced until replacement saves. Failed metadata commits clean only the object staged by that request. Do not delete referenced assets. |
| No venues | Real venue hours/capacity/approval chain have not been configured. Sample venues are not imported into the real college. |
| Pending booking disappears | Check server `expires_at` or cancellation. Default hold lifetime is two hours. A hold is not a confirmed reservation. |
| Another user's booking name is absent | Expected privacy: availability exposes anonymous pending intervals. Request lists are owner-only. |
| Data appears stale | Refresh feed; polling is 30 seconds and on focus. Refresh restarts pagination. No push/live transport is claimed. |
| Form revision conflict | Keep text, load/reconcile the latest event. Per-tab shared draft recovery retains editable input across authentication. Server still validates ownership. |
| Vite websocket warning | A pre-start or restarted preview can leave an old HMR warning. Compare timestamps; reload the page. HTTP/API results and production bundle checks are separate. |
| Existing demo data needs attention | Preserve the original bytes. Use `/demo/` retry and existing diagnostics; never overwrite with seeds or import privileges. |

## Migrations and recovery

Change `db/schema.ts`, generate with `npm run db:generate`, inspect SQL and commit its journal/snapshot. Custom triggers require a separate schema-only migration and journal entry. Test on a fresh isolated database and an already-migrated local copy. Sites applies the packaged Drizzle migrations; a failed deployment may already have applied them. Read deployment status/database overview before retrying or editing history.

No destructive migration or production purge is part of this release. Take a provider backup before later schema work. Recovery requires a reviewed restore/forward migration and reconciliation of DB/R2 references. Archived/cancelled events, cancelled registrations and audit records are retained; retiring an asset does not physically delete it. Expired bookings remain in storage but stop blocking availability. Establish retention with the college before broader use.

See [pilot-setup.md](pilot-setup.md) for invitation and role configuration. Attendance, payments and external message delivery are not implemented and cannot be debugged as if active.


## M2 booking approvals

- Open `/demo/workspace` for simulated roles. Faculty = Prof. Kavya, HOD = Dr. Rao, resource = Kiran, super = Dr. Sen. Switching never grants shared privileges. Shared `/workflow/*` requires operator-controlled server assignment.
- A missing queue card can be expected: only the active assigned step appears. Seminar chains skip HOD. Check the lead tracker/history for terminal state, department, venue assignment and expiry. Do not recreate or auto-approve a request to resolve visibility.
- `STALE_REVISION`, wrong step and expiry errors require loading the latest record. The UI refreshes on a failed decision and retains the explanation. Retry an uncertain transport result with its original key; changed input requires a new key.
- `CONFIGURATION` on a legacy hold means a real chain/club/purpose/attendee value needs operator verification. Existing rows remain retained; no guessed club association or blanket seed import.
- Official override requires a reason plus acknowledgement of the exact affected request revisions. If the affected list changes, preview and acknowledge again. Booking outcome, block, club notice and audit must all commit; any failure must leave all unchanged.
- The demo booking clock advances only workflow expiry. Resetting clock does not reactivate terminal requests. It does not redate student events or alter registrations/applications. Preserve `campusevent.booking-workflow.v1` when debugging; do not delete original student keys.
- Check `HOLD_TTL_MINUTES` and optional descending reminder thresholds in `BOOKING_REMINDER_MINUTES`. Deadlines display IST. SQL clock filtering releases holds regardless of queue access; notices are caught up on session/availability/workflow maintenance. Worker scheduled sweep exists, but hosted cron wiring is not configured/verified. Do not claim unattended notifications are delivered.
- New migration is 0003; never edit already-applied 0000–0002. Confirm deployment schema and backup/forward-repair before retrying an interrupted migration. M2 does not reset data or change private access.


## M3 linked events

- Missing draft: confirm the booking is actually confirmed, has a verified owning club/lead and expected attendee count. A pending/rejected/expired request creates no draft. Use its eventId or canonical linkedBookingId, never a title match.
- Duplicate creation is guarded by deterministic IDs, CAS retry receipts and event_booking_unique. Do not delete a duplicate-looking legacy unlinked event or attach it automatically.
- Capacity/time error: linked place/time is read-only; capacity cannot exceed stored venue capacity. Request a new booking for a changed period. Database guards reject direct changes too.
- Venue changed: original registrations are retained. New registrations and publication are blocked; the reason is recorded and users receive one in-app notice. Check booking history and its event’s venueState rather than changing client flags.
- Demo linked state uses campusevent.booking-events.atomic.v1. Original community/workflow keys are retained backups. Do not remove the envelope or overwrite it from a backup to resolve an error. A failed quota write must leave both aggregates unchanged.
- Reminder job: use authenticated Site MCP tools as the configured principal, read back the latest run ID, and inspect maintenance_runs. No staff role is granted by this configuration. Manual local job and scheduler verification requirements are documented in booking-events.md.
- Native date/time input values in the override form now use input events, matching the editor’s native-field handling; confirm the affected-booking preview before acknowledgement. Never submit a default range after an entered value failed to update.


## Scale diagnostics — 8 December 2026

Start with the response `X-Request-ID`; safe JSON logs identify operation/status/duration. Do not paste bodies, emails, raw IPs, secrets or complete SQL parameters into logs. `UNAVAILABLE` is retryable with the same idempotency key; expected SLOT_CONFLICT/WRONG_STEP/REVISION_CONFLICT responses are not success. Never switch silently to demo after a shared failure.

Local reproducible checks: `npm run typecheck`, `npm test`, tests with `CAMPUS_TEST_POSTGRES_URL` pointing to localhost `campus_test`, `npm run build`, `npm run test:worker`, `npm audit --audit-level=moderate`, then `node scripts/scale/run.mjs correctness` or `load 100000 50` / `load 500000 50`. Each load creates a fresh synthetic schema; never substitute a hosted URL. Fixture bridge SQL handles only known SQLite compatibility constructs; add a failing contract before extending it. Real service calls use the asynchronous adapter.

If parallel fresh schemas fail around GiST operators, check `btree_gist` is installed in `public`, not a disposable fixture schema. Installation is protected with a transaction advisory lock. An early isolated run found a corrupted test extension after temporary-schema ownership; failed evidence is retained, and the accepted run uses a separate fresh test database. Do not repair production by deleting schemas/extensions.

Inspect `EXPLAIN (ANALYZE, BUFFERS)` only on isolated data first: feed, availability, club/step queues, registrations, notifications and due deadlines have saved plans. An empty notifications table may legitimately choose a sequential scan; that is not a large-audience performance proof. Table statistics in load JSON (`n_live_tup`) are estimates; exact row counts/checksums are in the restore manifest. Compare cold and cached read latency separately before interpreting the very low cached-feed numbers.

Alert thresholds, TLS/pool configuration, backups, staged rollout and exact blocked setup are in `scale-runbook.md`. The committed CI workflow has not been run on a hosted CI runner in this task. Current Sites connector returns project_not_found/404; no deployment/access policy change was made.

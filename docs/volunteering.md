# M4 real volunteering — implemented boundary

Attendance remains on hold. This release adds recruitment roles and applications only. It adds no attendance, QR, location, Wi-Fi, device binding, spot checks, awards or reviewer implementation. The shared hub returns literal `hours: 0`, `points: 0`, `certificates: []`. Applying, accepting, cancelling and withdrawing cannot award credit. The disabled “Check-in · coming later” button and required hours explanation are presentation only. Existing demo records and screens use their original services and storage.

## Data and authority

Additive migrations: `drizzle/0008_volunteering.sql` and `db/postgres/009-volunteering.sql`. Five tables: `volunteer_roles`, `volunteer_role_applications`, `volunteer_write_guards`, transient `volunteer_checks`, and immutable `volunteer_audit`. Composite college/event/club/user keys and foreign keys prevent cross-college links. There is one application per college/role/student. Filled count is derived from accepted applications.

Role states are open, closed and cancelled. Application states are applied, accepted, declined and withdrawn. Shift times are UTC milliseconds, displayed in Asia/Kolkata. A finite event end is required; shifts must fit its event/booking window. Deadlines use server time. Spots are 1–5,000. Accepted shift windows cannot be moved, and spots cannot be reduced below accepted count.

`active_shift` is a scheduling reservation, not attendance evidence. Acceptance reserves the [start,end) interval. PostgreSQL excludes overlapping active accepted intervals per college/student; D1-compatible triggers enforce the same rule. Withdrawal, decline, role cancellation and event cancellation/archive release the reservation while preserving application history. A venue pause keeps the reservation until reviewed. Adjacent accepted shifts are allowed.

`server/services/volunteering.ts` derives actor and college from the trusted account and rechecks active membership and owning-club lead records. Client identity/role/college/club extras are rejected. Private applicant lists are restricted to the owning club lead. Stable receipt keys, audit, domain writes, guard increments and outbox jobs commit together; privileged receipt replay rechecks authority. Audit failure rolls back the decision.

Node Postgres reuses the existing server-only scoped transaction boundary with event and student lock keys, plus membership/club locks. D1 uses narrow event/student revisions and authority triggers in the atomic batch. No new college-wide aggregate read or college CAS is introduced for M4. Existing compatibility coordination elsewhere is retained.

## Operations and pagination

- `GET /api/volunteering/roles`: visible published event roles, optionally by event; owning-lead `manage=1` view. Keyset pages default 20, bounded by server validation. Draft/unpublished roles do not leak to students.
- `GET /api/volunteering/applicants?roleId=…`: owning lead only; keyset applications, filled count and overlap warning.
- `GET /api/volunteering/hub`: next accepted active shift and fixed zero/empty awards.
- `POST /api/volunteering`: strict discriminated create/edit/close/cancel/apply/withdraw/accept/decline commands. Decisions and withdrawals require reason; edits/decisions require the current revision. Create/edit/close/cancel require the event’s owning lead. Students apply/withdraw only themselves.

Closing recruitment blocks new applications but permits reviewing existing applicants before the shift starts. Cancelled, full, paused and deadline-passed roles reject new applications. A withdrawn application may reapply into the same unique record if eligible; a declined application cannot silently reapply. Accepted overlap is checked authoritatively, not just by the warning in the UI. Legacy shared post-level `applyVolunteer` returns `VOLUNTEER_ROLE_REQUIRED`; old rows remain preserved, without guessed role conversion. Demo application behavior is unchanged.

Malformed JSON and unknown fields produce validation errors. Failures stay visible with retry controls; no demo fallback or false success. Body size is bounded to 8 KiB. Create/edit retain a separate 20/user/minute posting quota. Volunteering POST admission is capped at 32 active calls per DB adapter/process, returning typed 503 `UNAVAILABLE` with `Retry-After: 1` before a write; it is not a user quota. Client retries reuse the same receipt key. Multiple instances still require a deployment-wide connection budget.

## Notifications and lifecycle

Acceptance, decline and role cancellation enqueue in-app jobs in the transaction. Event venue/mode/booking-reference/window/lifecycle changes pause open roles, preserve applications and enqueue accepted audiences. No outbound email/push is sent. The existing bounded leased outbox drains jobs idempotently.

Outbox uniqueness `(college_id,event_id,kind)` is retained. Decision kinds include role/student/revision; cancellation kinds include role/revision. Event-change tokens include a transactionally allocated change version, so A→B→A→B still produces separate notices. Per-role event jobs freeze each role audience; recipient notification keys remove only the final role suffix, deduplicating one event-change notice per student across multiple accepted roles. Another student in that audience still receives their notice. This M4 dedupe does not remove legacy event notices sent to independently registered/interested users.

## Shared UI and local review

Lead routes: `/club/volunteering` and `/club/volunteering/:roleId`. Event picker uses the existing shared event pagination; role/applicant lists have keyset continuation. Student feed and event detail render real lime cards with apply/withdraw state; `/volunteer` shows the next accepted shift, pause warning and zero awards. `/home` is the stable shared Home link; bare `/` still opens `/demo/`. New shared pages use DM Sans, existing ground/ink/line tokens, white 20px cards, indigo controls, labelled status pills and existing reason sheets. Loading, empty, validation, error/retry and success states are explicit. New refresh subscriptions clean up both event sources; a remount regression test proves one refresh per dispatched event.

Run `npm run build` then `node scripts/scale/review.mjs` for the loopback-only synthetic fixture at `http://127.0.0.1:5197/`. It creates a new UUID SQLite file on each launch and retains previous files. Use its local sign-in picker: lead-a, student-a, student-b. It never authenticates hosted users. Do not expose this fixture on a public interface. Real shared data and the user’s existing demo storage are untouched.

## Executed evidence and limits

The parent M4 report links full logs, retained failures, raw load samples and screenshots. Both engines exercise duplicate/replay uniqueness, 500 concurrent accepts for five places, overlap/adjacency, authority/college/club privacy, deadlines, drafts, rollback, accepted reservation release, venue-mode changes, multi-role notice dedupe and repeated venue changes. A 5,000-role/applicant fixture asserts role reads ≤3 statements/22 returned rows, applicant reads ≤5/25 and hub ≤3/2. Those are returned rows, not index rows scanned or D1 billing.

The 5,000-request HTTP burst uses pre-established sockets to separate handler concurrency from local TCP backlog. Initial overload is mostly rejected cleanly; bounded same-key retries eventually create 5,000 unique applications. This does not establish 5,000 simultaneously successful requests, hosted D1 performance or production capacity. Failed cold-TCP attempts remain reported. PostgreSQL’s full suite is run with test files serialized on the local constrained DB host; each 500-request concurrency test is unchanged. Default parallel-file failures are retained.

The native 390px local journey exercised create → apply → refresh/Back → accept → next shift and one notice → full role → venue-mode change → pause and second notice. Lead and hub were captured at 358, 390 and 1280px with no horizontal overflow and 44px controls; native keyboard focus, sheet Enter/Escape and focus restoration were checked. Lossless PNG remains BLOCKED by the browser screenshot API; JPEG evidence is labelled explicitly. No hosted deployment or real credential-provider sign-in was tested.


## M5 compatibility checks

M4 recruitment remains unchanged in purpose. M5 Playwright repeats create→apply→accept→next-shift/notice→full-role denial→venue-mode pause, with refresh/Back, and checks zero hours/points/certificates. Shared-only accessibility corrections add labels, visible focus and44px hit targets; frozen demo PNG pairs remain unchanged. No attendance/reviewer/credits/certificates implementation was started. Department-reviewer role assignment is metadata only.

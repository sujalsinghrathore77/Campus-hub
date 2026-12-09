# Account deletion — M5 local implementation

The shared profile offers a labelled confirmation sheet. `/delete-account` is an app-layer unauthenticated explanation with a sign-in/start action; `/account-deleted` is the result. The existing private Site gate has not changed. An externally public deployed URL, legal-policy approval and store acceptance are **not verified**. Privacy and Terms pages explicitly remain draft placeholders.

## What happens atomically

The API uses the trusted server identity, not a submitted user/college/role. It records a global deletion tombstone, disables every active college membership, cancels registrations, withdraws applied/accepted volunteer applications (releasing their scheduling rows), removes personal notifications/read receipts, profile department/year, club/staff assignments, invitations and social opt-ins/actions. The retained user is renamed `Deleted account` with a generated invalid email. Registration cancellations enqueue bounded promotion work. Delayed notice delivery checks the tombstone, so it cannot recreate notices for a deleted account.

Booking/event and audit rows are retained. Booking, volunteer and administration audit identities and personal reason fields are redacted under narrow database-trigger exceptions; normal audit UPDATE/DELETE remains forbidden. Original event/booking history and free text written elsewhere can still contain personal references. This is application-level redaction and a retained pseudonymous history, **not a promise of irreversible anonymisation or erasure from backups**. A college retention/legal review is needed before public release.

A sole active club lead cannot delete while the club has pending/live/future confirmed bookings or open future roles: another authenticated active member must receive lead access first. The message tells the user to arrange handover. The last active super admin also cannot delete. There is no self-service club-lead handover endpoint in M5; an authorised operator uses the existing controlled club setup. At most 100 memberships are processed; an unusual larger account stops for operator review rather than silently truncating.

## Retries, races and grace

Deletion is idempotent across retries and concurrent submissions. Its API identity check precedes the usual active-account gate so a deleted owner can retrieve the same safe result; all ordinary APIs refuse the tombstone. PostgreSQL locks the user/membership/club authority rows; the shared per-user write boundary serialises relevant recruitment/community writes. SQLite/D1 validates sole-lead/last-admin eligibility again inside the atomic batch. Failures roll back all effects. Tests cover rollback, concurrent/retried deletion, delayed notices, sole lead, last admin, privacy and history retention on both engines.

`CAMPUS_ACCOUNT_DELETION_GRACE_HOURS` is an operator-only integer 0–72, default 24. Invalid configuration fails visibly. Access removal and personal-field clearing are immediate. The grace period is **not an undo/recovery window**: it only delays marking the retained tombstone `finalized`. The profile/confirmation displays the configured value. `finalizeDeletedAccounts` advances at most 100 due rows per invocation, using server time; it never deletes booking/audit history or restores access. It is wired into existing Worker scheduled/Node job entry points. Local tests exercise due/not-due batches; no hosted job schedule or delivery is claimed.

Additive migrations: SQLite `drizzle/0009_account_administration.sql`, PostgreSQL `db/postgres/010-account-administration.sql`. Existing rows are not reset. No attendance/credit/certificate tables were added.

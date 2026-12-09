# M5 implementation and acceptance contract

All changes are local synthetic; no hosting/push, attendance or Android work. Frozen demo branches retain their layout/copy/behavior.

Staff POST returns committed ids/status/revision; bounded projections are GET separately. 503 UNAVAILABLE with Retry-After retries at most three times after the first attempt with jitter, one idempotency key and one in-flight write. A visible busy status and final recoverable error preserve inputs.

Shared screens: sign-in (college-only and expired-session states, safe intended destination), private keyset notifications/read state, server profile/zero awards, public deletion explanation/confirmation/result, super-admin club verification, existing-member scoped staff assignments and college settings. Approval-chain editor unchanged. All new reads require server membership/role and bounded keyset pages, never client identity/role authority.

Deletion: immediate disabled account, cancelled registrations, withdrawn scheduling applications, removed notices/profile fields and pseudonymised retained audit. Booking/event/audit history retained. Sole club lead with open bookings/roles must hand over; last super admin cannot delete. Atomic idempotent receipt and serialised authority guard protect retries/races. Document the grace setting and retained tombstone explicitly. No hard audit deletion.

Super admin: only active same-college super admin can verify/reject with reason, assign/remove existing-member roles or save validated domains/expiry/reminders. Every change audited; club leads notified through bounded outbox delivery. Last super admin and their allowed domain cannot be removed. Revision checks reject concurrent stale edits. Existing requests retain expiry/reminder snapshots; new requests take settings.

Acceptance: both engine suites cover authority/retry/concurrency/deletion/history/anonymisation/last-admin/verification/settings/query bounds; native PNG demo controls and journey at390px; axe and keyboard checks on real routes at358/390/desktop. Failures remain in evidence; hosted Google/CI not inferred from local fixtures.


## Exercised implementation

Minimal committed workflow response, bounded same-key503 retry/coalescing, native PNG control suite, shared account/admin routes, both-engine account/admin correctness and full regression suites are implemented and locally exercised. The report contains exact final command counts and retained failed/intermediate runs. Google credential-provider activation, hosted CI and externally public deletion URL remain BLOCKED/unverified, not inferred from the signed synthetic Playwright handoff. No hosted/push/paid-account/real-data work occurred.

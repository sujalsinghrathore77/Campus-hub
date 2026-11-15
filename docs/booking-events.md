# M3: confirmed booking to published event

The existing student and restyled staff layouts stay frozen. The requested additions are a Publish event action on confirmed club bookings, linked-venue details in the existing editor, derived venue badges/new venue-change state on linked feed cards, and removal of reason-textarea resize grips. No attendance or credit workflow is introduced.

```mermaid
flowchart LR
  B[Booking confirmed] --> D[One club-owned draft]
  D --> E[Existing editor: details and poster]
  E --> P[Publish with confirmed-booking recheck]
  P --> F[Student feed and registration]
  B --> C[Cancellation, override or expiry]
  C --> V[Venue changed before event end]
  V --> N[Preserve registrations; notify once; pause new registrations]
```

## Contracts and permissions

| Operation | Authority and data | States/errors |
|---|---|---|
| Confirm / backfill a valid confirmed booking | Existing authenticated workflow command or server maintenance. Original club/owner, date/time and attendee count come from stored booking and venue records. | One draft ID per booking; college-scoped unique expression index. Existing unrelated posts are never linked or republished. Missing legacy club/owner information is not guessed. |
| Edit linked draft | Current server lead membership for owning club, expected event revision. | Title/category/caption/description/poster/entry/registration/contact fields remain editable. Link, club, venue and date/time are immutable; server rejects changed values. Blank capacity uses approved attendee count; above-venue capacity is rejected. |
| Publish | Membership and booking status reloaded in the same college CAS-protected transaction. Receipt replay rechecks permission and current confirmation. | Unavailable/cancelled/expired/overridden booking or venue-changed event blocks publication. No false success and no demo fallback. |
| Cascade | Booking workflow/maintenance reads server time and current status. | Before event end, venueState becomes changed, reason/time retained, event revision advances, and registered/waitlisted users plus club leads receive deterministic in-app notices once. Original registration rows remain intact. |
| Badge | Shared response derives venueBooking from stored booking/venue columns. | No client flag is saved. Only canonical linked + confirmed + unchanged events show Venue confirmed. Unlinked records never gain that badge. |

Publication lifecycle remains separate from venue state: a published event with venueState=changed stays visible with an explanation, disabled registration, and preserved registrants. SQL INSERT/UPDATE guards reject duplicate links, invalid linked event fields, new registrations after venue loss and moving a linked booking’s period instead of requesting a new booking. Existing unlinked TBC posts stay TBC; original approved legacy demo cards retain their named-venue copy and never receive a confirmed badge. Normalising those frozen legacy labels needs a separate visual approval.

## Persistence

Shared mode uses D1. `0004_booking_events.sql` adds an index and guards, with no table reset or rewriting of old events. `0005_maintenance_runs.sql` adds successful job-run evidence. Draft/cascade, booking outcome, rich audit and in-app notification writes share the existing college CAS batch. Failure injection covers event-insert and notification failure rollback.

Demo mode is explicitly simulated. On the first linked transition, one authoritative `campusevent.booking-events.atomic.v1` envelope commits workflow and community together. Original keys remain backups; adapters read/write the envelope thereafter. Shared code never imports it. A shared Web Lock serializes workflow/community demo writes when available, with an in-process test fallback. Storage failure preserves both aggregates. Role identity stays in the existing separate simulated-session key, preserving original student actions.

## Reminder maintenance

`run_booking_reminders` and `booking_reminder_status` are Site MCP tools. Sites authenticates the caller; the backend requires its exact operator-configured `CAMPUS_MAINTENANCE_USER_ID` and active college membership. It maintains only that college, accepts no client scope/time/decision fields and grants no staff role. The principal is the verified existing Site owner/college account, not a guessed faculty identity. Each successful invocation records server time and counters in maintenance_runs. No email, push or WhatsApp is sent.

A linked hosting-platform cloud task should call the writer, then read back its run ID. A schedule being saved is not evidence it ran unattended; final CHECKLIST/report records that separate verification. The Worker’s scheduled hook also remains available to an operator-provided cron binding.

Current hosted blocker: Sites reports MCP-ready, but this chat exposes neither reminder tool. The official connection helper reports the CampusEvent plugin is already installed. Reopen in a new chat or reconnect it under Plugins → Personal → Created by you → CampusEvent, then verify the authenticated writer and persisted readback before creating the linked schedule. No schedule or unattended execution is claimed for M3.

Manual local job (existing migrated database, no implicit reset):

```sh
CAMPUS_LOCAL_DATABASE=/absolute/path/development.sqlite \
CAMPUS_MAINTENANCE_USER_ID=existing-account-id npm run reminders
```

For hosted manual maintenance, use the authenticated Site MCP tool as the configured principal and verify booking_reminder_status. A failed run can have already applied safe idempotent maintenance; retry and read back rather than resetting records.

## Verification boundaries

Local HTTP/SQLite tests enforce permission, college/club ownership, capacity, immutable booking fields, concurrency, receipt replay, unique linking, rollback and notification deduplication. The actual local 390px browser journey includes request → three reviewers → automatic draft → editor save/reload/unsaved warning → sample-poster upload/preview → publish → student registration → override → venue change/one student notice/blocked new registration, with direct link, refresh and Back checks.

Native arbitrary-file selection could not be automated in the in-app browser. The existing sample-poster action exercises poster upload/storage and preview; the native picker remains unverified. Real hosted staff accounts and venue details remain absent. Do not confuse the local simulated role journey with live hosted multi-account approval verification. See the latest milestone evidence report for deployed checks and actual command output.

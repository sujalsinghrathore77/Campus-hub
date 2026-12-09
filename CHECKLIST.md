# CampusEvent publishing phase — verification record

**Latest verified result:** booking-calendar upgrade: **138/138 tests**, type check and production build passed. Next-week booking/refresh, date navigation, full-day prevention, error recovery and mobile/desktop browser checks passed. Existing design, storage schema and saved dates are preserved. The booking upgrade is deployed successfully to the existing private Site.

The sections below retain earlier implementation evidence. The ordered maintenance audit at the end records the latest prompt and final module paths.

## Baseline (12 November 2026, Asia/Kolkata)

- [x] Inspected existing React/TypeScript/Vite app, models, persistence, routes and tests.
- [x] Baseline type check, 18/18 tests and production build passed. No pre-existing failures.
- [x] Inspected existing Sites identity and owner-only audience; no access changes or public publication.

## Completed implementation

- [x] Labelled demo users and memberships; club-lead dashboard and service checks for every organiser mutation and registration-list access.
- [x] Three-step post editor, partial drafts, refresh restoration, student preview, publish, edit, close, cancel with reason and archive.
- [x] Campus booking approval remains pending; linked unapproved venues cannot be published as confirmed. TBC is explicit.
- [x] JPEG/PNG/WebP MIME/signature, size, decode and pixel checks; IndexedDB blobs, editable alt text, replace/remove, refresh persistence and reference-aware cleanup.
- [x] Compact poster/summary card based on the approved HTML reference; inline actions, visible main registration control, on-demand full artwork/details and pinned answers.
- [x] Supplied Srujana artwork preserved, clearly historical, with a read-only `/sample/srujana` route. No venue, eligibility, fee or approval information inferred for that sample.
- [x] User-scoped interests, saved events, follows, Following filter, share/copy link and direct event routes.
- [x] Eligibility/windows/capacity/uniqueness, waitlisting, ordered promotion and cancellations. Cancelled registrations and reasons remain in history, including after archival.
- [x] Questions, own-question deletion, organiser replies, one pinned answer, reasoned reports/hiding and escaped text rendering.
- [x] Organiser announcements/deadline reminders, automatic time/venue updates and local registration notifications.
- [x] Consent-based company visibility, requests, mutual introductions, decline, block and leaving. No contact details, public registrant lists or general chat.
- [x] Searchable management records and separate interest/registration/waitlist/unanswered counts.
- [x] Additive legacy registration/application migration for the original demo student; existing bookings and original storage preserved. Corrupt/unsupported saved data is not reset.
- [x] README updated with run instructions, storage/migration, sample usage, backend limitations and testing separation. No environment variables required.

## Checks actually run

- [x] Final `npm run typecheck`: passed.
- [x] Final `npm test`: **79/79 passed**, across 3 test files, including the original 18 tests.
- [x] Final `npm run build`: passed (Vite production build).
- [x] Browser: create/save draft, uploaded poster + details surviving refresh, student preview and local publication into the feed.
- [x] Browser: follow/Following, interested/save, registration, counts after refresh, question submission, organiser reply/pin, registration search, wrong-club and ordinary-student management denial.
- [x] Browser: copy link, fresh shared event-route reload, capacity → waitlist → cancellation → promotion, closed registration state, event cancellation with retained registrations and cancellation notification.
- [x] Browser: time and venue editing created the corresponding local notifications for the registered student.
- [x] Browser: company visibility absent before consent, two opt-ins, request, no introduction before acceptance, mutual acceptance and revocation after leaving. Decline/block and direct unauthorised access also covered by service tests.
- [x] Browser: real portrait PNG, square JPEG and landscape WebP uploads, including after signature validation; invalid decode/type errors left the prior poster usable. Removal and replacement before publication verified.
- [x] Browser: 358px, 390px and 1280px desktop layouts; no page-wide overflow, contained artwork, long title/caption wrapping, fixed navigation and scrollable editor controls.
- [x] Browser: full-poster view fits the small-screen sheet, Escape closes it; keyboard controls used throughout. Form controls now have distinct names and helper descriptions.
- [x] Browser regression: booking submission/reload plus retained original ECE request, volunteer application/reload, unchanged **34h / 280 points**, and the deferred attendance message.
- [x] Browser console inspection: no errors in the completed walkthrough.
- [x] Local preview left running at `http://127.0.0.1:5180/`; historical design preview at `/sample/srujana`.

Tests used memory storage and a QA IndexedDB database. Browser mutations used labelled QA records at `http://localhost:5180`, separate from the live site's records and normal `127.0.0.1` preview. No real user records were reset or deleted to make checks pass.

## Visual evidence

- `phase2-srujana-final-358.png`: complete historical card, original 1024×1536 poster shown at 104×156, main CTA ends at y=542, fixed navigation starts at y=697. No scrolling is needed to reach the card's main action.
- `phase2-compact-feed-358.png`: long-title student feed card; registration action above navigation.
- `phase2-editor-390.png`, `phase2-full-poster.png`, `phase2-desktop.png`: editor, accessible artwork view and centred desktop layout.
- `phase2-organiser-answer.png`, `phase2-company-consent.png`, `phase2-notifications.png`: interaction evidence.

## Observed failures and fixes

- Dependency installer first rejected an out-of-sync lockfile; regenerated it and reran installation successfully.
- Browser testing exposed native date/time values not committing via input events; corrected handlers and verified saved values after refresh.
- Route changes dismissed newly shown confirmation sheets; role switching now closes its own sheet, and publication confirmation precedes explicit management navigation.
- Adding the historical sample initially omitted its route, causing an unused-import type-check failure; route added and final checks passed.
- Corrupt legacy data previously could be overwritten by a new action; writes now reject that case while preserving the original bytes, with a regression test.

All implementation-caused check failures above are resolved.

## Remaining limitations / integration boundaries

- **Local-only demo, not shared backend data.** Role switching is not secure authentication; local membership checks are not server-enforced security. Production needs authenticated server validation and atomic capacity/uniqueness/rate controls.
- **No external delivery.** Notifications and introductions stay local. No real messages, emails, push notifications or payments are sent.
- **Attendance remains deferred.** No QR, biometrics, device registration, attendance credit, certificate approval or hour/point changes.
- **Sharing limitation:** event links resolve locally stored custom posts only in the browser/origin containing that data; they do not transfer blobs or records across devices.
- **Verification boundary:** native OS sharing was not dispatched to an external recipient; its copy-link fallback was tested. Browser storage-denial/retry logic and asset reference preservation were exercised with isolated service/IndexedDB tests.
- Small browser/OS font-rasterisation differences can remain. There are no missing credentials blocking this completed demo fallback.

## Saved version and hosting blocker

- [x] Source pushed and saved as Sites version 2, source commit `2b647d2e8a0a6d67b3279a1e3e2d2621c9a424a5`, with matching production-build archive.
- [x] Native version inspection confirmed the source and archive were saved successfully.
- [ ] **Blocked — private deployment:** Sites' private deployment operation returned an internal error. Reconciliation confirmed version 2 has no deployment ID. The existing hosted build remains unchanged; no access settings were changed and nothing was published publicly.
- [x] Updated local preview continues serving HTTP 200 at `http://127.0.0.1:5180/sample/srujana`.
- A final review snapshot includes this hosting result. Private deployment can be retried against the saved version once Sites accepts publishing again; the native operation reported no application-specific failure.

## Home feed completion — 12 November 2026

- [x] Added Srujana directly to Home alongside TechFest, the Robotics volunteer recruitment card and E-Cell. It remains explicitly historical and registration says Event ended.
- [x] Additive catalog upgrade for existing community records; no storage reset or writes during reads. Existing post edits, saved records, bookings and applications are preserved.
- [x] Follow, interest, save, sharing and direct routes also work for the historical demo. No company matching or new registration is offered for the past event.
- [x] TechFest now uses the compact poster/summary layout with the original geometric artwork recreated as an SVG. Robotics retains its lime card, 3-of-5 capacity meter, credit wording and application action.
- [x] All four filters fit on mobile; clear-search/Escape and an end-of-feed state are present. Home navigation returns the feed to its top.
- [x] Final type check and production build passed; **85/85 tests passed**. Six new tests cover the combined feed, additive upgrade, historical registration rejection, following, search, saved-user isolation and ordering of newly published posts.
- [x] Browser checks on isolated localhost: full four-post feed, Club events / Volunteer calls / Following, venue search, clear search, saved-state persistence and historical deep link/back navigation passed.
- [x] At 358px, 390px and 320px there is no page-wide overflow and all filter chips are visible. Main Srujana action ends at y=563, above navigation at y=697 in the reference 358×774 capture (`feed-complete-358.png`).
- [x] Fresh reload renders all four cards without new console errors. A transient development hot-reload context error was observed in retained logs; full reload resolved it. SVG formatting needed an explicit HTML parser; formatting and all application checks then passed.
- [x] Updated local feed remains running at `http://127.0.0.1:5180/`. Attendance remains deferred and community data remains device-local.

- Feed source saved successfully as Sites **version 4**, commit `d1e005feb3ac99f6445a17974dfb83ab9674d1da`, with matching build archive. Retrying private deployment for this version again returned a Sites internal error; no deployment ID was created. Updated code is available locally and in the saved review version; hosting access was not changed.

## Autonomous completion audit — 12 November 2026

- [x] Re-audited the original 14-part publishing prompt against the implemented application. No attendance or unrelated infrastructure added.
- [x] Fixed Saved inheriting the Home Following filter and search state; Saved is now an independent user collection.
- [x] Fixed adding a first poster to an already-published text-only event: alt text is available before upload, missing alt text gives a recoverable error, and a successful upload persists after refresh.
- [x] Poster removal now distinguishes a successful reference removal from a failed old-blob cleanup instead of misreporting the whole action as failed.
- [x] Registration and waitlist promotion close at the exact deadline. Pending introduction acceptance and existing introduction access reject ended/non-published events.
- [x] Preserved React context identity during Vite hot updates. A controlled context-module refresh left the app healthy with no new context errors; no user storage was reset.
- [x] Browser: fresh three-step wizard → text-only publication → persistent confirmation → management → edit → first real poster upload → refresh → feed completed successfully.
- [x] Browser: Saved from Following includes saved posts from unfollowed clubs. Search state resets correctly.
- [x] Browser: literal HTML in a question rendered as text, own-question deletion removed it from public results, reports reached the authorised organiser, and a reasoned hide removed content from the student's question sheet. Student moderation controls remained absent.
- [x] Browser: a registered student retained the event, cancellation reason and blocked registration after the organiser cancelled and archived it. Registration history remained intact.
- [x] Added six isolated regression tests; **91 tests passed** after these fixes. The final TypeScript check and production build also passed for this review snapshot.
- Audit records and uploads were created only on the isolated `localhost:5180` origin. The normal `127.0.0.1` app and existing saved records were not reset.


## Final private deployment — resolved

- [x] Retried the already-saved audited version 5 without re-saving, changing audience or creating another Site.
- [x] Native private deployment returned **succeeded** with `https://campusevent-student-ssr.jovialpearl33.chatgpt.site`.
- [x] Deployment ID: `appgdep_6af543e84ea48191a594d4b7e93f3b80`. Version 5 source: `e1287564af6facf38aeac6e9610c430877098e20`.
- [x] The earlier private publishing internal-error blocker is resolved. Historical failures above are retained as an audit trail, not as current blockers.
- Community data remains device-local even on the hosted app. Private hosting does not provide shared event data or server-enforced club roles.


## Ordered maintenance and reliability audit — 12 November 2026

### Phase 0: evidence-based baseline

- [x] Read the latest senior-developer prompt, package scripts, dependencies, README, existing checklist, routes, service/model/storage code and tests. No applicable `AGENTS.md` was present in the repository or ancestor directories.
- [x] Baseline: **91 tests**, type check and production build passed. No baseline failures.
- [x] Feature mapping: original four screens, publishing, feed, registration, questions, management/updates and company matching were working local-demo implementations. Structure and record validation were partial; architecture/flow/debugging guides, unsaved warnings, explicit not-found handling, application error boundary and typed diagnostic codes were missing. These gaps are now implemented.
- [x] Confirmed existing Site owner-private access (sole owner, no groups). No backend, authentication provider, paid dependency, payment flow, attendance feature or staff panel was added.

### Phases 1–2: maintenance boundaries and reliable data

- [x] Route shell reduced to composition. Extracted booking/slot, volunteering, feed/detail, dashboard/management, discussion, notifications and company screens into their feature directories.
- [x] Extracted pure event queries, publication validation, editor details/field primitives and discussion/company operations. The community facade retains the shared single-write aggregate transaction and permission checks; feature operations use a typed port without a storage handle.
- [x] Browser localStorage access exists only in the persistence adapter; IndexedDB is owned by its asset adapter. Styles and typed fixtures/models have dedicated directories. No empty scaffolds or new state-management package.
- [x] Runtime validation now checks nested event details, record fields, status enums, numeric fields and duplicate personal records. Damaged data is rejected without being filtered away or replaced with fixture data.
- [x] Original booking reads no longer silently display fresh seed bookings when saved data is malformed. A recoverable error preserves the exact bytes. Legacy keys and records are unchanged.
- [x] Browser regression found older v2 records without optional `posterSample`/`historicalDemo` flags. Added an in-memory additive compatibility migration; no content, IDs or statuses are overwritten and reads do not rewrite storage. Regression test preserves original bytes exactly.
- [x] Stable `AppError` codes distinguish validation, permission, conflict, missing data, unavailable/corrupt storage, failed writes and unexpected errors. Development logs contain code-path identifiers, not personal input or storage records.
- [x] Added retryable application error boundary, explicit unmatched-route screen, and development-only read/write/render failure controls. Loaded provider children stay mounted during a transient refresh failure; the banner offers retry.
- [x] Editor warns for in-app navigation/browser unload with unsaved edits; Keep editing preserves input, and role switching waits for saved edits. Submission locks remain in place during poster work.
- [x] IndexedDB unavailable/damaged-asset reads return typed, recoverable failures. Referenced assets and original bytes remain preserved; images retain their dimensions/aspect ratio.
- [x] Event instants reject impossible calendar dates and malformed times instead of Date.parse normalisation. Exact event-end and IST conversion have controlled-time regression tests.

### Phases 3–11: screen acceptance and browser evidence, in order

The data, permissions and acceptance states for every screen are in `docs/flows.md`. Initial community loading and asynchronous poster loading have visible states. Synchronous local service operations do not add artificial loading delays. Shared service/adapter failures provide consistent errors; browser failure simulation exercises those paths.

| Screen / phase | Status and evidence |
| --- | --- |
| Home / 3 | Working. Browser search → TechFest detail → confirmation → registration → refresh retained Registered. New event interest/save and question submission also passed; all original cards remain. Earlier filter, Saved, notifications and volunteer-application journeys remain covered by prior evidence and the rerun suite. |
| Book a space / 3 | Working. Browser venue categories/selection and saved request status inspected. Original QA request and ECE seed retained. Coming-soon and request sheets remain implemented. |
| Pick a slot / 3 | Working. Browser displayed the existing Nov 14 conflict; selecting Nov 15 accepted the same time range and saved a separate pending request. Original conflict/date/venue and adjacent-range tests passed. |
| Volunteer hub / 3 | Working. Browser retained 34h/280 points after registration, opened Approved certificate details, and check-in still says attendance comes later. No attendance credit was awarded. |
| Club dashboard / 4 | Working. Browser Isha workspace showed only managed club posts. Added explicit Closed status filter and verified the closed QA event appears. Empty/status behaviour, permissions and derived counts retained. |
| Editor / 5 | Working. Browser created a labelled QA draft, exercised Keep editing on the new leave warning, saved/refreshed/restored title and dates. Simulated failed save retained the edited caption and showed no success; retry succeeded. Extracted details step subsequently reopened correctly. |
| Poster / preview / 5–6 | Working. Browser uploaded the real portrait PNG, preserved alt text, rendered it in the same card in preview/confirmation and student detail, and retained it after navigation/refresh. Earlier square/landscape/replacement/reference evidence remains applicable; all poster tests reran. |
| Publish confirmation / 6 | Working. Browser validated saved content → published → persistent result sheet → management → student feed/detail at the same stable URL. Historical sample remains clearly ended. |
| Interactive feed / 7 | Working. New QA interest/save actions persisted and the original compact four-card feed remained intact. No invented friends or unsupported badges added. |
| Registration / 8 | Working local demo. Browser registration confirmation/reload passed. Rerun service tests cover eligibility, exact windows, uniqueness, final place/waitlist/promotion, cancellation and cancelled/ended rejection. Cross-device atomic capacity remains a future backend boundary. |
| Event questions / 9 | Working. Browser student asked → Isha replied → pinned answer. Feature service extraction retained direct permission/text/moderation tests; prior report/hide/delete/safe-render journeys remain recorded above. |
| Management / updates / 10 | Working. Browser published/managed/closed QA event and exercised new registration-status selector/empty results. Updates/notification/cancellation/archive service tests reran; prior browser time/venue notification and retained cancellation-history evidence remains recorded above. |
| Find company / 11 | Working local demo. After extraction, browser showed no names before consent, explicit opt-in, useful empty state and Leave list. Mutual acceptance/decline/block/ended checks reran in service tests; prior full two-user browser evidence remains above. |

### Phases 12–13: regression, visual and failure checks

- [x] **114/114 tests passed across five files**, including all original tests. Added malformed-record/duplicate checks, safe error-code checks, legacy preservation, additive optional-field migration, null input, unavailable/damaged IndexedDB, IST parsing and exact event-end cases. Tests use memory/fake IndexedDB and controlled time where date-sensitive.
- [x] Type check and Vite production build passed after the final code changes. No assertions disabled or features removed to pass checks. The legacy malformed-read expectation was strengthened to require an explicit error plus exact-byte preservation instead of expecting fresh seeds.
- [x] Browser crash simulation displayed the application recovery screen; Retry recovered the workspace and retained the new event. Read failure displayed retry/last-loaded-data banner; retry succeeded. Unknown direct route displayed Page not found with Home navigation.
- [x] Browser back/direct loading/refresh remain functional. Dialog heading focus, full-poster mobile containment and Escape dismissal passed.
- [x] 358px and 390px feed had no page-wide or main-scroll horizontal overflow. The editor also had no horizontal overflow at 390px. Desktop 1280px preserved the centred 358px app surface.
- [x] Visual evidence: `maintenance-feed-358.png`, `maintenance-editor-390.png`, `maintenance-desktop.png`, `maintenance-save-failure.png`, `maintenance-recovery.png` in the parent outputs directory.
- [x] Fresh normal-preview feed reload had no new console errors. Expected errors from deliberate failure simulations are identified separately; they are not suppressed.
- [x] Static import-graph audit: no cycles across 43 application TypeScript modules. `git diff --check` passed.
- [x] README and `docs/architecture.md`, `docs/flows.md`, `docs/debugging.md` match the final paths, storage, service boundaries, errors and demo limitations.
- [x] Browser QA mutations used labelled records only at `localhost:5180`. The normal `127.0.0.1` origin and hosted user data were not reset. Local preview remains running on port 5180.

### Limits and finishing gate

- No implementation blocker remains for the requested local-demo scope. Real authentication/server-enforced permissions, cross-device capacity/uniqueness/rate limiting, external delivery and transferable custom event links remain unimplemented integration boundaries, explicitly documented rather than claimed complete.
- Attendance, QR/biometrics/location checks, hour/credit changes, certificate approval, staff panels and payments remain deferred as requested.
- Native OS sharing was not sent to an external recipient; the existing copy-link fallback is the verified path.
- [x] Source helper committed/pushed the exact snapshot as `576804981c786e4c847764291e75da138ff29904`, packaged its matching static build and privately deployed it successfully.
- [x] Native publication returned `succeeded` at `https://campusevent-student-ssr.jovialpearl33.chatgpt.site`. Deployment: `appgdep_6af5512b7d648191921a7928a19ae9d2`; saved version: `appgprj_6af4b83706388191b1d10c491244082f~appgver_1aaa58c5e640819189bd6e3073f459bb`.
- [x] Sole-owner private access and tunnel bindings were preserved. No public publication occurred. This final deployment-outcome documentation is recorded locally after the pushed implementation snapshot.


## Booking calendar upgrade — 12 November 2026

- [x] Baseline 114 tests and type check passed; inspected existing fixed date array, fixture schedules, conflict logic, persistence and styles. Preserved prior deployment-outcome notes and existing data.
- [x] Replaced the five-date UI restriction with generated full dates, month/year heading, Previous/Next week, Today, horizontal scrolling and an accessible calendar sheet. Selected navigation/calendar date scrolls into view.
- [x] Single `BOOKING_RULES` configuration: 90 days ahead, IST, default venue hours/increments and optional per-venue overrides. Native picker bounds explain past/out-of-window restrictions. Today blocks elapsed times, including a millisecond after a start boundary; invalid calendar dates are rejected.
- [x] Venue/date-specific availability merges historical fixture dates only with matching local pending holds. Full/partial states derive from merged schedules, including adjacent holds. Venue-list availability labels/colours also derive from today's schedule.
- [x] Loading/error state removes old timetable blocks and disables submission; stale async results are ignored. Explicit availability retry passed in the browser. No mock delay or backend introduced.
- [x] Fully booked date remains selected, shows no available slots, hides Your event and disables request. Find next available date searches for the requested duration within the horizon, then shows a suggestion for explicit review/application. No-result explanation implemented and tested.
- [x] Valid times survive date changes. Invalid selections are visibly dashed/red, with inline time errors and matching alternatives. Required-name error remains separate from time validity. Submission is disabled for invalid/missing/stale/pending states.
- [x] Final save re-reads stored holds and current time; overlap checks permit adjacent bookings and reject duplicates. Failed writes retain inputs and never show successful confirmation. Existing schema/key, bookings, applications and dates remain unchanged.
- [x] Browser, isolated localhost: Next week selected Nov 19, Previous week returned Nov 12; saved ANA request on Nov 19 2026, 4–8 PM. After refresh, request sheet retained venue/full date/time and all previous requests, including original ECE Nov 17.
- [x] Browser: selected fully booked Nov 16, no selection block, request disabled. Suggested Nov 17, 9 AM–1 PM applied to timetable without submitting. Calendar jumped to Jan 1/Dec 31; next arrow crossed to Jan 7; selected date remained visible. Out-of-horizon input disabled Select date with an explanation. Today and elapsed-time disabled options verified.
- [x] Browser: native horizontal scroll gesture changed the date strip scroll position. Keyboard Escape restored focus to Edit start time. 358px/390px/1280px had no horizontal page/main overflow. Sticky submission stayed inside the surface; no navigation covered controls.
- [x] Browser: failed availability removed all schedule blocks and disabled request; Retry availability recovered. Failed save showed no confirmation, kept name/date/time, and a retry saved exactly one request. All QA mutations remained on localhost; normal-preview/hosted records were not reset.
- [x] **138 tests passed across 6 files**. New 24-case coverage includes navigation/calendar dates, month/year/February/leap boundaries, window edges, elapsed-time precision, per-venue hours, isolation, adjacent/full/partial schedules, next-slot/no-result search, duplicate/save failure and preservation of old records. Original date tests now use controlled time.
- [x] Type check, production build and import-cycle/whitespace review completed. Original unknown-date test was updated to test an out-of-window date under the new rules; its assertion now checks the specific 90-day message. No assertions disabled.
- [x] Documentation: new `docs/booking.md`; README, architecture, flows and debugging guide updated. Evidence: `booking-calendar-358.png`, `booking-fully-booked-358.png`, `booking-calendar-390.png`, `booking-calendar-desktop.png` in parent outputs.
- [x] Clean normal-preview direct route/reload produced no new console errors. Local preview remains on port 5180. No attendance, staff panels or unrelated features added.
- [x] Source helper pushed booking snapshot `f6225d0560988496888cfe2005eda11ff0565079` with its matching static build archive. Native private deployment returned **succeeded** at `https://campusevent-student-ssr.jovialpearl33.chatgpt.site`.
- [x] Deployment `appgdep_6af5577a7a248191871eab689172a78b`; saved version `appgprj_6af4b83706388191b1d10c491244082f~appgver_83b44f40f9cc8191916ff0021301b6db`. Owner-only access/tunnel settings unchanged. This outcome note is recorded locally after the pushed implementation snapshot.

Limit: local demo holds are not shared or atomic venue reservations across devices/tabs. A server-backed availability/booking operation remains a future integration boundary, not claimed by this change.


## Shared-account pilot — 13 November 2026

This entry supersedes the earlier local-only integration limits. Previous evidence and deployment notes remain intact.

- [x] Audited the React/service/storage/deployment structure and existing 138-test baseline. Preserved original browser data and compact approved design.
- [x] Inspected Sites runtime, storage and identity contracts; selected its supported Worker/D1/R2/ChatGPT sign-in architecture. No purchased service, second auth provider or audience change.
- [x] Added college-scoped schema, foreign keys, indexes, schema-only versioned migrations, isolated seeds and guarded atomic writes with mutation receipts/audit records. No request-side DDL or destructive production migration.
- [x] Integrated trusted Sites visitor headers, exact-invitation admission, student-only enrolment, disabled-member rejection and server-loaded club roles. Public self-promotion is unavailable. Controlled setup requires a known authenticated user ID/email and active college membership.
- [x] Connected publishing, feeds/details, interests/saves/follows, registration/waitlisting, questions/replies/moderation, updates/notifications, registrant management, company consent/connections and booking operations to shared API adapters. Added timeout/error/retry handling, bounded pages, protected projections and per-tab editor recovery. No silent local fallback.
- [x] Added R2 poster uploads/read/retirement with permission, MIME/decode/size/pixel checks, safe IDs, retry receipts and reference-race protection. Staged failures clean only their own object; uncertain orphans are retained for operator review.
- [x] Concurrent final-place and overlap checks pass against real SQLite transactions. Cancellation/promotion and retry receipts share atomic commits. Capacity reductions below commitments are refused without removing registrations. Booking expiry/IST/server time/adjacency/ownership remain authoritative on the server; requests remain pending.
- [x] `/demo/` preserves original localStorage/IndexedDB data, role switch, sample events, seeded hours/shift/certificates. No demo import or privilege migration is performed.
- [x] Local browser, independent host cookies: lead created an event, uploaded the supplied image and published; student saw event/poster, followed, saved, registered and asked; lead saw registration/question and replied/posted an update; student saw reply/update and retained follow/save/registration after sign-out/sign-in. These are **simulated development identities**, not real provider verification.
- [x] Local browser: student's pending hold appeared anonymously in the organiser session; overlap displayed an actionable error and disabled submission. Server tests cover conflicting concurrent submits, adjacency, expiry and another user's cancellation rejection.
- [x] Mobile 390×844 and desktop 1280×900 preserved compact poster/details layout and navigation. Evidence in parent outputs: `campusevent-shared-mobile.jpg`, `campusevent-shared-desktop.jpg`. `/demo/` still displayed Asha and original labelled TechFest records. The one captured Vite websocket warning predated the restarted preview; no application crash was observed.
- [x] 161 tests passed across 8 files, including 20 shared-server tests, an actual HTTP listener/SQLite test, original service/booking/IndexedDB tests, permissions, invitation/revocation, consent, uploads, failure rollback, capacity, waitlists and notifications. Type checks passed. Built Worker smoke checks passed for assets, routing, sessions, permissions and persistent writes. Final release checks are recorded below.
- [x] README, architecture, debugging, controlled pilot setup, mode-specific older docs and safe environment example updated. Internal aggregate reads/college serialization are documented as a small-pilot scaling limitation.
- [x] Production runtime configuration contains the supplied AIT invitation, The BigO, Sahitya, Nature watch and 120-minute pending hold expiry. No college domain, real lead, venue hours or verified academic year was guessed.
- [x] Real hosted sign-in and college-account admission verified: signed out, reached the Sites gate, chose the supplied college account through the actual provider, and returned to the AIT shared feed. Hosted DB confirms one active college member and zero club lead assignments.
- [ ] Real two-user hosted flow: not yet verified. Existing Site audience is still owner-only; no second viewer or real lead assignment is provided.
- [ ] Real-college booking verification: actual venue/resource configuration is missing.
- [x] First shared private release succeeded from pushed source `40a0c3b72d47c88b90a22e0ccd57bd14ab9a3b3d`; all 26 application tables are present in hosted D1 and the three supplied clubs are present. Deployment `appgdep_6af6a1a8643c81918a4af56f7a5a2d74`, version `appgprj_6af4b83706388191b1d10c491244082f~appgver_1716687466ec8191941b02bbe49f3c9a`. Native access read confirms one allowed owner account. The initial expired source credential was renewed through the supported workflow; no credential expiry was altered and no bypass token was used.

Deferred as requested: attendance, biometrics/QR, staff approval screens/decisions, payments, verified hours/credits/certificate issuance, emails and push delivery. Local browser checks and SQLite/bundle tests do not make the app production-ready or verify Cloudflare D1/R2.

- [x] Hosted-log review found repeated missing-favicon 404s. Added the app SVG icon and legacy icon redirect. Added the configured club list to the empty shared feed so an invited student can see/follow real clubs before the first publication; no sample events are imported. Release polish validation/publication recorded below.

- [x] Added client request tests for uncertain writes retaining their original key, committed writes retaining keys until refresh acknowledgement, and expired HTML authentication gates becoming explicit recoverable sign-in state. All 161 tests and both type checks passed before final packaging.


### Final private release and verified limits

- [x] Final pushed source: `a8c19695ff7ba87036f779d6a942df4c48a7870b`. Matching Worker archive privately deployed successfully at `https://campusevent-student-ssr.jovialpearl33.chatgpt.site`.
- [x] Deployment: `appgdep_6af6a3fa45648191afcd2c17a354c761`. Saved version: `appgprj_6af4b83706388191b1d10c491244082f~appgver_5e73e036df40819199e1461472aabb20`. Runtime revision 1, original owner-only audience preserved.
- [x] Final 161 tests across 8 files passed; frontend/server type checks, production build, built Worker smoke and whitespace checks passed. Original 138 tests retained. Browser polish verified on the actual deployed release.
- [x] Real provider sign-out/sign-in succeeded with the supplied account; server-scoped AIT college membership is active and the three clubs are present. Hosted club membership table has zero lead assignments, as intended.
- [x] Real authenticated follow write succeeded and survived a full reload, exercising same-origin CSRF, server role context and guarded D1 commit. Restored the account's initial unfollowed preference through the UI. No sample events, real venue holds or destructive tests were created in production.
- [x] Final mobile hosted screenshot: `campusevent-hosted-pilot.jpg` in parent outputs; earlier shared-event screenshots are explicitly local two-account test evidence. No local test sign-in controls are in the deployed Worker.
- [ ] Full two-user **hosted** publishing/registration/poster transfer remains unverified: no initial real lead or second authorised Site viewer was supplied. Actual college venue configuration is also missing. These are setup/verification gates, not simulated as completed. R2 transfer across real accounts remains unverified.
- [x] Source, migration/recovery/role setup instructions and environment example are reviewable. This post-deployment outcome note is local documentation following the pushed implementation snapshot; it is included in the final source ZIP.


## Milestone A — UI freeze and gap audit (13 November 2026)

- [x] Stopped at Milestone A; no Milestone B screen, role migration, approval decision or deployment started. Preserved existing uncommitted release notes.
- [x] Captured all four original demo screens before edits at verified CSS/image sizes 358×844 and 390×844; used the same account/date/scroll positions for the eight post-documentation captures. Raw evidence: parent `milestone-a/baseline/` and `milestone-a/after/`.
- [x] Re-ran typecheck (exit 0), production build (exit 0), 161 tests in 8 files (exit 0) and built Worker smoke (exit 0). Exact stdout/stderr is preserved in `milestone-a/*.log` and `milestone-a/REPORT.md`; the smoke's deliberate 403 is not suppressed.
- [x] Extracted existing palette, font, radii, spacing, sizing and icon rules into `docs/ui-freeze.md`. No new visual language or product CSS/source was introduced. Hash check: 98 tracked product files, zero changes.
- [x] Read hosted access and D1 evidence: one allowed account, one authenticated user/active college member; zero club memberships, real venues/bookings/events/assets. Existing hosted student feed loads at 390px. No audience, runtime configuration, role or data changes made.
- [ ] Hosted two-user + poster journey remains **not run**: no named/assigned lead and no second independently authorised hosted account/session. Local simulations are not counted.
- [x] Documented the supported server-controlled initial club-lead assignment and verification/revocation procedure. See `docs/staff-role-boundary.md` and `docs/pilot-setup.md`.
- [ ] Working staff-role assignment remains unavailable: existing server/schema accept lead/member only. Documented the exact unsupported boundary and future controlled onboarding requirements without pretending staff grants work or implementing Milestone B.
- [x] Read-only browser flows: four-screen navigation; Book/Slot/Volunteer direct link, refresh and Back to Home at 390px; no writes submitted. Captured local/hosted console queries returned no errors or warnings.
- [x] Book's final request card is reachable above bottom navigation after scrolling: 11px clearance at 390px. No fix applied.
- [x] Pixel-level comparison performed without masks/tolerance: seven pairs byte-identical; Home at 358px has 78 changed pixels out of 302152, maximum channel delta 17. Two repeated captures each have 123 changed pixels relative to the preserved baseline. Evidence and difference-detail image retained. Source hashes are unchanged; capture/rasterisation variance is only an inference.
- [ ] Do not mark the entire eight-pair freeze as zero-diff: the Home 358px capture difference remains unresolved. No source/UI change exists to revert.
- [x] Proposed visual changes are listed, not applied: disabled Event ended appearance; existing 40–41px controls versus desired 44px targets. Staff reference attachments were not applied to the student shell.

Report, screenshots, exact command output, pixel comparison, viewport metadata and blockers: `outputs/milestone-a/REPORT.md`. The milestone ends here with the listed verification/setup gaps; do not begin Milestone B automatically.

## Demo-first student review — 13 November 2026

- [x] Explicit latest request supersedes Milestone A's visual freeze only for this demo-review change. Prior notes and evidence retained; staff panels remain out of scope.
- [x] Single `src/config/reviewEntry.ts` setting redirects only bare GET/HEAD to `/demo/`, non-cacheable; Vite and deployed Worker use the same choice. API/auth/callback/shared deep links are excluded.
- [x] Restored original compact TechFest/Robotics/E-Cell demo cards and compact demo label with existing tokens/classes. Historical Srujana remains available after the original posts; extended actions remain on event details. Book, 90-day calendar and Volunteer samples retained.
- [x] Fresh demos receive usable relative dates and a sample hold once; existing demo bytes/edits/actions are preserved on refresh. Added storage-failure, corruption-preservation and year-boundary tests.
- [x] 176 tests across 10 files, frontend/server typecheck, production build and built Worker smoke passed. Existing feed order assertions were updated to the requested original-posts-first ordering, with all filtering/history/action assertions retained.
- [x] Separate fresh local origin at bare `http://127.0.0.1:5182/` redirected to populated `/demo/`. Registered TechFest, applied to Robotics, booked Main Auditorium next week (20 Nov 2026, 4–8 PM), opened Volunteer, refreshed and used Back. Home retained Registered/Applied and Book retained the request. No console errors/warnings in the captured query.
- [x] Private deployment succeeded from pushed source `f722f881e2c372ce416d9ed50cb505d93d3fd009`. Deployment `appgdep_6af89de4b308819182211e6e3af72c83`; saved version `appgprj_6af4b83706388191b1d10c491244082f~appgver_aeded931024c8191a66f1e485c6b49f9`. The one-account owner-private audience was preserved.
- [x] Fresh Brave private window started at the bare deployed HTTPS URL. After real provider sign-in completed by the user, landed at populated `/demo/`. Fresh dates were 16/19/21 November. Registered TechFest (86→87), applied to Robotics (3→4), requested Main Auditorium on 21 November 2026, 4–8 PM, and saw the explicit device-local pending confirmation. Opened Volunteer, refreshed and used Back; retained the pending request. Home retained Registered/Applied. No reset or shared write was used.
- [x] Read-only before/after comparison: all rows identical in audit_records (2), mutations (2), events (0), registrations (0), volunteer_applications (0), booking_requests (0), poster_assets (0); every result was a complete page. This is scoped evidence, not a claim about unobserved infrastructure.
- [x] Four actual deployed screens captured at both 358×844 and 390×844, image dimensions checked. Home 390 is the fresh private-session screenshot, normalised from its 2× native capture. The other captures use the existing authenticated in-app browser demo without resetting its older data. Its Home 358 intentionally retains an ended older TechFest and prior application. Exact provenance is in the report.
- [x] Eight DOM viewport checks report no horizontal page/main overflow; hosted in-app console query returned no warnings/errors. Native Brave console review was not completed; do not claim that separate console checked.
- [x] Compared rendered captures beside the supplied raster reference. Restored compact Home cards, original margins/card padding/heading tokens/buttons/navigation; retained prior calendar controls and explicit sample labels. Raw pixel comparisons against Milestone A are non-zero and recorded; changed toolbar, content/date/state, browser capture differences mean they are not zero-diff freeze evidence.
- [x] Final recorded checks on 14 November: 176 tests / 10 files, both type checks, production build and built Worker smoke exit 0. Exact output in parent `demo-review/*.log`. Deliberate permission-denied smoke output retained.
- [x] Proposed visual changes only, not applied: Book's dark amber availability label has poor contrast; Book request card needs scrolling above navigation; ended-event button remains visually active despite being disabled. No student visual changes were made during final verification.
- [x] Report and four 390px review screenshots: parent `demo-review/REPORT.md` and `student-screens-390.png`. Staff panels remain untouched. Post-deployment evidence documentation is local; deployed product source is the pushed snapshot above.

## Milestone B / M1 — simulated workspace (15 November 2026)

- [x] Inspected checkout, source registration, service/storage/network adapters and current private access. Preserved prior uncommitted deployment evidence. Baseline: 176 tests / 10 files, typecheck, production build and Worker smoke passed.
- [x] Captured four student screens at 358/390 before product edits on a new isolated origin. Registered and applied via UI before capture. Fixed QA clock 2026-11-14T10:00Z; QA clock code lives outside the repository/deployment.
- [x] Workspace: existing toolbar label becomes an accessible link with unchanged appearance. Native “Simulated role” selector contains all eight requested roles. Student/member retain student access; member displays existing IEEE affiliation; lead opens the real local IEEE dashboard and editor.
- [x] Staff previews: Faculty first-review sample, HOD chain-specific explanation, Resource admin final-review/calendar example, Department reviewer unverified evidence example, Super admin versioned-chain example. Every screen labels its sample and returns to the workspace. No decisions, staff grants or chain edits are exposed.
- [x] One atomic, versioned envelope in the existing demo user key persists selection and the original student identity. Existing plain user IDs work. Role switches do not rewrite event/booking/poster/action storage. Failed writes do not notify success; invalid envelopes are preserved. Shared service instances use server records and ignore demo envelopes.
- [x] Typed pending queue/details/history/decision/error and concise shift/evidence/notification/audit contracts. No future staff service is represented as implemented. Existing domain types are reused.
- [x] Availability demo/shared adapters use one contract. Same four tests run on both: free slot, held interval, adjacent endpoints, unavailable service. Real side uses the existing request transport, HTTP API and isolated migrated SQLite. Typed storage failures retained. Query role spoofing cannot alter server membership; staff endpoint is absent.
- [x] Existing listener cleanup was already fixed. Extracted the mounted subscription and verified cleanup/remount produces exactly one refresh per event and zero after final cleanup, for storage and community-change events.
- [x] Moved editor session recovery and bundled sample network loading into services. No direct network/storage calls remain in the touched workspace/editor screens. Recovery failure retains open input.
- [x] Local journey from bare URL: populated Home, toolbar workspace, lead dashboard, create/edit/save/reload draft, Faculty, refresh, workspace, HOD via keyboard, Back, remaining staff previews, member affiliation and Student. Registered (87) / Applied (4 of 5) persist after role switches and reload.
- [x] Keyboard: Enter on toolbar link; Space/Down/Return changed the native selector from Faculty to HOD; Tab/Enter opened the preview with visible focus. At 358/390/1280, page/main had no horizontal overflow and exercised 44px selector/actions stayed clear of navigation.
- [x] Final before/after pairs additionally use retained M0 and M1 compiled assets with identical current saved records (including the new draft), clock, Registered/Applied state, date selection, viewport and origin. All eight decoded comparisons are zero-diff. Historical Home 358px 78-pixel variation not reproduced, not claimed fixed. Initial pre-edit files also retained.
- [x] Final 196 tests / 14 files, frontend/server typecheck, production build, Worker smoke and whitespace checks pass. No tests weakened. Initial contract fixture isolation and original storage-error-code regression were fixed before this result.
- [x] `docs/architecture.md` updated and `docs/backend-must-enforce.md` added. Evidence: parent `milestone-b/`.
- [x] Private deployment succeeded: source `32a61ff74816901beaed5cdf2353f72a837495d0`, deployment `appgdep_6af8ac59248c819188abdc3e25dc09e5`, version `appgprj_6af4b83706388191b1d10c491244082f~appgver_f3c736438bc08191bfef130fedc03e3f`. One-account owner-private access and runtime revision 1 retained.
- [x] Deployed bare URL landed at populated `/demo/`; toolbar opened `/demo/workspace`. In the existing authenticated browser, registered Alumni Talk as Asha, selected lead, created/saved/reloaded “M1 hosted demo review draft”, opened Faculty/HOD, refreshed/used Back and returned to Student. Alumni registration remained Registered after reload; selector remained Student. Console query returned no warnings/errors.
- [x] All 26 hosted application tables compared row-for-row before deployment/journey and after; every complete page is identical, including mutations/audit, registrations, bookings and club assignments. Demo role actions produced no observed shared writes.
- [x] Independent fresh demo storage at a second local origin also passed bare URL → Home/register → workspace → lead/existing editor → Faculty → HOD → Student/reload, with registration retained and clean console. New private-provider authentication was not repeated for M1; hosted verification reused the signed-in session.
- [x] Three actual deployed 390×844 screenshots: parent `milestone-b/hosted/`. Controlled student before/after captures, zero-diff JSON, layout/keyboard evidence and full report are in parent `milestone-b/`. Outcome documentation was added locally after the pushed/deployed snapshot; product source did not change.

M1 stops at reviewable simulation. Actual staff decisions, staff assignment, approval-chain edits, attendance/credit and hosted two-user publishing remain unimplemented/unverified for subsequent milestones.


## Milestone C / M2 — booking approval journey

- [x] Actual baseline: 196 tests / 14 files, typecheck, production build and Worker smoke passed before edits. M1 deployed source inspected; original migrations preserved.
- [x] Club details → existing 90-day picker → held request with copied/versioned chain → tracker/details/history. Local roles are distinct people and retain actions across switches/refresh.
- [x] Faculty/HOD assigned-step queues, decline reason validation, history, stale/repeated decisions and terminal expiry/cancellation. HOD never receives the two-step seminar chain.
- [x] Assigned resource week calendar and mobile day list; final confirmation, official blocks, affected-booking disclosure and atomic priority override with reason/audit/club notice.
- [x] Super chain editor: validation, reorder/add/remove, plain-language preview, versioned new requests; yesterday's request keeps original snapshot.
- [x] Demo isolation, original student actions and published TechFest preserved. Separate workflow storage; zero HTTP calls in actual demo facade mutation test.
- [x] Additive 0003 migration, server-derived actor/scopes, college CAS and stable retry receipts; INSERT/UPDATE overlap guards, confirmed lifetime, adjacent endpoints, immutable audits and atomic rollback tests.
- [x] Local real HTTP/SQLite permission, concurrency, retry and failure-injection tests. Final 228 tests / 17 files; frontend/server typecheck, production build and Worker smoke passed. Worker smoke includes all new route assets and scheduled hook.
- [x] Browser: full auditorium and seminar journeys, decline, expiry, cancellation, override and version edit exercised. Confirmed auditorium remains confirmed beyond original deadline. Evidence/screenshots in parent `milestone-c/`.
- [x] Matched student layout at 358/390: all eight decoded screenshot pairs zero-diff on identical current data/action state/clock and free date 30 Nov. Separate 23 Nov comparison has 365 changed pixels per width because adjacent 22 Nov correctly changes free→partly after M2 confirmation. No student layout change applied; historical 358 Home variation not reproduced.
- [x] Architecture, debugging guide and backend-enforcement register updated.
- [x] Private M2 deployment succeeded: source `6d206b6813b182f3e0aefe981a291d25c63a4493`, deployment `appgdep_6af95c0775e48191a193654c876d861f`, version `appgprj_6af4b83706388191b1d10c491244082f~appgver_521acd5ffba88191904a9fc8c5489a16`; audience and runtime revision 1 retained. Hosted bare URL, lead submission, Faculty/HOD/Resource confirmation, tracker reload, calendar/editor, direct link/Back, student Applied persistence and clean console exercised. All 26 previous hosted table pages unchanged; five new tables empty. A named auditorium request remains pending its first Faculty decision. Four actual deployed 390px captures plus wide calendar/editor are in parent `milestone-c/hosted/`. New private-provider sign-in not repeated. Adapter fetch-spy verifies zero demo HTTP; no separate hosted Network HAR captured.
- [ ] Real staff/venue setup and hosted multi-account decisions: pending exact accounts and venue details. No live roles guessed.
- [ ] Hosted cron wiring/unattended reminder creation: not configured or verified. SQL expiry releases capacity without queue access; read-time maintenance and scheduled handler tested.

Stop at M2. Event draft/publication linkage and attendance remain deferred. Retain confirmed bookings for Milestone D.


## Staff visual restyle (after M2)

- [x] Read attached visual-only prompt; retained services, data fixtures, permissions, registered routes and all test sources unchanged. Student base/community styles untouched; new CSS is staff-scoped.
- [x] Staff role bottom navigation, compact workspace link and floating demo-clock drawer; request cards and native modal decision sheet; venue/date chips and mobile timeline; override sheet; desktop/stacked chain editor. Existing controls/validation/command payloads retained.
- [x] Department reviewer preview restyled with its existing unverified-evidence copy. No invented attendance scores, credit decisions, verification queue or new routes.
- [x] Before/after staff captures at 358/390 plus Resource/Super at 1280; actual local approvals, validation, override, keyboard focus and chain preview exercised. Final 228 tests / 17 files, typecheck, build and Worker smoke pass. No test changed.
- [x] Eight controlled student pairs are zero-diff. Original Home 358 comparison had 401 changed pixels; that exact difference reproduces between two unchanged M2 captures. A repeated unchanged M2 image matches the restyled image exactly. Original/repeated evidence retained; raster-capture cause not claimed fixed.
- [x] Private visual release succeeded: source `b2ddc8c04c981558d71cdb1bbd5e3d9953988246`, deployment `appgdep_6af96c8817308191a3815299f38b392a`, version `appgprj_6af4b83706388191b1d10c491244082f~appgver_4ed06a1820108191b398bee6834f3f62`. Existing access/runtime revision retained. Deployed bare entry, six role views, decision refresh/Escape, override preview/cancel and Student Applied persistence/Back verified; clean console and no horizontal overflow. Final hosted captures at all requested widths are in parent `staff-restyle/hosted/`; detailed before/after report and limits in `staff-restyle/REPORT.md`. No hosted decision or override submitted.


## M3 — confirmed booking to event

- [x] Actual baseline: 228 tests / 17 files, typecheck, production build and Worker smoke passed. Captured 8 student and 14 staff/sheet baseline images at 358/390 before implementation.
- [x] Confirmed booking atomically creates one club-owned prefilled draft. Unique index/CAS/idempotency and reserved IDs prevent duplicates. Pending/declined/cancelled/expired requests create none. Existing unrelated rows remain unchanged.
- [x] Confirmed club booking exposes Publish event in the existing editor. Linked place/time is read-only; venue capacity and current confirmation are enforced server-side, including receipt replay. Existing poster/alt/entry/contact/registration/preview/recovery/unsaved-warning flows reused.
- [x] Cancellation/override/expiry before event end preserves registrations, sets Venue changed, blocks new registrations and notifies users once. Shared badges derive from actual booking columns; no client flag.
- [x] Isolated HTTP/SQLite tests cover ownership/college boundaries, capacity, concurrent final decisions, unique linking, stale publication receipts, SQL guards, event/notice rollback, legacy row preservation and reminder job scope/deduplication. Final local suite: 248 tests / 20 files; typecheck, production build and Worker smoke pass. No test weakened.
- [x] Local 390px journey: bare demo → lead request → Faculty/HOD/Resource → generated draft → saved/reloaded editor and unsaved warning → sample poster upload/preview → publish → Asha registers → priority override → Venue changed, preserved registration, one notification and blocked new identity. Direct link, refresh and Back checked; clean console. Native file picker unverified due browser automation limitation.
- [x] Frozen staff pages unchanged pixel-for-pixel; decision/override sheets differ only by removed resize handles (124 / 123 pixels per width). Student initial 358 Home has the known 401-pixel capture variance; repeated unchanged prior-build controls match the new capture exactly. All other student pairs zero-diff. Original and control evidence retained. Publish event CTA and linked event badges/state are the requested functional additions.
- [x] Manual reminder CLI ran against an isolated migrated database. Maintenance-only owner principal configured for hosted use; no staff grants.
- [x] Initial private M3 deployment succeeded (`e12ce96a6f3785b794c236603d4b95fa34ec60fb`, deployment `appgdep_6af9bfcb19948191bb281901dba5fba4`, runtime revision 2). Hosted bare entry and full demo request → three approvals → draft/save/reload/sample poster/preview/publish → registration/refresh → override → preserved registration, one notice and blocked second identity exercised. All 31 pre-existing hosted table pages remain identical; additive maintenance_runs is empty. Follow-up notice layout correction and final release evidence are in parent milestone-d/REPORT.md.
- [ ] Live MCP writer/readback and unattended cloud task: Site reports MCP-ready and the CampusEvent plugin is already installed, but neither reminder tool is exposed in this chat. The official install helper reports already_installed; fresh tool discovery returns neither tool. New chat or Plugins → Personal → Created by you → CampusEvent → Connect is required to exercise authenticated cloud access. No cloud schedule created and no unattended run claimed. Manual job ran locally; Worker MCP authorization/write/readback smoke passes locally.
- [ ] Hosted real staff journey: no club lead, Faculty, HOD, Resource admin, Super admin or Department reviewer assignments exist; real staff emails/venue configuration and a second real account are missing.

Stop at M3. Attendance, credit review and outbound messages remain deferred. docs/backend-must-enforce.md remains unchanged.


## Scale milestone — 8 December 2026, local evidence / cutover blocked

- [x] Read current repo/M3 handoff and new scope; no M4 implementation.
- [x] Baseline: typecheck, 248 tests, production build and Worker smoke (logs under `../scale-milestone/*-baseline.log`).
- [x] Current-provider ADR with official dated citations; recommend managed Mumbai Postgres, retain D1 until verified cutover.
- [x] Node Postgres adapter, prepared/batch compatibility and native hot-data port. Existing suite now exercises real async Postgres service calls; synchronous bridge only for fixtures/assertions.
- [x] Container Postgres 17.7, 259 passing tests; SQLite 254 passing + 5 added native-only cases skipped. Typecheck, build, Worker smoke, audit (0 vulnerabilities), Drizzle schema-drift check pass.
- [x] Database overlap exclusion/adjacency, FKs, one registration/user/event, one event/booking, atomic inventory/queue, auditable decisions and legacy-hold preservation tested.
- [x] Native bounded/keyset feed/availability/club/staff/registration/notification repositories; bounded frozen session read model; permission failures stay visible.
- [x] 500 competing DB slot submissions → one winner. 5,000 registration promises / 200 seats → 200 + 4,800, retry/promotion checks pass (pool 50, not 5,000 DB connections).
- [x] Outbox venue-change request 5.73ms; 5,000 unique notifications once in 256.07ms; bulk batches, historical audience, concurrent-worker/cancel-after-enqueue test.
- [x] Indexed resumable reminders and expiry; 5,000 due holds in 682ms (100k) / 757ms (500k); batch idempotency test.
- [x] Public epoch/TTL cache, atomic hashed user/IP limits, streamed size limits, safe logs, API/Worker request IDs, opt-in poster variants with ownership/rollback/16-bit/alpha tests.
- [x] 100k and 500k populations, 50 in-flight calls, 1,000 samples/operation: all declared local p95/p99/error thresholds pass. Raw results/EXPLAIN plans retained.
- [x] 1,000 real-handler isolation requests at concurrency 50 on 500k seed: 0 leaks, expected 200/403/404 only, no registration change.
- [x] Synthetic offline D1-compatible export/dry-run/apply with counts/SHA-256 in native fixtures; nonempty target rejection/transactional checks. No hosted export/import.
- [x] Backup/restore into a separate synthetic DB, all counts/checksums matched; expand/contract probe with 63,999 old-reader requests, 0 errors. Not a production zero-downtime guarantee.
- [x] Eight before/after screenshots at 358/390×844, fixed clock/records/action state. Seven exact; Home358 401 changed pixels (0.133%, max channel delta12), no frontend source/CSS edit. All diff PNGs under `../scale-milestone/diff/`.
- [x] Architecture, backend enforcement, debugging, pilot setup, scale docs/runbook and status report updated.
- [ ] **BLOCKED:** existing Sites project returns 404/project_not_found; no source push/version/deployment or private-access reconfiguration.
- [ ] **BLOCKED:** managed database credentials/account and approved authenticated runtime/connector; hosted staging/India latency/real two-user/cutover checks.
- [ ] **NOT RUN:** hosted CI (workflow written), dashboards/alert delivery and minute-based hosted jobs; production backup/restore and poster object transfer.
- [ ] **NOT AUTHORISED/RUN:** real hosted D1→Postgres migration; requires explicit owner go-ahead, backup and write-freeze/delta rollback review.
- [ ] **REMAINING COMPATIBILITY WORK:** old D1/community snapshot writers and broader notification fan-out; frozen staff/session pagination/client limits and cold/full-HTTP load beyond current service measurements. Keep college revision protection until retired. Do not claim every aggregate caller removed.
- [ ] **NOT PROVEN:** hosted Tier2 capacity, Tier3 production traffic, network/device latency, sustained soak, current D1 throughput baseline. No paid plan created, no outbound delivery, no M4.

## Compatibility retirement / constrained-pool milestone — 8 December 2026

- [x] Read prior scale docs/report and run baseline: SQLite254pass/5native skips, PG259pass, typecheck/build/Worker smoke.
- [x] Enumerate every old aggregate runtime caller; scoped replacements and retained exceptions in `docs/compatibility-retirement.md`. Aggregate oracle code is test-only; Worker rejects testing/pg imports.
- [x] Keyset request/detail/directory streams; no silent100-record staff cap. Tested250requests,251venues and151staff; invalid offsets/cursors fail visibly.
- [x] Large-fixture query/returned-row bounds on both engines: maximum41statements,715returned rows,101largest result. These do not count every internal index row visited or D1 billed rows.
- [x] Transactional outbox for specified update/lifecycle/venue fan-outs and bulk promotions; lease/concurrent worker, failure rollback/retry, historical audience,205promotions and cancellation tested.
- [x] Pending pre-007 PG job migration preserves3recipients including one prior notice. No hosted data/migration touched.
- [x] Common expiry has one canonical audit/notice per engine; college-scoped MCP reminder does not invoke global cron or alter another college.
- [x] Final suites: SQLite266pass/6native-only skips; PG272pass; typecheck, build, Worker smoke; audit0production vulnerabilities; schema generation reports no change.
- [x]100k/500k adapter load and correctness repeated; comparison and raw outputs in the retirement report.
- [x] HTTP5000-registration burst: 5000initial200s in8.95s, final200registered/4800waitlisted, no retries/duplicates. First failed burst retained and reported; cold production capacity unproven.
- [x] PgBouncer max5 exhaustion:20typed503s within2.25s, queued clients observed, successful recovery. No unbounded wait.
- [x] Sustained1800.08seconds at20offered requests/s:36001requests/all200,0missed; mixed minute p95 22.75–52.09ms; conservative five-minute drift bound1.20×; app RSS145.36MiB max, gateway growth1.83MiB after minute5. Thirty recycles/34generations; this does not prove a30-minute-lived process leak-free. Separate client read/write quantiles were not retained; handler p95 read47.35ms/write20.35ms.
- [x] UI noise measurement: same-build Home358 pair0pixels. Replayed preserved baseline at correct844height after two original captures were775high; originals retained.
- [ ] Full pixel-identical UI freeze: seven pairs0pixels; Home358still401pixels/max12, above0noise floor; unresolved, no visual fix applied.
- [x] Sites diagnosis read-only: retained ID not found; editable list empty; private DNS/TLS/HEAD gate401, authenticated app unverified.
- [x] Host choices/cost estimates and exact all-BLOCKED staging checklist documented. No hosting, audience, billing or provisioning change.
- [ ] BLOCKED: owning Sites account/workspace/access, chosen hosting/budget/region, secret provisioning, production identity/IP bridge, runtime/bucket/jobs/alerts and real hosted acceptance.

Stop at this milestone. M4 volunteering, attendance and Android packaging remain outside scope.

## 9 December — NAT and contention follow-up

- [x] Read compatibility retirement/scale/staging evidence; preserved the pre-change source archive and prior dirty checkout. No hosted mutation, account purchase, real data, UI/CSS edit, M4, attendance or Android work.
- [x] Home358 original401-pixel mask located; identical mask reproduced A/B in one unchanged client build with loaded fonts, equal153-node rectangles/styles, and zero scroll. Four chronological committed builds rebuilt with their lockfiles and captured. No introducing commit found: all later scale work is uncommitted and the rendering variant predates it.
- [x] All eight final UI captures retained with matched clock/state; seven pairs0pixels, Book390107pixels confined to calendar-icon edge. Invalid viewport-transition controls retained but excluded. See the report for exact limits.
- [x] HTTP one-IP50/5,000-account policy comparisons on fresh synthetic schemas; user-scoped quotas and protected unauthenticated campus ceiling implemented/tested.
- [x] Single-college1,000-operation HTTP comparisons at50/200/500 concurrency; scoped event/actor guard removes measured revision retries, while high-concurrency latency still fails reference targets. Compatibility revision/cache locks remain.
- [x] SQLite268pass/9native-only skips; Postgres277pass; typecheck/build/Worker smoke/audit; synthetic5,000-registration/capacity/overlap/fan-out correctness exercised. Raw command output retained.
- [ ] Hosted CI — BLOCKED: no Git remote, tracked workflow or dispatch-capable credential/tool. No push or hosting change.

Evidence: `../CampusEvent-NAT-Contention-Report-2026-12-09.md`, `../nat-contention-milestone/`, [rate policy](docs/rate-policy.md), [guard boundary](docs/scoped-community-guard.md), [declared load model](docs/nat-contention-evidence.md), [CI setup](docs/ci-readiness.md). Sustained-run result is recorded in the report after the full window; an intermediate progress message is not an acceptance result.

- [x] Full900.054s/50rps HTTP+PgBouncer sustained run:45,001retained unique samples,45,001×200,0misses/errors/retries; exact pooled4.09/61.83/81.95ms p50/p95/p99. Persistent app RSSmax167.95MiB. Last5min/first5min p95 drift1.383× remains reported. No hosted capacity claim.


## M4 real volunteering and history reconstruction — 9 December 2026

- [x] Preserve source archive/patch; reconstruct four buildable scale/retirement/NAT/docs commits. Original 233-file tree compared against backups, with intentional .gitignore/docs additions recorded; no push. Workflow committed and local dry run exercised. Git owner setup documented.
- [x] Shared-only additive recruitment schema, owning-lead services, strict server identity, event/student guards, unique applications, capacity and accepted scheduling overlap constraints on both engines. Audit/receipt/outbox atomicity and keyset bounds tested.
- [x] Shared lead call editor/applicant review; real student lime cards, apply/withdraw/event detail/hub. Hours0, points0, certificates empty; check-in disabled. Demo services/storage unchanged. No attendance, awards or reviewer implementation added.
- [x] Local 390px journey: create→apply→refresh/Back→accept→next shift/one notice→full role refusal→venue-mode pause/second notice. Lead/hub native358/390/1280 captures, no horizontal overflow, 44px controls, keyboard focus/sheet dismissal/restoration and empty final error console.
- [x] Refresh subscription cleanup fixed and remount regression test added. Event detail Back stays in shared /home; demo Back unchanged.
- [x] Final native JPEG controls match all eight demo pairs exactly with equal DOM geometry and Home358 repeat noise0. Input-history scrollbar gutter investigated on preserved build and retained; no CSS pixel correction.
- [ ] BLOCKED: lossless PNG capture; available browser screenshot API only returns JPEG. No JPEG→PNG lossless claim.
- [x] 500-concurrent staff profile measured; projection/pool queueing remains a known latency limit. One-IP5,000 synthetic provider handoffs in55s, zero legitimate rejection; invalid assertions still throttled.
- [x] Both-engine 500 decisions/five places and HTTP5,000-application overload/retry correctness exercised. Most initial burst requests are typed503; no5,000-way success/capacity claim. Cold-TCP and parallel-test failures retained.
- [ ] BLOCKED/unverified: hosted CI without authorised remote/dispatch; real credential-provider sign-in; managed-host capacity and hosting/staging. No hosted changes, paid accounts or real data.

Stop after this milestone. Attendance and Android remain on hold. Final command output/counts, commit IDs, load data and exact limitations are in `../CampusEvent-M4-Volunteering-Report-2026-12-09.md`.

Final M4 command results: typecheck passed; SQLite 290 passed / 9 Postgres-only skipped (299 total); Postgres 299 passed with file execution serialized; production build and Worker smoke passed. The full parallel Postgres failures and the mistakenly SQLite-selected PG-labelled invocation are retained separately, not counted as a Postgres pass. Hosted CI remains BLOCKED.


## M5 account/admin and native browser verification — 9–10 December 2026

- [x] Baseline run from5f46c93: SQLite290pass/9native-only skips; Postgres299pass; typecheck/build/Worker pass. Source archive retained; no hosted/push/paid-account/real-data operation.
- [x] Minimal committed workflow acknowledgement on both engines, separate bounded GET refresh, authority/audit/idempotency retained. Controlled500-concurrent mixed HTTP/PgBouncer rerun:1,000 initial200s,0 conflicts/retries. Approval p95 9547.91→1556.02ms; submit9396.98→1795.70ms. Registration/question medians did not improve. Raw1,000-sample runs retained; no production capacity claim.
- [x] Bounded503 Retry-After jitter/same key, one in-flight write, visible busy/exhaustion/manual recovery; unit and double-click browser tests.
- [x] Shared-only sign-in UI, private notifications/read/keysets, server profile/zero awards, draft legal links and account deletion explanation/confirmation/result. Account removal, retained/redacted audit/history, sole-lead/last-super blocks, retries/concurrency/grace/finalization tested on both engines. See docs/account-deletion.md.
- [x] Super-admin verify/reject with reason, real coordinator/count, bounded notice outbox; existing-member scoped staff change/remove, last-admin/domain lockout guards; audited domains/expiry/reminders and immutable in-flight policy. Additive migrations only; no real grants. Department-reviewer role metadata only; no reviewer/attendance implementation.
- [x] Final engine regression: SQLite315pass/9native-only skips (324total), Postgres324pass; typecheck/production build/Worker/audit and synthetic correctness pass. Vite root-chunk warning retained, not suppressed. Postgres files serialized;500-way tests inside remain concurrent.
- [x] Playwright and axe dev dependencies; fresh native contexts/lossless PNG signatures/decoded pixels and asset/lock provenance; preserved35a7383 client rebuilt as new baseline, old JPEG archives retained. Eight student pairs plus two matching Registered/Applied Home pairs0 pixels/equal geometry; independent Home358 repeat controls0 in each phase. No demo CSS pixel fix.
- [x] M4 recruitment journey, demo bare entry/register/apply/next-week booking/workspace switches/refresh/Back/zero API calls; account/admin journeys, retry recovery and native358/390/1280 coverage added to CI workflow.
- [x] Final Playwright51pass;92 axe scan files (30 routes/states at358/390/1280 plus two390 states),0 violations;32 keyboard records with visible focus/44px targets/nav clearance. All10 PNG pairs0 pixels and both independent noise controls0. No browser JS errors; only explicitly tested negative401/403/503 HTTP console entries allowed.
- [ ] BLOCKED: actual independent Google provider; no gateway/credentials configured. Local synthetic signed handoff is explicitly labelled and excluded from Worker.
- [ ] BLOCKED: hosted CI (no remote/authorised dispatch; no push permitted). Public deletion deployment/store/legal/backup-retention readiness and hosted migration/jobs/real roles remain unverified. Private Site access unchanged.

Evidence: ../CampusEvent-M5-Report-2026-12-10.md and ../m5-account-admin/. Stop at M5. Attendance, awards/reviewer implementation and Android remain on hold.

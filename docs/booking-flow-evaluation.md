# Venue booking evaluation

Fresh shared previews and confirmed preview resets seed Main Auditorium and ECE Seminar Hall with Faculty → HOD → Resource admin, and ANA and Mech Seminar Halls with Faculty → HOD. Main Auditorium retains ID `ana`. Existing file-backed previews pick up the reference scenario on reset. Booking dates are relative to the current date.

## Local results

The browser tests use Chromium at 390 × 844 and an isolated SQLite file. The shared tests give each observer a separate browser context. The local test uses two tabs with one storage origin. Test dates are offsets from the current date in India.

| Scenario | Result | Evidence |
|---|---|---|
| S1 · Faculty → HOD | PASS | Isha submitted from the booking form. Both reviewers acted in order, the hold stayed active between decisions, and HOD confirmation created a linked draft. [Request](../booking-request.png) |
| S2 · Main Auditorium | PASS | Faculty, HOD and Resource admin approved in independent sessions. The final read showed three approval audit entries and booked availability. [Faculty](../booking-approval-1.png) · [HOD](../booking-approval-2.png) · [Resource admin](../booking-approval-3.png) |
| S3 · Visibility | PASS | Student and Nature Club lead watched the same date throughout. Both calendars and availability reads transitioned from Pending hold to Confirmed booking. [Calendar](../booking-calendar.png) |
| S4 · Draft and publication | PASS | Student and unrelated lead could not read the draft. Isha opened the prefilled editor, published, and the follower registered from the live feed with one event notification. [Confirmed](../booking-confirmed.png) · [Published](../booking-published.png) |
| S5 · Handoff notifications | PASS | The original run found zero of three required notices. The corrected shared flow delivered one each to Faculty, HOD and the requesting lead. The browser checked the unread badge and opened the linked request. The device-local journey followed both reviewer notices. |
| S6 · Declines | PASS | Separate faculty and HOD declines released the date, preserved the supplied reason for the lead and produced no draft. |
| S7 · Conflict and adjacency | PASS | Simultaneous requests from different clubs produced HTTP 200 and 409. The losing club received a next-free-start suggestion, and an adjacent booking succeeded. |
| S8 · Permissions | PASS | HTTP calls refused a student submission, lead approval, premature HOD decision, repeated faculty decision and another club's event edits/publication. The other-college session could neither retrieve venue availability nor decide. A faculty request skipped its own step and self-approval failed. |
| S9 · Override and expiry | PASS | The published event changed venue status, retained the registration and sent one venue-change notice across override replay. The browser test moved one fixture deadline into the past. Separate SQLite coverage advanced the service clock and checked expiry and reminder deduplication. |
| S10 · Audit and history | PASS | Personal history endpoints agreed with the lead's chain on the same request. The requester, submitter and approver entries included actor, timestamp and reason. The override and expiration paths have separate regression coverage. |
| S11 · Freshness | See measurements below | Three independent trials and a 60-second idle staff-tab observation. |
| S12 · Recovery | PASS | An observer recovered after 10 seconds offline. A repeated submission with the same key returned one ID. Rapid Hold and Approve clicks persisted one request and one decision. After session expiry Isha selected her account again and returned to club bookings. |
| S13 · Device-local | PASS | The editor configured the two-step seminar chain, the lead booked, both reviewers approved, and another tab saw both occupancy states. The linked event published and accepted registration. Separate devices have separate demo storage. |

**Reviewer delivery.** An audited transition snapshots the assigned recipients into the outbox. Its worker delivers personal booking notices in bounded batches. Intermediate approval also tells the requester which step comes next. Decline, expiry and override notify prior approvers alongside the existing club notice. SQLite tests exercised scoped assignment, command and worker replay, terminal recipients and preview reset. A first browser implementation mixed booking notices into the event projection and failed validation. The bell now uses the personal inbox and an unread indicator.

**Fixes exercised.** The editor accepts a terminal HOD, conflict responses suggest an available start, and the two calendars use matching occupancy labels. In the shared preview the booking screens check an authenticated college revision every five seconds while visible. A revision change reloads the data. Errors back off up to 30 seconds. Focus and navigation also refresh. The preview sign-in flow preserves an allowlisted booking destination. Production database timing and background-tab delivery were outside this evaluation.

## Previous evaluation timing in seconds

Timing starts immediately before the write, includes the write round trip, and ends when the observer's rendered text matches. Publish-to-feed starts at the Publish click. The ten-second target applies to each observation.

| Observation | Run 1 | Run 2 | Run 3 | Min | Median | Max |
|---|---:|---:|---:|---:|---:|---:|
| Submission → student's pending hold | 4.923 | 4.941 | 4.934 | 4.923 | 4.934 | 4.941 |
| Submission → unrelated lead's pending hold | 4.922 | 4.942 | 4.935 | 4.922 | 4.935 | 4.942 |
| HOD approval → lead's Confirmed pill | 5.330 | 5.333 | 5.341 | 5.330 | 5.333 | 5.341 |
| HOD approval → student's booked calendar | 4.910 | 4.924 | 4.936 | 4.910 | 4.924 | 4.936 |
| HOD approval → unrelated lead's booked calendar | 4.910 | 4.925 | 4.935 | 4.910 | 4.925 | 4.935 |
| Publication → student's feed | 4.912 | 4.433 | 4.435 | 4.433 | 4.435 | 4.912 |

S11 passed in the three consecutive timing rechecks. One idle visible faculty tab made 12 API requests in 60 seconds, all revision checks. An earlier timing trial hit Playwright's 90-second timeout and produced no measurement for that trial. Its cause was not established.

## Reviewer notification and timing recheck

- `npm run typecheck` passed.
- `npx vitest run server/workflow.integration.test.ts server/booking-events.integration.test.ts` passed all 48 SQLite tests.
- `npx playwright test -c booking-evaluation.playwright.config.ts` passed 16 of 16 in 2.8 minutes, including S5 and device-local S13.
- The full run and two additional invocations filtered with `-g 'S3 S4 S11'` exercised the timing spec three times each. All nine trials passed. Maximum measured write-to-render delay per invocation was 5.337 s, 5.334 s and 5.339 s. The earlier 90-second timeout did not reproduce. The idle staff tab made 12 revision checks in 60 seconds. Playwright retains traces on failure.
- These results cover local Chromium, SQLite shared preview and the device-local demo. PostgreSQL and hosted delivery were outside this run.

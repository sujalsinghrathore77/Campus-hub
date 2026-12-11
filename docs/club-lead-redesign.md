# Club lead route inventory and mapping

| Existing feature | Redesign destination |
|---|---|
| /club dashboard summaries and student preview | Overview, club switcher |
| Published, draft, closed, cancelled, archived filters and paged posts | Events |
| Create draft, historical poster sample | Events and Create menu |
| Edit, poster, preview, publish | Existing /club/posts/:id/edit |
| Registrations, moderation, questions, updates and lifecycle | Existing /club/posts/:id |
| Request venue and choose date | /workflow/book and existing slot picker |
| Track requests, decisions, history and confirmed booking publication | Bookings links to existing tracker |
| Shared role create/edit/close/cancel and applicant decisions | Volunteers and existing M4 recruitment workspace |
| Demo identity and club selection | Local demo toolbar and club switcher |
| Attendance and faculty exceptions | New local simulator; shared attendance unavailable |

Ten supplied design files are archived under design-references/club-lead. The before-workspace and door-code images were not attached.

## Review paths

Open the local start page, choose **Explore demo roles**, choose **Club lead**, then **Open club dashboard**. Overview, Events, Bookings and Volunteers are separate routes. The top toolbar opens the role chooser. In Overview, the club switcher lists lead memberships and links to the student view. It also links to the supplied historical poster in local demo mode.

**Bookings** shows pending, confirmed and past requests. A confirmed booking with an assigned club lead has a prefilled event draft. From the card choose **Create event post**, finish the event details and use the existing publishing flow. Students and club members can still browse the 90-day calendar.

**Attendance** uses synthetic shift records. Under Volunteers → Attendance choose Ushers → Set up attendance. The local simulator on a shift opens check-in, simulates arrivals and replies, ends the shift and resets just that shift. A lead can save an off-site draft, send a request, add a note or recommend an excuse. Faculty opens Approvals → Attendance to decide exceptions and review the submitted list. Submitting prevents further lead edits. The rotating code is illustrative. The simulator never requests device permissions.

Existing student actions and shared-mode identities continue to use their existing storage. Local attendance adds a separate versioned key. The mock shift schedule and check-in limits in the attendance policy file are placeholders pending college policy.

## Visual comparison at 390 px

Compare the supplied references against the lossless local screenshots in the [contact sheet](../../club-redesign/contact-sheet.png). The review clock is 12 November 2026 in Asia/Kolkata. Screens use DM Sans and the existing indigo, lime, surface, border and navigation tokens. The local-demo toolbar adds a row above the designs. The capture protocol deliberately keeps that toolbar visible.

| Reference | Visible difference in the local build and its cause |
|---|---|
| 02 Overview | The attention list reflects the current club's records. A clean fixture can show just the workshop awaiting submission. The TechFest card uses its stored date and counts. |
| 03 Events | A fresh IEEE fixture starts with one published event. A confirmed booking creates the draft seen in the publishing journey. A venue-confirmed pill requires a linked booking. |
| 04 Bookings | Names, dates, expiry and chain progress come from the existing seeded workflow. The fresh list contains pending requests. The publishing test separately produces a confirmed card. |
| 05 Create menu | The sheet uses the app's native dialog and existing close button. Its dimmed background is the actual Events screen. The menu includes a separate Cancel button. |
| 06 Attendance segment | The live card reports actual simulated participant states. Time and venue come from the fixture schedule. The other cards link to setup, review or the submitted list. |
| 07 Live attendance | Filters and totals derive from simulated records. The initial list shows five volunteers, with a control for the remaining records. Round results, setup access and simulator controls add content below the rows. |
| 08 Volunteer actions | The sheet shows the selected participant's stored timeline, notes and simulated minutes. It includes a correction request and a close button. |
| 09 Off-site task | Purpose and times are editable and initially blank. The volunteer picker expands to the actual shift roster. A separate action saves a local draft before sending it to faculty. |
| 10 Review and submit | The photographed review follows the tested Ushers shift, so its title, counts and notes differ from the reference's Robotics Workshop. Submission changes the actual demo state. |
| 11 Set up attendance | Early arrival, grace period, number of rounds, device label and backup organiser are editable form fields. Venue and time are fixed for the sample shift. |
| 12 Door code | A rotating, explicitly labelled demo code and countdown are available. The requested reference was missing, so comparison is blocked. |
| 01 Previous club workspace | No reference image was supplied for this view. The feature mapping above records the previous workspace's capabilities. |

The student comparison uses matched viewport, action state and fixed clock. The changed pixel counts compare the pre-edit and final captures, independent of the historical baseline used by the freeze tests.

| Student screen | 358 px | 390 px |
|---|---:|---:|
| Home, fresh | 0 | 0 |
| Home, registered and applied | 0 | 0 |
| Book | 0 | 0 |
| Volunteer | 0 | 0 |
| Pick a slot | 54,335 | 60,100 |

Pick a slot is the authorised availability-only change. The event selection, event name, recruitment toggle and submission controls are absent from the student view. The difference extends above their original positions because the shorter scrollable content changes the viewport position after selecting the same date. Both widths have an exact PNG regression check for the revised screen.

## Limits of verification

The browser tests use local simulated identities or isolated test-server accounts. Campus policies for the attendance windows, spot-check limits and shift schedules remain placeholders. Automated axe checks cover the exercised pages and dialog states. Visual comparison used the ten supplied references. Device-level accessibility, assistive technology on physical phones, and every permutation of archived events, damaged storage and interrupted connections have not been independently exercised. Visible-control results are recorded by role and route in [the button audit](button-audit.md).

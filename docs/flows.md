> This document describes the preserved local demo under `/demo/`. For the shared-account implementation and current verification status, see [architecture.md](architecture.md), [pilot-setup.md](pilot-setup.md) and the latest CHECKLIST entry.

# User flows and acceptance criteria

All names/roles and seeded totals are demo data. The checklist records the checks actually run; this guide describes the final behaviour.

| Screen | Data and permissions | Accepted states and main flow |
| --- | --- | --- |
| Home / Saved | Public events, current user's follows/interests/saves/registrations | Loading comes from the provider; no matching records gives an empty state. Search and four filters work independently of Saved. Details, original poster, safe sharing fallback, registration and volunteer actions use service checks. Failed writes show errors rather than success. |
| Book a space | Seeded venue categories plus device-wide pending requests | Select category/venue, view coming-soon explanations or submitted-request status. Existing requests remain visible. |
| Pick a slot | Selected venue/date, fixture schedule, pending bookings | Choose within the 90-day IST calendar using arrows/swipe/calendar/Today → duration/conflict feedback → nonblank name → persist pending request. Full days omit selection and offer a next matching slot; failed availability blocks submission. Conflict matching uses both venue and date; adjacent boundaries are permitted. Submission failure keeps inputs. No real venue is reserved. |
| Volunteer hub | Seeded 34h, 280 points, next shift and certificates | Open certificate/all-certificate sheets. Registration/application never modifies seeded hours or certificate approval. Check-in explains that attendance comes later. |
| Club dashboard | Only clubs with current user's lead membership | Empty drafts/status lists are useful; Create uses a stable request ID. Counts derive from state. Drafts/published/closed/cancelled/archived remain distinguishable. Student/wrong-club direct access is denied. |
| Post editor | Authorised event, local form copy, saved revision, optional asset | Fill details → save partial draft → restore on refresh. Title/content/capacity/date rules apply on publication. Missing field messages identify what to correct. Stale edits/failed saves retain input. Unsaved navigation offers Keep editing or Leave; role switching waits for saved edits. |
| Poster and student preview | Image blob reference, dimensions, alt text | Validate MIME/signature/8 MB/decode/40-million-pixel limit → save original blob → render same feed card. Portrait/square/landscape keep their ratio. Loading/missing/invalid assets have readable states. Replace/remove only cleans unreferenced blobs. |
| Publish confirmation | Saved draft plus publication validation | Missing requirements block publish. Save succeeds first → publish once → local feed visibility → persistent result sheet → manage. Editing preserves the event ID/URL. TBC remains explicit; past events cannot be newly published. |
| Registration | Eligible student, event window/status, capacity and own record | Confirm entry rules → registered, or ordered waitlist when full/enabled. Duplicate requests reuse the record. Cancel a place → promote the earliest eligible waiting record while registration remains open. Closed/full/ended/cancelled states reject new entries. |
| Event questions | Public visible questions; own deletion; lead moderation | Ask → organiser reply → one pinned answer. Blank/long/rate-repeated questions fail. Student wording cannot be edited by leads. Report/hide require reasons; private moderation details stay out of public responses. Text is rendered as text. |
| Manage and updates | Lead-only registration list, search/status filter and counts | Edit time/venue → automatic update + registered-student local notification. General/deadline announcements have their own form. Close, cancel with reason, or archive retain student records. No outbound delivery occurs. |
| Find company | Current event, explicit opt-ins, requests and blocks | No sample names before consent. Opt in → request → recipient acceptance → introduction text. Decline/leave/block revoke access appropriately. No contact information, registrant list or general chat is exposed. |

## State transitions

```mermaid
stateDiagram-v2
  [*] --> Draft: lead creates
  Draft --> Draft: save details / poster
  Draft --> Published: validate and publish saved content
  Published --> Published: edit / announce / close registration
  Published --> Cancelled: reason required
  Draft --> Archived: archive
  Published --> Archived: archive
  Cancelled --> Archived: retain history
```

```mermaid
stateDiagram-v2
  [*] --> Registered: eligible, open, capacity available
  [*] --> Waitlisted: eligible, open, full, waitlist enabled
  Registered --> Cancelled: student cancels
  Waitlisted --> Cancelled: student leaves
  Waitlisted --> Registered: earliest eligible, place opens before deadline
  Registered --> EventCancelled: organiser cancels
  Waitlisted --> EventCancelled: organiser cancels
```

Interest, saving, registration, volunteer application and company consent are independent. None marks attendance. Native browser back and direct URLs use the same permission and storage checks; a URL cannot transfer device-local data or an uploaded poster to another origin/device.

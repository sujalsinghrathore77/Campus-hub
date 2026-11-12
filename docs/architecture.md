# Architecture

CampusEvent is a static React/TypeScript app. Its approved mobile design and four original student screens remain intact. There is no backend or authenticated application identity.

## Module boundaries

| Module | Responsibility |
| --- | --- |
| `src/main.tsx`, `src/app/` | Browser router, route composition, screen error boundary, providers, not-found screen and development diagnostics. |
| `src/components/` | Buttons, badges, cards, chips, navigation, focus-managed dialogs, headers and reusable forms. |
| `src/features/feed/`, `events/` | Feed/search/saved views, event queries, reusable compact card and detail/preview screens. |
| `src/features/clubs/`, `publishing/` | Membership-scoped workspace/management; editor controller, details step, labelled fields, post validation, poster rendering and unsaved-navigation guard. |
| `src/features/bookings/`, `volunteering/` | Venue list, slot screen, accessible calendar picker, pure date/window utilities and booking validation/availability/search; seeded volunteering summary/certificates. |
| `src/features/discussions/`, `company/`, `notifications/` | Feature sheets; separate discussion/company operations. |
| `src/services/communityService.ts` | Local aggregate operations: publication, registrations, capacity, waitlist promotion, updates and permission checks. Composes feature operations through `CommunityPort`. |
| `src/services/persistence/` | Browser storage port, schema validation, additive migrations and IndexedDB asset adapter. No component accesses browser storage directly. |
| `src/data/`, `src/lib/`, `src/styles/` | Explicit domain types, labelled fixtures, safe typed errors and shared design tokens/styles. |

The community service remains a facade for one related aggregate. Registration and publication changes share its read → validate → mutate → single-write boundary. Discussion/company modules receive checked aggregate operations through `CommunityPort`, never storage handles. Pure event selectors and publication validation are outside the facade. No empty feature folders or additional global store are introduced.

```mermaid
flowchart LR
  UI[Routes and feature UI] --> Services[Community and booking operations]
  Services --> Persistence[Validated persistence adapters]
  Persistence --> Local[localStorage and IndexedDB]
  Persistence --> Fixtures[Initial labelled fixtures]
  Services --> Queries[Pure queries and validation]
```

## Routes and state

| Route | Screen |
| --- | --- |
| `/`, `/saved` | Student feed / current demo user's saved collection |
| `/events/:eventId` | Student detail; authorised `?preview=1` uses the same card with actions disabled |
| `/sample/srujana` | Read-only historical artwork sample |
| `/club` | Authorised clubs; Published, Drafts, Closed, Cancelled, Archived |
| `/club/posts/:eventId/edit` | Details → poster/preview → publication confirmation |
| `/club/posts/:eventId` | Organiser management, records, questions and updates |
| `/book`, `/book/:venueId/slot`, `/volunteer` | Original student flows |
| Unmatched path | Explicit not-found screen with Home link |

Publication status (`draft/published/cancelled/archived`), registration closure, individual registration status and pending venue approval are separate. An unapproved campus booking cannot be presented as a confirmed venue. Historical artwork stays labelled and ended. Persisted instants use ISO strings; event date/time fields are interpreted and displayed in Asia/Kolkata.

## Storage and recovery

- `campusevent.demo.v1`: original bookings and legacy personal actions; preserved in place.
- `campusevent.community.v2`: schema version 2, revision and user-scoped records. Selected simulated user: `campusevent.community.v2:user`.
- `campusevent.posters.v1` / `posters`: original image blobs and metadata; community records store only references and alt text.
- Missing storage initializes fixtures in memory. Malformed, denied or unsupported storage reports an error; no damaged bytes are replaced with seeds.
- Legacy personal records are copied additively to Asha. Missing optional v2 artwork flags are added to the parsed copy, and the historical feed catalog is included without rewriting reads. Existing IDs/content/statuses are retained.
- Writes succeed before notifications to the UI. Failed mutations leave persisted state unchanged; post revision checks preserve other-tab edits. Referenced images are never cleaned up. Temporary image URLs are revoked on unmount/replacement.
- The provider handles loading/initial errors and retains its mounted children during transient refresh failures. The error boundary retries screen rendering without clearing storage. Form writes retain input on failure; editor navigation and reload warn about unsaved edits.

## Production integration boundary

Local role switching is simulated access. Service membership checks are useful demo checks, not secure authorisation. Replace persistence/service boundaries with authenticated server operations before shared use. Capacity, uniqueness, ordering, permissions and rate limits must be enforced atomically on that server. localStorage cannot coordinate devices and has no cross-tab transaction lock. The existing private hosting gate does not supply club identity or shared application records.

Attendance, biometrics, QR/location checks, credits, certificate approval, staff panels, payment processing and external message delivery remain outside this version.

Booking configuration, calendar arithmetic and verification are described in [booking.md](booking.md). The Promise-based availability boundary always reads fresh local holds; pending/failed loads cannot reuse another date’s timetable.

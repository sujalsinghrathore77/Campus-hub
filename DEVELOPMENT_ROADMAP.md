# Release priorities

Internal completion target: **23 December 2026**. Reserve **24 December** for buffer and fixes. These are priorities and acceptance gates, not a claim that hosted infrastructure is ready.

| Order | Work | Acceptance evidence |
|---|---|---|
| 1 | Firebase Authentication with Google | Real sign-in, persistent session, logout and re-login on the intended HTTPS host. Server validates project, identity, verified email and revocation/disabled state. |
| 2 | Secure student and staff registration | Approved eligibility configuration, first-login internal mapping and persisted profile. Test refused and suspended accounts. |
| 3 | Server-authorized roles and invitations | Matching verified account accepts a scoped invite once; student escalation, cross-college access and replay refused. |
| 4 | Host production backend and frontend | Separate HTTPS origin, same-origin API, admin entry, persistent DB and poster storage. No preview routes, demo fallback or fixture records. Verify after restart. |
| 5 | Real event creation and publication | A lead publishes a future event with a poster; another device opens the published record. Reuse the editor and services. |
| 6 | Cross-device student notifications | A following student receives one in-app notice and opens the event. Verify delivery and retry deduplication. |
| 7 | Registration and waitlists | Separate devices observe correct registration, capacity and waitlist state. Test the last available place. |
| 8 | Booking and multi-role approvals | Conflicting holds rejected; correct staff act in order; lead sees progress, final status and notices. |
| 9 | Real super admin console | Authorized admin opens /admin/, operates on scoped records and produces audit evidence. Other accounts refused by the API. |
| 10 | Physical-device acceptance | Android and iOS, distinct accounts and fresh sessions. Verify route refresh, persistence and cross-role changes independently of the laptop. |

Use the existing Cloudflare Worker, D1 and object-storage design where it meets correctness and cost requirements. Consider the PostgreSQL alternative only for a demonstrated limitation. GitHub Student Developer Pack, Azure and Heroku benefits are available to evaluate where they provide a technical advantage. Confirm billing before enabling services.

Preserve the UI, the static site and existing volunteering. No further demo work. Defer five-layer attendance, QR scanning, geofencing, Wi-Fi verification, biometrics, device binding, random spot checks, confidence scoring, attendance credit and certificates until after the deadline. Payments, new social features and redesigns are outside this release.

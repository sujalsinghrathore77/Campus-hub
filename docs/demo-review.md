# Demo-first review phase

The bare URL redirects to `/demo/` using a temporary, non-cacheable 302 for GET/HEAD only. `src/config/reviewEntry.ts` is the single routing choice, shared by the deployed Worker and Vite preview. Set `REVIEW_ENTRY_PATH` to `null` to return the bare URL to shared Home. No path-prefix catch-all is used; API, callback, sign-in/out and shared deep links keep their existing routing.

## Presentation

The original TechFest, Robotics volunteer and E-Cell demo cards reuse the original card/club-row/poster/footer/capacity classes and existing palette, DM Sans, spacing and radii. Home puts those posts before the historical Srujana sample. Their details routes retain the extended registration, saved/followed/discussion/company features. User-created posts retain the existing EventCard. The demo toolbar is 25px high. Book's venues, the working 90-day IST calendar, and Volunteer’s sample ring/shift/certificates retain their existing implementation.

The approved HTML mockup was inspected as source; its embedded screens were extracted only to workspace scratch for inspection. The browser policy disallowed opening that saved file directly, so visual comparison uses the supplied approved raster reference and actual browser screenshots. No alternate browser route is used to bypass that file restriction.

## Storage isolation and persistence

`initialiseDemoSession` runs only on the explicit local-demo provider path. Fresh browser storage receives future sample event dates relative to first visit and a sample pending hold. The seed is persisted once. An existing community or booking value is not replaced, so edits/registrations/applications/bookings survive navigation and reload. Corrupt data is preserved and storage failures report an error. There is no automatic reset, upload, import to shared storage or client-side privilege grant.

The existing keys remain `campusevent.demo.v1`, `campusevent.community.v2` and IndexedDB `campusevent.posters.v1`. Shared service adapters are never selected under `/demo`; the account/college bootstrap API is not called from demo mode. No migration or production runtime change is needed.

## Validation

Routing tests cover root GET/HEAD, query preservation, non-read root requests, API/auth/callback paths and shared/demo deep links. Fresh-seed tests cover a future year boundary, successful registration/application, durable edits and refusal to reset corrupt data or hide seed-write failures. Existing feed ordering tests now assert TechFest and Robotics before the historical sample, retaining historical-event closure and all original action/filter assertions.

The built Worker smoke checks the redirect, preserved deep-link responses, all demo documents and unchanged mutation receipts when serving demo routes, followed by the existing shared permission/persistence checks. It does not simulate hosted provider credentials. Browser evidence and actual private deployment results are recorded in CHECKLIST.md and the review evidence folder after verification. No staff milestone is included.

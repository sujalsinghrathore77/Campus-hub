# CampusEvent · Acharya Institute of Technology

CampusEvent keeps the compact student design and adds a shared-account application: publishing, server-assigned club roles, registration/waitlisting, posters, discussions, updates, consent-based introductions and pending venue holds.

During student review, the bare site URL temporarily redirects to `/demo/`. This choice lives in `src/config/reviewEntry.ts`; set `REVIEW_ENTRY_PATH` to `null` to restore shared Home. Existing shared deep links, dispatch sign-in/callback routes and `/api/` routes remain unchanged. The preserved browser-local demonstration is `/demo/`. Shared failures never fall back to local data. Switching modes does not upload or erase existing demo records. The original local version is described in [docs/local-demo.md](docs/local-demo.md).

## Run locally

Use Node 26 (the local adapter uses `node:sqlite`). From this checkout, use two terminals:

```sh
npm ci
npm run dev:server
```

```sh
npm run dev
```

Open `http://127.0.0.1:5180/`. The local server is explicitly a **simulated authentication test environment**; its signed test cookie cannot authenticate against the hosted Worker. SQLite data and poster files persist under ignored `.local-data/`. Test accounts belong to isolated test colleges, not real AIT memberships. To test separate cookies, run another frontend with `npm run dev -- --host ::1` and open `http://localhost:5180/` for the student while using `127.0.0.1` for the lead.

```sh
npm run typecheck
npm test
npm run build
npm run test:worker
```

The suite includes real SQLite transactions and an actual HTTP listener. Worker smoke checks execute the production bundle. These checks do not establish real OAuth, real D1/R2 behavior or permission to admit a second hosted viewer.

## Hosted pilot

Uses the existing private Sites project, supported ChatGPT sign-in, D1 (`DB`) and R2 (`BUCKET`). There is no separate Google OAuth stack. Sites validates visitor identity; database college and club memberships determine application permissions. Keep the Worker behind Sites dispatch. Never expose a second direct public Worker URL accepting identity headers.

The configured pilot is invitation-only for the supplied college account, with The BigO, Sahitya and Nature watch. No college-wide domain rule, lead assignment, venue resource, verified year, sample certificate or approval is inferred. New accounts receive student access. Site audience remains owner-private; college invitation alone does not admit a new Site viewer.

See [pilot setup](docs/pilot-setup.md), [architecture](docs/architecture.md), [debugging](docs/debugging.md), and [CHECKLIST.md](CHECKLIST.md) for exact configuration, evidence and remaining release gates. `.env.example` contains safe placeholders only; actual production values belong in Sites runtime settings.

## Behavior and limits

- Refresh after writes, every 30 seconds, on focus and through Refresh feed. This is polling, not live push. Event pages contain at most 50 events; nested pages contain at most 100 records and expose load-more actions. Refresh reloads the first page.
- Requests use same-origin CSRF checks, safe errors/request IDs and stable retry keys. Editor text survives transient failures and has per-tab recovery across sign-in; local demo data remains separate.
- Shared posters support still JPEG/PNG/WebP, 8 MB and 4 million decoded pixels. R2 reads require the correct college and event visibility. Referenced assets cannot be retired; physical cleanup is an explicit operator task.
- Shared registrations allocate capacity atomically. Cancellation promotes eligible waitlisted students in deterministic order. A proposed capacity below existing registrations is rejected; nobody is silently removed.
- Venue requests stay pending. Expired holds stop blocking immediately; default expiry is 120 minutes, configurable server-side. Availability is rechecked during submission, dates use IST and adjacent intervals are permitted. Staff approvals are not implemented.
- This is a small invitation-only pilot implementation. Aggregate reads and college-level optimistic serialization need a narrower transaction design and load testing before a wider campus rollout.

Attendance, QR/biometrics, verified hours, credits, certificates, staff approval screens, payments, email and push delivery remain deferred. Seeded hours, shifts and certificates appear only in `/demo/`.

## Verification on 13 November 2026

Private deployment and all 26 D1 application tables verified. Real sign-out/sign-in through the supported provider returned the supplied college account to the AIT shared feed. A real follow write persisted after reload; its original preference was restored. The account is an active student with no lead assignment. Two-user hosted publishing, hosted poster transfer and real-college bookings remain unverified until initial leads, an authorised second viewer and actual venues are supplied. Detailed local two-session evidence and release IDs are in CHECKLIST.md.


## Populated demo review entry

Fresh demo storage is seeded once with TechFest, Robotics volunteering and E-Cell dates relative to the first visit, plus a sample pending hold. Initialisation persists only the existing demo keys. Existing event edits, actions and holds are never re-dated or reset on refresh; older edited demos may therefore retain their original dates. Historical Srujana remains available later in the feed and at its demo route. The original three sample cards use the approved compact Home layout; extended actions remain available through event details. Home, Book, Pick a slot and Volunteer navigation stays below `/demo`.

The demo uses browser storage/IndexedDB only. Opening and using it does not enrol a shared account or send application mutations to D1/R2. Sites' existing owner-private sign-in gate still protects access. No staff panels are started by this change.

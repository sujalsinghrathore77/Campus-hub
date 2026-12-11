# CampusEvent execution report — 12 December 2026 (IST)

**Result.** The local shared preview gained optional persistence. The static demo completed the approval, publishing and registration journey at 390px and reopened the registered event offline. The tested revision was `f91e26f9fd75`.

## What was verified

| Command or check | Recorded result |
|---|---|
| `npm run typecheck` | Passed |
| Targeted Vitest run with SQLite and client adapters | 62 tests passed across 9 files |
| `CAMPUS_DEMO_BASE=/Campus-hub/ npm run build:demo` | Passed. The files in `dist-demo/` totaled 1,152,270 bytes |
| `npx playwright test -c static-demo.playwright.config.ts` | 1 passed at 390 × 844 in 3.6 seconds. Zero API requests during the journey |
| Preview status and static landing page | Both returned HTTP 200 from the laptop |

The browser opened the populated student Home, switched to club lead, and followed the “Seminar on sustainable design” booking through faculty and resource-admin approval. The lead published the resulting draft and the student registered. With networking blocked, the event detail reopened through the service worker and retained the registration. Cancelling reset preserved the state. Confirming reset restored the populated Home and removed the test event.

The first offline reload returned the app shell but failed to load its JavaScript and CSS. The service worker was updated to serve the installed shell and match cached static assets across request-header variations. The final run passed with networking blocked.

## Preview and static delivery

The SQLite test closed and reopened a preview file, recovered a saved account edit and poster, advanced the clock, and verified the stale-event warning. Reset regenerated the seed dates and removed the poster. The default database remains in memory. Set `CAMPUS_PREVIEW_DB_FILE` to retain edits between starts.

At the recorded status check, the preview reported zero signed-in sessions. Its seeded dates were 12 December for Stage rehearsal, 19 December for TechFest and 22 December for Robotics Workshop. The laptop reached its own LAN address over a second connection.

The static build included self-hosted DM Sans, a manifest with 192px and 512px icons, a service worker, redirects and a GitHub Pages fallback. Vite emitted chunk-size and mixed-import warnings. [Demo-day checklist](demo-day.md)

## Handoff

- Recorded local links: [shared preview](http://127.0.0.1:5184/), [preview status](http://127.0.0.1:5184/preview-status), [static demo](http://127.0.0.1:5183/Campus-hub/). They depend on the local servers running.
- The five local commits were `86dd69e`, `bf860a0`, `e481b9b`, `f2e1e1c` and `f91e26f`. The working tree was clean at the end of the implementation run. No push or hosted changes occurred.
- Physical-phone access, connectivity on a client-isolated hotspot and fallback behavior on live Netlify, Cloudflare Pages and GitHub Pages deployments remain unverified. Load, scale and long PostgreSQL suites were outside this run.

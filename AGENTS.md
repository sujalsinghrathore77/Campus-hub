# Working on Campus Hub

Start with HANDOFF.md. This repository still uses the CampusEvent package name. The active target is the authenticated college application. Keep the public static demo isolated and frozen.

## Map and conventions

React 19 / TypeScript / Vite / React Router serve the student and staff app from src/app and src/features. Shared UI and tokens live in src/components and src/styles. Keep src/admin as a separate web entry. src/services connects screens to local or shared services. server/worker.ts handles HTTP and scheduled work; server/http handles API dispatch; server/services owns business operations. server/data and server/db contain persistence code. db/schema.ts, drizzle/ and db/postgres/ hold schema and migration material. See PROJECT_CONTEXT.md for ownership by feature.

Use existing typed services, validation, error responses and UI patterns. Keep network and persistence calls behind service boundaries. Preserve working flows, keyboard navigation and empty/error states. A failed write must surface to the user. Use ISO timestamps for storage, server time for deadlines and Asia/Kolkata for display.

## Boundaries

- Preserve approved Home, Book, Pick a slot and Volunteer screens, the 90-day calendar and saved actions. Preserve staff and club screens. Reuse DM Sans, spacing, colours, icons and bottom navigation. For relevant UI verification use docs/ui-freeze-capture.md and docs/ui-freeze.md with matching clock, state, font readiness and viewport (358/390 px).
- Resolve identity at the trusted server boundary. Derive college, roles, membership and scope from records. Require approved invites for staff. Keep fixture identities private. Never grant permissions through browser storage, a route, an email suffix alone or client input.
- Keep booking overlap checks in the database, with start inclusive and end exclusive. Snapshot the configured chain at submission. Preserve audit reasons, version checks, keyset pagination and bounded, idempotent outbox deliveries. See docs/backend-must-enforce.md and docs/booking-events.md.
- Use additive migrations tested against isolated databases. Never use real records in tests. Inspect git status before editing. Preserve unrelated tracked and untracked work; obtain authorization before reset, commit, push, hosted changes or paid resources. Never copy credentials, local databases or auth caches into Git or prompts.

## Commands (from repository root, Node 26 as in CI)

On a new checkout use npm ci. Use npm run dev for Vite and npm run dev:server for local development services. Use npm run typecheck, npx vitest run <test-file>, npm test and the relevant Playwright configuration (e.g. npx playwright test -c admin.playwright.config.ts). npm run build builds app, admin and Worker; npm run test:worker runs its smoke check. npm run build:admin builds the separate admin entry. Keep workload proportional; long PostgreSQL/load runs need an explicit reason. Report actual commands and skipped checks.

Historical review commands: CAMPUS_DEMO_BASE=/ npm run build:demo; npm run serve:demo; npm run preview:lan (private network only). Historical Pages upload: npx wrangler@4 pages deploy dist-demo --project-name campus-hub-demo --branch demo. The verified upload omitted 404.html and _redirects to use native Pages SPA fallback. Do not repeat this deployment during production work. There is no validated standalone Firebase production deploy command yet; use the gates in DEVELOPMENT_ROADMAP.md.

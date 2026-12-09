# CI readiness — 9 December 2026

The workflow `.github/workflows/verify.yml` is committed (d50d6dc; M4 updates the Postgres test invocation). A local equivalent ran npm ci, audit, typecheck, SQLite/Postgres tests, build, Worker smoke and synthetic correctness. See the M4 report for actual output, failures and final counts. The Postgres invocation serializes test files sharing the local test DB host; concurrency inside each test remains unchanged, including 500 acceptance decisions. This avoids stacking several unrelated stress tests against the same small host. It does not increase timeouts, ignore errors or weaken assertions.

**Hosted CI: BLOCKED, not run.** `git remote -v` is empty; `command -v gh` returns 1. There is no authorised repository/ref or dispatch-capable credential/tool. No repository, account, token or paid runner was guessed/created and no source was pushed. Local success is not a hosted CI pass.

Follow [git-setup.md](git-setup.md): supply the actual authorised private GitHub URL, review/push these commits using your account, enable Actions and dispatch `Verify isolated adapters` on the reviewed ref. Record its URL/SHA/result. The workflow uses contents:read and an ephemeral postgres:17.7-alpine service with synthetic credentials; no production secrets. Private hosting/staging remain independently blocked in staging-readiness.md.


## M5 browser coverage

The workflow now runs Playwright journeys/native PNG freeze/axe after the existing SQLite/Postgres/build/Worker/correctness checks, installs Chromium and uploads artifacts. Local runs are recorded in the M5 report. Hosted runner remains BLOCKED: no remote/ref/authorised dispatch and no push permitted. Required future owner steps remain those in git-setup.md.

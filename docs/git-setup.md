# Local Git history and owner CI setup

This checkout has no remote URL. No repository, account or credential has been guessed; nothing was pushed. M2/M3 are already in the original history through177c8a6. The preserved pre-NAT archive and this milestone's source-start archive/patch were used to reconstruct buildable foundation, integration/retirement, NAT/scoped-guard and documentation commits. The integration commit intentionally combines interdependent adapter wiring and retirement; this is not a fabricated historical scale-only snapshot. Each commit was exported from its index to an isolated directory and typechecked/built before committing.

## Exclusions

`.gitignore` retains node_modules, dist, generated embedded assets, TypeScript build metadata, local runtime/DB/.wrangler directories, .env/.dev.vars secrets (except .env.example), private keys, SQLite files/journals, database dumps, archives, logs, JSONLraw samples, coverage/evidence/test reports. Large evidence and backups remain in sibling outputs directories. Source SQLmigrations, lockfile, example names and `.github/workflows/verify.yml` are committed. Do not add DB exports or synthetic load outputs to Git.

## Exact owner steps (after supplying your repository)

1. Choose an authorised empty/private GitHub repository under your account/organisation. Copy its actual SSHURLfrom GitHub; there is currently no exact URLin this checkout. Do not use the Sites project IDas a GitHub repository name automatically.
2. From this checkout, inspect `git log --oneline` and `git status --short`; review the commits and ensure no secrets/evidence are staged. Authenticate Git/gh using your normal account. Do not put a token into a URLor commit.
3. Set a local shell variable to that actual URLand run:

```sh
git remote add origin "$CAMPUS_GIT_REMOTE_URL"
git remote -v
git push -u origin main
```

If origin already exists, inspect its URLrather than overwriting it. The agent has not run these commands or created a hosted repository.

4. Enable Actions for the repository. The committed `Verify isolated adapters` workflow runs on push, PRand workflow_dispatch. It needs contents:read only, no production secrets. Its Postgres service and local fixtures contain synthetic credentials only.
5. In Actions, choose `Verify isolated adapters` → Run workflow → reviewedmainref. Alternatively with your authenticated GitHub CLI:

```sh
gh workflow run verify.yml --ref main
gh run list --workflow verify.yml --limit 1
gh run view "$CAMPUS_CI_RUN_ID" --log
gh run download "$CAMPUS_CI_RUN_ID"
```

Record the actual run URL, commitSHAand result. A local equivalent pass is not a hosted CIpass. Private-host/staging setup remains independently blocked as documented in staging-readiness.md. No push/deploy is part of this milestone.

## Verified local history

The reconstruction commits are `959dd68`, `d50d6dc`, `198502a` and `35a7383`. The original 233-file comparison was empty except the requested `.gitignore` expansion, and the reconstruction ended with a clean working tree before M4 work began. Each exported index passed typecheck and production build. M4 commits and their checks are listed in the parent M4 report. Export checks live outside the repository so Vitest cannot accidentally collect duplicated tests from an export folder.

Final local CI steps use `npm test` for SQLite and `npm test -- --no-file-parallelism` with `CAMPUS_TEST_POSTGRES_URL` pointing only to the throwaway local/CI Postgres database. This serializes test files; the explicit 500 concurrent decisions inside the test still execute concurrently. It does not suppress any test or extend timeouts. Default parallel-file failures on the constrained local host are retained in the report.


## M5 local browser CI

Playwright and axe are dev dependencies. The workflow fetches full Git history to rebuild preserved client35a7383, installs Chromium with its system dependencies and runs `npm run test:e2e`. It uploads native PNG/diff/axe/keyboard artifacts on failure or success. Set CAMPUS_EVIDENCE_DIR only to an ignored evidence directory; tests use a fresh synthetic SQLite file and signed local identities, never the hosted DB. Local Playwright success is not a hosted runner result. No push/remote/provider account was configured in M5.

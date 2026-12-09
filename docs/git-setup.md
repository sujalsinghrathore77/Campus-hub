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

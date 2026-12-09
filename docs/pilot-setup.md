# Invitation-only pilot setup

Historical Milestone A verification and its then-unsupported staff boundary are in [staff-role-boundary.md](staff-role-boundary.md). M5 now provides same-college super-admin role management after a trusted initial bootstrap; see the M5 section below. Club-lead assignment still uses the separate controlled setup. The frozen student UI protocol and extracted existing tokens are in [ui-freeze.md](ui-freeze.md).

The existing Site remains owner-private. Its audience allowlist and this application's college admission are separate gates. Do not change audience or grant additional viewers without the owner's instruction. A college invitation does not change Sites access.

## Runtime configuration

Production values are stored through Sites runtime environment settings and applied by deploying a saved version. Do not put them in the hosting manifest, client bundle or Git. The checked-in `.env.example` contains names and safe placeholders only.

`CAMPUS_PILOT_CONFIG` is a JSON object with `id`, `name`, exact `invites`, `clubs`, and optional explicit `domains`. No domains are configured for this pilot. Example structure:

```json
{
  "id": "college-id",
  "name": "Your college name",
  "invites": ["invited-account@example.edu"],
  "clubs": [{"id":"club-id","name":"Club name","initials":"CL"}]
}
```

The user's supplied AIT college account and three named clubs are configured in the protected runtime value. The user's account is **student-only**. No other address/domain, initial lead or real venue was inferred. To add more clubs later, add their stable IDs/names to the same protected configuration and redeploy. Bootstrap inserts missing records without replacing existing records or creating role assignments.

The real sign-in provider is Sites' supported ChatGPT sign-in. Sign in with the account actually admitted by Sites and the college invitation. If that provider email differs from the invited college address, admission correctly fails; do not type the college address into a role switch or bypass the check. An operator must resolve the actual supported account invitation explicitly. No independent Google provider is configured.

`HOLD_TTL_MINUTES` is 120 by default; accepted range is 1–10080. Holds remain pending and expire without staff approval. This value does not configure real college opening hours.

## Assign a known initial lead

1. The invited person first authenticates through the real hosted provider and reaches the college pilot. New accounts receive student access.
2. Use the read-only Sites database viewer/tools to find that exact user in `users` and its active `college_memberships` row. Verify recorded email and Site-local ID with the intended person; do not infer it from a client-supplied name.
3. Prepare `CAMPUS_OPERATOR_CONFIG` in protected Sites runtime settings, using the real college/club IDs and the verified ID/email. The following is a placeholder, **not a configured grant**:

```json
{
  "collegeId":"college-id",
  "assignments":[{"userId":"verified-site-user-id","email":"verified-account@example.edu","clubId":"club-id","role":"lead"}],
  "venues":[]
}
```

4. Redeploy the saved version. The server applies assignments only to existing authenticated users whose stored email and active college membership match. Missing users are not created by this configuration. Confirm the server membership row and authorised workspace. A student submitting the same JSON to an API cannot grant a role.
5. To revoke a role, explicitly configure its `role` as `null` and redeploy. Removing a configuration entry alone does not delete an existing assignment. Do not leave an older grant in configuration while attempting to revoke it through another channel.

This is controlled server setup, not a public admin panel. No lead is configured in the current release because the user did not identify initial leads. Year-specific eligibility also remains conservative until verified academic year records are configured by the operator; self-submitted years are not proof.

## Configure real resources

`CAMPUS_OPERATOR_CONFIG.venues` accepts real resource records with `id`, `name`, `capacity`, `location`, `category` (`Halls`, `Sports`, `Labs`), numeric `opens`/`closes` as IST hours, `increment` (0.25, 0.5 or 1), and an ordered nonempty `approvals` array. Use actual college-approved values. Example shape only:

```json
{"id":"venue-id","name":"Venue name","capacity":100,"location":"College block","category":"Halls","opens":9,"closes":18,"increment":0.5,"approvals":["Resource reviewer"]}
```

This stores the approval chain and opening hours. Approval decisions use the M2 server workflow with separately assigned staff and per-venue workflow chains; these resource records alone do not grant approvals or promise a response time. Changing hours does not cancel existing active holds. Configuration updates use stable IDs; deleting a venue is not an automated cleanup operation.

## Migrations, retention and recovery

Schema-only SQL and Drizzle metadata live under `drizzle/`; the Worker build copies them into `dist/.openai/drizzle/`. Sites applies pending migrations before deployment. Never change applied SQL or journal entries. Local `npm run db:local` targets only the ignored SQLite database; do not run tests/seeds against production.

Events are archived/cancelled, registrations are retained, and asset removal retires metadata only after checking references. R2 objects remain available for an operator-reviewed retention policy. Failed staged uploads are cleaned only when their database commit is known to have failed; uncertain orphan objects are preserved for review. Mutation receipts/audit rows and expired holds are retained; define a college retention policy and backup/recovery process before expanding the pilot. There is no destructive production cleanup endpoint.

## Required real verification

Keep real sign-in and two-user verification incomplete until real sessions exercise them. A successful private deployment, SQLite test, simulated cookie or service bypass does not prove them. Two-user hosted testing additionally requires an already-authorised second Site viewer and an explicitly assigned real lead; the current owner-only audience is unchanged. Real venue details are also required to test real-college bookings. Do not use demo memberships, sample hours/certificates or sample approval states as real data.


## Postgres / staging cutover — blocked setup, 8 December 2026

The existing private deployment still uses its D1 binding. Do not set a Postgres URL on the Worker and assume the Node driver is supported. Restore access to Site `appgprj_6af4b83706388191b1d10c491244082f` first (connector currently returns 404/project_not_found). Choose/authorise a managed Mumbai Postgres project and a private authenticated Node runtime or a separately validated Worker connector. No account/paid plan or hosted credential was created here.

Follow the exact environment names, staging segregation, migration role, verified TLS/pool budgets and release gates in `scale-runbook.md`. Configure `CAMPUS_DATABASE_PROVIDER`, `CAMPUS_DATABASE_URL`, `CAMPUS_DATABASE_TLS`, `CAMPUS_DATABASE_POOL_MAX`; permit `CAMPUS_RUN_MIGRATIONS=1` only in the migration job. Never prefix a secret with VITE_. Hosted migration additionally needs an explicit owner go-ahead; `CAMPUS_CUTOVER_APPROVED` is a script guard, not authorisation. Do not copy production data into synthetic test/CI databases.

Before cutover, verify two real authorised accounts, server-assigned lead/staff roles, actual venues/chains, poster originals/variants and object checksums, then registration/booking and cross-college denial. Configure the minute-based internal outbox/maintenance schedule, metrics dashboards/alerts, backup retention and restore drills. These hosted checks remain unverified. D1 and its original poster bucket must stay intact for rollback; after Postgres receives writes, reconcile its delta before any return to D1.


## M5 managed staff/settings update (supersedes manual-only staff guidance)

After the **first trusted super-admin bootstrap** through existing operator-only CAMPUS_STAFF_CONFIG, an active same-college super admin uses `/admin/clubs`, `/admin/staff`, `/admin/settings` and `/admin/audit`. They can verify/reject clubs with reasons, assign/remove/change Faculty, HOD, Resource admin or Department reviewer for existing authenticated active members and valid club/department/venue scopes. Super-admin handover is supported with last-admin protection. This does not assign club leads; the existing controlled club-lead procedure above still applies. No real grants were made.

Once a college has an administration revision, legacy staff bootstrap stops overwriting managed roles. Once managed college settings exist, pilot bootstrap does not restore old allowed domains. Allowed-domain policy becomes enforced against the actual authenticated email; settings cannot remove the last eligible super admin. New requests use saved expiry/reminders; pending requests retain their original policy. Initial missing department/year data stays empty/unknown rather than invented.

`CAMPUS_ACCOUNT_DELETION_GRACE_HOURS`: default24, integer0–72; immediate account/PII removal, delayed tombstone finalization only. `CAMPUS_GOOGLE_SIGNIN_PATH`: optional trusted same-origin Google gateway route matching `/signin-[a-z0-9-]+` (for example `/signin-google`, only after an actual provider gateway exists). **No independent Google provider is configured**, and no hosted configuration or audience change was attempted. Read account-deletion.md before enabling public release.

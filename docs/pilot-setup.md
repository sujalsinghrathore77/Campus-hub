# Invitation-only pilot setup

Milestone A re-verification and the explicit unsupported staff-role boundary are documented in [staff-role-boundary.md](staff-role-boundary.md). Faculty/HOD/resource-admin/super-admin roles cannot currently be assigned by the existing lead/member configuration. The frozen student UI protocol and extracted existing tokens are in [ui-freeze.md](ui-freeze.md).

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

This stores the approval chain and opening hours. It does not implement approval decisions, a promised response time or confirmed reservations. Changing hours does not cancel existing active holds. Configuration updates use stable IDs; deleting a venue is not an automated cleanup operation.

## Migrations, retention and recovery

Schema-only SQL and Drizzle metadata live under `drizzle/`; the Worker build copies them into `dist/.openai/drizzle/`. Sites applies pending migrations before deployment. Never change applied SQL or journal entries. Local `npm run db:local` targets only the ignored SQLite database; do not run tests/seeds against production.

Events are archived/cancelled, registrations are retained, and asset removal retires metadata only after checking references. R2 objects remain available for an operator-reviewed retention policy. Failed staged uploads are cleaned only when their database commit is known to have failed; uncertain orphan objects are preserved for review. Mutation receipts/audit rows and expired holds are retained; define a college retention policy and backup/recovery process before expanding the pilot. There is no destructive production cleanup endpoint.

## Required real verification

Keep real sign-in and two-user verification incomplete until real sessions exercise them. A successful private deployment, SQLite test, simulated cookie or service bypass does not prove them. Two-user hosted testing additionally requires an already-authorised second Site viewer and an explicitly assigned real lead; the current owner-only audience is unchanged. Real venue details are also required to test real-college bookings. Do not use demo memberships, sample hours/certificates or sample approval states as real data.

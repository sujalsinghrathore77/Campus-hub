# Server-side role setup: current capability and blocked staff setup

This is Milestone A documentation. It does not introduce staff privileges, approval decisions or Milestone B screens.

## Supported club-lead assignment

The deployed server derives identity from Sites dispatch, active college membership from D1 and club roles from `club_memberships`. `db/schema.ts` and the role validation triggers support **lead** and **member** only. The public mutation whitelist has no account/role assignment operation. Browser role switching belongs exclusively to `/demo/` and never grants shared-account access.

1. Identify the intended lead's exact provider account email, the actual college ID and the club ID. Do not infer them from a screenshot or display name.
2. Confirm the person is independently allowed by the Site's existing audience policy and explicitly invited to the college pilot. Do not widen the Site audience as part of this audit.
3. Have that person authenticate normally. Read the resulting `users` row and active `college_memberships` row through the supported read-only database viewer. Verify the Site-local user ID and recorded email with the intended person. Do not invent an ID or create a user from assignment configuration.
4. The authorised operator may set the protected runtime `CAMPUS_OPERATOR_CONFIG` value using the verified ID/email/college/club and `role: "lead"`, as documented in [pilot-setup.md](pilot-setup.md), then redeploy the saved version. The exact existing mechanism is `server/services/setup.ts: controlledSetup`.
5. That mechanism checks an existing user with the matching stored email and active membership before inserting/updating an assignment. An unmatched account is skipped, so verify the resulting membership row; configuration submission alone is not evidence of a grant.
6. Verify the lead can manage its assigned club and that a different student/club cannot. Existing integration tests exercise matching-account grants, mismatched/unknown accounts, explicit revocation and permission denial; they use isolated SQLite data, not production grants.
7. Revoke with an explicit `role: null` entry and redeploy. Removing an entry alone does not revoke an existing assignment. Keep old deployment configurations from reapplying a superseded grant.

Use safe placeholders in documentation; actual email/ID values belong in protected operator configuration. No real assignment was created during Milestone A because initial leads were not named.

## Staff roles: no executable assignment mechanism exists yet

Faculty coordinator, HOD, resource admin and super admin are **not** supported server roles in the current schema, configuration validator or API. There is no staff-assignment table or server policy, and existing lead/member roles are not substitutes. Do not insert unsupported role strings, impersonate a lead as staff, or present environment configuration as a working staff grant.

Accordingly, a real staff assignment cannot be performed or marked verified in Milestone A. Its server-side onboarding remains blocked until Milestone B implements and tests the staff role/membership model and controlled assignment/revocation operation. This is an explicit incomplete capability, not a documented workaround.

Once that capability is authorised in Milestone B, the operator procedure must bind an already-authenticated account to its college and the exact venue/resource/department scope. Faculty/HOD access must follow the applicable venue chain; resource admin and super admin scopes must be explicit. Grants and revocations need an identified operator and an audit reason. Confirm the persisted assignment and run success, denial, wrong-scope and revocation checks before declaring a staff account usable. Names, exact account emails and venue scopes have not been supplied.

## Approval-chain boundary found in the repo

- `venue_resources.approval_chain` stores a JSON array of display strings; current venue setup is driven by protected environment configuration and a redeploy. There is no no-redeploy chain editor.
- Existing bookings remain `pending` until cancellation or expiry. A booking does not snapshot an ordered chain of typed decision steps. There are no approval/rejection/override endpoints or decision-reason records.
- `audit_records` currently records general operations, actor, time and request ID. This is not the required per-step decision/reason audit model.
- Database overlap prevention is already present: active pending holds conflict when `new.start < old.end` and `new.end > old.start`; adjacent intervals remain permitted. Preserve this invariant for approved/blocked/overridden states in Milestone B.
- Any later queue migration must preserve existing pending rows, assign their chain snapshot through an explicit non-destructive migration policy, and avoid automatically approving or discarding requests. No such migration was run here. The current production booking table is empty; this does not remove the migration requirement.

## Exact hosted verification blockers

Read-only checks in Milestone A found one allowed Site account, one authenticated user/active college member, zero club memberships, zero real venues, zero bookings, zero events and zero poster assets. There is no second independent authorised hosted session and no named lead. Therefore lead-publishes-with-poster → other-student-registers/questions → lead-replies cannot be executed against the hosted app. Local simulated sessions and passing server tests do not satisfy that requirement.

Needed before that check: an explicitly named initial lead with verified account identity and club assignment; a second independently authenticated account already authorised for Site and college access; and access to both sessions. Real venue names, capacities, opening hours, expiry policy, ordered decision roles and staff account scopes are also missing for the next milestone. Site access, roles, records and runtime settings were not modified by this audit.

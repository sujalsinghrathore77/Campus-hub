# Resume Campus Hub in T3

Open the **existing local Git checkout** in T3 under the new Codex account:

    /Users/ssr/Documents/Codex/2026-11-12/files-mentioned-by-the-user-campusevent/outputs/campusevent

1. Read AGENTS.md for repository rules, then DEVELOPMENT_STATUS.md for Git state, verification and blockers.
2. Read PROJECT_CONTEXT.md for the role and service map, then DEVELOPMENT_ROADMAP.md for release order.
3. Run git rev-parse --show-toplevel, git rev-parse HEAD and git status --short --branch. Match the status ledger before editing. A fresh GitHub clone omits four locally recorded commits, pending edits and untracked files, including this handoff. If using another machine, arrange an owner-approved private transfer of local Git history plus reviewed tracked edits and untracked source/docs. Exclude credentials, databases, build outputs and tool auth caches. Authenticate the new environment separately.

**Current state, 18 December 2026:** The existing production Worker serves /sign-in, protects admin/API routes and reports Firebase configuration pending. The existing APAC D1 has 16 applied migrations and no college, invitation, user or staff records. The working tree contains locally verified production auth and invitation hardening. The live Worker predates these fixes. R2 error 10042 persists and requires owner-approved activation.

**Resume here:** Use the production takeover checkpoint in DEVELOPMENT_STATUS.md for exact Firebase, pilot and R2 setup. Once the owner configures Firebase and approves the pilot and deployment, deploy the existing production entry and verify real sign-in, registration, session refresh, logout and denied access. Use the existing database and keep the static demo frozen.

**Latest checkpoint:** The hardened production Worker is deployed at 100%, Firebase readiness and the Google redirect are verified, and the admin console supports student invitations. See the latest DEVELOPMENT_STATUS.md checkpoint for the exact pilot configuration and test results. Await the approved initial admin email and college domain, then initialize the existing D1 and verify real sign-in. Continue with separate-session event and booking checks after authenticated users are available.

**Pilot initialization:** The college and acharya.ac.in are present in production D1. The exact initial administrator address still needs confirmation before issuing an invitation.

**Bootstrap invitation issued:** The exact owner-confirmed address has a five-day enrollment invitation. Real Google sign-in is the next required step before granting super-admin access.

**OAuth callback repair deployed:** A fresh invalid-code probe now reaches Google and returns 401. The owner needs to start a fresh Google sign-in to verify the real exchange and enrollment.

**First administrator activated:** Real Google enrollment succeeded and the exact approved Firebase account is the sole production super admin. Verify /admin/ in the owner session.

**Milestone 02:** Owner verified live super-admin access. Production sample Insights hidden. Existing D1 has one active member and zero clubs, venues or chains. Await approved pilot accounts and real club/department/venue details to run authentic cross-role acceptance.

**19 December:** Owner proved live cross-device publication and role onboarding. Dandiya Night has no event end time. Save the actual end time before retrying volunteering; leave pre/post-event shifts for future work. See DEVELOPMENT_STATUS.md for the production corrections and remaining live checks.

**Release:** Volunteer validation, styled onboarding, club table clarification and poster availability handling are live. Anonymous production checks passed; authenticated device checks remain.

**24 December:** Reference sign-in and protection redirects are live. See DEVELOPMENT_STATUS.md for the release evidence and screenshot paths. Verify a fresh real Google login from a signed-out admin tab and repeat for an invited student. Internal deadline 27 December, presentation 29 December.

**Student workspace:** Production D1 has no venue configuration. The student Book view now reads active venue records and renders private occupancy without details. See DEVELOPMENT_STATUS.md for admin setup and targeted test evidence. Capture mobile screens with an authorized student session after deployment.

**Student venue release deployed:** Worker version 317ef4e0-4e50-4b35-abfd-dd9ccdea4fbd is live at 100%.

**Student venue reference restoration:** Book and Pick a slot use the original student visual components with read-only D1 occupancy. Production is still awaiting approved venue configuration. Use the latest DEVELOPMENT_STATUS.md entry for test evidence, 390×844 captures and the two-device acceptance check.

**Reference restore deployed:** Worker 28096490-6aa8-4d0b-a4b2-f8b2e1cef0bc is live at 100%. The review images are .local-data/student-venue-review/book-390.png and schedule-390.png.

**Student UI polish deployed:** Worker 71df6846-1eba-4dfb-88c4-2be1acb6d90e is live at 100%. Rollback version 28096490-6aa8-4d0b-a4b2-f8b2e1cef0bc remains available. See DEVELOPMENT_STATUS.md for the four before/after screenshot pairs, exact demo PNG comparisons and student preview checks. Live authenticated student verification remains pending.

**Student Home spacing deployed:** Worker 989e7672-bd2f-4b20-a906-c8add2ce1226 is live at 100% with keep-vars. The rollback version is 71df6846-1eba-4dfb-88c4-2be1acb6d90e. The real student Home filter strip, header actions, empty state and club rows use the approved spacing. Both Home states were verified in isolated preview and all ten archived demo PNGs matched exactly. See DEVELOPMENT_STATUS.md for screenshots and release checks. A real production student session and phone remain to be checked.

**AIT student self-registration deployed:** Worker 30b81dda-220b-4352-9f03-ea23a12b170b is live at 100% with keep-vars. Previous version 989e7672-bd2f-4b20-a906-c8add2ce1226 remains available. Migration 0016 adds private student registration fields. Production AIT has the verified domain and zero configured departments. A super admin must enter the official department list in Admin → Settings → Departments, then verify a fresh verified college Google account can onboard and appear in People → Students. See DEVELOPMENT_STATUS.md for checks and OAuth details.

**AIT onboarding configuration restored:** The owner approved 12 department choices. One guarded, idempotent insert populated AIT's existing profile settings in production D1, and readback confirmed 12 unique choices. Worker 6868d6fd-ab19-43ba-b92a-c3ee2fc5929d adds retry and form recovery, and lets the existing external super admin edit department metadata with the email allowlist preserved. Rollback Worker 30b81dda-220b-4352-9f03-ea23a12b170b remains available. An authorized first-time AIT student still needs to verify registration and returning sign-in live.

**Club selection and invited Gmail leads deployed:** Worker 880c42c1-9ac7-4790-a649-28a06f5e920c is live at 100% with keep-vars. Rollback is 6868d6fd-ab19-43ba-b92a-c3ee2fc5929d. Admin Clubs now retains selection by D1 ID and shows club-scoped lead invitations and removal controls. Exact Gmail invites grant club leadership only after verified Google sign-in and expire after seven days if unused. No migration or production data writes were required. Verify a real invited Gmail sign-in and role removal with an authorized pilot account.

**Invited Gmail sign-in follow-up:** Worker e0fd5ac9-5104-4ffd-9cb9-6ede851248b7 is live at 100% with keep-vars. Rollback is 880c42c1-9ac7-4790-a649-28a06f5e920c. Production logs showed a generic authorization rejection, while D1 confirmed one accepted Gmail invite and active club membership and no additional pending Gmail invites at review time. The callback now resolves the verified Gmail invite and role before issuing a session, opens the club dashboard directly and reports non-sensitive diagnostic stages and reference IDs. A previously blocked teammate should retry in Safari or Chrome using the exact invited Gmail. If still blocked, share only the reference and approximate time. See DEVELOPMENT_STATUS.md for verification limits.

**Club lead booking and splash release:** Worker 25e091e1-dd71-46bb-9e98-103beba5bc2a is live at 100% with keep-vars. Rollback is e0fd5ac9-5104-4ffd-9cb9-6ede851248b7. Production has three active AIT venue records, zero configured chains and zero requests. Configure reviewers and chains before testing a real approval. The lead workflow now times out and recovers, lists real venue resources, validates chain readiness, and shows persisted holds after submission. The inline splash, install assets and lead tab changes are deployed. Screenshot is .local-data/campus-loading-390.png. No authenticated production workflow or physical Android install was exercised. The admin console was excluded as instructed, so venue-card and dashboard readiness warnings are pending an explicit scope exception.

**Club lead venue booking:** The real Bookings tab opens the shared venue catalog. Slot selection leads to a faculty-scoped request form, and My requests shows status, history and the linked confirmed-booking event editor. D1 migration 0017 scopes handoff alerts to the recorded reviewer. Production has three halls scoped to `ISE` and no configured approval chains or active reviewers. Activate the relevant Faculty and HOD, assign the club's coordinator, and save each hall's workflow in Admin. Add a scoped Resource admin only for venues that require that step. Start the live cross-role check once configuration is ready. See DEVELOPMENT_STATUS.md for the isolated 82-test results, 358 and 390 px captures and remaining live checks.

**Production deployment:** Worker `4ebb72de-36a3-4d78-8182-8b6e45021107` serves 100% of traffic with existing settings. Use `25e091e1-dd71-46bb-9e98-103beba5bc2a` to roll back the complete booking milestone. The intermediate release `87d766ff-c141-47ce-8aed-ce807aceeb8e` also remains available. Firebase readiness, signed-out route and API protection, and final booking assets were verified live. Approval and student calendar checks with real accounts are pending.

**Club lead mobile slot picker:** The real slot detail uses a compact venue header, calendar/date strip, tappable timeline and action panel above navigation. It explains unavailable times or missing reviewers before the existing request form. No D1 migration or production data write was required. See DEVELOPMENT_STATUS.md for the 82 targeted tests and three mobile widths. With an authorized club-lead account, check a short slot, the calendar picker and the production readiness message, then repeat with a venue whose approval route is configured.

**Slot picker deployment:** Worker `a77f2a35-a4e6-48ed-8fed-b64156a47814` is live at 100% with existing settings preserved. Rollback is `4ebb72de-36a3-4d78-8182-8b6e45021107`. Production assets and signed-out route protection passed live checks. Authenticated production testing remains pending.

**Lead event organization and approval checks:** Real Lead Events has lifecycle menus, lazy draft creation, revision-checked draft deletion, management archive and canonical IST filters. Short booking selections use the visible time summary. D1 readback on 25 December found three halls at 09:00–20:00 with scope `ISE` and no chains, no active reviewer accounts or invites, and no Sahitya coordinator. Four existing blank drafts were left intact. An authorized super admin must activate the real Faculty and HOD accounts, assign Sahitya’s coordinator and save each hall’s chain. The chain editor supports scoped reviewer selection. See DEVELOPMENT_STATUS.md for exact setup, 88 tests, mobile screenshots and the remaining real-account handoff test.

**Deployment:** Worker `6f12b1d3-3931-426f-a22a-3ddba0234ec0` is live at 100%, with rollback `a77f2a35-a4e6-48ed-8fed-b64156a47814`. The new production assets, Firebase readiness and signed-out route protection passed. No production reviewer was created or assigned. Real production cross-role verification is pending configuration.

**Lead workspace performance:** Measured before editing in Chromium at 390 px. The problem included repeated full session, volunteer and venue reads, plus the editor chunk and duplicate capability request. Lead tabs now reuse session state and short-lived account-scoped list snapshots. Booking schedules and writes retain authoritative server checks. No migration, production data write, or approval change was needed. See DEVELOPMENT_STATUS.md for timings and the remaining real phone and browser checks.

**Performance deployment:** Worker `28496936-ef01-4105-8402-14d42e1e74b6` serves 100% of traffic. Rollback is `6f12b1d3-3931-426f-a22a-3ddba0234ec0`. Browser regressions and all ten demo PNG comparisons passed, along with 123 targeted tests, typecheck, build and Worker smoke. Verify signed-in tab switching, filters and first editor open on the original phone and network. Live checks covered assets and signed-out protections.

**Gmail staff invitations:** Admin → People can create seven-day Gmail invitations for Faculty coordinator, HOD and Resource admin. Faculty and HOD use the saved department identifier `ISE`, shown with its display name. The invited user signs in with the exact verified Google address and opens their staff workspace. Department Reviewer is demo-only and remains outside Gmail enrollment. See DEVELOPMENT_STATUS.md for expiry, revocation, scope checks, isolated OAuth and booking verification, and the real account checks. No live invitation or role assignment was created.

**Gmail staff release:** Worker `d41680a1-2111-4e02-bac0-adfc77d67a6d` is live at 100%. Rollback is `28496936-ef01-4105-8402-14d42e1e74b6`. Live checks covered the sign-in assets and signed-out protections. The owner can now send the real staff invitations through Admin → People and verify acceptance and approval routing.

**Faculty workspace:** Calendar's original effect restarted availability on workflow serverTime changes. It now uses an eight-second deadline, retry, scoped D1 availability and a real empty state. Faculty, HOD and Resource admin share the compact header. An accepted Gmail Faculty invite for `ISE` exists in production and matches the intended earlier policy. No auth domain, venue chain or production record changed. See DEVELOPMENT_STATUS.md for checks and captures.

**Faculty deployment:** Worker `07794f8d-3bfd-412f-accc-ab413094f0e8` is live at 100%. Rollback is `d41680a1-2111-4e02-bac0-adfc77d67a6d`. Typecheck, 40 targeted tests, build, Worker smoke and both Faculty Playwright runs passed. Live signed-out route protection and Firebase readiness passed. Verify the calendar and avatar menu with real staff accounts, and check the left-edge overlay on the original phone.

**Faculty coordinator assignment:** Admin → Clubs searches eligible Faculty and saves the existing college membership key. D1 shows two active invited Gmail Faculty and one HOD in `ISE`, with no saved coordinator change or venue approval chain. Current booking snapshots keep their reviewers during replacement. For authenticated acceptance, make the intended assignment in Admin and confirm it in Faculty Profile. Configure the authorized venue chain before trying a live Faculty → HOD approval. See DEVELOPMENT_STATUS.md.

**Coordinator deployment:** Worker `e2593c26-c546-4e8b-a913-3bfe5d28a8f0` is live at 100% with existing settings. Rollback is `07794f8d-3bfd-412f-accc-ab413094f0e8`. Typecheck, 61 targeted tests, two isolated Playwright runs, build and Worker smoke passed. Signed-out production checks confirmed the new admin bundle, Firebase readiness and protection on the selector. Real assignment and reviewer handoff remain pending.

**Club publishing and session continuity:** Registration fields are checked before confirmation. New post offers Announcement, Event registration and Volunteer call. The editor stays mounted through browser history restore and temporary refresh errors. The private Supabase Free adapter is ready. Live poster provisioning requires the project URL and a replacement secret via private input after revoking the pasted credential. See DEVELOPMENT_STATUS.md for the tests and live verification.

**Publishing deployment:** Worker `c75a5e52-fdf2-4aa8-8259-c7e516a935b5` is live at 100%. Rollback is `e2593c26-c546-4e8b-a913-3bfe5d28a8f0`. Live signed-out checks passed. Authenticated acceptance and storage setup remain pending.

**Poster storage activated:** The private Supabase Free bucket `campus-hub-posters` was verified for authenticated upload, read and deletion, with anonymous reads denied. Worker `185eb013-d6aa-4b91-a497-c90819aba6df` serves 100% of production traffic and reports uploads enabled. Rollback is `c75a5e52-fdf2-4aa8-8259-c7e516a935b5`. Verify draft and published behavior with a real club lead and a student on a second device.

**Publishing audit:** The reported poster failure was a production 503 before Supabase. Workerd reproduced the unsupported redirect mode at the production compatibility date. Manual redirect handling fixes the call without following redirects. Shared club leads have four explicit actions, announcements support a scoped audience, and uploads attach atomically. See DEVELOPMENT_STATUS.md for the incident reference and release checks.

**Publishing audit release:** Worker `ad4d7d7a-7ce3-44dc-8c61-e0790dab3bc5` is live at 100%, built from `e4316ab5853973a51fd161796ce26b1a086086fe`. Roll back to `185eb013-d6aa-4b91-a497-c90819aba6df`. The 167 targeted tests, four browser runs and ten frozen demo comparisons passed. The Sahitya lead confirmed a live poster upload, and D1 confirmed the linked asset on a published post. Student-side image visibility, registration and volunteering still need a live check from an independent student account. No D1 migration, storage configuration change or production test publication was required.

**Registration on an existing post:** Use Club lead → Events → post actions → Add registration or Manage registration. The same action is on Edit post. Announcements keep their original D1 event ID, publication time, audience, poster and original URL. Existing participants and volunteers stay on that record. A super admin can open Manage registration from a published post's detail page. For an authenticated production check, use a real planned post and a separate eligible student account. Verify the original image and URL, register, confirm the participant in the lead view, then check pause, reopen and close.

The same-post registration release is live at 100% on Worker `b67fecb2-2ba7-43dd-aeea-5bb99f9be000` from source `4631bd684f80aba1523b08e69bd738504afda70c`. Roll back to `ad4d7d7a-7ce3-44dc-8c61-e0790dab3bc5`. The authenticated club lead and independent student production check is pending.

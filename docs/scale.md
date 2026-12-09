# Scale milestone — thresholds and evidence

## Predeclared acceptance thresholds (8 December 2026)

Local isolated Postgres, same machine, no WAN. Registered population is not concurrent traffic.

| Scenario | Threshold |
|---|---|
| Feed / availability, 50 concurrent requests | p95 ≤250 ms; p99 ≤750 ms; unexpected error rate 0% |
| Booking submit / approval, 50 concurrent requests | p95 ≤500 ms; p99 ≤1500 ms; unexpected error rate 0% |
| Registration, 50 concurrent requests | p95 ≤500 ms; p99 ≤1500 ms; unexpected error rate 0% |
| 500 same-slot submissions | exactly 1 active hold; 499 explicit conflicts |
| 5,000 registration submissions / 200 seats | exactly 200 registered, 4,800 waitlisted; one row/user/event; stable committed queue order |
| Cancellation retry | exactly one promotion of the earliest eligible waitlisted row |
| Venue change / 5,000 recipients | enqueue request ≤500 ms; all 5,000 notified once ≤60 seconds; bounded worker transactions |
| Expiry / reminders at 500,000 seeded users | job invocation budget 2 seconds plus one bounded final batch; resumable; no scan of all users |
| Isolation | no cross-college private record visible under stress |

Tier 1: small pilot. Tier 2: 100,000 registered users across many colleges, must be measured at explicit concurrency. Tier 3: 500,000 registered users, schema and adapter must permit growth without a domain redesign; production traffic is not proven by a local seed. No launch capacity claim until hosted load, recovery and operational checks pass.

Results are recorded under `../scale-milestone/`; detailed limits and blockers will be appended after actual runs. Do not interpret a blank result as passing.

## Measured local result

8 December 2026. Container `postgres:17.7-alpine`, Colima profile `campus-scale`: 4 vCPU, 6 GiB RAM, 20 GiB virtual disk; host Apple M5, 10 cores, 16 GiB RAM. Node 26.13.0, pg 8.23.1, pool max 50. Each operation has 1,000 samples at 50 in-flight adapter calls. Feed and availability include their public cache (3s TTL plus DB epoch check); these are **not cold-cache HTTP latency**. Booking submit/approval measure the transactional service operation, excluding the full view projection/HTTP response. Registration includes event-lock contention and database capacity enforcement.

| Seeded users | Operation | p50 ms | p95 ms | p99 ms | Errors / samples | Result |
|---:|---|---:|---:|---:|---:|---|
| 100,000 | feed | 2.52 | 6.00 | 37.94 | 0 / 1000 | PASS |
| 100,000 | availability | 1.42 | 8.98 | 24.20 | 0 / 1000 | PASS |
| 100,000 | registration | 160.41 | 196.14 | 256.02 | 0 / 1000 | PASS |
| 100,000 | booking submit | 60.49 | 243.48 | 377.95 | 0 / 1000 | PASS |
| 100,000 | approval decision | 75.55 | 330.37 | 480.55 | 0 / 1000 | PASS |
| 500,000 | feed | 3.77 | 15.88 | 66.70 | 0 / 1000 | PASS |
| 500,000 | availability | 1.16 | 10.23 | 22.80 | 0 / 1000 | PASS |
| 500,000 | registration | 154.77 | 201.25 | 266.79 | 0 / 1000 | PASS |
| 500,000 | booking submit | 57.47 | 249.99 | 404.49 | 0 / 1000 | PASS |
| 500,000 | approval decision | 71.41 | 320.70 | 485.94 | 0 / 1000 | PASS |

All measured local thresholds passed. At 100k, 20 of 100 configured colleges have 5,000 users each, 20,003 events and 400,000 interests; at 500k, all 100 colleges are populated, with 100,003 events and **2,000,000 interests**. Exact large-dataset counts/checksums are in `recovery.json`; `n_live_tup` in the load JSON is a planner estimate and can lag. The synthetic scenario uses many venues to exercise independent bookings; it does not model 50 simultaneous decisions on one request as 50 successful decisions.

- 500 submitted same-slot inserts through the Postgres adapter pool: **1 winner / 499 exclusion conflicts**. These exercise the DB exclusion directly; native service validation, adjacency, chain decisions and permission cases also have integration tests. Fifty physical DB connections serve the submitted burst, not 500 connections.
- 5,000 simultaneously submitted registration promises, pool 50: **200 registered / 4,800 waitlisted**, one user/event row. Committed queue ordering is allocated under the event lock, not based on untrusted client time or a promise of network arrival order. Replaying 20 registration requests creates no duplicate; cancellation retry promotes the earliest eligible waiter once.
- Venue change: request enqueue **5.73ms**, worker **256.07ms**, **5,000 rows / 5,000 unique recipients**. Separate native test cancels a recipient after enqueue and runs two workers, preserving delivery exactly once at the database notification layer. No outbound email/push was sent.
- Indexed expiry: 5,000 due holds expired in **682ms at 100k** / **757ms at 500k**. Resumable reminder batches and one audit/expiry are integration tested.
- Backup **1.69s**, restore **11.58s** to a new isolated database. Every dumped table's count/checksum matched. Expand/backfill/concurrent-index/contract probe changed 100,003 synthetic events while **63,999 old-version reads** succeeded, zero errors. This is a local compatibility drill, not production zero downtime or an RPO/RTO guarantee.

Full command output, percentile JSON, EXPLAIN ANALYZE/BUFFERS, recovery manifest and screenshots are under `../scale-milestone/`. Earlier failed runs are retained separately. All existing tests use the asynchronous Postgres adapter for service calls; fixture setup/assertions use a synchronous worker so the original assertions remain executable. SQLite runs exclude only the separately added native Postgres tests, which run in the container suite. The poster object-count assertion was strengthened for original+two variants, with ownership/cache and rollback checks retained.

## Before / after and bottlenecks

Baseline: 248 tests, typecheck/build/Worker smoke passed. No comparable D1 hosted throughput/latency run was authorised or performed, so there is no invented D1-versus-Postgres speedup. Initial native Postgres run (without final compatibility revision protection) is retained as intermediate evidence; final numbers above are the accepted local run. New runtime tables and indexes are expand-only. Existing D1 migrations 0000–0005 are unchanged.

Found/fixed: parallel fixtures installed GiST into disposable schemas (public extension plus install lock); SQL compatibility count/alias/trigger differences; an eligibility gap in native waitlist promotion; N+1 notification inserts (now one bulk insert/batch); a reminder cursor starvation risk (receipt exclusion in the due query); audience cancellation/rejoin races (historical audience cutoff); 16-bit thumbnail rounding; old/new writer revision coordination; Worker test-harness bundling of Node-only pg code. The Worker build now rejects Postgres/testing/dev imports. Dependency audit is 0 vulnerabilities after a tested esbuild override. Failed logs remain evidence, not passing runs.

Remaining compatibility costs: the D1 path, community publishing/lifecycle/discussion/social mutations and D1 maintenance still load snapshots; they have **not all been retired**. The PG hot-data/session/workflow paths avoid those snapshots. Native keyset endpoints are available, while the frozen session protocol retains nested detail offsets. The full staff view has explicit directory/result caps (100 venues/staff/requests, with request cursor); a load scenario seeded 101 resources including the dedicated contention venue. Transaction benchmarks do not prove the frozen staff client's pagination beyond that cap. Cutover must wait for that compatibility/client review, broader fan-out migration and cold-cache/full-HTTP testing. College revision protection remains a shared lock while old writers exist; do not remove it just to improve a benchmark.

## Cache / protection / posters

Public cache is college-scoped, max 500 entries, 3s TTL. Event/booking/block writes bump a DB epoch transactionally; all app instances check it before reuse. Cached hold expiry can be pessimistic for up to 3s. Decisions always use the primary and constraints. Private/session/count/notification records are never placed in the public cache. Current frozen UI session reads use the bounded read model; cache latency above is measured on the native public read endpoints, not a claim that every session query is cached.

Mutation limits: 120/user/min and 600/trusted-IP/min; uploads 5/user/min and 30/IP/min, plus existing hourly checks. Atomic fixed windows can allow a double-window boundary burst. API body streams remain bounded. Missing providers/unavailable services surface a typed error and request ID; no demo fallback. Poster originals and 320/768 variants keep ownership checks/alt text and use private 1-day immutable browser caching. Existing frozen image URLs keep returning originals; variants are opt-in via width query and are not claimed to have reduced current UI transfer size. A browser-cached poster can remain visible for that cache interval after access is withdrawn. No shared CDN-public cache of drafts.

## Cost examples — estimates, not sizing promises

Official pricing checked 8 December 2026; see the ADR citations. Example Supabase Pro + Large compute: $25 base + ~$110 compute − applicable $10 compute credit ≈ **$125/month** before disk/egress/backups/app host. XL example ≈ **$225/month** before extras. A hypothetical 100GB disk adds ~$11.50 beyond 8GB included at $0.125/GB; 200GB adds ~$24. Do not assign either plan a CampusEvent user capacity from this local VM run. Poster bucket/storage and application hosting are separate; no plan purchased. D1 row-read/write billing and per-college database alternative are compared in the ADR. A paid production budget requires measured traffic, disk/poster volume and region/runtime selection.

## Blocked / not proven

- Sites project lookup returns `project_not_found` / 404 for the existing private project; no source push, save-version, deployment or access-policy change occurred. Last private deployment and real two-user flow were not reverified here.
- No managed Postgres account/credentials or private authenticated Node runtime selected. Node pg is not a drop-in Worker binding. Hosted staging, deploy/rollback, India latency, production pool/disk/hosting limits and actual hosted capacity are BLOCKED.
- CI workflow is written; the equivalent local commands passed, but no hosted CI run was dispatched/verified. Metrics/log/job code and alert thresholds exist; dashboards, alert delivery and minute-based host scheduling are not configured or exercised.
- D1 export/import and object transfer against real hosted data are deliberately NOT RUN without owner go-ahead. Offline synthetic export/dry-run/apply/checksums and database restore are tested. The offline JSON transfer materialises records in memory and is intended for the almost-empty pilot; it is not a proven bulk migration tool for 500k real users.
- No real network users, Play Store/mobile device network, sustained soak test, production Tier 2 throughput or Tier 3 traffic proof. Local seed size is not concurrent users. No current D1 performance baseline.
- No M4 volunteering, attendance, payments or outbound notification delivery was started. No proposed visual fix applied.

## Additional isolation evidence

`node scripts/scale/isolation.mjs` exercised the actual HTTP handler with server-derived identities on the 500,000-user dataset: **1,000 requests at concurrency 50**, 334 authorised session reads, 333 denied staff-queue reads (403) and 333 denied cross-college registration attempts (404). College/role fields in query/body did not grant access. **0 leaks, 0 unexpected failures**, registration rows stayed 1,000 before/after. Duration 1320.53ms. This is local handler traffic, not a network/managed-host benchmark. Rate buckets and safe logs are expected synthetic operational writes; no hosted DB was contacted.

## Compatibility retirement / constrained HTTP follow-up

The prior remaining-compatibility paragraph is historical. Current operation-by-operation retirement and retained exceptions are in [compatibility-retirement.md](compatibility-retirement.md). Final local suites: SQLite266pass/6native-only skips, Postgres272pass; typecheck/build/Worker smoke passed. Full raw output,100k/500k comparisons and failures are in the parent `CampusEvent-Compatibility-Retirement-Report-2026-12-08.md`.

New HTTP evidence: four Node instances ×2 pool clients, shared PgBouncer transaction pool max5;5000registrations admitted8.95s/allinitial200/no retries, final200registered/4800waitlisted. The earlier failed burst remains reported and does not prove cold capacity. Induced pool exhaustion gave20typed503s, p95/max2.25s, observed queue8 and recovery200.

A separate1800.08-second20rps mixed run returned36001×200 with0missed requests,80%reads/20%writes and30process recycles. Mixed minute p95 22.75–52.09ms; conservative final-five-minute/first-five-minute p95 bound1.20×. App-process RSS peaked145.36MiB; gateway grew1.83MiB over minute-five baseline at its later maximum. Handler read/write p95 47.35/20.35ms is distinct from mixed client end-to-end quantiles; separate client operation quantiles were not stored. Local database memory was sampled late (2.794GiB), not continuously; VM volume69%used. Co-located load/testing activity and recycled process lifetimes limit these results. No production/WAN/managed-host sizing claim.

UI: Home358 remains401changed pixels/max12 against a0-pixel same-build noise floor; seven other pairs0. Two originally mis-sized baselines were replayed from the preserved old build at844height, with originals retained. No UI fix applied. Hosted access/setup remains BLOCKED; no hosting change authorised or attempted.

## 9 December NAT/contention evidence supersedes the old IP policy

Authenticated IP-sharing limits above describe the earlier build. Current user-scoped policy and protected unauthenticated campus override are in [rate-policy.md](rate-policy.md). The controlled one-IP5,000-user HTTP case changed from600successful/4400rate-limited to5000successful/0rate-limited on identical fresh5,000-user schemas/pool50. Both50-user cases succeeded. Earlier tight-pool/dirty-data503failures are retained separately.

The scoped Postgres community guard removes false college-revision retry failures in the tested mixed cohort: first-attempt224/244/244conflicts at50/200/500concurrency become0/0/0; all1,000operations succeed in each after run. This does not establish a latency pass: after p95=1097/3478/10203ms. Native booking/approval locks and shared compatibility revision/cache signals remain. See [scoped-community-guard.md](scoped-community-guard.md).

The new15-minute50rps HTTP/PgBouncer protocol, retained raw-sample methodology and gates are in [nat-contention-evidence.md](nat-contention-evidence.md). Final results, memory, exact pooled quantiles, co-located test activity and raw command output are recorded in `../CampusEvent-NAT-Contention-Report-2026-12-09.md`; do not infer production capacity from the offered rate or5,000synthetic accounts.

Home358's401-pixel edge-only variant is reproducible by viewport history in the identical build, with equal computed styles/geometry/loaded fonts and0scroll. No CSS fix applied. Final freeze pairs: seven0pixels, Book390107pixels confined to the Book SVG edge; report retains that nonzero result. CI remains BLOCKED for lack of a repository/dispatch setup, not marked hosted-passed.

Final sustained follow-up:900.054s at50rps,45,001×200,0misses/errors/guardconflicts; pooled p50/p95/p99=4.09/61.83/81.95ms from45,001retained JSONLsamples. Read p95/p99=25.07/30.25ms,write=80.66/468.87ms. Last5min/first5min p95=1.383×; persistent appRSSmax167.95MiB,gateway176.98MiB. No process recycling. Local reference gates pass; longer-duration drift and production capacity remain unproven. Full evidence/command output in the9December report.


## M4 quick checks — 9 December 2026

The new 500-concurrent mixed HTTP profile returns all 1,000 first attempts successfully with zero guard conflicts, but approval/submit p50 remains about 9.47 seconds. Post-command projection is ~8.60 seconds at p50, including ~7.80 seconds of pool queueing; command p50 is ~426/430ms. Sampled lock wait is approximate, not exact server CPU time. This is a known latency limit; no risky response/projection rewrite was included. Full distributions and instrumentation limits are in the M4 report.

The local signed-provider handoff/session model admitted 5,000 one-IP users in 55.00 seconds with zero legitimate rejection, while 6,200 invalid assertions received 6,000×401 and 200×429. This is not a Sites/Google credential-entry benchmark. Existing unauthenticated ceilings were retained.

For M4, 5,000 simultaneous preconnected HTTP applications initially produced PG35×200/4965×503 and SQLite125×200/4875×503. All rejected responses were typed and bounded; after separate bounded same-key retries each database held 5,000 unique applications. Most initial requests were rejected, so this is overload/correctness evidence rather than successful 5,000-way capacity. Cold-TCP failed attempts and raw samples are retained. Admission cap32 applies per DB adapter/process. Local SQLite is not hosted D1 performance. See the parent M4 report and [volunteering.md](volunteering.md).


## M5 minimal acknowledgement measurement — local only

The controlled 500-concurrent/1,000-operation HTTP+PgBouncer rerun compares full post-command projection with minimal committed responses. 5,000 synthetic accounts, one college,250 each registration/approval/booking-submit/question, Node26.13.0, PostgreSQL17.7, PgBouncer1.26.1 transaction pool50, one app pool50. Both runs returned1,000 initial200s with0 conflicts/retries. Raw JSONL samples are retained in parent m5-account-admin/latency-{before,after}-500/.

| Operation | Before p50/p95/p99 ms | After p50/p95/p99 ms |
|---|---|---|
| Registration |663.01 /989.76 /1446.93|899.39 /1178.31 /1229.01|
| Approval |8882.04 /9547.91 /9731.60|1066.90 /1556.02 /1721.84|
| Booking submit |8861.14 /9396.98 /9713.77|1333.22 /1795.70 /2035.47|
| Question |1121.22 /1463.29 /1953.00|1231.22 /1460.23 /1504.57|

Approval and submit acknowledgements improved; registration/question medians did not. Separate projection GET latency remains and is excluded from POST acknowledgement. The short after run produced no memory samples. This is a local finite cohort, not managed-host capacity, sustained-load or WAN evidence. An earlier exploratory run used default50 concurrency by mistake and is retained separately, not labelled500.

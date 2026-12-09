# ADR 0004 — add Postgres, retain D1 until verified cutover

Date checked: **8 December 2026**. Status: accepted for local implementation; **hosted cutover blocked and not authorised**. No account or paid plan created. Provider figures below are documentation values, not CampusEvent benchmarks.

## Decision

Recommend a managed Postgres primary in Mumbai (Supabase is a candidate), with transaction pooling, same-region application workers, per-event locks, range exclusions, a transactional outbox and independently scalable read replicas. Keep Sites identity and poster ownership policy; Supabase Auth is not required. No browser receives a database service key. Start with bounded SQL and indexes; only consider college partitioning after measurements. Do not promise 1 lakh / 5 lakh production users from seeded row counts.

## Current official comparison

Every numeric provider limit in this table was checked on 8 December 2026 at the cited page. Prices are USD, exclude taxes and are estimates until a plan is selected.

| Topic | Cloudflare D1 | Managed Postgres / Supabase |
|---|---|---|
| Transactions | Prepared `batch` is transactional; explicit SQL transaction statements are rejected. No Postgres `SELECT FOR UPDATE`/GiST exclusion mechanism. Existing CAS/SQLite triggers remain supported. [D1 API](https://developers.cloudflare.com/d1/worker-api/d1-database/) | ACID transactions, row locks and GiST exclusion constraints support per-event contention and `[start,end)` booking overlap. [PG17 locking](https://www.postgresql.org/docs/17/explicit-locking.html), [PG17 ranges](https://www.postgresql.org/docs/17/rangetypes.html) |
| Size / query limits | Paid: 10 GB/database, Free: 500 MB/database; 100 bound parameters/query; 30-second query duration. D1 scales via multiple smaller databases. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) | No fixed requests-per-second guarantee. Compute/disk dependent. Recommended DB size: Micro 10 GB, Large 200 GB, XL 500 GB; these are recommended sizes, not throughput promises. [Compute and disk](https://supabase.com/docs/guides/platform/compute-and-disk) |
| Write concurrency | A primary database's serialized execution remains a contention boundary; read replicas do not distribute writes. Measure specific workload. [Limits FAQ](https://developers.cloudflare.com/d1/platform/limits/) | Independent row locks permit unrelated events/colleges to progress; a single hot event still serializes capacity decisions. [PG locking](https://www.postgresql.org/docs/17/explicit-locking.html) |
| Pooling | Worker binding; no app-side TCP connection pool needed. | Shared transaction pooler available on Free/paid; port 6543. Avoid named prepared statements with shared transaction pooling. Micro docs list 60 direct connections / 200 pooler clients. Application pool must be bounded below provider totals. [Connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres), [Compute limits](https://supabase.com/docs/guides/platform/compute-and-disk) |
| Replicas | Global read replication requires Sessions API; preserves sequential consistency within sessions. [D1 replicas](https://developers.cloudflare.com/d1/best-practices/read-replication/) | Asynchronous replicas; replication lag means primary reads for decisions and read-your-write. [Supabase replicas](https://supabase.com/docs/guides/platform/read-replicas) |
| Recovery | Time Travel Paid 30 days / Free 7 days; 10 restores per 10 minutes per DB. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) | Pro daily backups 7 days, Team 14 days, Enterprise up to 30; PITR is an additional option. Free projects need exported backups. DB backup excludes external poster blobs. [Backups](https://supabase.com/docs/guides/platform/backups) |
| India latency | Location hints guide placement; no assumption of an India primary from an APAC hint. [Data location](https://developers.cloudflare.com/d1/configuration/data-location/) | Specific Mumbai `ap-south-1` available. App↔DB latency must be measured, especially if app remains a global Worker. No measured India latency yet. [Regions](https://supabase.com/docs/guides/platform/regions) |
| Cost model | Paid includes 25 billion rows read/month and 50 million written/month; excess $0.001/million reads, $1/million writes; 5 GB included then $0.75/GB-month. Worker costs separate. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) | Pro starts $25/month; compute Micro ~$10, Large ~$110, XL ~$210/month listed separately with applicable credits. Storage/egress/backups/replicas add costs; no purchase authorised. [Pricing](https://supabase.com/pricing), [Compute](https://supabase.com/docs/guides/platform/compute-and-disk) |

## Alternatives and consequences

Staying on D1 with one database per college could preserve low-cost edge bindings, but needs tenant-routing, cross-college reporting and a strategy for very hot colleges. Postgres adds pooling/operations responsibility and a new hosting credential requirement, but supports the exact exclusion and locking semantics required here with fewer custom coordination mechanisms. Generic managed Postgres (e.g. an operator-chosen service) can use this adapter; Supabase-specific APIs are not in domain services.

Local Postgres version is pinned in compose/CI. Existing D1 SQL/migrations are retained. A compatibility prepared-statement adapter lets current service contracts run while new hot-path repositories replace aggregate reads. Compatibility success is not proof all aggregate callers have been eliminated. The release report explicitly lists remaining legacy paths and prevents a cutover while they remain.

## Follow-up evidence — compatibility retirement

The runtime inventory is now [documented operation by operation](../compatibility-retirement.md). The prepared-statement adapter and revision guard remain; aggregate endpoint reads have been replaced. Constrained PgBouncer/HTTP measurements supplement the earlier pool50 adapter measurements and do not establish managed-host capacity. See [staging readiness](../staging-readiness.md) for the current host options, labelled cost estimates and all BLOCKED setup inputs. No hosted cutover or paid provisioning is authorised by this ADR.

import { targetedWorkflow } from "../data/postgres/workflow";
import { PostgresDatabase } from "../data/postgres/database";
import { migratePostgres } from "../data/postgres/migrate";
import { PostgresRepository } from "../data/postgres/repository";
import { blankDetails } from "../../src/data/communityFixtures";
import { writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
const url =
  process.env.CAMPUS_TEST_POSTGRES_URL ||
  "postgres://campus_test:isolated-development-only@127.0.0.1:55432/campus_test_scale";
const u = new URL(url);
if (
  !["127.0.0.1", "localhost"].includes(u.hostname) ||
  !["/campus_test", "/campus_test_scale"].includes(u.pathname)
)
  throw new Error(
    "Load tool requires isolated localhost campus_test database; never production.",
  );
const runSchema =
  "scale_" +
  (process.argv[2] || "migration") +
  "_" +
  crypto.randomUUID().replaceAll("-", "");
const db = new PostgresDatabase({
    connectionString: url,
    max: 50,
    connectionTimeoutMillis: 60000,
    options: "-c search_path=" + runSchema + ",public",
  }),
  repo = new PostgresRepository(db);
const out = process.env.CAMPUS_EVIDENCE_DIR??"../retirement-milestone";
await mkdir(out, { recursive: true });
const now = new Date().toISOString();
const account = (id: string, collegeId = "c1") => ({
  id,
  email: "synthetic@invalid.test",
  name: id,
  collegeId,
  collegeName: "Synthetic college",
  year: 1,
  pilot: false,
});
async function event(id: string, capacity = 200) {
  const details = blankDetails("club1", "u1", now);
  Object.assign(details, {
    status: "published",
    title: id,
    eventDate: "2026-12-20",
    startTime: "16:00",
    endTime: "20:00",
    eligibility: "College students",
    capacity,
    waitlistEnabled: true,
    registrationOpensAt: "2026-01-01T00:00:00Z",
    registrationClosesAt: "2027-01-01T00:00:00Z",
  });
  const e = {
    id,
    title: id,
    type: "event",
    club: "Test",
    initials: "T",
    venue: "Venue to be confirmed",
    date: details.eventDate,
    time: details.startTime,
    details,
  };
  await db.pool.query(
    "INSERT INTO events VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
    ["c1", id, "club1", "u1", "published", now, JSON.stringify(e)],
  );
}
async function seed(n: number) {
  await db.pool.query(
    "INSERT INTO colleges SELECT 'c'||i,'Synthetic '||i,0,0 FROM generate_series(1,100) i ON CONFLICT DO NOTHING",
  );
  await db.pool.query(
    "INSERT INTO users SELECT 'u'||i,'u'||i||'@invalid.test','Synthetic student', $2 FROM generate_series(1,$1::int) i ON CONFLICT DO NOTHING",
    [n, now],
  );
  await db.pool.query(
    "INSERT INTO college_memberships SELECT 'c'||(1+(i-1)/5000),'u'||i,1,1 FROM generate_series(1,$1::int) i ON CONFLICT DO NOTHING",
    [n],
  );
  await db.pool.query(
    "INSERT INTO clubs SELECT 'c'||i,'club1','Synthetic club','SC',1 FROM generate_series(1,100)i ON CONFLICT DO NOTHING",
  );
  await db.pool.query(
    "INSERT INTO club_memberships VALUES('c1','lead1','club1','u1','lead') ON CONFLICT DO NOTHING",
  );
  await db.pool.query(
    "INSERT INTO venue_resources VALUES('c1','v1','Synthetic venue',$1,540,1200,30,'[]') ON CONFLICT DO NOTHING",
    [JSON.stringify({ id: "v1", name: "Synthetic venue", capacity: 10000 })],
  );
  await event("hot");
  await event("fanout", 10000);
  await event("latency", null as unknown as number);
  await db.pool.query(
    `INSERT INTO events SELECT 'c'||(1+(i-1)%$4::int),'background-'||i,'club1','u'||(1+((i-1)%$4::int)*5000),'published',$2,jsonb_set(jsonb_set($3::jsonb,'{id}',to_jsonb(('background-'||i)::text)),'{details,clubId}','"club1"')::text FROM generate_series(1,$1::int) i ON CONFLICT DO NOTHING`,
    [
      Math.floor(n / 5),
      now,
      (
        await db.pool.query(
          "SELECT data FROM events WHERE college_id='c1' AND id='hot'",
        )
      ).rows[0].data,
      Math.ceil(n / 5000),
    ],
  );
  await db.pool.query(
    `INSERT INTO interests SELECT m.college_id,'interest-'||m.user_id||'-'||j,$1,json_build_object('userId',m.user_id,'eventId','background-'||(substring(m.college_id,2)::int+(j-1)*100))::text,'background-'||(substring(m.college_id,2)::int+(j-1)*100),m.user_id FROM college_memberships m CROSS JOIN generate_series(1,4)j ON CONFLICT DO NOTHING`,
    [now],
  );
  await db.pool.query(
    `INSERT INTO venue_resources SELECT 'c1','venue-'||i,'Synthetic venue '||i,json_build_object('id','venue-'||i,'name','Synthetic venue '||i,'capacity',1000,'department','CSE')::text,540,1200,30,'[]' FROM generate_series(0,99)i`,
  );
  const steps = [
    {
      id: "faculty",
      role: "faculty",
      label: "Faculty coordinator",
      position: 0,
    },
    {
      id: "resource-admin",
      role: "resource-admin",
      label: "Resource admin",
      position: 1,
    },
  ];
  await db.pool.query(
    `INSERT INTO workflow_chains SELECT 'c1','venue-'||i,1,$1 FROM generate_series(0,99)i`,
    [JSON.stringify(steps)],
  );
  await db.pool.query(
    `INSERT INTO workflow_staff VALUES('c1','u2','faculty','["CSE"]','[]','[]'),('c1','u3','resource-admin','[]',$1,'[]')`,
    [JSON.stringify(Array.from({ length: 100 }, (_, i) => "venue-" + i))],
  );
  await db.pool.query("ANALYZE");
  console.log(
    JSON.stringify({
      seededUsers: n,
      backgroundInterests: (
        await db.pool.query("SELECT count(*) FROM interests")
      ).rows[0].count,
    }),
  );
}
async function concurrent<T>(
  n: number,
  concurrency: number,
  fn: (i: number) => Promise<T>,
) {
  let i = 0;
  const values: T[] = [];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (i < n) {
        const x = i++;
        values[x] = await fn(x);
      }
    }),
  );
  return values;
}
const summary = (times: number[], errors: number) => {
  times.sort((a, b) => a - b);
  return {
    n: times.length,
    p50: times[Math.floor(times.length * 0.5)],
    p95: times[Math.floor(times.length * 0.95)],
    p99: times[Math.floor(times.length * 0.99)],
    errors,
    errorRate: errors / times.length,
  };
};
async function measure(
  name: string,
  n: number,
  concurrency: number,
  fn: (i: number) => Promise<unknown>,
) {
  const times: number[] = [];
  let errors = 0;
  const start = performance.now();
  await concurrent(n, concurrency, async (i) => {
    const t = performance.now();
    try {
      await fn(i);
    } catch (e) {
      errors++;
      if (errors < 2) console.error(name, (e as Error).message);
    }
    times.push(performance.now() - t);
  });
  return {
    name,
    concurrency,
    elapsedMs: performance.now() - start,
    ...summary(times, errors),
  };
}
async function explain(size: number) {
  const plans = [];
  for (const sql of [
    "SELECT data FROM events WHERE college_id='c1' AND status='published' ORDER BY created_at DESC,id LIMIT 20",
    "SELECT start_minutes,end_minutes FROM booking_requests WHERE college_id='c1' AND venue_id='venue-0' AND date='2026-12-20' AND status IN('pending','confirmed')",
    "SELECT data FROM booking_requests WHERE college_id='c1' AND data::jsonb->>'clubId'='club1' AND id>'' ORDER BY id LIMIT 20",
    "SELECT data FROM booking_requests WHERE college_id='c1' AND status='pending' AND venue_id='venue-0' AND id>'' ORDER BY id LIMIT 20",
    "SELECT data FROM registrations WHERE college_id='c1' AND event_id='latency' AND status='waitlisted' ORDER BY queue_order,id LIMIT 20",
    "SELECT data FROM notifications WHERE college_id='c1' AND user_id='u1' ORDER BY created_at DESC,id LIMIT 20",
    "SELECT id FROM booking_requests WHERE status='pending' AND expires_at<'2026-12-21' ORDER BY expires_at,college_id,id LIMIT 100",
  ])
    plans.push({
      sql,
      plan: (await db.pool.query("EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) " + sql))
        .rows[0]["QUERY PLAN"],
    });
  await writeFile(
    out + "/explain-" + size + ".json",
    JSON.stringify(plans, null, 2),
  );
}
try {
  await db.pool.query("CREATE SCHEMA " + runSchema);
  await migratePostgres(db);
  const cmd = process.argv[2] || "migrate";
  if (cmd === "seed") await seed(Number(process.argv[3] || 100000));
  if (cmd === "correctness") {
    await seed(100000);
    const booking = await Promise.all(
      Array.from({ length: 500 }, async (_, i) => {
        try {
          await db.pool.query(
            "INSERT INTO booking_requests VALUES('c1',$1,$2,'v1','2026-12-20',960,1080,'pending','2027-01-01T00:00:00Z',$3)",
            [
              "race-" + i,
              "u" + (i + 2),
              JSON.stringify({ clubId: "club1", createdAt: now }),
            ],
          );
          return "held";
        } catch (e) {
          if ((e as { code?: string }).code === "23P01") return "conflict";
          throw e;
        }
      }),
    );
    if (booking.filter((x) => x === "held").length !== 1)
      throw new Error("booking winner count incorrect");
    const registrations = await Promise.all(
      Array.from({ length: 5000 }, (_, i) =>
        repo.register(account("u" + (i + 1)), "hot", "register-key-" + i, true),
      ),
    );
    const counts = await db.pool.query(
      "SELECT status,count(*) n FROM registrations WHERE event_id='hot' GROUP BY status",
    );
    if (
      registrations.filter((r) => r.status === "registered").length !== 200 ||
      registrations.filter((r) => r.status === "waitlisted").length !== 4800
    )
      throw new Error("capacity counts incorrect");
    const first = registrations.find((r) => r.status === "registered")!;
    const next = (
      await db.pool.query(
        "SELECT user_id FROM registrations WHERE event_id='hot' AND status='waitlisted' ORDER BY queue_order,id LIMIT 1",
      )
    ).rows[0];
    await Promise.all([
      repo.cancelRegistration(account(first.userId), "hot", "cancel-retry-key"),
      repo.cancelRegistration(account(first.userId), "hot", "cancel-retry-key"),
    ]);
    if (
      !(
        await db.pool.query(
          "SELECT 1 FROM registrations WHERE event_id='hot' AND user_id=$1 AND status='registered'",
          [next.user_id],
        )
      ).rowCount
    )
      throw new Error("promotion failed");
    await Promise.all(
      Array.from({ length: 20 }, () =>
        repo.register(account("u2"), "hot", "register-key-1", true),
      ),
    );
    await concurrent(5000, 100, (i) =>
      repo.register(account("u" + (i + 1)), "fanout", "fanout-key-" + i, true),
    );
    const t = performance.now();
    await repo.venueChanged(
      account("u1"),
      "fanout",
      "venue-change-key",
      "Synthetic official venue change",
    );
    const submitMs = performance.now() - t;
    let notifications = 0;
    const workerStart = performance.now();
    for (let i = 0; i < 100; i++) {
      const r = await repo.drainOutbox(100, 2000);
      notifications += r.recipients;
      if (
        (
          await db.pool.query(
            "SELECT count(*) FROM notification_outbox WHERE NOT done",
          )
        ).rows[0].count === 0
      )
        break;
    }
    await repo.drainOutbox();
    const noticeCounts = await db.pool.query(
      "SELECT count(*) n,count(DISTINCT user_id) unique_n FROM notifications WHERE event_id='fanout'",
    );
    if (
      Number(noticeCounts.rows[0].n) !== 5000 ||
      Number(noticeCounts.rows[0].unique_n) !== 5000
    )
      throw new Error("fanout duplication or missing recipients");
    const result = {
      bookingRequests: 500,
      winners: 1,
      registrations: counts.rows,
      promotionUser: next.user_id,
      retries: 20,
      venueChangeRequestMs: submitMs,
      fanout: {
        ...noticeCounts.rows[0],
        durationMs: performance.now() - workerStart,
        recipients: notifications,
      },
      crossCollegeFeed: (await repo.feed(account("u5001", "c2"))).items.every(
        (e) => e.id !== "hot",
      ),
      machine: {
        cpu: os.cpus()[0].model,
        cores: os.cpus().length,
        totalMemory: os.totalmem(),
      },
      poolMax: 50,
    };
    await writeFile(out + "/correctness.json", JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  }
  if (cmd === "load") {
    const size = Number(process.argv[3] || 100000),
      concurrency = Number(process.argv[4] || 50);
    await seed(size);
    const results = [];
    results.push(
      await measure("feed", 1000, concurrency, () => repo.feed(account("u1"))),
    );
    results.push(
      await measure("availability", 1000, concurrency, () =>
        repo.availability(account("u1"), "v1", "2026-12-20"),
      ),
    );
    results.push(
      await measure("registration", 1000, concurrency, (i) =>
        repo.register(
          account("u" + (i + 1)),
          "latency",
          "latency-" + size + "-" + i,
          true,
        ),
      ),
    );
    const bookings: string[] = [];
    results.push(
      await measure("booking submit", 1000, concurrency, async (i) => {
        const r = await targetedWorkflow(db, account("u1"), {
          kind: "submit",
          key: "booking-" + size + "-" + i,
          clubId: "club1",
          venueId: "venue-" + (i % 100),
          eventName: "Synthetic discussion",
          purpose: "Synthetic scale test discussion only",
          attendees: 200,
          date: "2026-12-" + (20 + Math.floor(i / 100)),
          start: 10,
          end: 11,
          recruit: false,
        });
        bookings[i] = r.id;
      }),
    );
    results.push(
      await measure("approval decision", 1000, concurrency, (i) =>
        targetedWorkflow(db, account("u2"), {
          kind: "decide",
          key: "approve-" + size + "-" + i,
          id: bookings[i],
          expectedRevision: 1,
          stepId: "faculty",
          decision: "approve",
          reason: "Synthetic scale review",
        }),
      ),
    );
    await db.pool.query(
      `INSERT INTO booking_requests SELECT 'c1','due-'||i,'u1','venue-'||((i-1)%100),to_char(date '2025-01-01'+((i-1)/100)::int,'YYYY-MM-DD'),540,600,'pending','2026-01-01T00:00:00Z',json_build_object('id','due-'||i,'clubId','club1','revision',1,'status','pending')::text FROM generate_series(1,5000)i`,
    );
    await db.pool.query("ANALYZE");
    await explain(size);
    const maintenance = await repo.maintenance(100, 2000);
    const counts = await db.pool.query(
      "SELECT relname,n_live_tup FROM pg_stat_user_tables WHERE schemaname=current_schema() ORDER BY relname",
    );
    const report = {
      size,
      concurrency,
      results,
      maintenance,
      rows: counts.rows,
      warning:
        "Local Postgres adapter latency; no HTTP, WAN, managed hosting or production tier capacity proven.",
    };
    await writeFile(
      out + "/load-" + size + ".json",
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
  }
  if (cmd === "explain") {
    await seed(500000);
    await explain(500000);
  }
  console.log("Postgres command passed: " + cmd);
} finally {
  await db.close();
}

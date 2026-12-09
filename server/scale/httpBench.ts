import pg from "pg";
import { PostgresDatabase } from "../data/postgres/database";
import { migratePostgres } from "../data/postgres/migrate";
import { spawn } from "node:child_process";
import { mkdir, writeFile, open } from "node:fs/promises";
import { createHmac, randomBytes } from "node:crypto";
import { createServer, request as httpRequest, Agent } from "node:http";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
async function collect(req: AsyncIterable<Uint8Array>) {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const x of req) {
    n += x.length;
    if (n > 64000) throw new Error("Body too large");
    chunks.push(Buffer.from(x));
  }
  return Buffer.concat(chunks);
}
async function stopped(child: ReturnType<typeof spawn>) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await Promise.race([
    once(child, "exit"),
    new Promise<void>((resolve) =>
      setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 10000).unref(),
    ),
  ]);
}
const owned: ReturnType<typeof spawn>[] = [];
process.on("exit", () => {
  for (const child of owned)
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGTERM");
});
const mode = process.argv[2] ?? "soak",
  duration = Number(process.argv[3] ?? 1800),
  rps = Number(process.argv[4] ?? 20),
  out = "../retirement-milestone";
await mkdir(out, { recursive: true });
const stamp = crypto.randomUUID().replaceAll("-", ""),
  role = "campus_bench_" + stamp.slice(0, 16),
  password = randomBytes(24).toString("hex"),
  key = randomBytes(32).toString("hex");
const gatewayPort = mode === "soak" ? 18801 : 18800,
  workerBase = mode === "soak" ? 18910 : 18810,
  poolPort = mode === "soak" ? 56433 : 56432;
const direct =
    process.env.CAMPUS_TEST_POSTGRES_URL ??
    "postgres://campus_test:isolated-development-only@127.0.0.1:55432/campus_test_scale",
  du = new URL(direct);
if (du.hostname !== "127.0.0.1" || du.pathname !== "/campus_test_scale")
  throw new Error("Local synthetic database only");
const control = new pg.Pool({ connectionString: direct, max: 2 });
const schemas = (
  await control.query(
    "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'scale_load_%' ORDER BY oid DESC LIMIT 10",
  )
).rows;
let schema = "";
for (const row of schemas) {
  if (!/^scale_load_[a-f0-9]+$/.test(row.nspname)) continue;
  const n = Number(
    (await control.query(`SELECT count(*) n FROM ${row.nspname}.users`)).rows[0]
      .n,
  );
  if (n === 500000) {
    schema = row.nspname;
    break;
  }
}
if (!schema) throw new Error("Seed 500k first");
const migrated = new PostgresDatabase({
  connectionString: direct,
  max: 2,
  options: "-c search_path=" + schema + ",public",
});
await migratePostgres(migrated);
const template = JSON.parse(
  (
    await migrated.pool.query(
      "SELECT data FROM events WHERE college_id='c1' AND id='hot'",
    )
  ).rows[0].data,
);
const eventId = "http-" + mode + "-" + stamp;
template.id = eventId;
template.title = "Synthetic HTTP " + mode;
Object.assign(template.details, {
  status: "published",
  capacity: mode === "burst" ? 200 : null,
  seedRegistrationCount: 0,
  seedInterestedCount: 0,
  eventDate: "2030-12-20",
  registrationClosesAt: "2030-12-20T00:00:00Z",
});
await migrated.pool.query(
  "INSERT INTO events VALUES('c1',$1,'club1','u1','published',$2,$3)",
  [eventId, new Date().toISOString(), JSON.stringify(template)],
);
await control.query(
  "CREATE ROLE " + role + " LOGIN PASSWORD '" + password + "'",
);
await control.query("GRANT CONNECT ON DATABASE campus_test_scale TO " + role);
await control.query("GRANT USAGE ON SCHEMA " + schema + " TO " + role);
await control.query(
  "GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA " +
    schema +
    " TO " +
    role,
);
await control.query(
  "GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA " + schema + " TO " + role,
);
await control.query(
  "ALTER ROLE " +
    role +
    " IN DATABASE campus_test_scale SET search_path=" +
    schema +
    ",public",
);
await control.query("ALTER ROLE " + role + " SET statement_timeout='5s'");
await control.query("ALTER ROLE " + role + " SET lock_timeout='2s'");
const local = ".local-data/pool-" + stamp;
await mkdir(local, { recursive: true });
await writeFile(local + "/users.txt", `"${role}" "${password}"\n`, {
  mode: 0o600,
});
const config = `[databases]\ncampus_test_scale = host=127.0.0.1 port=55432 dbname=campus_test_scale user=${role} password=${password}\n[pgbouncer]\nlisten_addr=127.0.0.1\nlisten_port=${poolPort}\nunix_socket_dir=\nauth_type=plain\nauth_file=${process.cwd()}/${local}/users.txt\npool_mode=transaction\ndefault_pool_size=5\nmax_db_connections=5\nmax_user_connections=5\nreserve_pool_size=0\nmax_client_conn=200\nquery_wait_timeout=2\nquery_timeout=5\nserver_idle_timeout=30\nadmin_users=${role}\nlog_connections=0\nlog_disconnections=0\nlog_pooler_errors=1\n`;
await writeFile(local + "/pgbouncer.ini", config, { mode: 0o600 });
const poollog = await open(out + "/pgbouncer-" + mode + ".log", "w"),
  bouncer = spawn(
    "/opt/homebrew/opt/pgbouncer/bin/pgbouncer",
    [local + "/pgbouncer.ini"],
    { stdio: ["ignore", poollog.fd, poollog.fd] },
  );
owned.push(bouncer);
const poolURL = new URL(direct);
poolURL.port = String(poolPort);
poolURL.username = role;
poolURL.password = password;
const admin = new pg.Pool({
  connectionString: poolURL.href.replace("/campus_test_scale", "/pgbouncer"),
  max: 1,
  connectionTimeoutMillis: 1000,
});
let ready = false;
for (let i = 0; i < 50; i++) {
  try {
    await admin.query("SHOW VERSION");
    ready = true;
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 100));
  }
}
if (!ready) {
  bouncer.kill("SIGTERM");
  await stopped(bouncer);
  await migrated.close();
  await control.end();
  await admin.end();
  throw new Error("PgBouncer did not start");
}
const memory: any[] = [],
  workers: any[] = [],
  instanceLog = await open(out + "/instances-" + mode + ".log", "w");
let generations = 0;
async function startWorker(slot: number) {
  const port = workerBase + slot,
    child = spawn(
      process.execPath,
      [new URL("./http-instance.mjs", import.meta.url).pathname],
      {
        env: {
          ...process.env,
          CAMPUS_TEST_POSTGRES_URL: poolURL.href,
          CAMPUS_BENCH_KEY: key,
          CAMPUS_BENCH_PORT: String(port),
        },
        stdio: ["ignore", instanceLog.fd, instanceLog.fd, "ipc"],
      },
    );
  owned.push(child);
  const w = { slot, port, child, active: false };
  child.on("message", (m: any) => {
    if (m.type === "memory")
      memory.push({ at: performance.now(), slot, generation: child.pid, ...m });
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Instance startup timeout")),
      10000,
    );
    child.on("message", (m: any) => {
      if (m.type === "ready") {
        clearTimeout(timer);
        w.active = true;
        resolve();
      }
    });
    child.once("exit", (code) => {
      if (!w.active) {
        clearTimeout(timer);
        reject(new Error("Instance exited " + code));
      }
    });
  });
  workers[slot] = w;
  generations++;
}
for (let i = 0; i < 4; i++) await startWorker(i);
let rotate = 0,
  firstAdmission = Infinity,
  lastAdmission = 0,
  admissions = 0;
const gateway = createServer(async (req, res) => {
  const t = performance.now();
  firstAdmission = Math.min(firstAdmission, t);
  lastAdmission = t;
  admissions++;
  const active = workers.filter((w) => w?.active),
    w = active[rotate++ % active.length];
  try {
    const response = await fetch("http://127.0.0.1:" + w.port + req.url, {
      method: req.method,
      headers: {
        cookie: String(req.headers.cookie ?? ""),
        "Content-Type": String(
          req.headers["content-type"] ?? "application/json",
        ),
        "Idempotency-Key": String(req.headers["idempotency-key"] ?? ""),
        "X-CampusEvent-CSRF": "same-origin",
      },
      body: req.method === "POST" ? await collect(req) : undefined,
      signal: AbortSignal.timeout(6000),
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res
      .writeHead(503, {
        "Content-Type": "application/json",
        "X-Request-ID": crypto.randomUUID(),
      })
      .end('{"error":{"code":"UNAVAILABLE","retryable":true}}');
  }
});
await new Promise<void>((r) => gateway.listen(gatewayPort, "127.0.0.1", r));
const agent = new Agent({ keepAlive: true, maxSockets: 1000 }),
  cookies = Array.from({ length: 5000 }, (_, i) => {
    const id = "u" + (i + 1);
    return (
      "bench=" + id + "." + createHmac("sha256", key).update(id).digest("hex")
    );
  });
type Result = {
  status: number;
  code?: string;
  ms: number;
  requestId?: string;
  registration?: string;
};
function call(
  index: number,
  path: string,
  body?: unknown,
  keyId = "bench-" + mode + "-" + stamp + "-" + index,
): Promise<Result> {
  const t = performance.now();
  return new Promise((resolve) => {
    const raw = body ? JSON.stringify(body) : "",
      request = httpRequest(
        "http://127.0.0.1:" + gatewayPort + path,
        {
          method: body ? "POST" : "GET",
          agent,
          signal: AbortSignal.timeout(7000),
          headers: {
            Cookie: cookies[index % 5000],
            "Content-Type": "application/json",
            "Idempotency-Key": keyId,
            "Content-Length": String(Buffer.byteLength(raw)),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (b) => chunks.push(b));
          res.on("end", () => {
            try {
              const value = JSON.parse(Buffer.concat(chunks).toString());
              resolve({
                status: res.statusCode ?? 0,
                code: value.error?.code,
                requestId: String(res.headers["x-request-id"] ?? ""),
                registration: value.result?.status,
                ms: performance.now() - t,
              });
            } catch {
              resolve({
                status: res.statusCode ?? 0,
                code: "INVALID_RESPONSE",
                ms: performance.now() - t,
              });
            }
          });
        },
      );
    request.on("error", () =>
      resolve({
        status: 0,
        code: "NETWORK_TIMEOUT",
        ms: performance.now() - t,
      }),
    );
    request.end(raw);
  });
}
const percentile = (values: number[]) => {
  values.sort((a, b) => a - b);
  return {
    n: values.length,
    p50: values[Math.floor(values.length * 0.5)] ?? 0,
    p95: values[Math.floor(values.length * 0.95)] ?? 0,
    p99: values[Math.floor(values.length * 0.99)] ?? 0,
    max: values.at(-1) ?? 0,
  };
};
const stats = (rows: Result[]) => ({
  ...percentile(rows.map((r) => r.ms)),
  statuses: rows.reduce(
    (m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m),
    {} as Record<string, number>,
  ),
  codes: rows
    .filter((r) => r.code)
    .reduce(
      (m, r) => ((m[r.code!] = (m[r.code!] ?? 0) + 1), m),
      {} as Record<string, number>,
    ),
  missingRequestIds: rows.filter((r) => r.status && !r.requestId).length,
});
const base = {
  population: 500000,
  pgbouncer: "1.26.1",
  poolMode: "transaction",
  serverConnections: 5,
  instances: 4,
  applicationPoolPerInstance: 2,
  applicationAcquireTimeoutMs: 250,
  poolerQueryWaitTimeoutMs: 2000,
  poolerQueryTimeoutMs: 5000,
  httpClientDeadlineMs: 7000,
  identity:
    "Local-only signed synthetic cookies; roles/college from DB; 50 server-mapped synthetic NATs",
  scope:
    "Real loopback HTTP gateway+4 child processes+PgBouncer+container Postgres; no hosted/WAN claim",
};
try {
  if (mode === "burst") {
    const rows: Result[] = [],
      started = performance.now(),
      promises: Promise<void>[] = [];
    for (let group = 0; group < 200; group++) {
      const due = started + group * 45;
      await new Promise((r) =>
        setTimeout(r, Math.max(0, due - performance.now())),
      );
      for (let j = 0; j < 25; j++) {
        const i = group * 25 + j;
        promises.push(
          call(i, "/api/mutations", {
            operation: "register",
            args: [eventId, true],
          }).then((r) => {
            rows[i] = r;
          }),
        );
      }
    }
    const offeredMs = performance.now() - started;
    await Promise.all(promises);
    const admissionMs = lastAdmission - firstAdmission,
      initialAdmissions = admissions;
    const retryRows: Result[] = [];
    let cursor = 0;
    const failed = rows
      .map((r, i) => ({ r, i }))
      .filter((x) => x.r.status !== 200);
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        while (cursor < failed.length) {
          const { i } = failed[cursor++];
          for (let attempt = 0; attempt < 3; attempt++) {
            const r = await call(i, "/api/mutations", {
              operation: "register",
              args: [eventId, true],
            });
            retryRows.push(r);
            if (r.status === 200) break;
            await new Promise((x) => setTimeout(x, 100));
          }
        }
      }),
    );
    const counts = (
      await migrated.pool.query(
        "SELECT status,count(*)::int n FROM registrations WHERE college_id='c1' AND event_id=$1 GROUP BY status",
        [eventId],
      )
    ).rows;
    const unique = (
      await migrated.pool.query(
        "SELECT count(*)::int n,count(DISTINCT user_id)::int users FROM registrations WHERE college_id='c1' AND event_id=$1",
        [eventId],
      )
    ).rows[0];
    const report = {
      ...base,
      offered: 5000,
      offeredMs,
      initialAdmissions,
      totalAdmissionsIncludingRetries: admissions,
      admissionMs,
      initial: stats(rows),
      retries: stats(retryRows),
      settleMs: performance.now() - started,
      counts,
      unique,
    };
    await writeFile(out + "/http-burst.json", JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } else if (mode === "exhaustion") {
    const blockers = Array.from(
      { length: 5 },
      () =>
        new pg.Client({
          connectionString: poolURL.href,
          connectionTimeoutMillis: 1000,
        }),
    );
    await Promise.all(blockers.map((c) => c.connect()));
    const held = blockers.map((c) => c.query("SELECT pg_sleep(4)"));
    await new Promise((r) => setTimeout(r, 100));
    const requests = Array.from({ length: 20 }, (_, i) =>
      call(i, "/api/data/feed"),
    );
    const snapshots = [];
    for (let i = 0; i < 5; i++) {
      snapshots.push({
        ms: i * 400,
        pools: (await admin.query("SHOW POOLS")).rows.map(
          ({
            database,
            cl_active,
            cl_waiting,
            sv_active,
            sv_idle,
            maxwait,
          }: any) => ({
            database,
            cl_active,
            cl_waiting,
            sv_active,
            sv_idle,
            maxwait,
          }),
        ),
      });
      await new Promise((r) => setTimeout(r, 400));
    }
    const rows = await Promise.all(requests);
    await Promise.all(held);
    await Promise.all(blockers.map((c) => c.end()));
    const recovery = await call(1, "/api/data/feed");
    const report = {
      ...base,
      blockedServerConnections: 5,
      blockDurationMs: 4000,
      requests: stats(rows),
      snapshots,
      recovery,
    };
    await writeFile(
      out + "/pool-exhaustion.json",
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
  } else if (mode === "soak") {
    const start = performance.now(),
      windows: any[] = [],
      pending = new Set<Promise<void>>();
    let rows: Result[] = [],
      missed = 0,
      tick = 0,
      restarts = 0,
      nextRestart = start + 60000,
      windowStart = start;
    while (performance.now() - start < duration * 1000) {
      const due = start + (tick * 1000) / rps;
      await new Promise((r) =>
        setTimeout(r, Math.max(0, due - performance.now())),
      );
      const i = tick++;
      if (pending.size >= 100) {
        missed++;
        continue;
      }
      const k = i % 10,
        path =
          k < 4
            ? "/api/data/feed"
            : k < 7
              ? "/api/bookings/availability?venueId=v1&date=2026-12-20"
              : k === 7
                ? "/api/session?limit=20"
                : "/api/mutations",
        body =
          k === 8
            ? { operation: "register", args: [eventId, true] }
            : k === 9
              ? {
                  operation: "setInterest",
                  args: [eventId, Math.floor(i / 10) % 2 === 0],
                }
              : undefined;
      const p = call(i, path, body)
        .then((r) => {
          rows.push(r);
        })
        .finally(() => pending.delete(p));
      pending.add(p);
      if (performance.now() >= nextRestart) {
        const slot = restarts++ % 4,
          w = workers[slot];
        w.active = false;
        w.child.kill("SIGTERM");
        await stopped(w.child);
        await startWorker(slot);
        nextRestart += 60000;
      }
      if (performance.now() - windowStart >= 60000) {
        const now = performance.now(),
          samples = memory.filter((m) => m.at >= windowStart),
          summary = {
            minute: windows.length + 1,
            elapsedSeconds: (now - start) / 1000,
            ...stats(rows),
            rssMax: samples.length ? Math.max(...samples.map((m) => m.rss)) : 0,
            heapMax: samples.length
              ? Math.max(...samples.map((m) => m.heapUsed))
              : 0,
            parentRss: process.memoryUsage().rss,
            parentHeap: process.memoryUsage().heapUsed,
            poolWaitingMax: samples.length
              ? Math.max(...samples.map((m) => m.pool.waiting))
              : 0,
            pending: pending.size,
            missed,
          };
        windows.push(summary);
        rows = [];
        windowStart = now;
        await writeFile(
          out + "/soak-progress.json",
          JSON.stringify(
            {
              ...base,
              durationSeconds: duration,
              rps,
              windows,
              restarts,
              generations,
            },
            null,
            2,
          ),
        );
        console.log(JSON.stringify(summary));
      }
    }
    await Promise.all(pending);
    if (rows.length)
      windows.push({ minute: windows.length + 1, ...stats(rows) });
    const report = {
      ...base,
      durationSeconds: (performance.now() - start) / 1000,
      targetDurationSeconds: duration,
      rps,
      offered: tick,
      missed,
      windows,
      restarts,
      generations,
      memorySamples: memory,
    };
    await writeFile(out + "/soak.json", JSON.stringify(report, null, 2));
    console.log(
      JSON.stringify({
        finished: true,
        durationSeconds: report.durationSeconds,
        offered: tick,
        missed,
        restarts,
        generations,
      }),
    );
  } else throw new Error("Unknown mode");
} finally {
  agent.destroy();
  await new Promise<void>((r) => gateway.close(() => r()));
  for (const w of workers)
    if (w?.child.exitCode === null) w.child.kill("SIGTERM");
  await Promise.all(
    workers
      .filter((w) => w?.child.exitCode === null)
      .map((w) => stopped(w.child)),
  );
  await admin.end();
  bouncer.kill("SIGTERM");
  await stopped(bouncer);
  await migrated.close();
  await control.end();
  await poollog.close();
  await instanceLog.close();
}

import { createConnection, type Socket } from "node:net";
import pg from "pg";
import { createWriteStream } from "node:fs";
import { blankDetails } from "../../src/data/communityFixtures";
import { addDays, todayIST } from "../../src/features/bookings/bookingCalendar";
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
  out = process.env.CAMPUS_EVIDENCE_DIR ?? "../retirement-milestone";
await mkdir(out, { recursive: true });
const stamp = crypto.randomUUID().replaceAll("-", ""),
  role = "campus_bench_" + stamp.slice(0, 16),
  password = randomBytes(24).toString("hex"),
  key = randomBytes(32).toString("hex");
const mixed = mode === "mixed",
  sustained = mode === "sustained",
  capacityModel = mixed || mode === "nat" || mode === "applications",
  serverConnections = capacityModel ? 50 : 5,
  instanceCount = capacityModel ? 1 : 4,
  clientDeadline = capacityModel ? 30000 : 7000;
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
let schema = "";
if (process.env.CAMPUS_BENCH_FRESH === "1") {
  schema = "nat_load_" + stamp;
  await control.query("CREATE SCHEMA " + schema);
} else {
  const schemas = (
    await control.query(
      "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'scale_load_%' ORDER BY oid DESC LIMIT 10",
    )
  ).rows;

  for (const row of schemas) {
    if (!/^scale_load_[a-f0-9]+$/.test(row.nspname)) continue;
    const n = Number(
      (await control.query(`SELECT count(*) n FROM ${row.nspname}.users`))
        .rows[0].n,
    );
    if (n === 500000) {
      schema = row.nspname;
      break;
    }
  }
  if (!schema) throw new Error("Seed 500k first");
}
const migrated = new PostgresDatabase({
  connectionString: direct,
  max: 2,
  options: "-c search_path=" + schema + ",public",
});
await migratePostgres(migrated);
if (process.env.CAMPUS_BENCH_FRESH === "1") {
  const now = new Date().toISOString();
  await migrated.pool.query(
    "INSERT INTO colleges VALUES('c1','Synthetic single college',0,0)",
  );
  await migrated.pool.query(
    "INSERT INTO users SELECT 'u'||i,'u'||i||'@invalid.test','Synthetic student',$1 FROM generate_series(1,5000)i",
    [now],
  );
  await migrated.pool.query(
    "INSERT INTO college_memberships SELECT 'c1','u'||i,1,1 FROM generate_series(1,5000)i",
  );
  await migrated.pool.query(
    "INSERT INTO clubs VALUES('c1','club1','Synthetic club','SC',1)",
  );
  await migrated.pool.query(
    "INSERT INTO club_memberships VALUES('c1','lead1','club1','u1','lead')",
  );
  await migrated.pool.query(
    "INSERT INTO venue_resources VALUES('c1','v1','Synthetic room',$1,540,1200,30,'[]')",
    [
      JSON.stringify({
        id: "v1",
        name: "Synthetic room",
        department: "CS",
        capacity: 10000,
      }),
    ],
  );
  const details = {
    ...blankDetails("club1", "u1", now),
    status: "published",
    capacity: null,
    seedRegistrationCount: 0,
    seedInterestedCount: 0,
    eventDate: "2030-12-20",
    startTime: "16:00",
    endTime: "20:00",
    registrationOpensAt: "2026-01-01T00:00:00Z",
    registrationClosesAt: "2030-12-20T00:00:00Z",
    waitlistEnabled: true,
  };
  await migrated.pool.query(
    "INSERT INTO events VALUES('c1','hot','club1','u1','published',$1,$2)",
    [
      now,
      JSON.stringify({
        id: "hot",
        title: "Synthetic event",
        type: "event",
        club: "Synthetic club",
        initials: "SC",
        venue: "Synthetic room",
        date: "2030-12-20",
        time: "16:00",
        details,
      }),
    ],
  );
}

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
  capacity: ["burst", "nat"].includes(mode) ? 200 : null,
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

const shardIds: string[] = [],
  approvalIds: string[] = [],
  bookVenues: string[] = [];
if (mixed || sustained) {
  const today = todayIST(),
    reqs = sustained ? 3000 : 250;
  for (let i = 0; i < 50; i++) {
    const id = eventId + "-shard-" + i;
    shardIds.push(id);
    const e = structuredClone(template);
    e.id = id;
    e.details.capacity = null;
    await migrated.pool.query(
      "INSERT INTO events VALUES('c1',$1,'club1','u1','published',$2,$3)",
      [id, new Date().toISOString(), JSON.stringify(e)],
    );
  }
  const venues: string[] = [];
  for (let i = 0; i < 100; i++) {
    const id = "bench-" + stamp + "-v" + i;
    venues.push(id);
    if (i >= 50) bookVenues.push(id);
    const v = {
      id,
      name: "Synthetic venue " + i,
      department: "CS",
      capacity: 10000,
    };
    await migrated.pool.query(
      "INSERT INTO venue_resources VALUES('c1',$1,$2,$3,540,1200,30,'[]')",
      [id, v.name, JSON.stringify(v)],
    );
    await migrated.pool.query(
      "INSERT INTO workflow_chains VALUES('c1',$1,1,$2)",
      [
        id,
        JSON.stringify([
          {
            id: "faculty",
            role: "faculty",
            label: "Faculty coordinator",
            position: 0,
          },
          {
            id: "resource",
            role: "resource-admin",
            label: "Resource admin",
            position: 1,
          },
        ]),
      ],
    );
  }
  for (let i = 2; i <= 501; i++)
    await migrated.pool.query(
      "INSERT INTO workflow_staff VALUES('c1',$1,'faculty','[\"CS\"]','[]','[]') ON CONFLICT(college_id,user_id) DO UPDATE SET role=excluded.role,departments=excluded.departments,venues=excluded.venues",
      ["u" + i],
    );
  await migrated.pool.query(
    "INSERT INTO workflow_staff VALUES('c1','u600','resource-admin','[]',$1,'[]') ON CONFLICT(college_id,user_id) DO UPDATE SET venues=excluded.venues",
    [JSON.stringify(venues)],
  );
  for (let i = 751; i <= 1250; i++)
    await migrated.pool.query(
      "INSERT INTO club_memberships VALUES('c1',$1,'club1',$2,'lead') ON CONFLICT DO NOTHING",
      ["bench-lead-" + i, "u" + i],
    );
  for (let i = 0; i < reqs; i++) {
    const id = "approval-" + stamp + "-" + i;
    approvalIds.push(id);
    const date = addDays(today, 7 + Math.floor(i / 50)),
      b = {
        id,
        ownerId: "u751",
        clubId: "club1",
        clubName: "Synthetic club",
        venueId: venues[i % 50],
        department: "CS",
        eventName: "Synthetic review " + i,
        purpose: "A synthetic student event for the isolated HTTP workload.",
        attendees: 100,
        date,
        start: 10,
        end: 12,
        recruit: false,
        status: "pending",
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 2 * 86400000).toISOString(),
        revision: 1,
        chainVersion: 1,
        chain: [
          {
            id: "faculty",
            role: "faculty",
            label: "Faculty coordinator",
            position: 0,
          },
          {
            id: "resource",
            role: "resource-admin",
            label: "Resource admin",
            position: 1,
          },
        ],
        step: 0,
      };
    await migrated.pool.query(
      "INSERT INTO booking_requests VALUES('c1',$1,'u751',$2,$3,600,720,'pending',$4,$5)",
      [id, b.venueId, date, b.expiresAt, JSON.stringify(b)],
    );
  }
}
const local = ".local-data/pool-" + stamp;
await mkdir(local, { recursive: true });
await writeFile(local + "/users.txt", `"${role}" "${password}"\n`, {
  mode: 0o600,
});
const config = `[databases]\ncampus_test_scale = host=127.0.0.1 port=55432 dbname=campus_test_scale user=${role} password=${password}\n[pgbouncer]\nlisten_addr=127.0.0.1\nlisten_port=${poolPort}\nunix_socket_dir=\nauth_type=plain\nauth_file=${process.cwd()}/${local}/users.txt\npool_mode=transaction\ndefault_pool_size=${serverConnections}\nmax_db_connections=${serverConnections}\nmax_user_connections=${serverConnections}\nreserve_pool_size=0\nmax_client_conn=200\nquery_wait_timeout=2\nquery_timeout=5\nserver_idle_timeout=30\nadmin_users=${role}\nlog_connections=0\nlog_disconnections=0\nlog_pooler_errors=1\n`;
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
          CAMPUS_BENCH_MONITOR_URL: direct,
          CAMPUS_BENCH_PORT: String(port),
          CAMPUS_BENCH_POOL_MAX: capacityModel ? "50" : "2",
          CAMPUS_BENCH_ACQUIRE_MS: capacityModel ? "10000" : "250",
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
for (let i = 0; i < instanceCount; i++) await startWorker(i);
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
      signal: AbortSignal.timeout(capacityModel ? 29000 : 6000),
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
const warmSockets: Socket[] = [];
const agent = new Agent({
    keepAlive: true,
    maxSockets: mode === "applications" ? 5000 : 1000,
  }),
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
  guardConflicts?: number;
  profile?: import("./profile").Profile;
  networkError?: string;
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
          signal: AbortSignal.timeout(clientDeadline),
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
                profile: res.headers["x-campus-profile"]
                  ? JSON.parse(String(res.headers["x-campus-profile"]))
                  : undefined,
                guardConflicts: Number(
                  res.headers["x-campus-guard-conflicts"] ?? 0,
                ),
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
    request.on("error", (e) =>
      resolve({
        status: 0,
        code: e.name === "AbortError" ? "NETWORK_TIMEOUT" : "NETWORK_ERROR",
        networkError: (e as NodeJS.ErrnoException).code ?? e.name,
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
  population: process.env.CAMPUS_BENCH_FRESH === "1" ? 5000 : 500000,
  communityGuard: process.env.CAMPUS_BENCH_COMMUNITY_GUARD ?? "college",
  isolatedFreshSchema: process.env.CAMPUS_BENCH_FRESH === "1",
  ipMapping: process.env.CAMPUS_BENCH_NAT_IP ?? "50 synthetic NATs",
  sourcePolicy:
    process.env.CAMPUS_BENCH_OLD_API === "1" ? "captured-before" : "current",
  pgbouncer: "1.26.1",
  poolMode: "transaction",
  serverConnections,
  instances: instanceCount,
  applicationPoolPerInstance: capacityModel ? 50 : 2,
  applicationAcquireTimeoutMs: capacityModel ? 10000 : 250,
  poolerQueryWaitTimeoutMs: 2000,
  poolerQueryTimeoutMs: 5000,
  httpClientDeadlineMs: clientDeadline,
  identity:
    "Local-only signed synthetic cookies; roles/college from DB; server-controlled synthetic NAT/IP mapping",
  scope:
    "Real loopback HTTP gateway+configured child process count+PgBouncer+container Postgres; no hosted/WAN claim",
};

const parentTimer = setInterval(
  () =>
    memory.push({
      at: performance.now(),
      slot: "gateway",
      generation: process.pid,
      type: "memory",
      ...process.memoryUsage(),
    }),
  5000,
);
const raw = createWriteStream(out + "/raw-" + mode + "-" + stamp + ".jsonl", {
  flags: "wx",
});
const retained: any[] = [];
function operation(index: number, kind: string, seq: number) {
  let user = 2000 + (seq % 500),
    path = "/api/mutations",
    body: any;
  const event = shardIds[((seq % 50) + Math.floor(seq / 500)) % 50];
  const keyId = "bench-" + stamp + "-" + index;
  if (kind === "register")
    body = { operation: "register", args: [event, true] };
  else if (kind === "ask")
    body = {
      operation: "ask",
      args: [
        event,
        "Synthetic discussion question " + index + " about the programme.",
      ],
    };
  else if (kind === "approve") {
    user = 1 + (seq % 250);
    path = "/api/workflow";
    body = {
      kind: "decide",
      key: keyId,
      id: approvalIds[seq],
      expectedRevision: 1,
      stepId: "faculty",
      decision: "approve",
      reason: "Synthetic faculty review completed.",
    };
  } else if (kind === "submit") {
    user = 750 + (seq % 250);
    path = "/api/workflow";
    body = {
      kind: "submit",
      key: keyId,
      clubId: "club1",
      venueId: bookVenues[seq % 50],
      eventName: "Synthetic submitted event " + seq,
      purpose:
        "A synthetic programme for the isolated single-college HTTP workload.",
      attendees: 100,
      date: addDays(todayIST(), 7 + Math.floor(seq / 50)),
      start: 16,
      end: 18,
      recruit: false,
    };
  } else if (kind === "feed") path = "/api/data/feed";
  else if (kind === "availability")
    path =
      "/api/bookings/availability?venueId=" +
      bookVenues[seq % 50] +
      "&date=" +
      addDays(todayIST(), 7);
  else path = "/api/session?limit=20";
  return { user, path, body, keyId };
}
async function measured(index: number, kind: string, seq: number, attempt = 0) {
  const op = operation(index, kind, seq),
    t = performance.now(),
    r = await call(op.user, op.path, op.body, op.keyId);
  const row = { index, kind, sequence: seq, attempt, atMs: t, ...r };
  retained.push(row);
  raw.write(JSON.stringify(row) + "\n");
  return row;
}
try {
  if (mode === "applications") {
    const roleId = "role-" + stamp,
      start = Date.parse(
        template.details.eventDate +
          "T" +
          template.details.startTime +
          ":00+05:30",
      ),
      end = Date.parse(
        template.details.eventDate +
          "T" +
          template.details.endTime +
          ":00+05:30",
      );
    const made = await call(
      0,
      "/api/volunteering",
      {
        kind: "create",
        eventId,
        id: roleId,
        input: {
          title: "Synthetic volunteer role",
          description: "An isolated volunteer application load case.",
          spots: 5,
          startMs: start,
          endMs: end,
          deadlineMs: start - 86400000,
        },
      },
      "create-role-" + stamp,
    );
    if (made.status !== 200)
      throw Error("Could not create role: " + JSON.stringify(made));
    // Isolate HTTP concurrency from the OS TCP listen-backlog burst: establish
    // all sockets in bounded groups, then dispatch all5000 HTTP requests together.
    const warmBegan = performance.now();
    for (let i = 0; i < 5000; i += 50)
      await Promise.all(
        Array.from(
          { length: 50 },
          () =>
            new Promise<void>((resolve, reject) => {
              const socket = createConnection({
                host: "127.0.0.1",
                port: gatewayPort,
              });
              socket.once("connect", () => {
                warmSockets.push(socket);
                resolve();
              });
              socket.once("error", reject);
            }),
        ),
      );
    const preconnected = warmSockets.length;
    const originalConnect = agent.createConnection.bind(agent);
    agent.createConnection = ((options: any, cb: any) =>
      warmSockets.shift() ??
      originalConnect(options, cb)) as typeof agent.createConnection;
    const warmMs = performance.now() - warmBegan;
    const began = performance.now();
    const results = await Promise.all(
      Array.from({ length: 5000 }, async (_, i) => {
        const at = performance.now();
        const r = await call(
          i,
          "/api/volunteering",
          { kind: "apply", roleId },
          "apply-" + stamp + "-" + i,
        );
        const row = { index: i, kind: "apply", atMs: at, ...r };
        retained.push(row);
        raw.write(JSON.stringify(row) + "\n");
        return row;
      }),
    );
    let settled: Result[] | null = null;
    if (process.env.CAMPUS_BENCH_SETTLE === "1") {
      settled = results.slice();
      let cursor = 0;
      await Promise.all(
        Array.from({ length: 20 }, async () => {
          while (cursor < 5000) {
            const i = cursor++;
            if (results[i].status === 200) continue;
            for (let attempt = 1; attempt <= 3; attempt++) {
              const at = performance.now(),
                r = await call(
                  i,
                  "/api/volunteering",
                  { kind: "apply", roleId },
                  "apply-" + stamp + "-" + i,
                );
              settled![i] = r;
              const retryRow = {
                index: i,
                kind: "apply",
                attempt,
                atMs: at,
                ...r,
              };
              retained.push(retryRow);
              raw.write(JSON.stringify(retryRow) + "\n");
              if (r.status === 200) break;
            }
          }
        }),
      );
    }
    const counts = (
      await migrated.pool.query(
        "SELECT count(*)::int n,count(DISTINCT user_id)::int unique_users FROM volunteer_role_applications WHERE college_id=$1 AND role_id=$2",
        ["c1", roleId],
      )
    ).rows[0];
    const result = {
      ...base,
      mode,
      schema,
      roleId,
      offered: 5000,
      dispatch:
        "5000 simultaneous HTTP requests on pre-established sockets; first attempts separate from optional bounded same-key retry phase",
      durationMs: performance.now() - began,
      preconnectedTcpSockets: preconnected,
      tcpSetupMs: warmMs,
      initial: stats(results),
      settled: settled ? stats(settled) : null,
      counts,
      rawSamples: retained.length,
      memorySamples: memory,
    };
    await writeFile(
      out + "/applications.json",
      JSON.stringify(result, null, 2),
    );
    console.log(
      JSON.stringify({
        ...result,
        memorySamples: "retained in applications.json",
      }),
    );
  } else if (mixed) {
    const concurrency = Number(process.env.CAMPUS_BENCH_CONCURRENCY ?? 50),
      total = 1000,
      kinds = ["register", "approve", "submit", "ask"],
      start = performance.now();
    let cursor = 0;
    const first: any[] = [];
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (cursor < total) {
          const i = cursor++;
          first[i] = await measured(i, kinds[i % 4], Math.floor(i / 4));
        }
      }),
    );
    const firstMs = performance.now() - start;
    const failed = first.filter((r) => r.status !== 200);
    let ri = 0;
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        while (ri < failed.length) {
          const row = failed[ri++];
          for (let n = 1; n <= 3; n++) {
            const retry = await measured(row.index, row.kind, row.sequence, n);
            if (retry.status === 200) break;
          }
        }
      }),
    );
    const result = {
      ...base,
      mode,
      concurrency,
      total,
      elapsedMs: firstMs,
      throughputRps: (total * 1000) / firstMs,
      initial: stats(first),
      internalGuardConflicts: first.reduce(
        (n, r) => n + (r.guardConflicts ?? 0),
        0,
      ),
      guardRetryRequestRate:
        first.filter((r) => r.guardConflicts > 0).length / total,
      clientRetryRequestRate: failed.length / total,
      byKind: Object.fromEntries(
        kinds.map((k) => [k, stats(first.filter((r) => r.kind === k))]),
      ),
      allAttempts: stats(retained),
      rawSamples: retained.length,
      memorySamples: memory,
    };
    await writeFile(
      out + "/mixed-" + concurrency + ".json",
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify(result));
  } else if (sustained) {
    let start = performance.now();
    const pending = new Set<Promise<void>>(),
      counts: Record<string, number> = {},
      warmup = [];
    for (let i = 0; i < 4; i++) {
      const r = await call(
        2000 + i,
        "/api/bookings/availability?venueId=" +
          bookVenues[i] +
          "&date=" +
          addDays(todayIST(), 7),
      );
      warmup.push(r);
    }
    start = performance.now();
    let tick = 0,
      missed = 0,
      lastMinute = 0;
    while (performance.now() - start < duration * 1000) {
      const due = start + (tick * 1000) / rps;
      await new Promise((r) =>
        setTimeout(r, Math.max(0, due - performance.now())),
      );
      const i = tick++,
        slot = i % 20,
        kind =
          slot < 8
            ? "feed"
            : slot < 14
              ? "availability"
              : slot < 16
                ? "session"
                : slot === 16
                  ? "register"
                  : slot === 17
                    ? "ask"
                    : slot === 18
                      ? "approve"
                      : "submit",
        seq = counts[kind] ?? 0;
      counts[kind] = seq + 1;
      if (pending.size >= 200) {
        missed++;
        continue;
      }
      const p = measured(i, kind, seq)
        .then(() => {})
        .finally(() => pending.delete(p));
      pending.add(p);
      const minute = Math.floor((performance.now() - start) / 60000);
      if (minute > lastMinute) {
        lastMinute = minute;
        console.log(
          JSON.stringify({
            minute,
            offered: tick,
            returned: retained.length,
            pending: pending.size,
            missed,
            pooled: stats(retained),
            memorySamples: memory.length,
          }),
        );
      }
    }
    await Promise.all(pending);
    const result = {
      ...base,
      durationSeconds: (performance.now() - start) / 1000,
      requestedRps: rps,
      offered: tick,
      missed,
      warmup,
      mix: counts,
      pooled: stats(retained),
      byKind: Object.fromEntries(
        Object.keys(counts).map((k) => [
          k,
          stats(retained.filter((r) => r.kind === k)),
        ]),
      ),
      memorySamples: memory,
      rawSamples: retained.length,
      recycles: 0,
    };
    await writeFile(out + "/sustained.json", JSON.stringify(result, null, 2));
    console.log(
      JSON.stringify({
        ...result,
        memorySamples: "retained in sustained.json",
      }),
    );
  } else if (["burst", "nat"].includes(mode)) {
    const count =
      mode === "nat" ? Number(process.env.CAMPUS_BENCH_USERS ?? 5000) : 5000;
    const rows: Result[] = [],
      started = performance.now(),
      promises: Promise<void>[] = [];
    for (let group = 0; group < Math.ceil(count / 25); group++) {
      const due = started + group * 45;
      await new Promise((r) =>
        setTimeout(r, Math.max(0, due - performance.now())),
      );
      for (let j = 0; j < Math.min(25, count - group * 25); j++) {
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
    const failed = (mode === "nat" ? [] : rows)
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
      offered: count,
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
    await writeFile(
      out +
        (mode === "nat"
          ? "/nat-" +
            count +
            "-" +
            (process.env.CAMPUS_BENCH_POLICY ?? "before") +
            ".json"
          : "/http-burst.json"),
      JSON.stringify(report, null, 2),
    );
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
  for (const socket of warmSockets) socket.destroy();
  clearInterval(parentTimer);
  await new Promise<void>((resolve) => raw.end(resolve));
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

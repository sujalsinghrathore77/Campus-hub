import { createServer, request as httpRequest, Agent } from "node:http";
import { createConnection, type Socket } from "node:net";
import { createHmac, randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { SqliteDatabase } from "../testing/sqlite";
import { seedTestDatabase } from "../testing/seeds";
import { blankDetails } from "../../src/data/communityFixtures";
import { api } from "../http/api";
import { volunteerCommand } from "../services/volunteering";
if (process.env.CAMPUS_TEST_POSTGRES_URL)
  throw Error("SQLite-only isolated benchmark");
const out =
  process.env.CAMPUS_EVIDENCE_DIR ?? "../m4-volunteering/applications-sqlite";
await mkdir(out, { recursive: true });
const db = new SqliteDatabase();
db.migrate();
seedTestDatabase(db);
db.connection.exec(
  "WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<5000) INSERT INTO users SELECT 'bulk-'||i,'bulk-'||i||'@pilot.test','Synthetic student '||i,'2026-01-01T00:00:00Z' FROM n;INSERT INTO college_memberships SELECT 'alpha',id,1,1 FROM users WHERE id LIKE 'bulk-%'",
);
const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  start = Date.parse(day + "T17:00:00+05:30"),
  d = blankDetails("club-a", "lead-a", new Date().toISOString());
Object.assign(d, {
  status: "published",
  eventDate: day,
  startTime: "17:00",
  endTime: "20:00",
});
db.connection
  .prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?)")
  .run(
    "alpha",
    "sqlite-event",
    "club-a",
    "lead-a",
    "published",
    d.createdAt,
    JSON.stringify({
      id: "sqlite-event",
      title: "Synthetic SQLite event",
      type: "event",
      details: d,
    }),
  );
const roleId = "role-" + crypto.randomUUID(),
  stamp = crypto.randomUUID();
await volunteerCommand(
  db,
  {
    id: "lead-a",
    name: "Synthetic lead",
    email: "lead-a@pilot.test",
    collegeId: "alpha",
    collegeName: "Test college",
    year: 2,
    pilot: true,
  },
  {
    kind: "create",
    eventId: "sqlite-event",
    id: roleId,
    input: {
      title: "SQLite role",
      description: "Synthetic HTTP load role",
      spots: 5,
      startMs: start,
      endMs: start + 3600000,
      deadlineMs: start - 86400000,
    },
  },
  crypto.randomUUID(),
);
const secret = randomBytes(32),
  sign = (v: string) => createHmac("sha256", secret).update(v).digest("hex");
const server = createServer(async (req, res) => {
  try {
    const [id, sig] = (req.headers.cookie ?? "")
        .replace("user=", "")
        .split("."),
      headers = new Headers({
        "content-type": "application/json",
        Origin: "http://127.0.0.1:18830",
        "X-CampusEvent-CSRF": "same-origin",
        "Idempotency-Key": String(req.headers["idempotency-key"]),
        "CF-Connecting-IP": "198.19.98.1",
      });
    if (
      /^bulk-\d+$/.test(id ?? "") &&
      Number(id.slice(5)) <= 5000 &&
      Number(id.slice(5)) >= 1 &&
      sig === sign(id)
    ) {
      headers.set("oai-authenticated-user-id", id);
      headers.set("oai-authenticated-user-email", id + "@pilot.test");
    }
    let body = "";
    for await (const x of req) body += x;
    const r = await api(
      new Request("http://127.0.0.1:18830/api/volunteering", {
        method: "POST",
        headers,
        body,
      }),
      { DB: db },
    );
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
  } catch (e) {
    console.error(e);
    res.writeHead(500).end();
  }
});
await new Promise<void>((r) => server.listen(18830, "127.0.0.1", r));
const warm: Socket[] = [],
  beginWarm = performance.now();
for (let i = 0; i < 5000; i += 50)
  await Promise.all(
    Array.from(
      { length: 50 },
      () =>
        new Promise<void>((resolve, reject) => {
          const s = createConnection({ port: 18830, host: "127.0.0.1" });
          s.once("connect", () => {
            warm.push(s);
            resolve();
          });
          s.once("error", reject);
        }),
    ),
  );
const tcpMs = performance.now() - beginWarm,
  agent = new Agent({ keepAlive: true, maxSockets: 5000 });
const original = agent.createConnection.bind(agent);
agent.createConnection = ((o: any, cb: any) =>
  warm.shift() ?? original(o, cb)) as typeof agent.createConnection;
const raw: any[] = [];
async function call(i: number, attempt = 0) {
  const at = performance.now(),
    id = "bulk-" + (i + 1);
  return new Promise<any>((resolve) => {
    const q = httpRequest(
      "http://127.0.0.1:18830/api/volunteering",
      {
        method: "POST",
        agent,
        signal: AbortSignal.timeout(30000),
        headers: {
          cookie: "user=" + id + "." + sign(id),
          "Content-Type": "application/json",
          "Idempotency-Key": "sqlite-" + stamp + "-" + i,
        },
      },
      (r) => {
        const b: Buffer[] = [];
        r.on("data", (x) => b.push(x));
        r.on("end", () => {
          let code;
          try {
            code = JSON.parse(Buffer.concat(b).toString()).error?.code;
          } catch {
            code = "INVALID_RESPONSE";
          }
          const row = {
            index: i,
            attempt,
            status: r.statusCode,
            code,
            requestId: r.headers["x-request-id"],
            atMs: at,
            ms: performance.now() - at,
          };
          raw.push(row);
          resolve(row);
        });
      },
    );
    q.on("error", (e) => {
      const row = {
        index: i,
        attempt,
        status: 0,
        code: e.name,
        ms: performance.now() - at,
      };
      raw.push(row);
      resolve(row);
    });
    q.end(JSON.stringify({ kind: "apply", roleId }));
  });
}
const t = performance.now(),
  first = await Promise.all(Array.from({ length: 5000 }, (_, i) => call(i))),
  burstMs = performance.now() - t,
  settled = first.slice();
let cursor = 0;
await Promise.all(
  Array.from({ length: 20 }, async () => {
    while (cursor < 5000) {
      const i = cursor++;
      if (first[i].status === 200) continue;
      for (let a = 1; a <= 4; a++) {
        settled[i] = await call(i, a);
        if (settled[i].status === 200) break;
      }
    }
  }),
);
const stats = (rows: any[]) => {
  const ts = rows.map((r) => r.ms).sort((a, b) => a - b);
  return {
    n: rows.length,
    statuses: rows.reduce(
      (o, r) => ((o[r.status] = (o[r.status] ?? 0) + 1), o),
      {},
    ),
    codes: rows.reduce(
      (o, r) => (r.code && (o[r.code] = (o[r.code] ?? 0) + 1), o),
      {},
    ),
    p50: ts[Math.floor(ts.length * 0.5)],
    p95: ts[Math.floor(ts.length * 0.95)],
    p99: ts[Math.floor(ts.length * 0.99)],
    max: ts.at(-1),
  };
};
const result = {
  engine: "SQLite/D1-compatible local adapter",
  users: 5000,
  simultaneousHttpRequests: 5000,
  preconnectedTcpSockets: 5000,
  tcpSetupMs: tcpMs,
  burstMs,
  totalMs: performance.now() - t,
  initial: stats(first),
  settled: stats(settled),
  counts: db.connection
    .prepare(
      "SELECT count(*) n,count(DISTINCT user_id) unique_users FROM volunteer_role_applications",
    )
    .get(),
  rawSamples: raw.length,
};
await writeFile(
  out + "/raw.jsonl",
  raw.map((x) => JSON.stringify(x)).join("\n") + "\n",
);
await writeFile(out + "/result.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
agent.destroy();
for (const s of warm) s.destroy();
await new Promise<void>((r) => server.close(() => r()));
db.close();

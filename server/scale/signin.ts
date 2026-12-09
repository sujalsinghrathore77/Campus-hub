/** Synthetic trusted-provider handoff test, not an OAuth/password implementation. */
import { createServer, request as httpRequest, Agent } from "node:http";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { PostgresDatabase } from "../data/postgres/database";
import { postgresRuntime } from "../data/postgres/runtime";
import { migratePostgres } from "../data/postgres/migrate";
import { api } from "../http/api";
const url =
  process.env.CAMPUS_TEST_POSTGRES_URL ??
  "postgres://campus_test:isolated-development-only@127.0.0.1:55432/campus_test_scale";
if (
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/campus_test_scale"
)
  throw Error("Local synthetic data only");
const out = process.env.CAMPUS_EVIDENCE_DIR ?? "../m4-volunteering/signin",
  schema = "signin_" + crypto.randomUUID().replaceAll("-", "");
await mkdir(out, { recursive: true });
const admin = new PostgresDatabase({ connectionString: url, max: 1 });
await admin.pool.query("CREATE SCHEMA " + schema);
await admin.close();
const db = new PostgresDatabase({
  connectionString: url,
  max: 50,
  options: "-c search_path=" + schema + ",public",
});
await migratePostgres(db);
await db.pool.query(
  "INSERT INTO colleges VALUES('signin','Synthetic sign-in college',0,0);INSERT INTO users SELECT 'login-'||i,'login-'||i||'@invalid.test','Synthetic user '||i,now()::text FROM generate_series(1,5000)i;INSERT INTO college_memberships SELECT 'signin',id,1,1 FROM users",
);
const env = { DB: db, DATA: postgresRuntime(db) },
  secret = randomBytes(32),
  sign = (id: string) => createHmac("sha256", secret).update(id).digest("hex");
// All attempts deliberately share one fixed rate window, avoiding boundary-burst credit.
const originalNow = Date.now,
  clock = Date.now();
Date.now = () => clock;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url!, "http://127.0.0.1:18820"),
      headers = new Headers({
        "CF-Connecting-IP":
          u.pathname === "/invalid" ? "198.19.96.2" : "198.19.96.1",
      });
    if (u.pathname === "/finish") {
      const [id, sig] = (req.headers.cookie ?? "")
          .replace("assertion=", "")
          .split("."),
        want = sign(id ?? "");
      if (
        /^login-\d+$/.test(id ?? "") &&
        sig?.length === want.length &&
        timingSafeEqual(Buffer.from(sig), Buffer.from(want))
      ) {
        headers.set("oai-authenticated-user-id", id);
        headers.set("oai-authenticated-user-email", id + "@invalid.test");
      }
    }
    const r = await api(
      new Request(
        "http://127.0.0.1:18820" +
          (u.pathname === "/finish" ? "/api/session?limit=1" : "/api/identity"),
        { headers },
      ),
      env,
    );
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
  } catch (e) {
    console.error(e);
    res
      .writeHead(503, { "content-type": "application/json" })
      .end('{"error":{"code":"UNAVAILABLE"}}');
  }
});
await new Promise<void>((r) => server.listen(18820, "127.0.0.1", r));
const agent = new Agent({ keepAlive: true, maxSockets: 500 });
async function call(path: string, id = "") {
  const t = performance.now();
  return new Promise<any>((resolve) => {
    const q = httpRequest(
      "http://127.0.0.1:18820" + path,
      {
        agent,
        headers: { cookie: id ? "assertion=" + id + "." + sign(id) : "" },
        signal: AbortSignal.timeout(15000),
      },
      (r) => {
        const chunks: Buffer[] = [];
        r.on("data", (b) => chunks.push(b));
        r.on("end", () => {
          const b = JSON.parse(Buffer.concat(chunks).toString());
          resolve({
            status: r.statusCode,
            code: b.error?.code,
            ms: performance.now() - t,
            requestId: r.headers["x-request-id"],
          });
        });
      },
    );
    q.on("error", (e) =>
      resolve({ status: 0, code: e.name, ms: performance.now() - t }),
    );
    q.end();
  });
}
const rows: any[] = [],
  start = performance.now();
const pending: Promise<void>[] = [];
for (let i = 0; i < 5000; i++) {
  const due = start + i * 11;
  await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now())));
  pending.push(
    (async () => {
      const begin = await call("/begin"),
        finish =
          begin.status === 401
            ? await call("/finish", "login-" + (i + 1))
            : null;
      rows.push({ index: i, atMs: performance.now() - start, begin, finish });
    })(),
  );
}
await Promise.all(pending);
const legitimateMs = performance.now() - start;
const bad: any[] = [];
for (let i = 0; i < 6200; i += 100)
  await Promise.all(
    Array.from({ length: Math.min(100, 6200 - i) }, async () =>
      bad.push(await call("/invalid")),
    ),
  );
const histogram = (r: any[]) =>
  r.reduce((o, x) => ((o[x.status] = (o[x.status] ?? 0) + 1), o), {});
const timings = rows
  .filter((x) => x.finish)
  .map((x) => x.finish.ms)
  .sort((a, b) => a - b);
const result = {
  model:
    "Local HTTP synthetic signed-provider assertion -> server identity/session, not actual Sites/Google credential entry",
  schema,
  users: 5000,
  ip: "198.19.96.1",
  fixedOneRateWindow: true,
  offeredWindowMs: 4999 * 11,
  elapsedMs: legitimateMs,
  begins: histogram(rows.map((x) => x.begin)),
  finishes: histogram(rows.filter((x) => x.finish).map((x) => x.finish)),
  legitimateRejected: rows.filter(
    (x) => x.begin.status !== 401 || x.finish?.status !== 200,
  ).length,
  p50: timings[Math.floor(timings.length * 0.5)],
  p95: timings[Math.floor(timings.length * 0.95)],
  p99: timings[Math.floor(timings.length * 0.99)],
  invalidAssertionRequests: 6200,
  invalidIp: "198.19.96.2",
  invalidStatuses: histogram(bad),
  unauthenticatedCeiling: 6000,
  providerSignIn:
    "BLOCKED: platform sign-in runs outside this local API and hosted tests are excluded",
};
await writeFile(
  out + "/samples.jsonl",
  rows.map((x) => JSON.stringify(x)).join("\n") + "\n",
);
await writeFile(out + "/result.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
Date.now = originalNow;
agent.destroy();
server.close();
await db.close();

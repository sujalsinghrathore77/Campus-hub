import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";
import { PostgresDatabase } from "../data/postgres/database";
import { postgresRuntime } from "../data/postgres/runtime";
import { api } from "../http/api";
const url = process.env.CAMPUS_TEST_POSTGRES_URL!,
  secret = process.env.CAMPUS_BENCH_KEY!,
  port = Number(process.env.CAMPUS_BENCH_PORT);
const u = new URL(url);
if (
  u.hostname !== "127.0.0.1" ||
  u.pathname !== "/campus_test_scale" ||
  !secret
)
  throw new Error("Local synthetic benchmark only");
const db = new PostgresDatabase({
    connectionString: url,
    max: 2,
    connectionTimeoutMillis: 250,
    idleTimeoutMillis: 10000,
  }),
  env = { DB: db, DATA: postgresRuntime(db) };
let inflight = 0;
const server = createServer(async (req, res) => {
  inflight++;
  try {
    const token = /bench=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "",
      [id, sig] = token.split("."),
      want = createHmac("sha256", secret)
        .update(id ?? "")
        .digest("hex");
    if (
      !/^u\d+$/.test(id ?? "") ||
      !sig ||
      sig.length !== want.length ||
      !timingSafeEqual(Buffer.from(sig), Buffer.from(want))
    ) {
      res.writeHead(401).end();
      return;
    }
    const n = Number(id.slice(1));
    if (n < 1 || n > 5000) {
      res.writeHead(401).end();
      return;
    }
    const headers = new Headers({
      "oai-authenticated-user-id": id,
      "oai-authenticated-user-email": id + "@invalid.test",
      "oai-authenticated-user-full-name": "Synthetic student",
      "CF-Connecting-IP": "198.18." + Math.floor((n - 1) / 100) + ".1",
    });
    for (const k of ["content-type", "x-campusevent-csrf", "idempotency-key"])
      if (req.headers[k]) headers.set(k, String(req.headers[k]));
    headers.set("Origin", "http://127.0.0.1:" + port);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 64000) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const response = await api(
      new Request("http://127.0.0.1:" + port + req.url, {
        method: req.method,
        headers,
        body: ["GET", "HEAD"].includes(req.method ?? "GET")
          ? undefined
          : Buffer.concat(chunks),
      }),
      env,
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    res
      .writeHead(503, {
        "Content-Type": "application/json",
        "X-Request-ID": crypto.randomUUID(),
      })
      .end(
        JSON.stringify({
          error: {
            code: "UNAVAILABLE",
            message: "Synthetic instance unavailable",
            retryable: true,
          },
        }),
      );
    console.error(
      JSON.stringify({
        type: "bench_instance_error",
        errorType: (e as Error).name,
      }),
    );
  } finally {
    inflight--;
  }
});
const timer = setInterval(
  () =>
    process.send?.({
      type: "memory",
      pid: process.pid,
      ...process.memoryUsage(),
      pool: {
        total: db.pool.totalCount,
        idle: db.pool.idleCount,
        waiting: db.pool.waitingCount,
      },
      inflight,
    }),
  5000,
);
server.listen(port, "127.0.0.1", () => process.send?.({ type: "ready", port }));
process.on("disconnect", () => process.emit("SIGTERM"));
process.on("SIGTERM", () => {
  clearInterval(timer);
  server.close(() => {
    void db.close().then(() => process.exit(0));
  });
});

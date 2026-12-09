/** Loopback-only review fixture. Never imported by the Worker or production runtime. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SqliteDatabase } from "../testing/sqlite";
import { seedTestDatabase } from "../testing/seeds";
import { blankDetails } from "../../src/data/communityFixtures";
import { api } from "../http/api";
import { drainDeliveries } from "../data/targeted/outbox";
if (process.env.CAMPUS_TEST_POSTGRES_URL)
  throw Error(
    "Review fixture uses a new synthetic SQLite database, no implicit provider",
  );
const db = new SqliteDatabase(
  ".local-data/m4-review-" + crypto.randomUUID() + ".sqlite",
);
db.migrate();
seedTestDatabase(db);
db.connection.exec("UPDATE clubs SET verified=1 WHERE id='club-a'");
const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  d = blankDetails("club-a", "lead-a", new Date().toISOString());
Object.assign(d, {
  status: "published",
  publishedAt: d.createdAt,
  eventDate: day,
  startTime: "17:00",
  endTime: "20:00",
  venueMode: "external",
  venueName: "Main Auditorium",
  description: "A synthetic campus programme for local volunteering review.",
  caption: "Meet the student organisers.",
  eligibility: "College students",
  registrationOpensAt: new Date(Date.now() - 86400000).toISOString(),
  registrationClosesAt: new Date(Date.now() + 6 * 86400000).toISOString(),
  capacity: 200,
  historicalDemo: false,
});
db.connection
  .prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?)")
  .run(
    "alpha",
    "review-event",
    "club-a",
    "lead-a",
    "published",
    d.createdAt,
    JSON.stringify({
      id: "review-event",
      type: "event",
      title: "Campus TechFest",
      club: "Pilot club A",
      initials: "CA",
      venue: d.venueName,
      date: day,
      time: "17:00",
      details: d,
    }),
  );
const users = [
    "lead-a",
    "lead-b",
    "student-a",
    "student-b",
    "student-c",
    "outsider",
  ],
  secret = randomBytes(32),
  sign = (id: string) => createHmac("sha256", secret).update(id).digest("hex");
const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};
let job = false;
const timer = setInterval(async () => {
  if (job) return;
  job = true;
  try {
    await drainDeliveries(db, 50, 100);
  } catch (e) {
    console.error(e);
  } finally {
    job = false;
  }
}, 1000);
const server = createServer(async (req, res) => {
  try {
    const origin = "http://127.0.0.1:5197",
      u = new URL(req.url!, origin);
    if (u.pathname === "/signin-with-chatgpt") {
      const dest = u.searchParams.get("return_to") ?? "/";
      res
        .writeHead(200, { "content-type": "text/html" })
        .end(
          '<html><meta name="viewport" content="width=device-width"><body style="font:16px system-ui;max-width:480px;margin:40px auto;padding:20px"><h1>Local synthetic sign-in</h1><p>Isolated test accounts only. No hosted access.</p><form method="post" action="/__review-signin"><input type="hidden" name="return_to" value="' +
            dest.replace(/[<>"&]/g, "") +
            '"><label>Test account<select name="user">' +
            users.map((id) => "<option>" + id + "</option>").join("") +
            "</select></label><button>Continue in local test mode</button></form></body></html>",
        );
      return;
    }
    if (u.pathname === "/__review-signin" && req.method === "POST") {
      if (req.headers.origin !== origin) {
        res.writeHead(403).end();
        return;
      }
      let body = "";
      for await (const x of req) body += x;
      const q = new URLSearchParams(body),
        id = q.get("user") ?? "",
        dest = q.get("return_to") ?? "/";
      if (
        !users.includes(id) ||
        !dest.startsWith("/") ||
        dest.startsWith("//")
      ) {
        res.writeHead(400).end();
        return;
      }
      res
        .writeHead(303, {
          "set-cookie":
            "m4review=" +
            id +
            "." +
            sign(id) +
            "; HttpOnly; SameSite=Lax; Path=/",
          location: dest,
        })
        .end();
      return;
    }
    if (u.pathname === "/signout-with-chatgpt") {
      res
        .writeHead(303, {
          "set-cookie": "m4review=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
          location: "/signin-with-chatgpt?return_to=/",
        })
        .end();
      return;
    }
    if (u.pathname.startsWith("/api/")) {
      const [id, sig] = (
          /m4review=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? ""
        ).split("."),
        headers = new Headers();
      for (const k of [
        "content-type",
        "origin",
        "x-campusevent-csrf",
        "idempotency-key",
      ])
        if (req.headers[k]) headers.set(k, String(req.headers[k]));
      headers.set("CF-Connecting-IP", "198.19.99.1");
      const want = sign(id ?? "");
      if (
        users.includes(id) &&
        sig?.length === want.length &&
        timingSafeEqual(Buffer.from(sig), Buffer.from(want))
      ) {
        headers.set("oai-authenticated-user-id", id);
        headers.set(
          "oai-authenticated-user-email",
          id + "@" + (id === "outsider" ? "other" : "pilot") + ".test",
        );
      }
      let body = "";
      for await (const x of req) {
        body += x;
        if (body.length > 64000) {
          res.writeHead(413).end();
          return;
        }
      }
      let response = await api(
        new Request(u, {
          method: req.method,
          headers,
          body: req.method === "POST" ? body : undefined,
        }),
        { DB: db },
      );
      if (u.pathname === "/api/session" && response.ok) {
        const value = await response.json();
        response = Response.json(
          { ...value, authMode: "local-test" },
          { headers: response.headers },
        );
      }
      res
        .writeHead(response.status, Object.fromEntries(response.headers))
        .end(await response.text());
      return;
    }
    if (u.pathname === "/") {
      res.writeHead(302, { location: "/demo/" }).end();
      return;
    }
    const asset = /\.(?:js|css|woff2|svg|png|jpg|webp)$/.test(u.pathname),
      f = asset ? u.pathname.slice(1) : "index.html";
    try {
      const data = await readFile(path.resolve("dist", f));
      res
        .writeHead(200, {
          "content-type": types[path.extname(f)] ?? "application/octet-stream",
          "cache-control": "no-store",
        })
        .end(data);
    } catch {
      res.writeHead(404).end();
    }
  } catch (e) {
    console.error(e);
    res.writeHead(500).end();
  }
}).listen(5197, "127.0.0.1", () =>
  console.log(
    "Local: http://127.0.0.1:5197/ · synthetic SQLite shared-mode review; event " +
      day,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    clearInterval(timer);
    server.close();
    db.close();
    process.exit(0);
  });

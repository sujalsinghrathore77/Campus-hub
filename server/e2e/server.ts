import { reviewEntryLocation } from "../../src/config/reviewEntry";
import { finalizeDeletedAccounts } from "../jobs/accountFinalization";
/** Loopback synthetic browser fixture only. Never imported into the Worker. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { SqliteDatabase } from "../testing/sqlite";
import { seedTestDatabase } from "../testing/seeds";
import { blankDetails } from "../../src/data/communityFixtures";
import { api } from "../http/api";
import { drainDeliveries } from "../data/targeted/outbox";
import { safeReturnTo } from "../auth/identity";
if (process.env.CAMPUS_TEST_POSTGRES_URL)
  throw Error("Browser fixture uses isolated synthetic SQLite only");
const port = Number(process.env.CAMPUS_E2E_PORT ?? 5199),
  origin = "http://127.0.0.1:" + port,
  secret = randomBytes(32),
  sign = (id: string) => createHmac("sha256", secret).update(id).digest("hex");
const users = [
  "lead-a",
  "lead-b",
  "student-a",
  "student-b",
  "student-c",
  "super-a",
  "super-b",
  "faculty-a",
  "hod-a",
  "resource-a",
  "delete-user",
  "personal",
];
function fixture() {
  const db = new SqliteDatabase(
    ".local-data/m5-review-" + crypto.randomUUID() + ".sqlite",
  );
  db.migrate();
  seedTestDatabase(db);
  const now = new Date().toISOString();
  for (const id of users.filter(
    (x) =>
      ![
        "lead-a",
        "lead-b",
        "student-a",
        "student-b",
        "student-c",
        "personal",
      ].includes(x),
  )) {
    db.connection
      .prepare("INSERT INTO users VALUES(?,?,?,?)")
      .run(id, id + "@pilot.test", id, now);
    db.connection
      .prepare("INSERT INTO college_memberships VALUES('alpha',?,2,1)")
      .run(id);
  }
  for (const id of users.filter((x) => x !== "personal"))
    db.connection
      .prepare("INSERT INTO member_profiles VALUES('alpha',?,'ISE')")
      .run(id);
  db.connection
    .prepare("INSERT INTO college_domains VALUES('alpha','pilot.test')")
    .run();
  for (const [id, role] of [
    ["super-a", "super-admin"],
    ["super-b", "super-admin"],
    ["faculty-a", "faculty"],
    ["hod-a", "hod"],
    ["resource-a", "resource-admin"],
  ])
    db.connection
      .prepare("INSERT INTO workflow_staff VALUES('alpha',?,?,?,? ,?)")
      .run(id, role, '["ISE"]', '["ana"]', '["club-a"]');
  const venue = {
    id: "ana",
    name: "Main Auditorium",
    department: "ISE",
    capacity: 800,
    location: "Test block",
    category: "Halls",
    availability: "Check dates",
    tone: "green",
    approvals: ["Faculty", "HOD", "Resource admin"],
  };
  db.connection
    .prepare(
      "UPDATE venue_resources SET name=?,data=? WHERE college_id='alpha' AND id='ana'",
    )
    .run(venue.name, JSON.stringify(venue));
  const chain = ["faculty", "hod", "resource-admin"].map((role, i) => ({
    id: role,
    role,
    label: ["Faculty coordinator", "HOD", "Resource admin"][i],
    position: i,
  }));
  db.connection
    .prepare("INSERT INTO workflow_chains VALUES('alpha','ana',1,?)")
    .run(JSON.stringify(chain));
  const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    d = {
      ...blankDetails("club-a", "lead-a", now),
      status: "published",
      publishedAt: now,
      eventDate: day,
      startTime: "17:00",
      endTime: "20:00",
      venueMode: "external",
      venueName: "Main Auditorium",
      description:
        "A synthetic campus programme for local volunteering review.",
      caption: "Meet the student organisers.",
      entryRules: "Bring your student ID.",
      contact: "Ask the organising club.",
      eligibility: "College students",
      registrationOpensAt: new Date(Date.now() - 86400000).toISOString(),
      registrationClosesAt: new Date(Date.now() + 6 * 86400000).toISOString(),
      capacity: 200,
      historicalDemo: false,
    };
  db.connection
    .prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?)")
    .run(
      "alpha",
      "review-event",
      "club-a",
      "lead-a",
      "published",
      now,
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
  for (const [i, step] of [
    [0, 0],
    [1, 1],
    [2, 2],
  ]) {
    const date = new Date(Date.now() + (8 + i) * 86400000)
        .toISOString()
        .slice(0, 10),
      b = {
        id: "review-request-" + i,
        ownerId: "lead-a",
        clubId: "club-a",
        clubName: "Pilot club A",
        venueId: "ana",
        department: "ISE",
        eventName: "TechFest booking " + (i + 1),
        purpose: "Synthetic staff review fixture.",
        attendees: 100,
        date,
        start: 16,
        end: 18,
        recruit: false,
        status: "pending",
        createdAt: now,
        expiresAt: new Date(Date.now() + 2 * 86400000).toISOString(),
        revision: step + 1,
        chainVersion: 1,
        chain,
        step,
        reminderMinutes: [60, 15],
      };
    db.connection
      .prepare("INSERT INTO booking_requests VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(
        "alpha",
        b.id,
        "lead-a",
        "ana",
        date,
        960,
        1080,
        "pending",
        b.expiresAt,
        JSON.stringify(b),
      );
  }
  db.connection
    .prepare("INSERT INTO system_notifications VALUES(?,?,?,?,?)")
    .run(
      "alpha",
      "sample-notice",
      "student-c",
      now,
      JSON.stringify({
        title: "Registration promoted",
        text: "A place is available at Campus TechFest.",
        read: false,
        eventId: "review-event",
      }),
    );
  return db;
}
let db = fixture(),
  job: Promise<unknown> | null = null;
const timer = setInterval(() => {
  if (!job)
    job = finalizeDeletedAccounts(db)
      .then(() => drainDeliveries(db, 100, 100))
      .catch((e) => console.error(e))
      .finally(() => {
        job = null;
      });
}, 200);
const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
};
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url!, origin);
    if (u.pathname === "/__e2e/reset" && req.method === "POST") {
      if (req.headers["x-campus-e2e"] !== "local-fixture") {
        res.writeHead(403).end();
        return;
      }
      if (job) await job;
      db.close();
      db = fixture();
      res
        .writeHead(200, { "content-type": "application/json" })
        .end('{"reset":true}');
      return;
    }
    if (u.pathname === "/api/auth/options") {
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(
          JSON.stringify({
            ready: true,
            path: "/signin-with-chatgpt",
            synthetic: true,
          }),
        );
      return;
    }
    if (u.pathname === "/signin-with-chatgpt") {
      const dest = safeReturnTo(u.searchParams.get("return_to") ?? "/home");
      res
        .writeHead(200, { "content-type": "text/html" })
        .end(
          '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>Local synthetic sign-in</title></head><body style="font:16px system-ui;padding:20px;max-width:450px;margin:auto"><main><h1>Local synthetic Google handoff</h1><p>Test accounts only. No external provider or hosted access.</p><form method="post" action="/__e2e/signin"><input type="hidden" name="return_to" value="' +
            dest.replace(/[<>&"]/g, "") +
            '"><label>Test account<select name="user" style="min-height:44px">' +
            users.map((id) => "<option>" + id + "</option>").join("") +
            '</select></label><button style="min-height:44px">Continue in local test mode</button></form></main></body></html>',
        );
      return;
    }
    if (u.pathname === "/__e2e/signin" && req.method === "POST") {
      if (req.headers.origin !== origin) {
        res.writeHead(403).end();
        return;
      }
      let raw = "";
      for await (const b of req) raw += b;
      const q = new URLSearchParams(raw),
        id = q.get("user") ?? "";
      if (!users.includes(id)) {
        res.writeHead(400).end();
        return;
      }
      res
        .writeHead(303, {
          "set-cookie":
            "m5review=" +
            id +
            "." +
            sign(id) +
            "; HttpOnly; SameSite=Lax; Path=/",
          location: safeReturnTo(q.get("return_to") ?? "/home"),
        })
        .end();
      return;
    }
    if (u.pathname === "/signout-with-chatgpt") {
      res
        .writeHead(303, {
          "set-cookie": "m5review=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
          location: "/sign-in",
        })
        .end();
      return;
    }
    if (u.pathname.startsWith("/api/")) {
      const [id, sig] = (
          /m5review=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? ""
        ).split("."),
        headers = new Headers();
      for (const k of [
        "content-type",
        "origin",
        "x-campusevent-csrf",
        "idempotency-key",
      ])
        if (req.headers[k]) headers.set(k, String(req.headers[k]));
      headers.set("CF-Connecting-IP", "198.19.99.5");
      const want = sign(id ?? "");
      if (
        users.includes(id) &&
        sig?.length === want.length &&
        timingSafeEqual(Buffer.from(sig), Buffer.from(want))
      ) {
        headers.set("oai-authenticated-user-id", id);
        headers.set(
          "oai-authenticated-user-email",
          id + (id === "personal" ? "@personal.test" : "@pilot.test"),
        );
      }
      let body = "";
      for await (const b of req) {
        body += b;
        if (body.length > 9 * 1024 * 1024) {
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
    const entry = reviewEntryLocation(u, req.method ?? "GET");
    if (entry) {
      res.writeHead(302, { location: entry }).end();
      return;
    }
    const file = /\.(?:js|css|woff2|svg|png|jpeg|jpg|webp)$/.test(u.pathname)
      ? u.pathname.slice(1)
      : "index.html";
    try {
      const baseline = (
        await readFile(".local-data/e2e/baseline-path", "utf8")
      ).trim();
      let data;
      if (u.searchParams.get("__baseline") === "1")
        data = await readFile(path.join(baseline, file));
      else
        try {
          data = await readFile(path.resolve("dist", file));
        } catch {
          data = await readFile(path.join(baseline, file));
        }
      res
        .writeHead(200, {
          "content-type":
            types[path.extname(file)] ?? "application/octet-stream",
          "cache-control": "no-store",
        })
        .end(data);
    } catch {
      res.writeHead(404).end();
    }
  } catch (e) {
    console.error(e);
    res.writeHead(500).end("Synthetic fixture error");
  }
});
server.listen(port, "127.0.0.1", () => console.log("Local: " + origin));
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    clearInterval(timer);
    server.close(() => {
      db.close();
      process.exit();
    });
  });

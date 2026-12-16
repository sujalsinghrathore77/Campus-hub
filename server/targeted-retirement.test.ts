import { runReminderJob } from "./jobs/reminders";
import { addDays, todayIST } from "../src/features/bookings/bookingCalendar";
import { mkdir, writeFile } from "node:fs/promises";
import { api } from "./http/api";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { SqliteDatabase } from "./testing/sqlite";
import { seedTestDatabase } from "./testing/seeds";
import { mutateCommunity } from "./services/community";
import { enqueue, drainDeliveries } from "./data/targeted/outbox";
import { sessionPage } from "./services/sessionPage";
import { workflowRead, sweepColleges } from "./services/workflow";
import { loadScope } from "./data/targeted/scope";
import { inputFromEvent } from "../src/features/events/eventQueries";
import type { Account, Database, Statement } from "./types";
import type { EventPost } from "../src/data/models";
let db: SqliteDatabase, e: EventPost;
const a = (id = "lead-a"): Account => ({
  id,
  name: id,
  email: id + "@pilot.test",
  collegeId: "alpha",
  collegeName: "Alpha",
  year: 1,
  pilot: false,
});
const literal = (x: unknown) => "'" + String(x).replaceAll("'", "''") + "'";
function users(n: number) {
  for (let i = 0; i < n; i += 100) {
    const ids = Array.from(
      { length: Math.min(100, n - i) },
      (_, j) => "bulk-" + String(i + j).padStart(5, "0"),
    );
    db.connection.exec(
      "INSERT INTO users VALUES " +
        ids
          .map(
            (id) =>
              `(${literal(id)},${literal(id + "@invalid.test")},${literal(id)},'2026-01-01')`,
          )
          .join(","),
    );
    db.connection.exec(
      "INSERT INTO college_memberships VALUES " +
        ids.map((id) => `('alpha',${literal(id)},1,1)`).join(","),
    );
  }
}
function registrations(n: number) {
  for (let i = 0; i < n; i += 10) {
    const values: unknown[] = [];
    const rows = Array.from({ length: Math.min(10, n - i) }, (_, j) => {
      const k = i + j,
        id = "reg-" + k,
        u = "bulk-" + String(k).padStart(5, "0"),
        r = {
          id,
          eventId: e.id,
          userId: u,
          status: "waitlisted",
          createdAt: "2026-01-01T00:00:00Z",
          changedAt: "2026-01-01T00:00:00Z",
        };
      values.push(
        "alpha",
        id,
        e.id,
        u,
        "waitlisted",
        k,
        r.createdAt,
        JSON.stringify(r),
      );
      return "(?,?,?,?,?,?,?,?)";
    });
    db.connection
      .prepare(
        "INSERT INTO registrations(college_id,id,event_id,user_id,status,queue_order,created_at,data) VALUES " +
          rows.join(","),
      )
      .run(...(values as never[]));
  }
}
beforeEach(async () => {
  db = new SqliteDatabase();
  db.migrate();
  seedTestDatabase(db);
  e = (await mutateCommunity(
    db,
    a(),
    "createDraft",
    ["lead-membership-a", "bounded-event"],
    crypto.randomUUID(),
  )) as EventPost;
  const input = {
    ...inputFromEvent(e),
    title: "Bounded sample event",
    caption: "Join the sample",
    description: "A synthetic event used only in isolated tests.",
    entryRules: "College ID",
    contact: "Organising team",
    eventDate: "2030-12-20",
    startTime: "16:00",
    endTime: "18:00",
    registrationOpensAt: "2020-01-01T00:00:00Z",
    registrationClosesAt: "2030-12-19T00:00:00Z",
    venueMode: "external" as const,
    venueName: "Test venue",
    capacity: 1,
  };
  e = (await mutateCommunity(
    db,
    a(),
    "saveDraft",
    [e.id, input, e.details.revision],
    crypto.randomUUID(),
  )) as EventPost;
  await mutateCommunity(db, a(), "publish", [e.id], crypto.randomUUID());
  e = JSON.parse(
    String(
      db.connection.prepare("SELECT data FROM events WHERE id=?").get(e.id)
        ?.data,
    ),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});
it("rolls a failed delivery batch back, resumes it and deduplicates concurrent workers", async () => {
  users(205);
  registrations(205);
  await enqueue(db, {
    id: "retry-job",
    college: "alpha",
    event: e.id,
    club: "club-a",
    kind: "venue",
    title: "Changed",
    message: "Venue changed",
  }).run();
  const original = db.prepare.bind(db);
  vi.spyOn(db, "prepare").mockImplementation((sql) =>
    original(
      sql.startsWith("INSERT INTO notifications(")
        ? "INSERT INTO notifications(no_such_column) VALUES(1)"
        : sql,
    ),
  );
  await expect(drainDeliveries(db, 100, 100)).rejects.toThrow();
  vi.restoreAllMocks();
  expect(
    db.connection.prepare("SELECT count(*) n FROM notifications").get()?.n,
  ).toBe(0);
  expect(
    db.connection
      .prepare(
        "SELECT cursor_order FROM notification_outbox WHERE id='retry-job'",
      )
      .get()?.cursor_order,
  ).toBe(-1);
  await Promise.all([
    drainDeliveries(db, 100, 1000),
    drainDeliveries(db, 100, 1000),
  ]);
  await drainDeliveries(db, 100, 1000);
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n,count(DISTINCT user_id) users FROM notifications",
      )
      .get(),
  ).toMatchObject({ n: 205, users: 205 });
  expect(
    Boolean(
      db.connection
        .prepare("SELECT done FROM notification_outbox WHERE id='retry-job'")
        .get()?.done,
    ),
  ).toBe(true);
});
it("keeps the enqueue-time audience when students cancel or join later", async () => {
  users(3);
  registrations(2);
  await enqueue(db, {
    id: "snapshot-job",
    college: "alpha",
    event: e.id,
    club: "club-a",
    kind: "venue",
    title: "Changed",
    message: "Venue changed",
  }).run();
  db.connection
    .prepare("UPDATE registrations SET status='cancelled' WHERE id='reg-0'")
    .run();
  const r = {
    id: "later",
    eventId: e.id,
    userId: "bulk-00002",
    status: "waitlisted",
    createdAt: "2026-01-02",
    changedAt: "2026-01-02",
  };
  db.connection
    .prepare(
      "INSERT INTO registrations(college_id,id,event_id,user_id,status,queue_order,created_at,data) VALUES(?,?,?,?,?,?,?,?)",
    )
    .run(
      "alpha",
      r.id,
      e.id,
      r.userId,
      r.status,
      3,
      r.createdAt,
      JSON.stringify(r),
    );
  await drainDeliveries(db);
  expect(
    db.connection
      .prepare("SELECT user_id FROM notifications ORDER BY user_id")
      .all(),
  ).toEqual([{ user_id: "bulk-00000" }, { user_id: "bulk-00001" }]);
});
it("continues capacity promotions beyond the first 100 without overbooking", async () => {
  users(205);
  registrations(205);
  e = (await mutateCommunity(
    db,
    a(),
    "saveDraft",
    [e.id, { ...inputFromEvent(e), capacity: 205 }, e.details.revision],
    crypto.randomUUID(),
  )) as EventPost;
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM registrations WHERE status='registered'")
      .get()?.n,
  ).toBe(0);
  for (let i = 0; i < 10; i++) await drainDeliveries(db, 100, 1000);
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM registrations WHERE status='registered'")
      .get()?.n,
  ).toBe(205);
  expect(
    db.connection
      .prepare("SELECT count(DISTINCT user_id) n FROM notifications")
      .get()?.n,
  ).toBe(205);
  await drainDeliveries(db);
  expect(
    db.connection.prepare("SELECT count(*) n FROM notifications").get()?.n,
  ).toBe(205);
});
it("batches event cancellation and all associated privacy cleanup", async () => {
  users(205);
  registrations(205);
  await mutateCommunity(
    db,
    a(),
    "lifecycle",
    [e.id, "cancel", "Synthetic cancellation for integration testing"],
    crypto.randomUUID(),
  );
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM notification_outbox WHERE NOT done")
      .get()?.n,
  ).toBeGreaterThan(0);
  for (let i = 0; i < 10; i++) await drainDeliveries(db, 100, 1000);
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM registrations WHERE status='event-cancelled'",
      )
      .get()?.n,
  ).toBe(205);
  expect(
    db.connection
      .prepare("SELECT count(DISTINCT user_id) n FROM notifications")
      .get()?.n,
  ).toBe(205);
});
function measured(raw: Database) {
  let queries = 0,
    rows = 0,
    max = 0;
  const source = new WeakMap<Statement, Statement>();
  const count = (n: number) => {
    rows += n;
    max = Math.max(max, n);
  };
  const wrapped: Database = {
    dialect: raw.dialect,
    prepare(sql) {
      const inner = raw.prepare(sql);
      const w: Statement = {
        bind(...v) {
          inner.bind(...v);
          return w;
        },
        async all<T>() {
          queries++;
          const r = await inner.all<T>();
          count(r.results.length);
          return r;
        },
        async first<T>() {
          queries++;
          const r = await inner.first<T>();
          count(r ? 1 : 0);
          return r;
        },
        async run() {
          queries++;
          return inner.run();
        },
      };
      source.set(w, inner);
      return w;
    },
    async batch<T>(stmts: Statement[]) {
      queries += stmts.length;
      const results = await raw.batch<T>(stmts.map((s) => source.get(s)!));
      for (const r of results) count(r.results.length);
      return results;
    },
  };
  return { db: wrapped, result: () => ({ queries, rows, max }) };
}
it("bounds session, staff and every community scope on a large synthetic college", async () => {
  users(2000);
  registrations(205);
  const venue = db.connection
    .prepare("SELECT * FROM venue_resources WHERE id='ana'")
    .get()!;
  for (let start = 0; start < 250; start += 50) {
    const ids = Array.from(
      { length: 50 },
      (_, j) => "venue-" + String(start + j).padStart(4, "0"),
    );
    db.connection.exec(
      "INSERT INTO venue_resources VALUES " +
        ids
          .map(
            (id) =>
              `('alpha',${literal(id)},${literal('Synthetic '+id)},${literal(venue.data)},540,1200,30,'[]')`,
          )
          .join(","),
    );
    db.connection.exec(
      "INSERT INTO clubs VALUES " +
        ids
          .map((id) => `('alpha',${literal(id)},'Synthetic','SC',0)`)
          .join(","),
    );
  }

  for (let start = 0; start < 250; start += 10) {
    const vals: unknown[] = [];
    const rows = Array.from({ length: 10 }, (_, j) => {
      const k = start + j,
        id = "book-" + String(k).padStart(5, "0"),
        date = new Date(Date.UTC(2030, 0, k + 1)).toISOString().slice(0, 10);
      const b = {
        id,
        ownerId: "lead-a",
        clubId: "club-a",
        clubName: "Pilot club A",
        venueId: "ana",
        department: "CS",
        eventName: "Synthetic booking",
        purpose: "Synthetic bounded paging test",
        attendees: 60,
        date,
        start: 16,
        end: 18,
        status: "pending",
        createdAt: "2026-01-01T00:00:00Z",
        expiresAt: "2030-01-01T00:00:00Z",
        revision: 1,
        chainVersion: 1,
        chain: [
          { id: "f", role: "faculty", label: "Faculty" },
          { id: "r", role: "resource-admin", label: "Admin" },
        ],
        step: 0,
      };
      vals.push(
        "alpha",
        id,
        "lead-a",
        "ana",
        date,
        960,
        1080,
        "pending",
        b.expiresAt,
        JSON.stringify(b),
      );
      return "(?,?,?,?,?,?,?,?,?,?)";
    });
    db.connection
      .prepare(
        "INSERT INTO booking_requests(college_id,id,user_id,venue_id,date,start_minutes,end_minutes,status,expires_at,data) VALUES " +
          rows.join(","),
      )
      .run(...(vals as never[]));
  }
  for (let i = 0; i < 150; i++)
    db.connection
      .prepare(
        "INSERT INTO workflow_staff VALUES('alpha',?,'faculty',?,'[]','[]')",
      )
      .run("bulk-" + String(i).padStart(5, "0"), JSON.stringify(["CS"]));
  db.connection
    .prepare(
      "INSERT INTO workflow_staff VALUES('alpha','student-c','super-admin','[]','[]','[]')",
    )
    .run();
  const checks: Record<string, unknown>[] = [];
  for (const operation of [
    "createDraft",
    "saveDraft",
    "publish",
    "lifecycle",
    "applyVolunteer",
    "setInterest",
    "setSaved",
    "setFollow",
    "register",
    "cancelRegistration",
    "ask",
    "deleteQuestion",
    "reply",
    "pin",
    "report",
    "hide",
    "postUpdate",
    "readNotification",
    "setCompany",
    "requestConnection",
    "respondConnection",
    "blockUser",
  ]) {
    const m = measured(db);
    await loadScope(m.db, a(), {
      operation,
      eventId: e.id,
      clubId: "club-a",
      otherUserId: "student-a",
    });
    const r = m.result();
    expect(r.queries).toBeLessThanOrEqual(100);
    expect(r.rows).toBeLessThanOrEqual(1500);
    expect(r.max).toBeLessThanOrEqual(200);
    checks.push({ operation, ...r });
  }
  for (const role of ["student-a", "lead-a"]) {
    const m = measured(db);
    await sessionPage(m.db, a(role), new URLSearchParams());
    const r = m.result();
    expect(r.queries).toBeLessThanOrEqual(100);
    expect(r.rows).toBeLessThanOrEqual(1500);
    expect(r.max).toBeLessThanOrEqual(200);
    checks.push({ operation: "session:" + role, ...r });
  }
  const m = measured(db);
  await workflowRead(m.db, a(), { DB: m.db });
  const r = m.result();
  expect(r.queries).toBeLessThanOrEqual(100);
  expect(r.rows).toBeLessThanOrEqual(1500);
  expect(r.max).toBeLessThanOrEqual(200);
  checks.push({ operation: "workflow", ...r });
  for (const [user, path, body] of [
    ["student-a", "/api/session", undefined],
    ["lead-a", "/api/session", undefined],
    [
      "student-a",
      "/api/bookings/availability?venueId=ana&date=" + addDays(todayIST(), 7),
      undefined,
    ],
    ["student-c", "/api/workflow", undefined],
    ["bulk-00000", "/api/workflow", undefined],
    ...[
      "setInterest",
      "setSaved",
      "register",
      "ask",
      "setCompany",
      "requestConnection",
      "applyVolunteer",
      "postUpdate",
      "lifecycle",
      "publish",
    ].map((operation) => [
      "student-a",
      "/api/mutations",
      {
        operation,
        args:
          operation === "ask"
            ? [e.id, "A synthetic question about this event."]
            : operation === "postUpdate"
              ? [e.id, "note", "Synthetic update"]
              : operation === "lifecycle"
                ? [e.id, "close"]
                : operation === "publish" || operation === "applyVolunteer"
                  ? [e.id]
                  : operation === "requestConnection"
                    ? [e.id, "student-b"]
                    : [e.id, true],
      },
    ]),
  ] as [string, string, unknown][]) {
    const mm = measured(db),
      headers: Record<string, string> = {
        "oai-authenticated-user-id": user,
        "oai-authenticated-user-email": user + "@pilot.test",
      };
    if (body)
      Object.assign(headers, {
        "Content-Type": "application/json",
        Origin: "https://campus.test",
        "X-CampusEvent-CSRF": "same-origin",
        "Idempotency-Key": crypto.randomUUID(),
      });
    const response = await api(
      new Request("https://campus.test" + path, {
        method: body ? "POST" : "GET",
        headers,
        body: body ? JSON.stringify(body) : undefined,
      }),
      { DB: mm.db },
    );
    expect(response.status).toBeLessThan(500);
    const rr = mm.result();
    expect(rr.queries).toBeLessThanOrEqual(100);
    expect(rr.rows).toBeLessThanOrEqual(1500);
    expect(rr.max).toBeLessThanOrEqual(200);
    checks.push({
      operation: "http:" + user + ":" + path,
      body,
      status: response.status,
      ...rr,
    });
  }
  const out = process.env.CAMPUS_EVIDENCE_DIR ?? "../retirement-milestone";
  await mkdir(out, { recursive: true });
  await writeFile(
    out +
      "/bounded-" +
      (process.env.CAMPUS_TEST_POSTGRES_URL ? "postgres" : "sqlite") +
      ".json",
    JSON.stringify(
      {
        users: 2000,
        venues: 251,
        clubs: 253,
        staff: 151,
        requests: 250,
        checks,
      },
      null,
      2,
    ),
  );

  let wc: string | null = null;
  const br = new Set<string>(),
    bv = new Set<string>(),
    bs = new Set<string>();
  do {
    const page = await workflowRead(db, a("student-c"), { DB: db }, wc ?? "");
    for (const row of page.requests) br.add(row.id);
    for (const row of page.venues) bv.add(row.id);
    for (const row of page.reviewers) bs.add(row.id);
    wc = page.page.nextCursor;
  } while (wc);
  expect(br.size).toBe(250);
  expect(bv.size).toBe(251);
  expect(bs.size).toBe(151);
  let cursor: string | null = null;
  const ids = new Set<string>();
  do {
    const page = await sessionPage(
      db,
      a(),
      new URLSearchParams(
        cursor ? { directoryOnly: "1", directoryCursor: cursor } : {},
      ),
    );
    for (const v of page.venues) ids.add(v.id);
    cursor = page.page.nextDirectoryCursor ?? null;
  } while (cursor);
  expect(ids.size).toBe(251);
  await expect(
    sessionPage(db, a(), new URLSearchParams({ detailOffset: "100" })),
  ).rejects.toMatchObject({ code: "CURSOR" });
});
it("scheduled maintenance uses due candidates and a persistent cursor, without a college directory sweep", async () => {
  const m = measured(db);
  await sweepColleges(m.db, { DB: m.db });
  expect(m.result().rows).toBeLessThanOrEqual(10);
  expect(
    db.connection
      .prepare("SELECT cursor FROM job_cursors WHERE id='workflow-colleges'")
      .get(),
  ).toEqual({ cursor: "" });
});

it("keeps a college-scoped reminder endpoint away from the global native worker", async () => {
  const venue = db.connection
    .prepare("SELECT * FROM venue_resources WHERE id='ana'")
    .get()!;
  db.connection
    .prepare("INSERT INTO venue_resources VALUES(?,?,?,?,?,?,?,?)")
    .run("beta", "beta-room", "Other college", venue.data, 540, 1200, 30, "[]");
  const b = {
    id: "other-college-hold",
    clubId: "club-other",
    eventName: "Other college private request",
    status: "pending",
    createdAt: "2020-01-01T00:00:00Z",
  };
  db.connection
    .prepare("INSERT INTO booking_requests VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(
      "beta",
      b.id,
      "outsider",
      "beta-room",
      "2030-01-01",
      600,
      660,
      "pending",
      "2020-01-02T00:00:00Z",
      JSON.stringify(b),
    );
  const global = vi.fn(() => {
    throw Error("Global maintenance must not run here");
  });
  const result = await runReminderJob(db, a(), {
    DB: db,
    CAMPUS_MAINTENANCE_USER_ID: "lead-a",
    DATA: { maintain: global } as never,
  });
  expect(global).not.toHaveBeenCalled();
  expect(result.holdsExpired).toBe(0);
  expect(
    db.connection
      .prepare(
        "SELECT status FROM booking_requests WHERE college_id='beta' AND id=?",
      )
      .get(b.id)?.status,
  ).toBe("pending");
});

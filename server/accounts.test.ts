import { beforeEach, afterEach, it, expect } from "vitest";
import { SqliteDatabase } from "./testing/sqlite";
import { seedTestDatabase } from "./testing/seeds";
import { accountFor } from "./auth/identity";
import {
  accountProfile,
  administrationCommand,
  administrationPage,
  collegeSettings,
  deleteAccount,
  markNotice,
  noticePage,
  workflowSettingsEnv,
} from "./services/accounts";
import { volunteerCommand } from "./services/volunteering";
import { mutateCommunity } from "./services/community";
import { blankDetails } from "../src/data/communityFixtures";
import { drainDeliveries } from "./data/targeted/outbox";
import { api } from "./http/api";
import type { Account } from "./types";
let db: SqliteDatabase;
const a = (id = "student-c", collegeId = "alpha"): Account => ({
  id,
  email: id + "@" + (collegeId === "alpha" ? "pilot" : "other") + ".test",
  name: id,
  collegeId,
  collegeName: "Synthetic college",
  year: 1,
  pilot: false,
});
const key = () => crypto.randomUUID();
const admin = (user = "student-c") =>
  db.connection
    .prepare(
      "INSERT INTO workflow_staff VALUES(?,?,'super-admin','[]','[]','[]')",
    )
    .run("alpha", user);
const command = (c: any, actor = a(), k: string = key()) =>
  administrationCommand(db, actor, c, k);
const settings = (rev = 0) => ({
  kind: "settings" as const,
  domains: ["pilot.test"],
  expiryDays: 2,
  reminderMinutes: [120, 30],
  reason: "College policy review",
  expectedRevision: rev,
});
beforeEach(() => {
  db = new SqliteDatabase();
  db.migrate();
  seedTestDatabase(db);
  admin();
});
afterEach(() => db.close());
async function event() {
  const now = Date.now(),
    d = {
      ...blankDetails("club-a", "lead-a", new Date().toISOString()),
      status: "published",
      publishedAt: new Date().toISOString(),
      eventDate: new Date(now + 86400000 * 7).toISOString().slice(0, 10),
      startTime: "10:00",
      endTime: "18:00",
      venueMode: "external",
      venueName: "Online",
      registrationOpensAt: new Date(now - 10000).toISOString(),
      registrationClosesAt: new Date(now + 86400000).toISOString(),
      capacity: 20,
    };
  db.connection.prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?)").run(
    "alpha",
    "account-event",
    "club-a",
    "lead-a",
    "published",
    new Date().toISOString(),
    JSON.stringify({
      id: "account-event",
      type: "event",
      title: "Synthetic event",
      details: d,
    }),
  );
  return d;
}
async function role() {
  await event();
  const t = Date.parse(
    new Date(Date.now() + 86400000 * 7).toISOString().slice(0, 10) +
      "T10:00:00+05:30",
  );
  await volunteerCommand(
    db,
    a("lead-a"),
    {
      kind: "create",
      id: "account-role",
      eventId: "account-event",
      input: {
        title: "Helper",
        description: "Help the stage team.",
        spots: 5,
        startMs: t,
        endMs: t + 3600000,
        deadlineMs: t - 3600000,
      },
    },
    key(),
  );
  await volunteerCommand(
    db,
    a("student-a"),
    { kind: "apply", roleId: "account-role" },
    key(),
  );
  await volunteerCommand(
    db,
    a("lead-a"),
    {
      kind: "accept",
      roleId: "account-role",
      userId: "student-a",
      expectedRevision: 1,
      reason: "Application reviewed",
    },
    key(),
  );
}
it("reads server profile fields and never trusts provider display fields", async () => {
  db.connection
    .prepare("INSERT INTO member_profiles VALUES(?,?,?)")
    .run("alpha", "student-a", "ISE");
  const p = await accountProfile(db, {
    ...a("student-a"),
    name: "Injected header name",
    year: 9,
  });
  expect(p).toMatchObject({
    name: "student-a",
    department: "ISE",
    year: 1,
    hours: 0,
    points: 0,
    certificates: [],
  });
});
it("allows only a same-college super admin and rejects injected authority", async () => {
  const c = {
    kind: "club",
    clubId: "club-b",
    decision: "verify",
    reason: "Coordinator checked",
    expectedRevision: 0,
  };
  await expect(command(c, a("lead-a"))).rejects.toMatchObject({
    code: "PERMISSION",
  });
  await expect(command({ ...c, collegeId: "beta" })).rejects.toMatchObject({
    code: "VALIDATION",
  });
  await expect(command({ ...c, clubId: "club-other" })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await expect(
    administrationPage(db, a("outsider", "beta"), new URLSearchParams()),
  ).rejects.toMatchObject({ code: "PERMISSION" });
});
it("verifies and rejects a club with audited idempotency and one lead notification", async () => {
  const c = {
      kind: "club" as const,
      clubId: "club-b",
      decision: "verify" as const,
      reason: "Coordinator checked",
      expectedRevision: 0,
    },
    k = key();
  await command(c, a(), k);
  await command(c, a(), k);
  for (let n = 0; n < 5; n++) await drainDeliveries(db, 100, 100);
  expect(
    db.connection
      .prepare(
        "SELECT verified FROM clubs WHERE college_id='alpha' AND id='club-b'",
      )
      .get(),
  ).toMatchObject({ verified: 1 });
  expect(
    (await noticePage(db, a("lead-b"), new URLSearchParams())).items,
  ).toHaveLength(1);
  expect(
    db.connection.prepare("SELECT count(*) n FROM administration_audit").get(),
  ).toMatchObject({ n: 1 });
  await command({ ...c, decision: "reject", expectedRevision: 1 });
  expect(
    db.connection.prepare("SELECT verified FROM clubs WHERE id='club-b'").get(),
  ).toMatchObject({ verified: 0 });
});
it("keeps unverified clubs from posting", async () => {
  await mutateCommunity(
    db,
    a("lead-b"),
    "createDraft",
    ["lead-membership-b", "unverified-post"],
    key(),
  );
  await expect(
    mutateCommunity(db, a("lead-b"), "publish", ["unverified-post"], key()),
  ).rejects.toMatchObject({ code: "CLUB_UNVERIFIED" });
});
it("assigns only existing same-college members to validated scopes and audits removal", async () => {
  const c = {
    kind: "staff" as const,
    userId: "student-a",
    role: "faculty" as const,
    clubs: ["club-a"],
    departments: [],
    venues: [],
    reason: "Coordinator appointment",
    expectedRevision: 0,
  };
  await command(c);
  await expect(
    command({ ...c, userId: "outsider", expectedRevision: 1 }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(
    command({ ...c, venues: ["missing"], expectedRevision: 1 }),
  ).rejects.toMatchObject({ code: "SCOPE" });
  await command({ ...c, role: null as any, expectedRevision: 1 });
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM workflow_staff WHERE user_id='student-a'",
      )
      .get(),
  ).toMatchObject({ n: 0 });
  expect(
    db.connection.prepare("SELECT count(*) n FROM administration_audit").get(),
  ).toMatchObject({ n: 2 });
});
it("rejects stale concurrent staff edits without losing audit", async () => {
  admin("student-b");
  const c = {
    kind: "staff" as const,
    userId: "student-a",
    role: "resource-admin" as const,
    clubs: [],
    departments: [],
    venues: ["ana"],
    reason: "Resource assignment",
    expectedRevision: 0,
  };
  const r = await Promise.allSettled([
    command(c),
    command({ ...c, role: "faculty" }, a("student-b")),
  ]);
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(
    r
      .filter((x) => x.status === "rejected")
      .every(
        (x) => (x as PromiseRejectedResult).reason.code === "REVISION_CONFLICT",
      ),
  ).toBe(true);
  expect(
    db.connection.prepare("SELECT count(*) n FROM administration_audit").get(),
  ).toMatchObject({ n: 1 });
});
it("protects the last super admin even when two admins remove one another concurrently", async () => {
  admin("student-b");
  const c = {
    kind: "staff" as const,
    userId: "student-b",
    role: null,
    clubs: [],
    departments: [],
    venues: [],
    reason: "Handover completed",
    expectedRevision: 0,
  };
  const r = await Promise.allSettled([
    command(c),
    command({ ...c, userId: "student-c" }, a("student-b")),
  ]);
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM workflow_staff WHERE role='super-admin'")
      .get(),
  ).toMatchObject({ n: 1 });
  const remaining = db.connection
    .prepare("SELECT user_id FROM workflow_staff WHERE role='super-admin'")
    .get() as { user_id: string };
  await expect(
    command(
      { ...c, userId: remaining.user_id, expectedRevision: 1 },
      a(remaining.user_id),
    ),
  ).rejects.toMatchObject({ code: "LAST_ADMIN" });
});
it("validates domains and snapshots request policies without changing stored expiry", async () => {
  const before = await workflowSettingsEnv(db, a(), {
    HOLD_TTL_MINUTES: "120",
  });
  expect(before.HOLD_TTL_MINUTES).toBe("120");
  await expect(
    command({ ...settings(), domains: ["*.test"] }),
  ).rejects.toMatchObject({ code: "DOMAINS" });
  await expect(
    command({ ...settings(), domains: ["other.test"] }),
  ).rejects.toMatchObject({ code: "LAST_ADMIN_DOMAIN" });
  await command(settings());
  expect(await collegeSettings(db, "alpha")).toMatchObject({
    expiryDays: 2,
    reminderMinutes: [120, 30],
  });
  expect(await workflowSettingsEnv(db, a(), {})).toMatchObject({
    HOLD_TTL_MINUTES: "2880",
    BOOKING_REMINDER_MINUTES: "[120,30]",
  });
  await expect(
    accountFor(db, {
      id: "unknown",
      email: "x@elsewhere.test",
      name: "Wrong domain",
    }),
  ).rejects.toMatchObject({ code: "COLLEGE_ACCESS_REQUIRED" });
});
it("deletes idempotently under concurrent retries, releases applications, retains redacted audit and zero awards", async () => {
  await role();
  db.connection
    .prepare("INSERT INTO member_profiles VALUES(?,?,?)")
    .run("alpha", "student-a", "ISE");
  db.connection
    .prepare(
      "INSERT INTO notifications(college_id,id,event_id,user_id,created_at,data) VALUES(?,?,?,?,?,?)",
    )
    .run(
      "alpha",
      "deletion-notice",
      "account-event",
      "student-a",
      new Date().toISOString(),
      JSON.stringify({ id: "deletion-notice", title: "Hello", read: false }),
    );
  const auditBefore = (
    db.connection.prepare("SELECT count(*) n FROM volunteer_audit").get() as {
      n: number;
    }
  ).n;
  const r = await Promise.all([
    deleteAccount(db, a("student-a"), key(), {}),
    deleteAccount(db, a("student-a"), key(), {}),
  ]);
  expect(r[0]).toEqual(r[1]);
  expect(
    db.connection
      .prepare("SELECT name,email FROM users WHERE id='student-a'")
      .get(),
  ).toMatchObject({ name: "Deleted account" });
  expect(
    db.connection
      .prepare(
        "SELECT status,active_shift FROM volunteer_role_applications WHERE user_id='student-a'",
      )
      .get(),
  ).toMatchObject({ status: "withdrawn", active_shift: 0 });
  expect(
    db.connection.prepare("SELECT count(*) n FROM volunteer_audit").get(),
  ).toMatchObject({ n: auditBefore });
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM volunteer_audit WHERE actor_id='student-a' OR application_user_id='student-a'",
      )
      .get(),
  ).toMatchObject({ n: 0 });
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM notifications WHERE user_id='student-a'")
      .get(),
  ).toMatchObject({ n: 0 });
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM member_profiles WHERE user_id='student-a'",
      )
      .get(),
  ).toMatchObject({ n: 0 });
  await expect(accountFor(db, a("student-a"))).rejects.toMatchObject({
    code: "ACCOUNT_DELETED",
  });
  for (let n = 0; n < 5; n++) await drainDeliveries(db, 100, 100);
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM notifications WHERE user_id='student-a'")
      .get(),
  ).toMatchObject({ n: 0 });
});
it("blocks sole-lead deletion until handover and protects last-admin deletion", async () => {
  await role();
  await expect(deleteAccount(db, a("lead-a"), key(), {})).rejects.toMatchObject(
    { code: "HANDOVER_REQUIRED" },
  );
  await expect(deleteAccount(db, a(), key(), {})).rejects.toMatchObject({
    code: "LAST_ADMIN",
  });
  db.connection
    .prepare(
      "INSERT INTO club_memberships VALUES('alpha','handover','club-a','lead-b','lead')",
    )
    .run();
  await expect(
    deleteAccount(db, a("lead-a"), key(), {}),
  ).resolves.toMatchObject({ deleted: true });
});
it("paginates private notifications with bounded queries/rows, marks read and prevents cross-college access", async () => {
  for (let i = 0; i < 65; i++)
    db.connection
      .prepare("INSERT INTO system_notifications VALUES(?,?,?,?,?)")
      .run(
        "alpha",
        "notice-" + String(i).padStart(3, "0"),
        "student-a",
        "2026-01-01T00:00:00Z",
        JSON.stringify({
          title: "Application accepted",
          text: "Synthetic notice",
          read: false,
        }),
      );
  const first = await noticePage(db, a("student-a"), new URLSearchParams()),
    second = await noticePage(
      db,
      a("student-a"),
      new URLSearchParams({ cursor: first.nextCursor! }),
    );
  expect(first.items).toHaveLength(20);
  expect(first.items.some((x) => second.items.some((y) => y.id === x.id))).toBe(
    false,
  );
  await markNotice(db, a("student-a"), first.items[0].id);
  expect(
    (await noticePage(db, a("student-a"), new URLSearchParams())).items[0].read,
  ).toBe(true);
  await expect(
    markNotice(db, a("outsider", "beta"), first.items[0].id),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(
    noticePage(db, a("student-a"), new URLSearchParams({ cursor: "broken" })),
  ).rejects.toMatchObject({ code: "CURSOR" });
});
it("requires server authentication and CSRF for the deletion HTTP boundary, with recoverable repeat responses", async () => {
  const request = (user: string, origin = true) =>
    api(
      new Request("https://test.local/api/account/delete", {
        method: "POST",
        headers: {
          "oai-authenticated-user-id": user,
          "oai-authenticated-user-email": user + "@pilot.test",
          Origin: origin ? "https://test.local" : "https://evil.test",
          "X-CampusEvent-CSRF": "same-origin",
          "Idempotency-Key": "account-delete-http",
        },
        body: JSON.stringify({ confirm: "delete" }),
      }),
      { DB: db },
    );
  expect((await request("student-a", false)).status).toBe(403);
  expect((await request("student-a")).status).toBe(200);
  expect((await request("student-a")).status).toBe(200);
});
it("cancels registrations, retains and anonymises booking/audit rows and prevents profile restoration", async () => {
  await event();
  const now = new Date().toISOString();
  db.connection
    .prepare(
      "INSERT INTO registrations(college_id,id,event_id,user_id,status,queue_order,created_at,data) VALUES(?,?,?,?,?,?,?,?)",
    )
    .run(
      "alpha",
      "delete-registration",
      "account-event",
      "student-a",
      "registered",
      1,
      now,
      JSON.stringify({
        id: "delete-registration",
        eventId: "account-event",
        userId: "student-a",
        status: "registered",
      }),
    );
  db.connection.prepare("INSERT INTO booking_audit VALUES(?,?,?,?,?,?)").run(
    "alpha",
    "personal-audit",
    "student-a",
    "retained-request",
    now,
    JSON.stringify({
      id: "personal-audit",
      actorId: "student-a",
      actorName: "Private name",
      action: "approve",
      requestId: "retained-request",
      reason: "Private reason",
      occurredAt: now,
    }),
  );
  await deleteAccount(db, a("student-a"), key(), {});
  expect(
    db.connection
      .prepare(
        "SELECT status FROM registrations WHERE id='delete-registration'",
      )
      .get(),
  ).toMatchObject({ status: "cancelled" });
  const audit = db.connection
    .prepare(
      "SELECT actor_id,data FROM booking_audit WHERE id='personal-audit'",
    )
    .get() as { actor_id: string; data: string };
  expect(audit.actor_id).toBe("deleted-account");
  expect(JSON.parse(audit.data)).toMatchObject({
    action: "approve",
    actorName: "Deleted account",
    reason: "Personal note removed after account deletion.",
  });
  expect(() =>
    db.connection
      .prepare("DELETE FROM booking_audit WHERE id='personal-audit'")
      .run(),
  ).toThrow(/IMMUTABLE_AUDIT/);
  expect(() =>
    db.connection
      .prepare("UPDATE users SET name='Restored name' WHERE id='student-a'")
      .run(),
  ).toThrow(/ACCOUNT_DELETED/);
  expect(() =>
    db.connection
      .prepare(
        "UPDATE college_memberships SET active=1 WHERE user_id='student-a'",
      )
      .run(),
  ).toThrow(/ACCOUNT_DELETED/);
});
it("keeps one permitted super admin when changing staff after a domain policy is saved", async () => {
  await command(settings());
  db.connection
    .prepare(
      "INSERT INTO users VALUES('other-admin','other@other.test','Other admin',?)",
    )
    .run(new Date().toISOString());
  db.connection
    .prepare(
      "INSERT INTO college_memberships VALUES('alpha','other-admin',1,1)",
    )
    .run();
  db.connection
    .prepare(
      "INSERT INTO workflow_staff VALUES('alpha','other-admin','super-admin','[]','[]','[]')",
    )
    .run();
  await expect(
    command({
      kind: "staff",
      userId: "student-c",
      role: null,
      clubs: [],
      departments: [],
      venues: [],
      reason: "Handover review",
      expectedRevision: 1,
    }),
  ).rejects.toMatchObject({ code: "LAST_ADMIN_DOMAIN" });
});
it("rejects a revoked or unverified publication receipt on replay", async () => {
  const c = {
      kind: "club" as const,
      clubId: "club-b",
      decision: "verify" as const,
      reason: "Review complete",
      expectedRevision: 0,
    },
    k = key();
  await command(c, a(), k);
  db.connection
    .prepare("DELETE FROM workflow_staff WHERE user_id='student-c'")
    .run();
  await expect(command(c, a(), k)).rejects.toMatchObject({
    code: "PERMISSION",
  });
});
it("bounds notification and admin queries on 5000 synthetic records with disjoint keysets", async () => {
  db.connection.exec(
    "WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<5000) INSERT INTO users SELECT 'bulk-'||i,'bulk-'||i||'@pilot.test','Synthetic member '||i,'2026-01-01' FROM n;INSERT INTO college_memberships SELECT 'alpha',id,1,1 FROM users WHERE id LIKE 'bulk-%';WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<5000) INSERT INTO clubs SELECT 'alpha','bulk-club-'||i,'Synthetic club '||i,'BC',0 FROM n;WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<5000) INSERT INTO system_notifications SELECT 'alpha','bulk-notice-'||i,'student-a','2026-01-01','{}' FROM n;",
  );
  let queries = 0,
    rows = 0;
  const original = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    queries++;
    const st = original(sql),
      first = st.first.bind(st),
      all = st.all.bind(st);
    st.first = async <T>() => {
      const r = await first<T>();
      if (r) rows++;
      return r;
    };
    st.all = async <T>() => {
      const r = await all<T>();
      rows += r.results.length;
      return r;
    };
    return st;
  };
  const notices = await noticePage(db, a("student-a"), new URLSearchParams());
  expect(notices.items).toHaveLength(20);
  expect(queries).toBeLessThanOrEqual(5);
  expect(rows).toBeLessThanOrEqual(65);
  queries = 0;
  rows = 0;
  const page = await administrationPage(db, a(), new URLSearchParams());
  expect(page.clubs).toHaveLength(20);
  expect(page.users).toHaveLength(20);
  expect(queries).toBeLessThanOrEqual(9);
  expect(rows).toBeLessThanOrEqual(90);
  const next = await administrationPage(
    db,
    a(),
    new URLSearchParams({ cursor: page.nextCursor!, users: page.nextUsers! }),
  );
  expect(page.clubs.some((x) => next.clubs.some((y) => x.id === y.id))).toBe(
    false,
  );
  expect(page.users.some((x) => next.users.some((y) => x.id === y.id))).toBe(
    false,
  );
});
it("snapshots expiry/reminders on actual new requests and preserves in-flight policy after settings change", async () => {
  for (const [id, roleName] of [
    ["f", "faculty"],
    ["r", "resource-admin"],
  ]) {
    db.connection
      .prepare("INSERT INTO users VALUES(?,?,?,?)")
      .run(id, id + "@pilot.test", id, new Date().toISOString());
    db.connection
      .prepare("INSERT INTO college_memberships VALUES('alpha',?,1,1)")
      .run(id);
    db.connection
      .prepare(
        "INSERT INTO workflow_staff VALUES('alpha',?,?,?,'[\"ana\"]','[\"club-a\"]')",
      )
      .run(id, roleName, '["ISE"]');
  }
  db.connection
    .prepare(
      "UPDATE venue_resources SET data=json_set(data,'$.department','ISE') WHERE id='ana'",
    )
    .run();
  db.connection
    .prepare("INSERT INTO workflow_chains VALUES('alpha','ana',1,?)")
    .run(
      JSON.stringify([
        { id: "f", role: "faculty", position: 0, label: "Faculty" },
        { id: "r", role: "resource-admin", position: 1, label: "Resource" },
      ]),
    );
  await command(settings());
  const { workflowCommand } = await import("./services/workflow");
  const c = {
    kind: "submit" as const,
    key: key(),
    clubId: "club-a",
    venueId: "ana",
    eventName: "Policy snapshot",
    purpose: "Synthetic request policy verification.",
    attendees: 10,
    date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    start: 10,
    end: 12,
    recruit: false,
  };
  const first = await workflowCommand(db, a("lead-a"), {}, c);
  expect(first).toMatchObject({ status: "pending", revision: 1 });
  expect(first).not.toHaveProperty("view");
  const before = db.connection
    .prepare("SELECT expires_at,data FROM booking_requests WHERE id=?")
    .get(first.id) as { expires_at: string; data: string };
  expect(JSON.parse(before.data).reminderMinutes).toEqual([120, 30]);
  await command({ ...settings(1), expiryDays: 3, reminderMinutes: [60, 15] });
  expect(
    db.connection
      .prepare("SELECT expires_at,data FROM booking_requests WHERE id=?")
      .get(first.id),
  ).toEqual(before);
  const second = await workflowCommand(
    db,
    a("lead-a"),
    {},
    { ...c, key: key(), start: 13, end: 15 },
  );
  const after = db.connection
    .prepare("SELECT expires_at,data FROM booking_requests WHERE id=?")
    .get(second.id) as { expires_at: string; data: string };
  expect(JSON.parse(after.data).reminderMinutes).toEqual([60, 15]);
  expect(
    Date.parse(after.expires_at) - Date.parse(before.expires_at),
  ).toBeGreaterThan(86300000);
});
it("finalizes deleted tombstones in bounded jobs without restoring access", async () => {
  await command(settings(), a(), key());
  const { finalizeDeletedAccounts } =
    await import("./jobs/accountFinalization");
  await deleteAccount(db, a("student-a"), key(), {
    CAMPUS_ACCOUNT_DELETION_GRACE_HOURS: "0",
  });
  expect(await finalizeDeletedAccounts(db, 1)).toEqual({ finalized: 1 });
  expect(
    db.connection
      .prepare("SELECT state FROM account_deletions WHERE user_id='student-a'")
      .get(),
  ).toMatchObject({ state: "finalized" });
  await expect(accountFor(db, a("student-a"))).rejects.toMatchObject({
    code: "ACCOUNT_DELETED",
  });
});
it("cannot create a new volunteer call for an unverified club", async () => {
  await event();
  db.connection
    .prepare(
      "UPDATE clubs SET verified=0 WHERE id='club-a' AND college_id='alpha'",
    )
    .run();
  const d = Date.parse(
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) +
      "T10:00:00+05:30",
  );
  await expect(
    volunteerCommand(
      db,
      a("lead-a"),
      {
        kind: "create",
        id: "unverified-role",
        eventId: "account-event",
        input: {
          title: "Helper",
          description: "Review club verification.",
          spots: 2,
          startMs: d,
          endMs: d + 3600000,
          deadlineMs: d - 3600000,
        },
      },
      key(),
    ),
  ).rejects.toMatchObject({ code: "CLUB_UNVERIFIED" });
});
it("serializes deletion against the sole lead creating a new open role", async () => {
  const e = await event(),
    start = Date.parse(e.eventDate + "T10:00:00+05:30");
  const result = await Promise.allSettled([
    volunteerCommand(
      db,
      a("lead-a"),
      {
        kind: "create",
        id: "deletion-race-role",
        eventId: "account-event",
        input: {
          title: "Race helper",
          description: "Synthetic deletion race verification.",
          spots: 1,
          startMs: start,
          endMs: start + 3600000,
          deadlineMs: start - 3600000,
        },
      },
      key(),
    ),
    deleteAccount(db, a("lead-a"), key(), {}),
  ]);
  expect(result.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const deleted = db.connection
    .prepare("SELECT 1 FROM account_deletions WHERE user_id='lead-a'")
    .get();
  if (deleted)
    expect(
      db.connection
        .prepare(
          "SELECT count(*) n FROM volunteer_roles WHERE id='deletion-race-role'",
        )
        .get(),
    ).toMatchObject({ n: 0 });
  else
    expect(result[1]).toMatchObject({
      status: "rejected",
      reason: { code: "HANDOVER_REQUIRED" },
    });
});
it("keeps the original environment reminder policy for legacy in-flight requests", async () => {
  await administrationCommand(db, a(), settings(), key(), {
    BOOKING_REMINDER_MINUTES: "[5]",
  });
  const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    now = new Date().toISOString(),
    expires = new Date(Date.now() + 10 * 60000).toISOString(),
    data = JSON.stringify({
      id: "legacy-policy",
      clubId: "club-a",
      ownerId: "lead-a",
      eventName: "Legacy policy",
      purpose: "Preserved configured reminder",
      attendees: 10,
      status: "pending",
      revision: 1,
      chainVersion: 0,
      chain: [],
      step: 0,
      createdAt: now,
      expiresAt: expires,
    });
  db.connection
    .prepare("INSERT INTO booking_requests VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(
      "alpha",
      "legacy-policy",
      "lead-a",
      "ana",
      day,
      600,
      660,
      "pending",
      expires,
      data,
    );
  await administrationCommand(
    db,
    a(),
    { ...settings(1), reminderMinutes: [60, 15] },
    key(),
    {},
  );
  const { workflowRead } = await import("./services/workflow");
  const view = await workflowRead(db, a(), {
    BOOKING_REMINDER_MINUTES: "[120,30]",
  });
  expect(
    view.requests.find((x) => x.id === "legacy-policy")?.reminderMinutes,
  ).toEqual([5]);
  expect(
    db.connection
      .prepare(
        "SELECT expires_at FROM booking_requests WHERE id='legacy-policy'",
      )
      .get(),
  ).toMatchObject({ expires_at: expires });
});
it("scopes administrative request keys to each authenticated admin", async () => {
  admin("student-b");
  const sharedKey = "same-key-across-admins",
    c = {
      kind: "club" as const,
      clubId: "club-b",
      decision: "verify" as const,
      reason: "First administrator decision",
      expectedRevision: 0,
    };
  await command(c, a(), sharedKey);
  await command(
    {
      ...c,
      decision: "reject",
      reason: "Second administrator decision",
      expectedRevision: 1,
    },
    a("student-b"),
    sharedKey,
  );
  expect(
    db.connection.prepare("SELECT count(*) n FROM administration_audit").get(),
  ).toMatchObject({ n: 2 });
  for (let i = 0; i < 8; i++) await drainDeliveries(db, 100, 100);
  expect(
    (await noticePage(db, a("lead-b"), new URLSearchParams())).items,
  ).toHaveLength(2);
});

it("shows the assigned active faculty coordinator without inventing one", async () => {
  db.connection
    .prepare("INSERT INTO workflow_staff(college_id,user_id,role,clubs,departments,venues) VALUES(?,?,'faculty',?,'[]','[]')")
    .run("alpha", "lead-a", '["club-a"]');
  const page = await administrationPage(db, a(), new URLSearchParams());
  const user = db.connection
    .prepare("SELECT name FROM users WHERE id='lead-a'")
    .get() as { name: string };
  expect(page.clubs.find((c) => c.id === "club-a")?.coordinator).toBe(
    user.name,
  );
  expect(page.clubs.find((c) => c.id === "club-b")?.coordinator).toBe(
    "Not assigned",
  );
});

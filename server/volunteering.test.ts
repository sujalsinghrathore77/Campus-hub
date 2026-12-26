import { afterEach, beforeEach, expect, it } from "vitest";
import { SqliteDatabase } from "./testing/sqlite";
import { seedTestDatabase } from "./testing/seeds";
import { blankDetails } from "../src/data/communityFixtures";
import {
  volunteerCommand,
  volunteerRoles,
  volunteerApplicants,
  volunteerHub,
} from "./services/volunteering";
import { mutateCommunity } from "./services/community";
import type { Account } from "./types";
import { drainDeliveries } from "./data/targeted/outbox";
import type {
  VolunteerCommand,
  RoleInput,
} from "../src/services/volunteering/contracts";
let db: SqliteDatabase;
const lead: Account = {
    id: "lead-a",
    collegeId: "alpha",
    name: "Lead",
    email: "lead-a@pilot.test",
    year: 2,
    collegeName: "Test college Alpha",
    pilot: true,
  },
  student = {
    ...lead,
    id: "student-a",
    email: "student-a@pilot.test",
    year: 1,
  };
const start = () =>
  Date.parse(
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) +
      "T17:00:00+05:30",
  );
const input = (): RoleInput => ({
  title: "Stage manager",
  description: "Help the team run the programme.",
  spots: 5,
  startMs: start(),
  endMs: start() + 3600000,
  deadlineMs: start() - 86400000,
});
const call = (a: Account, c: VolunteerCommand, key = crypto.randomUUID()) =>
  volunteerCommand(db, a, c, key);
function seedEvent(id = "event-1", status = "published", club = "club-a") {
  const d = blankDetails(club, "lead-a", new Date().toISOString());
  Object.assign(d, {
    status,
    eventDate: new Date(start()).toLocaleDateString("en-CA", {
      timeZone: "Asia/Kolkata",
    }),
    startTime: "17:00",
    endTime: "20:00",
    venueName: "Test hall",
    historicalDemo: false,
  });
  db.connection
    .prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?)")
    .run(
      "alpha",
      id,
      club,
      "lead-a",
      status,
      d.createdAt,
      JSON.stringify({ id, type: "event", title: "Programme", details: d }),
    );
}
async function role(id = "role-1", eventId = "event-1", v = input()) {
  await call(lead, { kind: "create", eventId, id, input: v });
  return id;
}
beforeEach(() => {
  db = new SqliteDatabase();
  db.migrate();
  seedTestDatabase(db);
  seedEvent();
});
afterEach(() => db.close());
it("keeps exactly one application under duplicate clicks, stable retries and withdrawal/reapply without awards", async () => {
  await role();
  const key = crypto.randomUUID();
  await Promise.all([
    call(student, { kind: "apply", roleId: "role-1" }, key),
    call(student, { kind: "apply", roleId: "role-1" }, key),
  ]);
  await call(student, { kind: "apply", roleId: "role-1" });
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM volunteer_role_applications")
      .get(),
  ).toMatchObject({ n: 1 });
  await call(student, {
    kind: "withdraw",
    roleId: "role-1",
    expectedRevision: 1,
    reason: "No longer available",
  });
  await call(student, { kind: "apply", roleId: "role-1" });
  expect(await volunteerHub(db, student)).toEqual({
    next: null,
    hours: 0,
    points: 0,
    certificates: [],
  });
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM volunteer_applications")
      .get(),
  ).toMatchObject({ n: 0 });
});
it("keeps volunteers and event registrations separate when an announcement gains registration", async () => {
  db.connection.prepare(`UPDATE events SET data=json_set(data,'$.details.postKind','announcement',
    '$.details.registrationsClosed',json('true'),'$.club','Pilot club A','$.initials','CA',
    '$.venue','Test hall','$.date',json_extract(data,'$.details.eventDate'),'$.time','17:00') WHERE id='event-1'`).run();
  await expect(role()).rejects.toMatchObject({status:409});
  const registeredOp = (operation: "configureRegistration"|"setRegistrationState", value: unknown, revision: number) =>
    mutateCommunity(db,lead,operation,["event-1",value,revision],crypto.randomUUID());
  await registeredOp("configureRegistration", {
    registrationOpensAt:new Date(Date.now()-60000).toISOString(),
    registrationClosesAt:new Date(start()-60000).toISOString(),
  },0);
  await role();
  await call(student,{kind:"apply",roleId:"role-1"});
  await mutateCommunity(db,student,"register",["event-1",true],crypto.randomUUID());
  await registeredOp("setRegistrationState","pause",1);
  await registeredOp("setRegistrationState","close",2);
  expect(db.connection.prepare("SELECT status FROM volunteer_role_applications WHERE role_id='role-1'").get()).toMatchObject({status:"applied"});
  expect(db.connection.prepare("SELECT status FROM registrations WHERE event_id='event-1'").get()).toMatchObject({status:"registered"});
});
it("accepts exactly five of 500 concurrent decisions and preserves atomic receipts", async () => {
  await role();
  for (let i = 0; i < 500; i++) {
    const id = "candidate-" + i;
    db.connection
      .prepare("INSERT INTO users VALUES(?,?,?,?)")
      .run(id, id + "@invalid.test", id, new Date().toISOString());
    db.connection
      .prepare("INSERT INTO college_memberships VALUES(?,?,?,1)")
      .run("alpha", id, 1);
    db.connection
      .prepare(
        "INSERT INTO volunteer_role_applications(college_id,role_id,user_id,status,created_at,updated_at) VALUES('alpha','role-1',?,'applied',?,?)",
      )
      .run(id, new Date().toISOString(), new Date().toISOString());
  }
  const results = await Promise.allSettled(
    Array.from({ length: 500 }, (_, i) =>
      call(lead, {
        kind: "accept",
        roleId: "role-1",
        userId: "candidate-" + i,
        expectedRevision: 1,
        reason: "Selected for this shift",
      }),
    ),
  );
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(5);
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM volunteer_role_applications WHERE status='accepted'",
      )
      .get(),
  ).toMatchObject({ n: 5 });
  expect(
    results
      .filter((x) => x.status === "rejected")
      .every(
        (x) => (x as PromiseRejectedResult).reason.code === "VOLUNTEER_FULL",
      ),
  ).toBe(true);
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM notification_outbox WHERE kind LIKE 'volunteer-decision:%'",
      )
      .get(),
  ).toMatchObject({ n: 5 });
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM volunteer_audit WHERE action='accept'")
      .get(),
  ).toMatchObject({ n: 5 });
}, 90000);
it("refuses overlapping accepted shifts while allowing adjacent shifts", async () => {
  seedEvent("event-2");
  await role();
  await role("role-2", "event-2");
  await role("role-3", "event-2", {
    ...input(),
    startMs: start() + 3600000,
    endMs: start() + 7200000,
  });
  for (const roleId of ["role-1", "role-2", "role-3"])
    await call(student, { kind: "apply", roleId });
  await call(lead, {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "First shift selected",
  });
  await expect(
    call(lead, {
      kind: "accept",
      roleId: "role-2",
      userId: student.id,
      expectedRevision: 1,
      reason: "Second shift selected",
    }),
  ).rejects.toMatchObject({ code: "VOLUNTEER_OVERLAP" });
  await call(lead, {
    kind: "accept",
    roleId: "role-3",
    userId: student.id,
    expectedRevision: 1,
    reason: "Adjacent shift selected",
  });
  expect(
    (
      await volunteerApplicants(
        db,
        lead,
        new URLSearchParams({ roleId: "role-2" }),
      )
    ).items[0].overlap,
  ).toBe(true);
});
it("enforces owner club, student permissions, privacy and exact payload fields", async () => {
  await role();
  await call(student, { kind: "apply", roleId: "role-1" });
  await expect(
    call(student, {
      kind: "accept",
      roleId: "role-1",
      userId: student.id,
      expectedRevision: 1,
      reason: "Trying to self accept",
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    call(
      { ...lead, id: "lead-b" },
      {
        kind: "close",
        roleId: "role-1",
        expectedRevision: 1,
        reason: "Wrong owning club",
      },
    ),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    volunteerApplicants(db, student, new URLSearchParams({ roleId: "role-1" })),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    call(
      { ...student, collegeId: "beta", id: "outsider" },
      { kind: "apply", roleId: "role-1" },
    ),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    call(student, {
      kind: "apply",
      roleId: "role-1",
      userId: "student-b",
    } as unknown as VolunteerCommand),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    call(student, {
      kind: "edit",
      roleId: "role-1",
      expectedRevision: 1,
      input: input(),
    }),
  ).rejects.toMatchObject({ status: 403 });
});
it("refuses full/closed/cancelled roles, stale decisions and passed deadlines", async () => {
  await role("role-1", "event-1", { ...input(), spots: 1 });
  await call(student, { kind: "apply", roleId: "role-1" });
  await call(lead, {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "Selected for the place",
  });
  await expect(
    call({ ...student, id: "student-b" }, { kind: "apply", roleId: "role-1" }),
  ).rejects.toMatchObject({ code: "VOLUNTEER_FULL" });
  await expect(
    call(lead, {
      kind: "decline",
      roleId: "role-1",
      userId: student.id,
      expectedRevision: 1,
      reason: "Stale decision retry",
    }),
  ).rejects.toMatchObject({ code: "STALE" });
  await role("role-2");
  await call(lead, {
    kind: "close",
    roleId: "role-2",
    expectedRevision: 1,
    reason: "Applications closed",
  });
  await expect(
    call(student, { kind: "apply", roleId: "role-2" }),
  ).rejects.toMatchObject({ code: "VOLUNTEER_CLOSED" });
  await role("role-3");
  await call(lead, {
    kind: "cancel",
    roleId: "role-3",
    expectedRevision: 1,
    reason: "Role no longer needed",
  });
  await expect(
    call(student, { kind: "apply", roleId: "role-3" }),
  ).rejects.toMatchObject({ code: "VOLUNTEER_CLOSED" });
  await role("role-4");
  db.connection
    .prepare("UPDATE volunteer_roles SET deadline_ms=? WHERE id=?")
    .run(Date.now() - 1000, "role-4");
  await expect(
    call(student, { kind: "apply", roleId: "role-4" }),
  ).rejects.toMatchObject({ code: "DEADLINE" });
});
it("pauses roles on venue/lifecycle changes and freezes one accepted audience notification", async () => {
  await role();
  await call(student, { kind: "apply", roleId: "role-1" });
  const key = crypto.randomUUID();
  const accept = {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "Selected by the club",
  } as const;
  await call(lead, accept, key);
  await call(lead, accept, key);
  let e = JSON.parse(
    (
      db.connection
        .prepare("SELECT data FROM events WHERE id=?")
        .get("event-1") as any
    ).data,
  );
  e.details.venueName = "New venue";
  e.details.venueState = "changed";
  db.connection
    .prepare("UPDATE events SET data=? WHERE id=?")
    .run(JSON.stringify(e), "event-1");
  db.connection
    .prepare("UPDATE events SET data=? WHERE id=?")
    .run(JSON.stringify(e), "event-1");
  expect(
    db.connection
      .prepare("SELECT status,pause_reason FROM volunteer_roles")
      .get(),
  ).toMatchObject({ status: "closed" });
  for (let i = 0; i < 100; i++) {
    await drainDeliveries(db, 100, 10000);
    if (
      Number(
        (
          db.connection
            .prepare("SELECT count(*) n FROM notifications WHERE user_id=?")
            .get(student.id) as any
        ).n,
      ) === 2
    )
      break;
    await new Promise((r) => setTimeout(r, 20));
  }
  await drainDeliveries(db, 100, 10000);
  const notices = db.connection
    .prepare("SELECT count(*) n FROM notifications WHERE user_id=?")
    .get(student.id);
  if (Number((notices as any).n) !== 2)
    console.error(
      JSON.stringify({
        jobs: db.connection
          .prepare(
            "SELECT id,kind,audience_kind,audience_cutoff,done,available_at,phase,cursor_order FROM notification_outbox",
          )
          .all(),
        audience: db.connection
          .prepare(
            "SELECT * FROM delivery_audience WHERE scope_kind='volunteer'",
          )
          .all(),
        now: new Date().toISOString(),
      }),
    );
  expect(notices).toMatchObject({ n: 2 });
  expect(
    db.connection
      .prepare("SELECT status FROM volunteer_role_applications")
      .get(),
  ).toMatchObject({ status: "accepted" });
  expect((await volunteerHub(db, student)).hours).toBe(0);
});
it("hides draft/unpublished roles from students and bounds role/applicant pages", async () => {
  await role();
  db.connection
    .prepare("UPDATE events SET status='draft' WHERE id='event-1'")
    .run();
  expect(
    (await volunteerRoles(db, student, new URLSearchParams())).items,
  ).toHaveLength(0);
  await expect(
    call(student, { kind: "apply", roleId: "role-1" }),
  ).rejects.toMatchObject({ status: 404 });
  expect(
    (await volunteerRoles(db, lead, new URLSearchParams({ manage: "1" })))
      .items,
  ).toHaveLength(1);
});
it("explains a missing event end time and refuses invalid shift dates", async () => {
  const command = {kind:"create" as const, eventId:"event-1", id:"date-check", input:input()};
  const original = db.connection.prepare("SELECT data FROM events WHERE id='event-1'").get()?.data;
  if (typeof original !== "string") throw new Error("Missing event fixture");
  db.connection.prepare("UPDATE events SET data=json_set(data,'$.details.endTime','') WHERE id='event-1'").run();
  await expect(call(lead, command)).rejects.toThrow("Set an end time");
  db.connection.prepare("UPDATE events SET data=? WHERE id='event-1'").run(original);
  await expect(call(lead, {...command,input:{...input(),startMs:start()-3600000}}))
    .rejects.toThrow("Shift start");
  await expect(call(lead, {...command,input:{...input(),deadlineMs:input().endMs+60000}}))
    .rejects.toThrow("application deadline");
  await role();
});
it("database constraints reject out-of-window roles and over-capacity direct writes", async () => {
  await expect(
    call(lead, {
      kind: "create",
      eventId: "event-1",
      id: "bad-role",
      input: { ...input(), endMs: start() + 4 * 3600000 },
    }),
  ).rejects.toMatchObject({ code: "VOLUNTEER_WINDOW" });
  await role("role-1", "event-1", { ...input(), spots: 1 });
  await call(student, { kind: "apply", roleId: "role-1" });
  await call(
    { ...student, id: "student-b" },
    { kind: "apply", roleId: "role-1" },
  );
  await call(lead, {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "First accepted member",
  });
  expect(() =>
    db.connection
      .prepare(
        "UPDATE volunteer_role_applications SET status='accepted',start_ms=?,end_ms=? WHERE user_id='student-b'",
      )
      .run(start(), start() + 3600000),
  ).toThrow(/VOLUNTEER_FULL/);
  expect(() =>
    db.connection.prepare("DELETE FROM volunteer_audit").run(),
  ).toThrow(/AUDIT_IMMUTABLE/);
});
it("rolls back application acceptance, receipt and outbox when audit insertion fails", async () => {
  await role();
  await call(student, { kind: "apply", roleId: "role-1" });
  if (db.dialect === "postgres")
    db.connection.exec(
      "CREATE FUNCTION fail_volunteer_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'INJECT_VOLUNTEER_AUDIT';END $$;CREATE TRIGGER fail_volunteer_audit BEFORE INSERT ON volunteer_audit FOR EACH ROW EXECUTE FUNCTION fail_volunteer_audit();",
    );
  else
    db.connection.exec(
      "CREATE TRIGGER fail_volunteer_audit BEFORE INSERT ON volunteer_audit BEGIN SELECT RAISE(ABORT,'INJECT_VOLUNTEER_AUDIT');END;",
    );
  const key = crypto.randomUUID();
  await expect(
    call(
      lead,
      {
        kind: "accept",
        roleId: "role-1",
        userId: student.id,
        expectedRevision: 1,
        reason: "Will fail audit atomically",
      },
      key,
    ),
  ).rejects.toThrow(/INJECT_VOLUNTEER_AUDIT/);
  expect(
    db.connection
      .prepare("SELECT status FROM volunteer_role_applications")
      .get(),
  ).toMatchObject({ status: "applied" });
  expect(
    db.connection.prepare("SELECT count(*) n FROM notification_outbox").get(),
  ).toMatchObject({ n: 0 });
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM mutations WHERE id=?")
      .get(key),
  ).toMatchObject({ n: 0 });
  expect(
    db.connection.prepare("SELECT count(*) n FROM volunteer_audit").get(),
  ).toMatchObject({ n: 2 });
});
it.each(["cancelled", "archived"])(
  "notifies accepted volunteers once on %s even when applications were already closed",
  async (status) => {
    await role();
    await call(student, { kind: "apply", roleId: "role-1" });
    await call(lead, {
      kind: "accept",
      roleId: "role-1",
      userId: student.id,
      expectedRevision: 1,
      reason: "Accepted before closure",
    });
    await call(lead, {
      kind: "close",
      roleId: "role-1",
      expectedRevision: 1,
      reason: "Recruitment is now closed",
    });
    db.connection
      .prepare("UPDATE events SET status=? WHERE id='event-1'")
      .run(status);
    expect(
      db.connection.prepare("SELECT pause_reason FROM volunteer_roles").get(),
    ).toMatchObject({
      pause_reason: "Event changed. The club must review this shift.",
    });
    expect(
      db.connection
        .prepare(
          "SELECT count(*) n FROM notification_outbox WHERE kind LIKE 'volunteer-event:%'",
        )
        .get(),
    ).toMatchObject({ n: 1 });
    db.connection
      .prepare("UPDATE events SET status=? WHERE id='event-1'")
      .run(status);
    expect(
      db.connection
        .prepare(
          "SELECT count(*) n FROM notification_outbox WHERE kind LIKE 'volunteer-event:%'",
        )
        .get(),
    ).toMatchObject({ n: 1 });
    expect((await volunteerHub(db, student)).next).toBeNull();
  },
);
it("keeps endpoint query and returned-row counts bounded with 5000 roles and applicants", async () => {
  await role();
  db.connection.exec(
    "WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<5000) INSERT INTO users SELECT 'bulk-'||i,'bulk-'||i||'@invalid.test','Synthetic applicant '||i,'2026-01-01T00:00:00Z' FROM n;INSERT INTO college_memberships SELECT 'alpha',id,1,1 FROM users WHERE id LIKE 'bulk-%';INSERT INTO volunteer_role_applications(college_id,role_id,user_id,status,created_at,updated_at) SELECT 'alpha','role-1',id,'applied','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z' FROM users WHERE id LIKE 'bulk-%';WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<5000) INSERT INTO volunteer_roles(college_id,id,event_id,club_id,title,description,spots,start_ms,end_ms,deadline_ms,status,created_at,updated_at) SELECT r.college_id,'bulk-role-'||i,r.event_id,r.club_id,r.title,r.description,r.spots,r.start_ms,r.end_ms,r.deadline_ms,r.status,r.created_at,r.updated_at FROM volunteer_roles r CROSS JOIN n WHERE r.id='role-1';",
  );
  let queries = 0,
    rows = 0;
  const original = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    queries++;
    const st = original(sql),
      all = st.all.bind(st),
      first = st.first.bind(st);
    st.all = async <T>() => {
      const r = await all<T>();
      rows += r.results.length;
      return r;
    };
    st.first = async <T>() => {
      const r = await first<T>();
      if (r) rows++;
      return r;
    };
    return st;
  };
  const page = await volunteerRoles(db, student, new URLSearchParams());
  expect(page.items).toHaveLength(20);
  expect(page.nextCursor).toBeTruthy();
  expect(queries).toBeLessThanOrEqual(3);
  expect(rows).toBeLessThanOrEqual(22);
  const next = await volunteerRoles(
    db,
    student,
    new URLSearchParams({ cursor: page.nextCursor! }),
  );
  expect(next.items.some((x) => page.items.some((p) => p.id === x.id))).toBe(
    false,
  );
  queries = 0;
  rows = 0;
  const apps = await volunteerApplicants(
    db,
    lead,
    new URLSearchParams({ roleId: "role-1" }),
  );
  expect(apps.items).toHaveLength(20);
  expect(apps.nextCursor).toBeTruthy();
  expect(queries).toBeLessThanOrEqual(5);
  expect(rows).toBeLessThanOrEqual(25);
  queries = 0;
  rows = 0;
  await volunteerHub(db, student);
  expect(queries).toBeLessThanOrEqual(3);
  expect(rows).toBeLessThanOrEqual(2);
}, 90000);
it("rechecks membership and club authority within the atomic database batch", async () => {
  await role();
  const revision = (
    db.connection
      .prepare(
        "SELECT revision FROM volunteer_write_guards WHERE college_id='alpha' AND scope='event:event-1'",
      )
      .get() as any
  ).revision;
  expect(() =>
    db.connection
      .prepare("INSERT INTO volunteer_checks VALUES(?,?,?,?,?,?,?)")
      .run(
        "bad-owner",
        "alpha",
        "event:event-1",
        revision,
        "lead-b",
        "club-a",
        1,
      ),
  ).toThrow(/VOLUNTEER_PERMISSION/);
  await call(student, { kind: "apply", roleId: "role-1" });
  db.connection
    .prepare(
      "UPDATE college_memberships SET active=0 WHERE college_id='alpha' AND user_id='student-a'",
    )
    .run();
  await expect(
    call(lead, {
      kind: "accept",
      roleId: "role-1",
      userId: student.id,
      expectedRevision: 1,
      reason: "Cannot accept inactive member",
    }),
  ).rejects.toMatchObject({ status: 403 });
  expect(() =>
    db.connection
      .prepare(
        "UPDATE volunteer_role_applications SET status='accepted',start_ms=?,end_ms=? WHERE user_id='student-a'",
      )
      .run(start(), start() + 3600000),
  ).toThrow(/VOLUNTEER_CLOSED/);
});
it("keeps accepted windows fixed and cancels with one notification job without removing applications", async () => {
  await role();
  await call(student, { kind: "apply", roleId: "role-1" });
  await call(lead, {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "Accepted member",
  });
  await expect(
    call(lead, {
      kind: "edit",
      roleId: "role-1",
      expectedRevision: 1,
      input: { ...input(), endMs: start() + 2 * 3600000 },
    }),
  ).rejects.toMatchObject({ code: "VOLUNTEER_ACCEPTED_WINDOW" });
  const key = crypto.randomUUID(),
    command = {
      kind: "cancel",
      roleId: "role-1",
      expectedRevision: 1,
      reason: "The role is no longer required",
    } as const;
  await call(lead, command, key);
  await call(lead, command, key);
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM notification_outbox WHERE kind LIKE 'volunteer-role:%'",
      )
      .get(),
  ).toMatchObject({ n: 1 });
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM volunteer_role_applications WHERE status='accepted'",
      )
      .get(),
  ).toMatchObject({ n: 1 });
  expect(await volunteerHub(db, student)).toEqual({
    next: null,
    hours: 0,
    points: 0,
    certificates: [],
  });
});
it("routes the HTTP boundary with trusted identities, private applicants and clean validation", async () => {
  const { api } = await import("./http/api");
  await role();
  const send = (id: string, path: string, body?: string) =>
    api(
      new Request("https://campus.test" + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "oai-authenticated-user-id": id,
          "oai-authenticated-user-email": id + "@pilot.test",
          Origin: "https://campus.test",
          "X-CampusEvent-CSRF": "same-origin",
          "Idempotency-Key": crypto.randomUUID(),
          "Content-Type": "application/json",
        },
        body,
      }),
      { DB: db },
    );
  expect(
    (await send(student.id, "/api/volunteering", "{bad-json")).status,
  ).toBe(400);
  expect(
    (
      await send(
        student.id,
        "/api/volunteering",
        JSON.stringify({ kind: "apply", roleId: "role-1", collegeId: "beta" }),
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await send(
        student.id,
        "/api/volunteering",
        JSON.stringify({ kind: "apply", roleId: "role-1" }),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await send(
        student.id,
        "/api/volunteering/applicants?roleId=role-1&role=lead",
      )
    ).status,
  ).toBe(403);
  expect(
    (await send("lead-b", "/api/volunteering/applicants?roleId=role-1")).status,
  ).toBe(403);
  expect(
    (
      await send(
        student.id,
        "/api/mutations",
        JSON.stringify({ operation: "applyVolunteer", args: ["event-1"] }),
      )
    ).status,
  ).toBe(409);
  const hub = await send(student.id, "/api/volunteering/hub");
  expect(await hub.json()).toEqual({
    next: null,
    hours: 0,
    points: 0,
    certificates: [],
  });
});
it("releases cancelled shift reservations while preserving accepted application history", async () => {
  seedEvent("event-2");
  await role();
  await role("role-2", "event-2");
  for (const roleId of ["role-1", "role-2"])
    await call(student, { kind: "apply", roleId });
  await call(lead, {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "First role accepted",
  });
  await call(lead, {
    kind: "cancel",
    roleId: "role-1",
    expectedRevision: 1,
    reason: "Role cancelled by organiser",
  });
  expect(
    db.connection
      .prepare(
        "SELECT status,active_shift FROM volunteer_role_applications WHERE role_id='role-1'",
      )
      .get(),
  ).toMatchObject({ status: "accepted", active_shift: 0 });
  await call(lead, {
    kind: "accept",
    roleId: "role-2",
    userId: student.id,
    expectedRevision: 1,
    reason: "Replacement shift accepted",
  });
  expect((await volunteerHub(db, student)).next?.id).toBe("role-2");
  expect((await volunteerHub(db, student)).points).toBe(0);
});
it("keeps role-change jobs distinct for identical role IDs in two colleges", async () => {
  db.connection.prepare("UPDATE clubs SET verified=1 WHERE college_id='beta' AND id='club-other'").run();
  await role();
  await call(student, { kind: "apply", roleId: "role-1" });
  await call(lead, {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "Alpha accepted",
  });
  const d = blankDetails("club-other", "outsider", new Date().toISOString());
  Object.assign(d, {
    status: "published",
    eventDate: new Date(start()).toLocaleDateString("en-CA", {
      timeZone: "Asia/Kolkata",
    }),
    startTime: "17:00",
    endTime: "20:00",
  });
  db.connection
    .prepare(
      "INSERT INTO club_memberships VALUES('beta','other-lead','club-other','outsider','lead')",
    )
    .run();
  db.connection
    .prepare(
      "INSERT INTO events VALUES('beta','other-event','club-other','outsider','published',?,?)",
    )
    .run(
      d.createdAt,
      JSON.stringify({
        id: "other-event",
        title: "Other college programme",
        type: "event",
        details: d,
      }),
    );
  const other = {
    ...lead,
    id: "outsider",
    collegeId: "beta",
    email: "outsider@other.test",
  };
  await call(other, {
    kind: "create",
    eventId: "other-event",
    id: "role-1",
    input: input(),
  });
  await call(other, { kind: "apply", roleId: "role-1" });
  await call(other, {
    kind: "accept",
    roleId: "role-1",
    userId: other.id,
    expectedRevision: 1,
    reason: "Beta accepted",
  });
  await call(lead, {
    kind: "cancel",
    roleId: "role-1",
    expectedRevision: 1,
    reason: "Alpha role cancelled",
  });
  await call(other, {
    kind: "cancel",
    roleId: "role-1",
    expectedRevision: 1,
    reason: "Beta role cancelled",
  });
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM notification_outbox WHERE kind LIKE 'volunteer-role:%'",
      )
      .get(),
  ).toMatchObject({ n: 2 });
  expect(
    (await volunteerRoles(db, student, new URLSearchParams())).items.every(
      (r) => r.eventId === "event-1",
    ),
  ).toBe(true);
});
it("lets a lead review existing applicants after closing recruitment while refusing new applications", async () => {
  await role();
  await call(student, { kind: "apply", roleId: "role-1" });
  await call(lead, {
    kind: "close",
    roleId: "role-1",
    expectedRevision: 1,
    reason: "Recruitment is finished",
  });
  await expect(
    call({ ...student, id: "student-b" }, { kind: "apply", roleId: "role-1" }),
  ).rejects.toMatchObject({ code: "VOLUNTEER_CLOSED" });
  await call(lead, {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "Reviewing the pending application",
  });
  expect((await volunteerHub(db, student)).next?.status).toBe("closed");
});
it("pauses and notifies on venue-mode-only changes even when the stored venue name is unchanged", async () => {
  const e = JSON.parse(
    (
      db.connection
        .prepare("SELECT data FROM events WHERE id='event-1'")
        .get() as any
    ).data,
  );
  e.details.venueMode = "external";
  db.connection
    .prepare("UPDATE events SET data=? WHERE id='event-1'")
    .run(JSON.stringify(e));
  await role();
  await call(student, { kind: "apply", roleId: "role-1" });
  await call(lead, {
    kind: "accept",
    roleId: "role-1",
    userId: student.id,
    expectedRevision: 1,
    reason: "Accepted before venue change",
  });
  e.details.venueMode = "tbc";
  db.connection
    .prepare("UPDATE events SET data=? WHERE id='event-1'")
    .run(JSON.stringify(e));
  expect(
    db.connection
      .prepare("SELECT status,pause_reason FROM volunteer_roles")
      .get(),
  ).toMatchObject({
    status: "closed",
    pause_reason: "Event changed. The club must review this shift.",
  });
  expect((await volunteerHub(db, student)).next?.venue).toBe(
    "Venue to be confirmed",
  );
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM notification_outbox WHERE kind LIKE 'volunteer-event:%'",
      )
      .get(),
  ).toMatchObject({ n: 1 });
  db.connection
    .prepare("UPDATE events SET data=? WHERE id='event-1'")
    .run(JSON.stringify(e));
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM notification_outbox WHERE kind LIKE 'volunteer-event:%'",
      )
      .get(),
  ).toMatchObject({ n: 1 });
});
it("deduplicates one event-change notice across adjacent accepted roles and handles a later return to an earlier venue", async () => {
  await role();
  await role("role-2", "event-1", {
    ...input(),
    startMs: start() + 3600000,
    endMs: start() + 7200000,
  });
  for (const roleId of ["role-1", "role-2"]) {
    await call(student, { kind: "apply", roleId });
    await call(lead, {
      kind: "accept",
      roleId,
      userId: student.id,
      expectedRevision: 1,
      reason: "Accepted for this adjacent role",
    });
  }
  await call(
    { ...student, id: "student-b" },
    { kind: "apply", roleId: "role-2" },
  );
  await call(lead, {
    kind: "accept",
    roleId: "role-2",
    userId: "student-b",
    expectedRevision: 1,
    reason: "Accepted another student for this shift",
  });
  const e = JSON.parse(
    (
      db.connection
        .prepare("SELECT data FROM events WHERE id='event-1'")
        .get() as any
    ).data,
  );
  for (const venue of ["Changed venue", "Earlier venue", "Changed venue"]) {
    e.details.venueName = venue;
    db.connection
      .prepare("UPDATE events SET data=? WHERE id='event-1'")
      .run(JSON.stringify(e));
  }
  for (let n = 0; n < 100; n++) {
    await drainDeliveries(db, 100, 10000);
    if (
      Number(
        (
          db.connection
            .prepare("SELECT count(*) n FROM notifications WHERE user_id=?")
            .get(student.id) as any
        ).n,
      ) === 5 &&
      Number(
        (
          db.connection
            .prepare("SELECT count(*) n FROM notifications WHERE user_id=?")
            .get("student-b") as any
        ).n,
      ) === 4
    )
      break;
    await new Promise((r) => setTimeout(r, 20));
  }
  await drainDeliveries(db, 100, 10000);
  if (
    Number(
      (
        db.connection
          .prepare("SELECT count(*) n FROM notifications WHERE user_id=?")
          .get(student.id) as any
      ).n,
    ) !== 5
  )
    console.error(
      JSON.stringify({
        jobs: db.connection
          .prepare(
            "SELECT id,kind,done,audience_cutoff,audience_kind,available_at FROM notification_outbox",
          )
          .all(),
        notices: db.connection.prepare("SELECT id FROM notifications").all(),
        audience: db.connection
          .prepare(
            "SELECT * FROM delivery_audience WHERE scope_kind='volunteer'",
          )
          .all(),
        now: new Date().toISOString(),
      }),
    );
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM notifications WHERE user_id=?")
      .get(student.id),
  ).toMatchObject({ n: 5 });
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM volunteer_role_applications")
      .get(),
  ).toMatchObject({ n: 3 });
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM notification_outbox WHERE kind LIKE 'volunteer-event:%'",
      )
      .get(),
  ).toMatchObject({ n: 6 });
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM notifications WHERE user_id=?")
      .get("student-b"),
  ).toMatchObject({ n: 4 });
  expect((await volunteerHub(db, student)).hours).toBe(0);
});

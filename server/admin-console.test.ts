import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { accountFor } from "./auth/identity";
import { api } from "./http/api";
import { previewDatabase } from "./preview/fixtures";
import { drainAdministrationNotices } from "./jobs/administrationNotices";
import type { SqliteDatabase } from "./testing/sqlite";
let db: SqliteDatabase, token: string;
const origin = "https://campus.test";
async function http(
  path: string,
  id = "super",
  body?: unknown,
  t = token,
  key = crypto.randomUUID(),
) {
  const headers = {
    "oai-authenticated-user-id": id,
    "oai-authenticated-user-email": id + "@preview.invalid",
    "oai-authenticated-user-full-name": id,
    "X-CampusEvent-CSRF": "same-origin",
    "x-campus-admin-session": t || "",
    "content-type": "application/json",
    "idempotency-key": key,
    origin,
  };
  return api(
    new Request(origin + path, {
      headers,
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
    }),
    { DB: db },
  );
}
const write = (
  action: string,
  fields: Record<string, unknown> = {},
  key = crypto.randomUUID(),
) =>
  http(
    "/api/admin/console/actions",
    "super",
    { action, reason: "College pilot check", confirm: true, ...fields },
    token,
    key,
  );
beforeEach(async () => {
  db = previewDatabase();
  const res = await http("/api/admin/session", "super", {});
  expect(res.status).toBe(200);
  token = (await res.json()).token;
});
afterEach(() => db.close());
describe("College admin console", () => {
  it("requires active college super admin for every route, including legacy controls", async () => {
    for (const path of [
      "session",
      "console/dashboard",
      "console/clubs",
      "console/leads",
      "console/eligible-faculty",
      "console/staff",
      "console/students",
      "console/bookings",
      "console/deletions",
      "console/invites",
      "console/audit",
      "console/actions",
      "audit",
      "",
    ]) {
      const res = await http(
        "/api/admin" + (path ? "/" + path : ""),
        "faculty",
        ["session", "console/actions"].includes(path) ? {} : undefined,
      );
      expect(res.status, path).toBe(403);
    }
    db.connection
      .prepare("UPDATE admin_sessions SET expires_at='2000-01-01'")
      .run();
    expect((await write("archive", { id: "ieee" })).status).toBe(401);
  });
  it("isolates colleges and binds console sessions to the signed-in admin", async () => {
    db.connection.exec(
      "INSERT INTO colleges VALUES('other','Other',0,0);INSERT INTO users VALUES('foreign','foreign@preview.invalid','Foreign','2026-01-01');INSERT INTO college_memberships VALUES('other','foreign',0,1);INSERT INTO workflow_staff VALUES('other','foreign','super-admin','[]','[]','[]');INSERT INTO clubs VALUES('other','private','Private','PR',0)",
    );
    expect((await http("/api/admin/console/clubs", "foreign")).status).toBe(
      401,
    );
    expect((await http("/api/admin/console/clubs?college=other")).status).toBe(
      403,
    );
    const clubs = await (await http("/api/admin/console/clubs")).json();
    expect(clubs.items.map((x: { id: string }) => x.id)).not.toContain(
      "private",
    );
    for (const [action, id] of [
      ["archive", "private"],
      ["remove-role", "foreign"],
      ["revoke", "foreign-invite"],
    ])
      expect((await write(action, { id })).status).toBe(404);
  });
  it("grants only on matching authenticated bootstrap, replays once, and supports replacement", async () => {
    const key = crypto.randomUUID(),
      payload = {
        role: "lead",
        email: "member@preview.invalid",
        scope: "ieee",
        replace: "isha",
      };
    const first = await write("invite", payload, key);
    expect(first.status).toBe(200);
    expect(await (await write("invite", payload, key)).json()).toEqual(
      await first.json(),
    );
    const role = (user: string) =>
      db.connection
        .prepare(
          "SELECT role FROM club_memberships WHERE user_id=? AND club_id='ieee'",
        )
        .get(user)?.role;
    expect(role("member")).toBe("member");
    expect((await http("/api/session", "asha")).status).toBe(200);
    expect(role("isha")).toBe("lead");
    for (let i = 0; i < 2; i++)
      expect((await http("/api/session", "member")).status).toBe(200);
    expect(role("member")).toBe("lead");
    expect(role("isha")).toBe("member");
    const list = await (await http("/api/admin/console/clubs")).json();
    const detail = await (await http("/api/admin/console/leads?club=ieee")).json();
    expect(list.items.find((club: {id:string}) => club.id === "ieee"))
      .toMatchObject({lead_name: detail.items[0].name, lead_count: 1});
    expect(
      db.connection
        .prepare(
          "SELECT COUNT(*) n FROM administration_audit WHERE operation='accept-invite'",
        )
        .get()?.n,
    ).toBe(1);
    expect(
      (
        await write("invite", {
          role: "faculty",
          email: "asha@outside.test",
          scope: "ISE",
        })
      ).status,
    ).toBe(400);
  });
  it("resends and revokes invites and scopes an accepted staff invite", async () => {
    const payload = {
      role: "faculty",
      email: "member@preview.invalid",
      scope: "ISE",
    };
    const { id } = await (await write("invite", payload)).json();
    expect((await write("resend", { id })).status).toBe(200);
    expect((await write("revoke", { id })).status).toBe(200);
    await http("/api/session", "member");
    const staff = () =>
      db.connection
        .prepare(
          "SELECT role,departments FROM workflow_staff WHERE user_id='member'",
        )
        .get();
    expect(staff()).toBeUndefined();
    expect((await write("invite", payload)).status).toBe(200);
    await http("/api/session", "member");
    expect(staff()).toMatchObject({ role: "faculty", departments: '["ISE"]' });
    expect((await write("remove-role", { id: "member" })).status).toBe(200);
    expect(staff()).toBeUndefined();
  });
  it("lets an admin invite a new student without granting a staff role", async () => {
    const identity = { id: "new-student", email: "new-student@preview.invalid", name: "Student" };
    await expect(accountFor(db, identity, false, true)).rejects.toMatchObject({status:403});
    expect((await write("invite", {role:"student", email:identity.email})).status).toBe(200);
    await expect(accountFor(db, identity, false, true)).resolves.toMatchObject({id:identity.id});
    expect((await http("/api/session", identity.id)).status).toBe(200);
    expect((await http("/api/admin/session", identity.id, {})).status).toBe(403);
    expect(db.connection.prepare("SELECT state FROM admin_invites WHERE email=?")
      .get(identity.email)).toMatchObject({state:"accepted"});
  });
  it("keeps the last admin and denies student edits; suspension is reversible", async () => {
    expect((await write("remove-role", { id: "super" })).status).toBe(409);
    expect((await write("suspend-student", { id: "super" })).status).toBe(403);
    expect(
      (await write("edit-student", { id: "asha", name: "Changed" })).status,
    ).toBe(400);
    expect(
      (await write("suspend-student", { id: "asha", confirm: false })).status,
    ).toBe(400);
    expect(
      (await write("suspend-student", { id: "asha", reason: "" })).status,
    ).toBe(400);
    expect((await write("suspend-student", { id: "asha" })).status).toBe(200);
    expect((await http("/api/session", "asha")).status).toBe(403);
    expect((await write("unsuspend", { id: "asha" })).status).toBe(200);
    expect((await http("/api/session", "asha")).status).toBe(200);
    expect(
      db.connection.prepare("SELECT name FROM users WHERE id='asha'").get()
        ?.name,
    ).toBe("Asha");
  });
  it.each(["suspend-club", "archive"])(
    "%s keeps event history, hides published posts, blocks new events, audits and notifies the lead",
    async (action) => {
      const count = () =>
        db.connection
          .prepare("SELECT COUNT(*) n FROM events WHERE club_id='ieee'")
          .get()?.n;
      const before = count();
      expect(Number(before)).toBeGreaterThan(0);
      expect((await write(action, { id: "ieee" })).status).toBe(200);
      const session = await (await http("/api/session", "asha")).json();
      expect(session.state.events).toHaveLength(0);
      expect(count()).toBe(before);
      expect(() =>
        db.connection.exec(
          "INSERT INTO events SELECT college_id,'another',club_id,author_id,status,created_at,data FROM events WHERE club_id='ieee' LIMIT 1",
        ),
      ).toThrow(/CLUB_INACTIVE/);
      await drainAdministrationNotices(db);
      expect(
        db.connection
          .prepare(
            "SELECT COUNT(*) n FROM system_notifications WHERE user_id='isha'",
          )
          .get()?.n,
      ).toBe(1);
      expect(
        db.connection
          .prepare(
            "SELECT actor_id,reason FROM administration_audit WHERE subject_id='ieee'",
          )
          .get(),
      ).toMatchObject({ actor_id: "super", reason: "College pilot check" });
    },
  );
  it("uses bounded keyset pages and assigns existing eligible faculty by membership", async () => {
    for (let i = 0; i < 35; i++)
      db.connection
        .prepare("INSERT INTO clubs VALUES('preview',?,?,'CE',0)")
        .run("test-" + String(i).padStart(2, "0"), "Campus engineering");
    const first = await (
      await http("/api/admin/console/clubs?filter=pending")
    ).json();
    const next = await (
      await http("/api/admin/console/clubs?filter=pending&cursor=" + first.next)
    ).json();
    expect(first.items).toHaveLength(20);
    expect(next.items.length).toBeGreaterThan(0);
    expect(first.items.at(-1).id < next.items[0].id).toBe(true);
    db.connection.exec(`
      INSERT INTO colleges VALUES('other','Other',0,0);
      INSERT INTO users VALUES('foreign-faculty','foreign@other.example','Foreign faculty','2026-01-01'),
        ('revoked-faculty','revoked@gmail.com','Revoked faculty','2026-01-01');
      INSERT INTO college_memberships VALUES('other','foreign-faculty',0,1),('preview','revoked-faculty',0,1);
      INSERT INTO workflow_staff VALUES('other','foreign-faculty','faculty','["ISE"]','[]','[]'),
        ('preview','revoked-faculty','faculty','["ISE"]','[]','[]');
      INSERT INTO admin_invites VALUES('preview','revoked-faculty-invite','revoked@gmail.com','faculty','ISE',NULL,'revoked','2026-01-01');
    `);
    const assign = (facultyMemberId: string) => write("coordinator",{id:"coding",facultyMemberId});
    for (const id of ["asha","hod","foreign-faculty","revoked-faculty"]) expect((await assign(id)).status).toBe(400);
    const eligible = await (await http("/api/admin/console/eligible-faculty?q=FACULTY%40preview.invalid")).json();
    expect(eligible.items).toEqual([expect.objectContaining({id:"faculty",email:"faculty@preview.invalid",active:1})]);
    expect((await (await http("/api/admin/console/eligible-faculty?q=revoked")).json()).items).toEqual([]);
    db.connection.exec("UPDATE college_memberships SET active=0 WHERE college_id='preview' AND user_id='faculty'");
    expect((await assign("faculty")).status).toBe(400);
    db.connection.exec("UPDATE college_memberships SET active=1 WHERE college_id='preview' AND user_id='faculty'");
    expect((await assign("faculty")).status).toBe(200);
    expect((await write("coordinator",{id:"ieee",facultyMemberId:"faculty"})).status).toBe(200);
    const saved=await(await http("/api/admin/console/clubs?id=coding")).json();
    expect(saved.items[0].coordinator).toBe(eligible.items[0].name);
    expect(
      JSON.parse(
        String(
          db.connection
            .prepare("SELECT clubs FROM workflow_staff WHERE user_id='faculty'")
            .get()?.clubs,
        ),
      ),
    ).toContain("coding");
    const view=await (await http("/api/workflow","faculty")).json();
    expect(view.coordinatedClubs).toEqual(expect.arrayContaining([
      expect.objectContaining({id:"coding"}),expect.objectContaining({id:"ieee"}),
    ]));
  });
});

const resources = "/api/admin/console/resources";
const change = (
  action: string,
  fields: Record<string, unknown>,
  key = crypto.randomUUID(),
) =>
  http(
    resources,
    "super",
    { action, confirm: true, reason: "Repair equipment", ...fields },
    token,
    key,
  );
const venue = {
  name: "New Lab",
  type: "Labs",
  capacity: 100,
  opens: 540,
  closes: 1200,
  minimumMinutes: 60,
  maximumMinutes: 120,
  advanceMinutes: 60,
  department: "ISE",
};
const day = (n: number) =>
  new Date(Date.now() + 19800000 + n * 86400000).toISOString().slice(0, 10);
const block = {
  id: "ana",
  from: day(8),
  to: day(10),
  category: "Maintenance",
  note: "Repair the projector",
  affected: ["review-request-0@1", "review-request-1@2", "review-request-2@3"],
};
it("scopes resource, impact, audit and CSV reads and writes to the signed in college", async () => {
  for (const path of [
    resources,
    resources + "?id=ana&archive=1",
    "/api/admin/console/audit",
    "/api/admin/console/audit.csv",
  ]) {
    expect((await http(path, "faculty")).status).toBe(403);
    expect(
      (await http(path + (path.includes("?") ? "&" : "?") + "college=other"))
        .status,
    ).toBe(403);
  }
  expect((await http(resources, "faculty", venue)).status).toBe(403);
  db.connection.exec(
    "INSERT INTO colleges VALUES('other','Other',0,0); INSERT INTO venue_resources SELECT 'other','private',name,data,opens_minutes,closes_minutes,increment_minutes,approval_chain FROM venue_resources WHERE id='ana'",
  );
  expect(
    (await change("edit-resource", { ...venue, id: "private" })).status,
  ).toBe(404);
  expect((await http(resources + "?id=private&archive=1")).status).toBe(404);
});
it("rejects duplicates, enforces duration and exports only matching audit records", async () => {
  const res = await change("add-resource", venue);
  expect(res.status).toBe(200);
  const { id } = await res.json();
  expect(
    (await change("add-resource", { ...venue, name: " NEW lab " })).status,
  ).toBe(409);
  expect(
    (await change("edit-resource", { ...venue, id, capacity: 125 })).status,
  ).toBe(200);
  db.connection
    .prepare(
      "INSERT INTO workflow_chains SELECT college_id,?,version,steps FROM workflow_chains WHERE venue_id='ana'",
    )
    .run(id);
  expect(
    (
      await http("/api/bookings", "isha", {
        venueId: id,
        start: 10,
        end: 14,
        date: day(4),
        eventName: "Test booking",
      })
    ).status,
  ).toBe(400);
  const query =
    "?actor=super&entity=" +
    id +
    "&action=edit-resource&from=" +
    day(0) +
    "&to=" +
    day(0);
  const result = await (await http("/api/admin/console/audit" + query)).json();
  expect(result.items).toHaveLength(1);
  expect(result.items[0].data).toMatchObject({
    before: { capacity: 100 },
    after: { capacity: 125 },
  });
  const csv = await (await http("/api/admin/console/audit.csv" + query)).text();
  expect(csv).toContain("edit-resource");
  expect(csv).not.toContain("add-resource");
});
it("keeps bookings under a block, allows approval, rejects new conflicts and unblocks", async () => {
  const listing = await (
    await http(resources + "?id=ana&from=" + block.from + "&to=" + block.to)
  ).json();
  expect(listing.items).toHaveLength(3);
  expect(
    (
      await change("block-resource", {
        ...block,
        outcome: "keep",
        affected: [],
      })
    ).status,
  ).toBe(409);
  expect(
    (await change("block-resource", { ...block, outcome: "keep" })).status,
  ).toBe(200);
  expect(
    db.connection.prepare("SELECT COUNT(*) n FROM resource_blocks").get()?.n,
  ).toBe(3);
  expect(
    (
      await http("/api/workflow", "faculty", {
        kind: "decide",
        id: "review-request-0",
        stepId: "faculty",
        decision: "approve",
        expectedRevision: 1,
        key: crypto.randomUUID(),
        reason: "Looks good",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await http("/api/bookings", "isha", {
        venueId: "ana",
        start: 9,
        end: 10,
        eventName: "Overlap",
        date: block.from,
      })
    ).status,
  ).toBe(409);
  expect((await change("unblock-resource", block)).status).toBe(200);
  expect(
    db.connection.prepare("SELECT COUNT(*) n FROM resource_blocks").get()?.n,
  ).toBe(0);
});
it.each(["block-resource", "archive-resource"])(
  "refuses unsafe archive and overrides exactly once via %s",
  async (action) => {
    expect(
      (await change("archive-resource", { ...block, outcome: "keep" })).status,
    ).toBe(409);
    const key = crypto.randomUUID();
    for (let i = 0; i < 2; i++)
      expect(
        (await change(action, { ...block, outcome: "cancel" }, key)).status,
      ).toBe(200);
    expect(
      db.connection
        .prepare(
          "SELECT count(*) n FROM booking_requests WHERE status='overridden'",
        )
        .get()?.n,
    ).toBe(3);
    expect(
      db.connection
        .prepare(
          "SELECT count(DISTINCT request_id) n,count(*) total FROM booking_notices",
        )
        .get(),
    ).toMatchObject({ n: 3, total: 3 });
    if (action === "archive-resource") {
      expect(
        (
          await http(
            "/api/bookings/availability?venueId=ana&date=" + block.from,
            "asha",
          )
        ).status,
      ).toBe(404);
      for (const endpoint of ["/api/session", "/api/workflow"]) {
        const response = await http(endpoint, "faculty");
        expect(response.status).toBe(200);
        expect(
          (await response.json()).venues.map((v: { id: string }) => v.id),
        ).not.toContain("ana");
      }
      expect(
        (await (await http(resources)).json()).items.some(
          (v: { id: string }) => v.id === "ana",
        ),
      ).toBe(false);
      expect((await change("restore-resource", { id: "ana" })).status).toBe(
        200,
      );
      expect(
        (await (await http(resources)).json()).items.some(
          (v: { id: string }) => v.id === "ana",
        ),
      ).toBe(true);
    }
  },
);
it("validates settings and protects access for the last administrator", async () => {
  const profile = {
    name: "Preview College",
    shortName: "PC",
    horizonDays: 60,
    maximumRequestMinutes: 120,
    semesters: [{ id: "fall", name: "Fall", start: day(-30), end: day(30) }],
    departments: ["ISE"],
  };
  const settings = {
    kind: "settings",
    expectedRevision: 0,
    domains: ["preview.invalid"],
    expiryDays: 2,
    reminderMinutes: [30],
    profile,
    confirm: true,
    reason: "Pilot settings",
  };
  expect(
    (
      await http("/api/admin", "super", {
        ...settings,
        profile: { ...profile, horizonDays: 0 },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await http("/api/admin", "super", {
        ...settings,
        domains: ["outside.test"],
      })
    ).status,
  ).toBe(409);
  expect((await http("/api/admin", "super", settings)).status).toBe(200);
  expect((await (await http("/api/admin")).json()).settings.profile).toEqual(
    profile,
  );
  expect(
    (
      await (
        await http("/api/contributions/record?semester=fall", "asha")
      ).json()
    ).semesters,
  ).toEqual([{ id: "fall", name: "Fall" }]);
});

it("keeps admin venue edits across bootstrap and masks paginated audit values", async () => {
  const { controlledSetup } = await import("./services/setup");
  expect(
    (
      await change("edit-resource", {
        ...venue,
        id: "ana",
        name: "Edited hall",
        type: "Halls",
        capacity: 850,
      })
    ).status,
  ).toBe(200);
  await controlledSetup(
    db,
    JSON.stringify({
      collegeId: "preview",
      assignments: [],
      venues: [
        {
          id: "ana",
          name: "Original",
          capacity: 800,
          category: "Halls",
          location: "Block",
          opens: 9,
          closes: 20,
          increment: 0.5,
          approvals: ["Faculty", "HOD"],
        },
      ],
    }),
  );
  expect(
    db.connection
      .prepare("SELECT name FROM venue_resources WHERE id='ana'")
      .get()?.name,
  ).toBe("Edited hall");
  for (let n = 0; n < 23; n++)
    db.connection
      .prepare("INSERT INTO administration_audit VALUES(?,?,?,?,?,?,?,?)")
      .run(
        "preview",
        "private-" + n,
        "super",
        "ana",
        "masked",
        "Review x@college.test token=xyz",
        "2026-12-01T00:00:00.000Z",
        JSON.stringify({ after: { name: "Hall", password: "private-value" } }),
      );
  const url = "/api/admin/console/audit?action=masked";
  const first = await (await http(url)).json(),
    last = await (
      await http(url + "&cursor=" + encodeURIComponent(first.next))
    ).json();
  expect(first.items).toHaveLength(20);
  expect(last.items).toHaveLength(3);
  expect(new Set([...first.items, ...last.items].map((e) => e.id)).size).toBe(
    23,
  );
  const csv = await (
    await http("/api/admin/console/audit.csv?action=masked")
  ).text();
  expect(csv).not.toMatch(/college.test|private-value|xyz/);
  expect(csv).toContain("Hall");
});

function oversee(
  section: string,
  body: Record<string, unknown>,
  key = crypto.randomUUID(),
) {
  return http(
    "/api/admin/console/" + section,
    "super",
    { confirm: true, reason: "Reviewed for campus operations", ...body },
    token,
    key,
  );
}
it("restricts oversight to the college admin and limits reviewer reminders", async () => {
  for (const section of ["bookings", "moderation"]) {
    expect(
      (await http("/api/admin/console/" + section, "faculty")).status,
    ).toBe(403);
    expect(
      (await http("/api/admin/console/" + section, "faculty", {})).status,
    ).toBe(403);
    expect(
      (await http("/api/admin/console/" + section + "?college=foreign")).status,
    ).toBe(403);
  }
  const path = "/api/admin/console/bookings",
    id = "review-request-0",
    revision = 1;
  const results = await (await http(path + "?filter=waiting")).json();
  expect(results.items.map((row: { id: string }) => row.id)).toEqual([id]);
  const action = { id, revision, action: "remind" };
  const reminderKey = crypto.randomUUID();
  expect((await oversee("bookings", action, reminderKey)).status).toBe(200);
  expect((await oversee("bookings", action, reminderKey)).status).toBe(200);
  expect((await oversee("bookings", action)).status).toBe(429);
  expect(
    db.connection
      .prepare(
        "SELECT count(*) n FROM system_notifications WHERE json_extract(data,'$.title')='Booking review reminder'",
      )
      .get()?.n,
  ).toBe(2);
  expect(
    (
      await oversee("bookings", {
        id,
        revision,
        action: "reassign",
        reviewer: "hod",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await oversee("bookings", {
        id,
        revision,
        action: "reassign",
        reviewer: "faculty-alt",
      })
    ).status,
  ).toBe(200);
  expect(
    (await oversee("bookings", { id, revision, action: "approve" })).status,
  ).toBe(403);
  const decision = {
    kind: "decide",
    decision: "approve",
    id,
    stepId: "faculty",
    expectedRevision: 2,
    reason: "Reviewed",
  };
  expect(
    (
      await http("/api/workflow", "super", {
        ...decision,
        key: crypto.randomUUID(),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await http("/api/workflow", "faculty", {
        ...decision,
        key: crypto.randomUUID(),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await http("/api/workflow", "faculty-alt", {
        ...decision,
        key: crypto.randomUUID(),
      })
    ).status,
  ).toBe(200);
  const cancel = { id, revision: 3, action: "cancel" };
  const key = crypto.randomUUID();
  expect((await oversee("bookings", cancel, key)).status).toBe(200);
  expect((await oversee("bookings", cancel, key)).status).toBe(200);
  const availability = await (
    await http("/api/bookings/availability?venueId=ana&date=" + day(8), "asha")
  ).json();
  expect(availability.blocks).toEqual([]);
  expect(
    db.connection
      .prepare(
        "SELECT COUNT(*) n FROM booking_notices WHERE request_id=? AND json_extract(data,'$.message') LIKE 'Booking cancelled%'",
      )
      .get(id)?.n,
  ).toBe(1);
  expect(
    db.connection
      .prepare(
        "SELECT COUNT(*) n FROM system_notifications WHERE user_id='faculty-alt' AND json_extract(data,'$.title')='Booking cancelled'",
      )
      .get()?.n,
  ).toBe(1);
  expect(
    db.connection
      .prepare("SELECT COUNT(*) n FROM administration_audit WHERE subject_id=?")
      .get(id)?.n,
  ).toBe(3);
  expect((await oversee("bookings", { ...action, id: "foreign" })).status).toBe(
    404,
  );
});
it("uses a student's report, redacts removed questions and restores the original", async () => {
  const mutate = (id: string, operation: string, args: unknown[]) =>
    http("/api/mutations", id, { operation, args });
  expect(
    (await mutate("asha", "ask", ["review-event", "A private test question"]))
      .status,
  ).toBe(200);
  const id = String(
    db.connection.prepare("SELECT id FROM questions WHERE user_id='asha'").get()
      ?.id,
  );
  expect(
    (await mutate("member", "report", [id, "Please review this question"]))
      .status,
  ).toBe(200);
  const result = await (
    await http("/api/admin/console/moderation?filter=open")
  ).json();
  expect(result.items[0]).toMatchObject({ id, reporters: 1, status: "open" });
  expect(
    (await oversee("moderation", { id: "foreign", action: "remove" })).status,
  ).toBe(404);
  expect((await oversee("moderation", { id, action: "remove" })).status).toBe(
    200,
  );
  db.connection
    .prepare(
      "INSERT INTO notifications(college_id,id,created_at,data,event_id,user_id) VALUES('preview','reply-notice',?,?,'review-event','member')",
    )
    .run(
      new Date().toISOString(),
      JSON.stringify({
        title: "Organiser reply",
        text: "A private test question",
        questionId: id,
        eventId: "review-event",
        read: false,
      }),
    );
  const read = async (query = "") =>
    (
      await (await http("/api/session" + query, "member")).json()
    ).state.questions.find((q: { id: string }) => q.id === id);
  expect(await read("?eventId=review-event")).toMatchObject({
    text: "",
    reply: null,
  });
  expect(await read()).toMatchObject({
    text: "",
    reply: null,
    adminRemovalReason: "Reviewed for campus operations",
  });
  expect(
    await (await http("/api/account/notifications", "member")).text(),
  ).not.toContain("A private test question");
  expect((await oversee("moderation", { id, action: "restore" })).status).toBe(
    200,
  );
  expect(
    await (await http("/api/account/notifications", "member")).text(),
  ).toContain("A private test question");
  expect(await read()).toMatchObject({
    text: "A private test question",
    hiddenReason: null,
  });
  expect(
    db.connection
      .prepare("SELECT count(*) n FROM administration_audit WHERE subject_id=?")
      .get(id)?.n,
  ).toBe(2);
});

it("blocks Gmail activation when the pending invitation is revoked before the activation transaction",async()=>{
  const {activateGmailInvite}=await import("./services/adminConsole");
  const identity={id:"gmail-staff-race",email:"revoke-race@gmail.com",name:"Invite race"};
  const created=await write("invite",{role:"faculty",email:identity.email,scope:"ISE"});
  expect(created.status).toBe(200);
  const {id}=await created.json();
  const {vi}=await import("vitest");
  const batch=db.batch.bind(db);
  const spy=vi.spyOn(db,"batch").mockImplementationOnce(statements=>{
    db.connection.prepare("UPDATE admin_invites SET state='revoked' WHERE id=?").run(id);
    return batch(statements);
  });
  try {
    expect(await activateGmailInvite(db,identity)).toBe("INVITE_REVOKED");
    expect(db.connection.prepare("SELECT 1 FROM users WHERE id=?").get(identity.id)).toBeUndefined();
    expect(db.connection.prepare("SELECT 1 FROM workflow_staff WHERE user_id=?").get(identity.id)).toBeUndefined();
  } finally {spy.mockRestore();}
});

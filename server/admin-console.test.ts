import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
  it("uses bounded keyset pages and resolves a coordinator only from local faculty", async () => {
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
    expect(
      (
        await write("coordinator", {
          id: "coding",
          email: "asha@preview.invalid",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await write("coordinator", {
          id: "coding",
          email: "faculty@preview.invalid",
        })
      ).status,
    ).toBe(200);
    expect(
      JSON.parse(
        String(
          db.connection
            .prepare("SELECT clubs FROM workflow_staff WHERE user_id='faculty'")
            .get()?.clubs,
        ),
      ),
    ).toContain("coding");
  });
});

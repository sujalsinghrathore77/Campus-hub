import { beforeEach, afterEach, it, expect } from "vitest";
import { previewDatabase } from "./preview/fixtures";
import { contributions } from "./services/contributions";
import type { Account } from "./types";
let db: ReturnType<typeof previewDatabase>;
beforeEach(() => {
  db = previewDatabase();
  db.connection.exec(
    "INSERT INTO users VALUES('other','other@preview.invalid','Other faculty','2026'); INSERT INTO college_memberships VALUES('preview','other',0,1);INSERT INTO workflow_staff VALUES('preview','other','faculty','[]','[]','[]')",
  );
});
afterEach(() => db.close());
const read = (id: string, op: string, body?: Record<string, unknown>) =>
  contributions(
    db,
    { id, collegeId: "preview" } as Account,
    new URL("https://local/api/contributions/" + op),
    body,
  ) as Promise<any>;
it("applies college authority and retains the previous assignment on reassignment", async () => {
  for (const actor of ["faculty", "asha", "isha"])
    await expect(
      read(actor, "assignments", { students: ["member"], mentor: "other" }),
    ).rejects.toMatchObject({ status: 403 });
  await expect(
    read("hod", "assignments", {
      students: ["member", "absent"],
      mentor: "other",
    }),
  ).rejects.toMatchObject({ status: 404 });
  expect((await read("faculty", "record?student=member")).name).toBe("Riya");
  await read("hod", "assignments", { students: ["member"], mentor: "other" });
  await expect(read("faculty", "record?student=member")).rejects.toMatchObject({
    status: 403,
  });
  expect((await read("other", "roster")).total).toBe(1);
  await read("super", "assignments", {
    students: ["member"],
    mentor: "faculty",
  });
  expect(
    db.connection
      .prepare(
        "SELECT count(*) AS n FROM mentor_assignments WHERE student_id='member'",
      )
      .get()?.n,
  ).toBe(3);
});
it("projects existing activity, zero real credit and no private attendance fields", async () => {
  db.connection
    .prepare(
      "INSERT INTO registrations VALUES('preview','r','2026','{}','live','member',1,'registered')",
    )
    .run();
  const v = await read("faculty", "record?student=member");
  expect(v.events).toBe(2);
  expect(v.rows).toContainEqual(expect.objectContaining({event_id: "preview-srujana", kind: "Registered"}));
  expect(v.rows.map((r: any) => r.kind).sort()).toEqual([
    "Registered",
    "Registered",
    "Volunteering",
  ]);
  expect(v).toMatchObject({ minutes: 0, points: 0 });
  expect(Object.keys(v.rows[0]).sort()).toEqual([
    "day",
    "event_id",
    "kind",
    "status",
    "title",
  ]);
  expect(
    (await read("isha", "record")).rows.some(
      (r: any) => r.kind === "Organised",
    ),
  ).toBe(true);
  for (const actor of ["other", "asha", "hod", "super"])
    await expect(read(actor, "record?student=member")).rejects.toMatchObject({
      status: 403,
    });
  await expect(read("asha", "roster")).rejects.toMatchObject({ status: 403 });
  expect(Object.keys(await read("hod", "department")).sort()).toEqual([
    "hours",
    "students",
  ]);
});
it("permits club lead access only while the student's club-specific consent is active", async () => {
  const path = "record?student=member&club=ieee";
  await expect(read("isha", path)).rejects.toMatchObject({ status: 403 });
  await read("member", "consent", { club: "ieee", shared: true });
  expect((await read("isha", path)).id).toBe("member");
  await read("member", "consent", { club: "ieee", shared: false });
  await expect(read("isha", path)).rejects.toMatchObject({ status: 403 });
  expect(
    db.connection.prepare("SELECT count(*) AS n FROM record_consent_log").get()
      ?.n,
  ).toBe(2);
});
it("bounds roster, admin directory and student activity pages and advances unique cursors", async () => {
  for (let i = 0; i < 48; i++) {
    const id = "person-" + String(i).padStart(2, "0");
    db.connection
      .prepare("INSERT INTO users VALUES(?,?,?,'now')")
      .run(id, id + "@preview.invalid", id);
    db.connection
      .prepare("INSERT INTO college_memberships VALUES('preview',?,2,1)")
      .run(id);
    if (i < 24)
      await read("hod", "assignments", { students: [id], mentor: "faculty" });
  }
  const first = await read("faculty", "roster");
  expect(first.rows).toHaveLength(20);
  const next = await read("faculty", "roster?after=" + first.next);
  expect(next.rows).toHaveLength(6);
  expect((await read("hod", "assignments")).students).toHaveLength(20);
});
it("keeps queries bounded across the roster, directory, summary, consent and department endpoints", async () => {
  const original = db.prepare.bind(db);
  const results: { sql: string; rows: number }[] = [];
  db.connection.exec(
    "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<125) INSERT INTO users SELECT 'extra'||i,'extra'||i||'@preview.invalid','Extra '||i,'now' FROM n; INSERT INTO college_memberships SELECT 'preview',id,2,1 FROM users WHERE id LIKE 'extra%'",
  );
  db.prepare = (sql: string) => {
    const st = original(sql),
      all = st.all.bind(st);
    st.all = async <T>() => {
      const r = await all<T>();
      results.push({ sql, rows: r.results.length });
      return r;
    };
    return st;
  };
  await read("faculty", "roster");
  await read("hod", "assignments");
  await read("faculty", "record?student=member");
  await read("member", "consent?club=ieee");
  await read("hod", "department");
  expect(results.length).toBeGreaterThan(2);
  for (const r of results) {
    expect(r.sql).toContain("LIMIT 21");
    expect(r.rows).toBeLessThanOrEqual(21);
  }
});

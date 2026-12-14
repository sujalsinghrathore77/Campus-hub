import type { Account, Database } from "../types";
import { assert } from "../http/errors";

export async function facultyRecords(db: Database, a: Account, url: URL) {
  const staff = await db
    .prepare("SELECT role FROM workflow_staff WHERE college_id=? AND user_id=?")
    .bind(a.collegeId, a.id)
    .first<{ role: string }>();
  assert(staff, 403, "PERMISSION", "A staff assignment is required.");
  if (url.pathname === "/api/staff/decision-count") {
    const month = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(Date.now());
    const value = (type: string) => month.find((p) => p.type === type)!.value;
    const since = new Date(
      value("year") + "-" + value("month") + "-01T00:00:00+05:30",
    ).toISOString();
    return db
      .prepare(
        "SELECT count(*) AS count FROM booking_audit WHERE college_id=? AND actor_id=? AND created_at>=? AND json_extract(data,'$.action') IN ('approve','decline','override')",
      )
      .bind(a.collegeId, a.id, since)
      .first<{ count: number }>();
  }
  if (url.pathname === "/api/staff/mentees") {
    assert(
      staff.role === "faculty",
      403,
      "PERMISSION",
      "Only assigned mentors can view these records.",
    );
    const records = await db
      .prepare(
        `SELECT m.student_id AS id,u.name,m.usn,
      (SELECT count(*) FROM registrations r WHERE r.college_id=m.college_id AND r.user_id=m.student_id AND r.status='registered') AS events
      FROM mentor_assignments m JOIN users u ON u.id=m.student_id JOIN college_memberships c ON c.college_id=m.college_id AND c.user_id=m.student_id AND c.active=1
      WHERE m.to_date IS NULL AND m.college_id=? AND m.mentor_id=? AND m.student_id>? ORDER BY m.student_id LIMIT 20`,
      )
      .bind(a.collegeId, a.id,url.searchParams.get("after")??"")
      .all<{ id: string; name: string; usn: string; events: number }>();
    return records.results;
  }
  if (url.pathname === "/api/staff/mentee-record") {
    const id = url.searchParams.get("id");
    const assigned =
      staff.role === "faculty" &&
      (await db
        .prepare(
          "SELECT 1 FROM mentor_assignments m JOIN college_memberships c ON c.college_id=m.college_id AND c.user_id=m.student_id AND c.active=1 WHERE m.to_date IS NULL AND m.college_id=? AND m.mentor_id=? AND m.student_id=?",
        )
        .bind(a.collegeId, a.id, id)
        .first());
    assert(assigned, 404, "NOT_FOUND", "This student record is unavailable.");
    return (
      await db
        .prepare(
          `SELECT e.id,json_extract(e.data,'$.title') AS title,r.status FROM registrations r JOIN events e ON e.college_id=r.college_id AND e.id=r.event_id WHERE r.college_id=? AND r.user_id=? ORDER BY r.created_at DESC,r.id DESC LIMIT 20`,
        )
        .bind(a.collegeId, id)
        .all()
    ).results;
  }
  const decisions = url.searchParams.get("tab") === "decisions";
  const query = decisions
    ? `SELECT a.id,a.created_at AS stamp,a.request_id AS request,b.data AS booking,a.data AS audit
    FROM booking_audit a JOIN booking_requests b ON b.college_id=a.college_id AND b.id=a.request_id
    WHERE a.college_id=? AND a.actor_id=? AND json_extract(a.data,'$.action') IN ('approve','decline','override')`
    : `SELECT id,json_extract(data,'$.createdAt') AS stamp,id AS request,data AS booking,NULL AS audit FROM booking_requests WHERE college_id=? AND user_id=?`;
  const cursor = url.searchParams.get("cursor");
  const args: unknown[] = [a.collegeId, a.id];
  if (cursor) {
    const pair = cursor.split("|");
    assert(
      pair.length === 2 && pair.every(Boolean),
      400,
      "VALIDATION",
      "Invalid history cursor.",
    );
    args.push(pair[0], pair[1]);
  }
  const rows = (
    await db
      .prepare(
        "SELECT * FROM (" +
          query +
          ") AS history " +
          (cursor ? "WHERE (stamp,id)<(?,?) " : "") +
          "ORDER BY stamp DESC,id DESC LIMIT 21",
      )
      .bind(...args)
      .all<{
        id: string;
        stamp: string;
        request: string;
        booking: string;
        audit: string | null;
      }>()
  ).results;
  const items = rows.slice(0, 20).map((r) => {
    const b = JSON.parse(r.booking),
      e = r.audit && JSON.parse(r.audit);
    return {
      id: r.id,
      request: r.request,
      stamp: r.stamp,
      title: b.eventName,
      status: e ? e.action : b.status,
      detail: e
        ? e.reason
        : b.status === "pending"
          ? (b.chain?.[b.step]?.label ?? "Awaiting assignment")
          : "Review ended",
    };
  });
  const last = items.at(-1);
  return {
    items,
    next: rows.length > 20 && last ? last.stamp + "|" + last.id : null,
  };
}

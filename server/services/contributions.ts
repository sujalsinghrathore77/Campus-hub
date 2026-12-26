import {readCollegeProfile} from "./adminProfile";
import {departmentScopeNames} from "./inviteScopes";
import type { Account, Database } from "../types";
import { assert } from "../http/errors";
const pageSize = 20;
// Both call sites share the participation rules. The roster supplies its already scoped row.
function activitySources(rosterRow: boolean) {
  const college = rosterRow ? "m.college_id" : "?",
    student = rosterRow ? "m.student_id" : "?";
  return `SELECT e.id AS event_id,'Registered' AS kind,r.status AS status,e.data FROM registrations r JOIN events e ON e.college_id=r.college_id AND e.id=r.event_id WHERE r.college_id=${college} AND r.user_id=${student} AND r.status='registered'
 UNION ALL SELECT e.id,'Volunteering','Accepted',e.data FROM volunteer_role_applications x JOIN volunteer_roles v ON v.college_id=x.college_id AND v.id=x.role_id JOIN events e ON e.college_id=v.college_id AND e.id=v.event_id WHERE x.college_id=${college} AND x.user_id=${student} AND x.status='accepted'
 UNION ALL SELECT e.id,'Organised','Organised',e.data FROM events e WHERE e.college_id=${college} AND e.author_id=${student} AND e.status IN ('published','closed','archived')`;
}
export async function contributions(
  db: Database,
  a: Account,
  url: URL,
  body?: Record<string, unknown>,
  productionStudentProfile = false,
) {
  const col = a.collegeId,
    me = a.id,
    q = url.searchParams,
    op = url.pathname.split("/").at(-1),
    after = q.get("after") ?? "";
  const stmt = (sql: string, ...values: unknown[]) =>
    db.prepare(sql).bind(...values);
  const staff = await stmt(
    "SELECT role,departments FROM workflow_staff WHERE college_id=? AND user_id=?",
    col,
    me,
  ).first<{ role: string; departments: string }>();
  const member =
    "FROM college_memberships c JOIN users u ON u.id=c.user_id LEFT JOIN mentor_assignments m ON m.college_id=c.college_id AND m.student_id=c.user_id AND m.to_date IS NULL WHERE c.college_id=? AND c.active=1 AND NOT EXISTS(SELECT 1 FROM workflow_staff f WHERE f.college_id=c.college_id AND f.user_id=c.user_id)";
  if (op === "assignments") {
    assert(
      staff && ["hod", "super-admin"].includes(staff.role),
      403,
      "PERMISSION",
      "College HOD or super admin required.",
    );
    const scoped = a.externalStaffOnly && staff.role==="hod";
    const departments = JSON.stringify(departmentScopeNames(col,JSON.parse(staff.departments)));
    const studentScope=scoped ? ` AND EXISTS(SELECT 1 FROM member_profiles p
      WHERE p.college_id=c.college_id AND p.user_id=c.user_id AND p.department IN(SELECT value FROM json_each(?)))` : "";
    const mentorScope=scoped ? " AND EXISTS(SELECT 1 FROM json_each(f.departments) d WHERE d.value IN(SELECT value FROM json_each(?)))" : "";
    const scopeArgs=scoped ? [departments] : [];
    if (body) {
      const ids = body.students,
        mentor = body.mentor;
      assert(
        Array.isArray(ids) &&
          ids.length > 0 &&
          ids.length <= 20 &&
          ids.every((id) => typeof id === "string") &&
          typeof mentor === "string",
        400,
        "VALIDATION",
        "Choose a faculty mentor and up to 20 students.",
      );
      assert(
        await stmt(
          "SELECT 1 FROM workflow_staff f JOIN college_memberships c ON c.college_id=f.college_id AND c.user_id=f.user_id AND c.active=1 WHERE f.college_id=? AND f.user_id=? AND f.role='faculty'"+mentorScope,
          col,
          mentor,
          ...scopeArgs,
        ).first(),
        400,
        "VALIDATION",
        "Choose an active faculty mentor.",
      );
      const time = new Date().toISOString(),
        writes = [];
      for (const id of new Set(ids)) {
        const row = await stmt(
          "SELECT m.mentor_id,m.usn " + member + " AND c.user_id=?"+studentScope,
          col,
          id,
          ...scopeArgs,
        ).first<{ mentor_id: string | null; usn: string | null }>();
        assert(row, 404, "NOT_FOUND", "Student unavailable.");
        if (row.mentor_id === mentor) continue;
        writes.push(
          stmt(
            "UPDATE mentor_assignments SET to_date=? WHERE college_id=? AND student_id=? AND mentor_id=? AND to_date IS NULL",
            time,
            col,
            id,
            row.mentor_id ?? "",
          ),
          stmt(
            "INSERT INTO mentor_assignments VALUES(?,?,?,?,?,?,NULL,?)",
            crypto.randomUUID(),
            col,
            id,
            mentor,
            me,
            time,
            row.usn ?? "",
          ),
        );
      }
      if (writes.length) await db.batch(writes);
      return { saved: true };
    }
    const mentors = (
      await stmt(
        "SELECT f.user_id AS id,u.name FROM workflow_staff f JOIN users u ON u.id=f.user_id JOIN college_memberships c ON c.college_id=f.college_id AND c.user_id=f.user_id WHERE f.college_id=? AND f.role='faculty' AND c.active=1 AND f.user_id>?"+mentorScope+" ORDER BY f.user_id LIMIT 21",
        col,
        q.get("mentorAfter") ?? "",
        ...scopeArgs,
      ).all()
    ).results;
    const students = (
      await stmt(
        "SELECT c.user_id AS id,u.name,m.mentor_id AS mentor " +
          member +
          (q.get("assigned") === "1"
            ? " AND m.id IS NOT NULL"
            : " AND m.id IS NULL") +
          " AND c.user_id>?"+studentScope+" ORDER BY c.user_id LIMIT 21",
        col,
        after,
        ...scopeArgs,
      ).all()
    ).results;
    return {
      mentors: mentors.slice(0, 20),
      mentorNext: mentors.length > 20 ? mentors[19].id : null,
      students: students.slice(0, 20),
      next: students.length > 20 ? students[19].id : null,
    };
  }
  const id = q.get("student") || me;
  const mentor = await stmt(
    "SELECT m.mentor_id AS id,u.name,m.usn FROM mentor_assignments m JOIN users u ON u.id=m.mentor_id WHERE college_id=? AND student_id=? AND to_date IS NULL",
    col,
    id,
  ).first<{ id: string; name: string; usn: string }>();
  const consent =
    "SELECT l.shared FROM record_sharing s JOIN record_consent_log l ON l.id=s.consent_id WHERE s.college_id=? AND s.student_id=? AND s.club_id=?";
  if (op === "consent") {
    assert(
      id === me && !staff,
      403,
      "PERMISSION",
      "Only the student may change sharing.",
    );
    if (body) {
      const club = body.club;
      assert(
        typeof club === "string" &&
          typeof body.shared === "boolean" &&
          (await stmt(
            "SELECT 1 FROM clubs WHERE college_id=? AND id=?",
            col,
            club,
          ).first()),
        400,
        "VALIDATION",
        "Choose a club in your college.",
      );
      const consentId = crypto.randomUUID();
      await db.batch([
        stmt(
          "INSERT INTO record_consent_log VALUES(?,?,?,?,?,?)",
          consentId,
          col,
          me,
          club,
          Number(body.shared),
          new Date().toISOString(),
        ),
        stmt(
          "INSERT INTO record_sharing VALUES(?,?,?,?) ON CONFLICT(college_id,student_id,club_id) DO UPDATE SET consent_id=excluded.consent_id",
          col,
          me,
          club,
          consentId,
        ),
      ]);
      return { saved: true };
    }
    return {
      shared: !!(
        await stmt(consent, col, me, q.get("club") ?? "").first<{
          shared: number;
        }>()
      )?.shared,
    };
  }
  if (op === "department") {
    assert(
      staff?.role === "hod",
      403,
      "PERMISSION",
      "Department head required.",
    );
    const assigned = JSON.parse(staff.departments) as string[];
    const deps = a.externalStaffOnly ? departmentScopeNames(col,assigned) : assigned;
    return {
      students: deps.length
        ? (
            await stmt(
              "SELECT count(*) AS n FROM member_profiles p JOIN college_memberships c ON c.user_id=p.user_id AND c.college_id=p.college_id AND c.active=1 WHERE p.college_id=? AND p.department IN(" +
                deps.map(() => "?").join(",") +
                ") AND NOT EXISTS(SELECT 1 FROM workflow_staff f WHERE f.college_id=p.college_id AND f.user_id=p.user_id)",
              col,
              ...deps,
            ).first<{ n: number }>()
          )?.n
        : 0,
      hours: 0,
    };
  }
  const sources = activitySources(false);
  if (op === "roster") {
    assert(
      staff?.role === "faculty",
      403,
      "PERMISSION",
      "Assigned mentor required.",
    );
    const filter = q.get("filter"),
      search = "%" + (q.get("search") ?? "").toLowerCase() + "%";
    const sql = `SELECT m.student_id AS id,u.name,m.usn,(SELECT count(DISTINCT event_id) FROM (${activitySources(true)} ) AS contributions) AS events FROM mentor_assignments m JOIN users u ON u.id=m.student_id JOIN college_memberships c ON c.college_id=m.college_id AND c.user_id=m.student_id AND c.active=1 WHERE m.college_id=? AND m.mentor_id=? AND m.to_date IS NULL`;
    const where =
      filter === "Active"
        ? " AND events>0"
        : filter === "No activity"
          ? " AND events=0"
          : filter === "To confirm"
            ? " AND 1=0"
            : "";
    const rows = (
      await stmt(
        "SELECT * FROM (" +
          sql +
          ") AS roster WHERE id>? AND (lower(name) LIKE ? OR lower(usn) LIKE ?)" +
          where +
          " ORDER BY id LIMIT 21",
        col,
        me,
        after,
        search,
        search,
      ).all()
    ).results;
    const counts = await stmt(
      "SELECT count(*) AS n,count(CASE WHEN events>0 THEN 1 END) AS active FROM (" +
        sql +
        ") AS roster",
      col,
      me,
    ).first<{ n: number; active: number }>();
    return {
      rows: rows.slice(0, 20),
      next: rows.length > 20 ? rows[19].id : null,
      total: counts?.n ?? 0,
      counts: {
        All: counts?.n ?? 0,
        Active: counts?.active ?? 0,
        "No activity": (counts?.n ?? 0) - (counts?.active ?? 0),
        "To confirm": 0,
      },
      pending: 0,
    };
  }
  assert(
    op === "record" && !body,
    404,
    "NOT_FOUND",
    "Record route unavailable.",
  );
  if (id !== me && !(staff?.role === "faculty" && mentor?.id === me)) {
    const club = q.get("club") ?? "";
    assert(
      !staff &&
        (await stmt(
          "SELECT 1 FROM club_memberships WHERE college_id=? AND user_id=? AND club_id=? AND role='lead'",
          col,
          me,
          club,
        ).first()) &&
        (await stmt(consent, col, id, club).first<{ shared: number }>())
          ?.shared,
      403,
      "PERMISSION",
      "This record is private.",
    );
  }
  const student = await stmt(
    "SELECT u.name,c.year,p.department FROM users u JOIN college_memberships c ON c.user_id=u.id LEFT JOIN member_profiles p ON p.user_id=c.user_id AND p.college_id=c.college_id WHERE c.college_id=? AND c.user_id=? AND c.active=1",
    col,
    id,
  ).first();
  assert(student, 404, "NOT_FOUND", "Student unavailable.");
  const vals = [col, id, col, id, col, id],
    kind = q.get("filter") || "All",
    semester = q.get("semester") || "";
  const {profile:{semesters}}=await readCollegeProfile(db,col);
  const selectedSemester=semesters.find(s=>s.id===semester);
  assert(!semester||selectedSemester,400,"VALIDATION","Choose a configured college semester.");
  const summary =
    "SELECT DISTINCT event_id,kind,status,json_extract(data,'$.title') AS title,COALESCE(json_extract(data,'$.details.eventDate'),'') AS day FROM (" +
    sources +
    ") AS source";
  const cursor = after ? after.split("|") : ["~", "~", "~"];
  assert(cursor.length === 3, 400, "VALIDATION", "Invalid activity cursor.");
  const rows = (
    await stmt(
      "SELECT * FROM (" +
        summary +
        ") AS record WHERE (day,event_id,kind) < (?,?,?) AND (?='All' OR kind=?) AND (?='' OR (day>=? AND day<=?)) ORDER BY day DESC,event_id DESC,kind DESC LIMIT 21",
      ...vals,
      ...cursor,
      kind,
      kind,
      semester,
      selectedSemester?.start??"",
      selectedSemester?.end??"",
    ).all()
  ).results;
  const count = await stmt(
    "SELECT count(DISTINCT event_id) AS n FROM (" + sources + ") AS ev",
    ...vals,
  ).first<{ n: number }>();
  const last = rows[19];
  const ownProfile = productionStudentProfile && id === me && !staff
    ? await stmt(`SELECT r.usn,r.phone,CASE WHEN s.role='faculty' AND m.active=1 THEN u.name END AS requestedMentor
        FROM student_registration r
        LEFT JOIN workflow_staff s ON s.college_id=r.college_id AND s.user_id=r.requested_mentor_id
        LEFT JOIN college_memberships m ON m.college_id=r.college_id AND m.user_id=r.requested_mentor_id
        LEFT JOIN users u ON u.id=r.requested_mentor_id
        WHERE r.college_id=? AND r.user_id=?`,col,id).first<{usn:string;phone:string;requestedMentor:string|null}>()
    : null;
  return {
    id,
    name: student.name,
    department: student.department ?? "",
    year: student.year,
    usn: ownProfile?.usn ?? mentor?.usn ?? "",
    ...(productionStudentProfile && id === me && !staff ? {
      studentProfile: {email:a.email,phone:ownProfile?.phone ?? "",requestedMentor:ownProfile?.requestedMentor ?? null},
    } : {}),
    mentor: mentor?.name ?? "",
    events: count?.n ?? 0,
    minutes: 0,
    points: 0,
    semesters:semesters.map(s=>({id:s.id,name:s.name})),
    rows: rows.slice(0, pageSize),
    next:
      rows.length > 20 ? [last.day, last.event_id, last.kind].join("|") : null,
  };
}

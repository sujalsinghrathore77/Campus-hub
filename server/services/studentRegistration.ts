import { assert, HttpError } from "../http/errors";
import type { Account, Database } from "../types";
import { readCollegeProfile } from "./adminProfile";

export async function privilegedWorkspace(db: Database, a: Account) {
  const staff = await db.prepare("SELECT role FROM workflow_staff WHERE college_id=? AND user_id=?")
    .bind(a.collegeId,a.id).first<{role:string}>();
  if (staff) return staff.role === "super-admin" ? "/admin/" :
    staff.role === "resource-admin" ? "/workflow/calendar" : "/workflow/queue";
  const lead = await db.prepare("SELECT 1 FROM club_memberships WHERE college_id=? AND user_id=? AND role='lead' LIMIT 1")
    .bind(a.collegeId,a.id).first();
  return lead ? "/club/overview" : null;
}

export async function studentRegistration(db: Database, a: Account, body?: unknown) {
  assert(!await privilegedWorkspace(db,a),403,"PERMISSION","Student profile editing is for student accounts.");
  const {profile:{departments}} = await readCollegeProfile(db,a.collegeId);
  const mentors = (await db.prepare(`SELECT u.id,u.name FROM workflow_staff s
    JOIN college_memberships m ON m.college_id=s.college_id AND m.user_id=s.user_id AND m.active=1
    JOIN users u ON u.id=m.user_id WHERE s.college_id=? AND s.role='faculty'
    AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=u.id) ORDER BY u.name,u.id`)
    .bind(a.collegeId).all<{id:string;name:string}>()).results;

  if (body === undefined) {
    const current = await db.prepare(`SELECT u.name,m.year,p.department,r.usn,r.phone,r.requested_mentor_id AS mentor
      FROM college_memberships m JOIN users u ON u.id=m.user_id
      LEFT JOIN member_profiles p USING(college_id,user_id)
      LEFT JOIN student_registration r USING(college_id,user_id)
      WHERE m.college_id=? AND m.user_id=?`).bind(a.collegeId,a.id).first<{
        name:string;year:number;department:string|null;usn:string|null;phone:string|null;mentor:string|null;
      }>();
    return {current, email:a.email, departments, mentors};
  }

  const fields = ["name","usn","phone","department","year","mentor"];
  assert(body && typeof body==="object" && !Array.isArray(body) &&
    Object.keys(body).length===fields.length && Object.keys(body).every(key=>fields.includes(key)),
    400,"VALIDATION","Enter only the student profile fields.");
  const values = body as Record<string,unknown>;
  const text = (key:string) => typeof values[key]==="string" ? values[key].trim() : "";
  const name=text("name"), usn=text("usn").toUpperCase(), phone=text("phone").replace(/[ ()-]/g,""),
    department=text("department"), year=values.year, mentor=text("mentor");
  assert(name.length>=2 && name.length<=120 && /\p{L}/u.test(name) && !/[\p{Cc}\p{Cf}]/u.test(name),400,"NAME","Enter your full name.");
  assert(/^[A-Z0-9]{5,20}$/.test(usn),400,"USN","Enter a USN with 5–20 letters and numbers.");
  assert(/^\+?[1-9]\d{9,14}$/.test(phone),400,"PHONE","Enter a valid phone number with 10–15 digits.");
  assert(departments.includes(department),400,"DEPARTMENT","Choose a configured college department.");
  assert(typeof year==="number" && Number.isInteger(year) && year>=1 && year<=8,400,"YEAR","Choose a year of study from 1 to 8.");
  assert(values.mentor==="" || mentors.some(choice=>choice.id===mentor),400,"MENTOR","Choose a listed mentor or Not assigned yet.");

  const member = "SELECT 1 FROM college_memberships WHERE college_id=? AND user_id=? AND active=1";
  try {
    const [saved] = await db.batch([
      db.prepare(`INSERT INTO student_registration(college_id,user_id,usn,phone,requested_mentor_id)
        SELECT ?,?,?,?,? WHERE EXISTS (${member})
        ON CONFLICT(college_id,user_id) DO UPDATE SET usn=excluded.usn,phone=excluded.phone,requested_mentor_id=excluded.requested_mentor_id`)
        .bind(a.collegeId,a.id,usn,phone,mentor||null,a.collegeId,a.id),
      db.prepare(`INSERT INTO member_profiles(college_id,user_id,department)
        SELECT ?,?,? WHERE EXISTS (${member}) ON CONFLICT(college_id,user_id) DO UPDATE SET department=excluded.department`)
        .bind(a.collegeId,a.id,department,a.collegeId,a.id),
      db.prepare("UPDATE college_memberships SET year=? WHERE college_id=? AND user_id=? AND active=1")
        .bind(year,a.collegeId,a.id),
      db.prepare(`UPDATE users SET name=? WHERE id=? AND EXISTS (${member})`)
        .bind(name,a.id,a.collegeId,a.id),
    ]);
    assert(saved.meta?.changes,403,"PERMISSION","Your college access is no longer active.");
  } catch (error) {
    if (await db.prepare("SELECT 1 FROM student_registration WHERE college_id=? AND usn=? AND user_id<>?")
      .bind(a.collegeId,usn,a.id).first()) {
      throw new HttpError(409,"USN_IN_USE","That USN is already registered. Check it or contact your college organiser.");
    }
    throw error;
  }
  return {saved:true};
}

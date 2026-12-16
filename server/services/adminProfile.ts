import type { CollegeProfile } from "../../src/services/account/contracts";
import type { Database, Account } from "../types";
import { assert } from "../http/errors";
export async function readCollegeProfile(db: Database, college: string) {
  const saved = await db
    .prepare(
      "SELECT c.name,p.data,p.updated_at,u.name actor FROM colleges c LEFT JOIN admin_college_profile p ON p.college_id=c.id LEFT JOIN users u ON u.id=p.updated_by WHERE c.id=?",
    )
    .bind(college)
    .first();

  return {
    profile: saved?.data
      ? (JSON.parse(String(saved.data)) as CollegeProfile)
      : {
          name: String(saved?.name || ""),
          shortName: "",
          departments: [],
          semesters: [],
          horizonDays: 90,
          maximumRequestMinutes: 1440,
        },
    updatedAt: saved?.updated_at ? String(saved.updated_at) : null,
    updatedBy: saved?.actor ? String(saved.actor) : null,
  };
}
export function profileWrites(db: Database, a: Account, p: CollegeProfile) {
  const validText = (v: unknown, max = 120) =>
    typeof v === "string" && v.trim().length > 0 && v.length <= max;
  assert(
    p && validText(p.name) && validText(p.shortName, 30),
    400,
    "VALIDATION",
    "Enter college name and short name.",
  );
  assert(
    Array.isArray(p.departments) &&
      p.departments.length <= 100 &&
      p.departments.every((d) => validText(d, 80)) &&
      new Set(p.departments.map((d) => d.toLowerCase())).size ===
        p.departments.length,
    400,
    "VALIDATION",
    "Use distinct departments (up to 100).",
  );
  assert(
    Number.isInteger(p.horizonDays) &&
      p.horizonDays >= 1 &&
      p.horizonDays <= 90 &&
      Number.isInteger(p.maximumRequestMinutes) &&
      p.maximumRequestMinutes >= 30 &&
      p.maximumRequestMinutes <= 1440,
    400,
    "VALIDATION",
    "Horizon must be 1–90 days; maximum length 30–1440 minutes.",
  );
  const validDate = (v: string) =>
    typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().slice(0, 10) === v;
  assert(
    Array.isArray(p.semesters) &&
      p.semesters.length <= 40 &&
      p.semesters.every(
        (s) =>
          s &&
          typeof s.id === "string" &&
          /^[\w-]{1,80}$/.test(s.id) &&
          validText(s.name, 80) &&
          validDate(s.start) &&
          validDate(s.end) &&
          s.end >= s.start,
      ) &&
      new Set(p.semesters.map((s) => s.id)).size === p.semesters.length,
    400,
    "VALIDATION",
    "Check semester names, IDs and dates (up to 40).",
  );
  const stmt = (sql: string, ...values: unknown[]) =>
    db.prepare(sql).bind(...values);
  return [
    stmt("UPDATE colleges SET name=? WHERE id=?", p.name.trim(), a.collegeId),
    stmt(
      "INSERT INTO admin_college_profile VALUES(?,?,?,?) ON CONFLICT(college_id) DO UPDATE SET data=excluded.data,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
      a.collegeId,
      JSON.stringify(p),
      a.id,
      new Date().toISOString(),
    ),
  ];
}
export async function validateResourceRules(
  db: Database,
  a: Account,
  input: { venueId: string; date: string; start: number; end: number },
) {
  const config = await db
    .prepare(
      "SELECT r.archived,r.minimum_minutes,r.maximum_minutes,r.advance_minutes,c.version FROM admin_resources r LEFT JOIN workflow_chains c ON c.college_id=r.college_id AND c.venue_id=r.venue_id WHERE r.college_id=? AND r.venue_id=?",
    )
    .bind(a.collegeId, input.venueId)
    .first();
  const { profile } = await readCollegeProfile(db, a.collegeId);
  assert(
    !config?.archived,
    409,
    "RESOURCE_ARCHIVED",
    "This resource is archived.",
  );
  assert(
    !config || config.version,
    409,
    "CONFIGURATION",
    "Configure a venue approval chain first.",
  );
  const duration = (input.end - input.start) * 60;
  assert(
    duration >= Number(config?.minimum_minutes ?? 30) &&
      duration <=
        Math.min(
          profile.maximumRequestMinutes,
          Number(config?.maximum_minutes ?? 1440),
        ),
    400,
    "VALIDATION",
    "Requested length is outside the resource booking rules.",
  );
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10),
    days = (Date.parse(input.date) - Date.parse(today)) / 86400000;
  assert(
    days >= 0 && days <= profile.horizonDays,
    400,
    "VALIDATION",
    "Choose a date within the college booking horizon.",
  );
  assert(
    Date.parse(input.date + "T00:00:00+05:30") + input.start * 3600000 >=
      Date.now() + Number(config?.advance_minutes ?? 0) * 60000,
    400,
    "VALIDATION",
    "This venue requires more advance notice.",
  );
  const venue = await db
    .prepare("SELECT data FROM venue_resources WHERE college_id=? AND id=?")
    .bind(a.collegeId, input.venueId)
    .first();
  assert(
    venue && JSON.parse(String(venue.data)).category !== "Sports",
    400,
    "VALIDATION",
    "Slot-based sports booking is coming soon.",
  );
}

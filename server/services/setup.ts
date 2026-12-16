import type { Database } from "../types";
import { assert } from "../http/errors";
/** Deployment configuration only. No public endpoint accepts these assignments. */
export async function controlledSetup(db: Database, raw: string | undefined) {
  if (!raw) return;
  let config: {
    collegeId: string;
    assignments?: {
      userId: string;
      email: string;
      clubId: string;
      role: "lead" | "member" | null;
    }[];
    venues?: {
      id: string;
      name: string;
      capacity: number;
      location: string;
      category: "Halls" | "Sports" | "Labs";
      opens: number;
      closes: number;
      increment: number;
      approvals: string[];
    }[];
  };
  try {
    config = JSON.parse(raw);
  } catch {
    assert(
      false,
      503,
      "CONFIGURATION",
      "Server-side college setup is invalid.",
    );
  }
  assert(
    typeof config!.collegeId === "string" &&
      Array.isArray(config!.assignments ?? []) &&
      Array.isArray(config!.venues ?? []),
    503,
    "CONFIGURATION",
    "Server-side college setup is invalid.",
  );
  const managed=await db.prepare("SELECT 1 FROM admin_revisions WHERE college_id=?").bind(config!.collegeId).first();
  for (const a of managed?[]:config!.assignments ?? []) {
    assert(
      typeof a.userId === "string" &&
        typeof a.email === "string" &&
        typeof a.clubId === "string" &&
        [null, "lead", "member"].includes(a.role),
      503,
      "CONFIGURATION",
      "A controlled role assignment is invalid.",
    );
    const user = await db
      .prepare(
        "SELECT 1 FROM users u JOIN college_memberships m ON m.user_id=u.id WHERE u.id=? AND u.email=? AND m.college_id=? AND m.active=1",
      )
      .bind(a.userId, a.email.toLowerCase(), config!.collegeId)
      .first();
    // Never create users, accounts or college membership from an assignment.
    if (!user) continue;
    const club = await db
      .prepare("SELECT 1 FROM clubs WHERE college_id=? AND id=?")
      .bind(config!.collegeId, a.clubId)
      .first();
    assert(club, 503, "CONFIGURATION", "A configured club is unavailable.");
    if (a.role === null)
      await db
        .prepare(
          "DELETE FROM club_memberships WHERE college_id=? AND user_id=? AND club_id=?",
        )
        .bind(config!.collegeId, a.userId, a.clubId)
        .run();
    else
      await db
        .prepare(
          "INSERT INTO club_memberships(college_id,id,club_id,user_id,role) VALUES(?,?,?,?,?) ON CONFLICT(college_id,club_id,user_id) DO UPDATE SET role=excluded.role WHERE club_memberships.role!=excluded.role",
        )
        .bind(
          config!.collegeId,
          crypto.randomUUID(),
          a.clubId,
          a.userId,
          a.role,
        )
        .run();
  }
  for (const v of config!.venues ?? []) {
    assert(
      /^[\w-]{1,100}$/.test(v.id) &&
        typeof v.name === "string" &&
        v.name.length > 0 &&
        v.name.length <= 120 &&
        Number.isInteger(v.capacity) &&
        v.capacity > 0 &&
        ["Halls", "Sports", "Labs"].includes(v.category) &&
        typeof v.location === "string" &&
        Number.isFinite(v.opens) &&
        Number.isFinite(v.closes) &&
        v.opens >= 0 &&
        v.closes <= 24 &&
        v.closes > v.opens &&
        [0.25, 0.5, 1].includes(v.increment) &&
        Array.isArray(v.approvals) &&
        v.approvals.length > 0 &&
        v.approvals.every(
          (x) => typeof x === "string" && x.length > 0 && x.length <= 100,
        ),
      503,
      "CONFIGURATION",
      "A venue has invalid hours, capacity or approval configuration.",
    );
    const data = JSON.stringify({
      ...v,
      availability: "Check dates",
      tone: "green",
    });
    await db
      .prepare(
        "INSERT INTO venue_resources(college_id,id,name,data,opens_minutes,closes_minutes,increment_minutes,approval_chain) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(college_id,id) DO UPDATE SET name=excluded.name,data=excluded.data,opens_minutes=excluded.opens_minutes,closes_minutes=excluded.closes_minutes,increment_minutes=excluded.increment_minutes,approval_chain=excluded.approval_chain WHERE venue_resources.data!=excluded.data AND NOT EXISTS(SELECT 1 FROM admin_resources ar WHERE ar.college_id=venue_resources.college_id AND ar.venue_id=venue_resources.id)",
      )
      .bind(
        config!.collegeId,
        v.id,
        v.name,
        data,
        v.opens * 60,
        v.closes * 60,
        v.increment * 60,
        JSON.stringify(v.approvals),
      )
      .run();
  }
}

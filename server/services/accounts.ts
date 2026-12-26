import {restrictAnnouncementNotices} from "./postAudience";
import {readCollegeProfile,profileWrites} from "./adminProfile";
import type { Account, Database, Env, Identity, Statement } from "../types";
import { assert, HttpError } from "../http/errors";
import { enqueueAdministrationNotice } from "../jobs/administrationNotices";
import type {
  AccountProfile,
  NoticeItem,
  NoticePage,
  CollegeSettings,
  AdminPage,
  AdminCommand,
  DeletionResult,
} from "../../src/services/account/contracts";
type Row = Record<string, any>;
const one = (db: Database, sql: string, ...v: unknown[]) =>
  db
    .prepare(sql)
    .bind(...v)
    .first<Row>();
const all = async (db: Database, sql: string, ...v: unknown[]) =>
  (
    await db
      .prepare(sql)
      .bind(...v)
      .all<Row>()
  ).results;
const stamp = () => new Date().toISOString();
export async function activeAccount(db: Database, a: Account) {
  assert(
    await one(
      db,
      "SELECT 1 FROM college_memberships m WHERE m.college_id=? AND m.user_id=? AND m.active=1 AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=m.user_id)",
      a.collegeId,
      a.id,
    ),
    403,
    "PERMISSION",
    "Your college access is no longer active.",
  );
}
export async function superAdmin(db: Database, a: Account) {
  await activeAccount(db, a);
  assert(
    await one(
      db,
      "SELECT 1 FROM workflow_staff WHERE college_id=? AND user_id=? AND role='super-admin'",
      a.collegeId,
      a.id,
    ),
    403,
    "PERMISSION",
    "Only your college super admin can make this change.",
  );
}
export async function accountProfile(
  db: Database,
  a: Account,
  env: Env = {},
): Promise<AccountProfile> {
  await activeAccount(db, a);
  const graceHours = Number(env.CAMPUS_ACCOUNT_DELETION_GRACE_HOURS ?? 24);
  assert(
    Number.isInteger(graceHours) && graceHours >= 0 && graceHours <= 72,
    503,
    "CONFIGURATION",
    "The account deletion grace period needs operator review.",
  );
  const r = await one(
    db,
    "SELECT u.id,u.name,u.email,m.year,COALESCE(p.department,'') department,s.role FROM users u JOIN college_memberships m ON m.user_id=u.id AND m.college_id=? LEFT JOIN member_profiles p ON p.college_id=m.college_id AND p.user_id=u.id LEFT JOIN workflow_staff s ON s.college_id=m.college_id AND s.user_id=u.id WHERE u.id=?",
    a.collegeId,
    a.id,
  );
  assert(r, 404, "NOT_FOUND", "Profile unavailable.");
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    department: r.department,
    year: Number(r.year),
    college: a.collegeName,
    staffRole: r.role ?? null,
    deletionGraceHours: graceHours,
    hours: 0,
    points: 0,
    certificates: [],
  };
}
export async function collegeSettings(
  db: Database,
  college: string,
): Promise<CollegeSettings> {
  const r = await one(
      db,
      "SELECT * FROM college_settings WHERE college_id=?",
      college,
    ),
    domains = await all(
      db,
      "SELECT domain FROM college_domains WHERE college_id=? ORDER BY domain LIMIT 21",
      college,
    );
  assert(
    domains.length <= 20,
    503,
    "CONFIGURATION",
    "Review the permitted college domains.",
  );
  return {
    ...await readCollegeProfile(db,college),
    revision: Number(r?.revision ?? 0),
    domains: domains.map((x) => x.domain),
    expiryDays: Number(r?.expiry_days ?? 3),
    reminderMinutes: r ? JSON.parse(r.reminder_minutes) : [60, 15],
  };
}
export async function workflowSettingsEnv(
  db: Database,
  a: Account,
  env: Env,
): Promise<Env> {
  const r = await one(
    db,
    "SELECT expiry_days,reminder_minutes,legacy_reminder_minutes FROM college_settings WHERE college_id=?",
    a.collegeId,
  );
  return r
    ? {
        ...env,
        HOLD_TTL_MINUTES: String(Number(r.expiry_days) * 1440),
        BOOKING_REMINDER_MINUTES: r.reminder_minutes,
        BOOKING_LEGACY_REMINDER_MINUTES: r.legacy_reminder_minutes,
      }
    : env;
}
const token = (value: string) => {
  if (!value) return ["", ""];
  try {
    const x = JSON.parse(value);
    assert(
      Array.isArray(x) &&
        x.length === 2 &&
        x.every((y) => typeof y === "string" && y.length <= 300),
      400,
      "CURSOR",
      "Refresh this list and try again.",
    );
    return x as string[];
  } catch {
    throw new HttpError(400, "CURSOR", "Refresh this list and try again.");
  }
};
export async function noticePage(
  db: Database,
  a: Account,
  params: URLSearchParams,
): Promise<NoticePage> {
  await activeAccount(db, a);
  const [time, id] = token(params.get("cursor") ?? ""),
    limit = 20;
  const query = (
    table: string,
    kind: string,
    access: string,
    values: unknown[],
  ) =>
    all(
      db,
      `SELECT id,created_at,data FROM ${table} WHERE college_id=? AND ${access} AND(?='' OR created_at<? OR(created_at=? AND ?||id>?)) ORDER BY created_at DESC,id LIMIT 21`,
      a.collegeId,
      ...values,
      time,
      time,
      time,
      kind + ":",
      id,
    );
  const [events, system, bookings] = await Promise.all([
    query("notifications", "event", `user_id=? AND ${restrictAnnouncementNotices("notifications")} AND NOT EXISTS(SELECT 1 FROM questions q WHERE q.college_id=notifications.college_id AND q.id=json_extract(notifications.data,'$.questionId') AND json_extract(q.data,'$.adminRemovalReason') IS NOT NULL)`, [a.id]),
    query("system_notifications", "system", "user_id=?", [a.id]),
    query(
      "booking_notices",
      "booking",
      "EXISTS(SELECT 1 FROM club_memberships m WHERE m.college_id=booking_notices.college_id AND m.club_id=booking_notices.club_id AND m.user_id=? AND m.role='lead')",
      [a.id],
    ),
  ]);
  const bookingIds = bookings.map((r) => "booking:" + r.id);
  const reads = bookingIds.length
    ? await all(
        db,
        `SELECT notice_id FROM notice_reads WHERE college_id=? AND user_id=? AND notice_id IN(${bookingIds.map(() => "?").join(",")})`,
        a.collegeId,
        a.id,
        ...bookingIds,
      )
    : [];
  const map = (rows: Row[], kind: string): NoticeItem[] =>
    rows.map((r) => {
      const d = JSON.parse(r.data);
      return {
        id: kind + ":" + r.id,
        title: d.title ?? "Booking update",
        text: d.text ?? d.message ?? "",
        createdAt: r.created_at,
        read:
          kind === "booking"
            ? reads.some((x) => x.notice_id === kind + ":" + r.id)
            : !!d.read,
        href:
          (kind === "booking" || d.requestId)
            ? "/workflow/requests/" + d.requestId
            : d.eventId
              ? "/events/" + d.eventId
              : "/club",
      };
    });
  const rows = [
    ...map(events, "event"),
    ...map(system, "system"),
    ...map(bookings, "booking"),
  ].sort(
    (x, y) =>
      y.createdAt.localeCompare(x.createdAt) || x.id.localeCompare(y.id),
  );
  const items = rows.slice(0, limit);
  return {
    items,
    nextCursor:
      rows.length > limit
        ? JSON.stringify([items.at(-1)!.createdAt, items.at(-1)!.id])
        : null,
  };
}
export async function markNotice(db: Database, a: Account, id: string) {
  await activeAccount(db, a);
  assert(
    typeof id === "string" && id.length <= 300,
    400,
    "VALIDATION",
    "Choose a notification.",
  );
  const i = id.indexOf(":"),
    kind = id.slice(0, i),
    key = id.slice(i + 1);
  assert(
    ["event", "system", "booking"].includes(kind),
    400,
    "VALIDATION",
    "Choose a notification.",
  );
  if (kind === "booking") {
    assert(
      await one(
        db,
        "SELECT 1 FROM booking_notices n JOIN club_memberships m ON m.college_id=n.college_id AND m.club_id=n.club_id AND m.user_id=? AND m.role='lead' WHERE n.college_id=? AND n.id=?",
        a.id,
        a.collegeId,
        key,
      ),
      404,
      "NOT_FOUND",
      "Notification unavailable.",
    );
    await db
      .prepare(
        "INSERT INTO notice_reads(college_id,user_id,notice_id) VALUES(?,?,?) ON CONFLICT DO NOTHING",
      )
      .bind(a.collegeId, a.id, id)
      .run();
  } else {
    const table = kind === "event" ? "notifications" : "system_notifications",
      r = await one(
        db,
        `SELECT data FROM ${table} WHERE college_id=? AND user_id=? AND id=?`,
        a.collegeId,
        a.id,
        key,
      );
    assert(r, 404, "NOT_FOUND", "Notification unavailable.");
    await db
      .prepare(
        `UPDATE ${table} SET data=? WHERE college_id=? AND user_id=? AND id=?`,
      )
      .bind(
        JSON.stringify({ ...JSON.parse(r.data), read: true }),
        a.collegeId,
        a.id,
        key,
      )
      .run();
  }
  return { read: true };
}
export async function administrationPage(
  db: Database,
  a: Account,
  q: URLSearchParams,
): Promise<AdminPage> {
  await superAdmin(db, a);
  const cursor = q.get("cursor") ?? "",
    userCursor = q.get("users") ?? "",
    venueCursor = q.get("venues") ?? "";
  assert(
    [cursor, userCursor, venueCursor].every((x) => x.length <= 150),
    400,
    "CURSOR",
    "Refresh this list.",
  );
  const [clubs, users, venues, revision, settings] = await Promise.all([
    all(
      db,
      "SELECT c.id,c.name,c.verified,COALESCE(r.decision,'pending') decision,COALESCE(r.reason,'') reason,COALESCE(u.name,(SELECT cu.name FROM workflow_staff fs JOIN users cu ON cu.id=fs.user_id JOIN college_memberships cm ON cm.college_id=fs.college_id AND cm.user_id=fs.user_id AND cm.active=1 WHERE fs.college_id=c.college_id AND fs.role='faculty' AND c.id IN(SELECT j.value FROM json_each(fs.clubs) AS j) AND NOT EXISTS(SELECT 1 FROM account_deletions ad WHERE ad.user_id=fs.user_id) ORDER BY fs.user_id LIMIT 1),'Not assigned') coordinator,(SELECT count(*) FROM club_memberships m WHERE m.college_id=c.college_id AND m.club_id=c.id) members FROM clubs c LEFT JOIN club_reviews r ON r.college_id=c.college_id AND r.club_id=c.id LEFT JOIN users u ON u.id=r.coordinator_id WHERE c.college_id=? AND c.id>? ORDER BY c.id LIMIT 21",
      a.collegeId,
      cursor,
    ),
    all(
      db,
      "SELECT u.id,u.name,u.email,COALESCE(p.department,'') department,s.role,s.clubs,s.departments,s.venues FROM college_memberships m JOIN users u ON u.id=m.user_id LEFT JOIN member_profiles p ON p.college_id=m.college_id AND p.user_id=m.user_id LEFT JOIN workflow_staff s ON s.college_id=m.college_id AND s.user_id=m.user_id WHERE m.college_id=? AND m.active=1 AND u.id>? AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=u.id) ORDER BY u.id LIMIT 21",
      a.collegeId,
      userCursor,
    ),
    all(
      db,
      "SELECT id,name FROM venue_resources WHERE college_id=? AND id>? ORDER BY id LIMIT 21",
      a.collegeId,
      venueCursor,
    ),
    one(
      db,
      "SELECT revision FROM admin_revisions WHERE college_id=?",
      a.collegeId,
    ),
    collegeSettings(db, a.collegeId),
  ]);
  return {
    revision: Number(revision?.revision ?? 0),
    clubs: clubs.slice(0, 20).map((r) => ({
      ...r,
      verified: !!r.verified,
      members: Number(r.members),
    })) as AdminPage["clubs"],
    users: users.slice(0, 20).map((r) => ({
      ...r,
      role: r.role ?? null,
      clubs: JSON.parse(r.clubs ?? "[]"),
      departments: JSON.parse(r.departments ?? "[]"),
      venues: JSON.parse(r.venues ?? "[]"),
    })) as AdminPage["users"],
    venues: venues.slice(0, 20) as AdminPage["venues"],
    nextCursor: clubs.length > 20 ? clubs[19].id : null,
    nextUsers: users.length > 20 ? users[19].id : null,
    nextVenues: venues.length > 20 ? venues[19].id : null,
    settings,
  };
}
const fields: Record<string, string[]> = {
  club: ["kind", "clubId", "decision", "reason", "expectedRevision"],
  staff: [
    "kind",
    "userId",
    "role",
    "clubs",
    "departments",
    "venues",
    "reason",
    "expectedRevision",
  ],
  settings: [
    "kind",
    "domains",
    "expiryDays",
    "reminderMinutes",
    "reason",
    "expectedRevision",
  ],
};
export async function administrationCommand(
  db: Database,
  a: Account,
  c: AdminCommand,
  key: string,
  env: Env = {},
) {
  assert(
    c &&
      Object.hasOwn(fields, c.kind) &&
      Object.keys(c).filter(k=>k!=="profile").length === fields[c.kind].length &&
      Object.keys(c).every((k) => (fields[c.kind].includes(k)||(c.kind==="settings"&&k==="profile"))),
    400,
    "VALIDATION",
    "Use only the supported settings fields.",
  );
  assert(
    /^[\w-]{8,100}$/.test(key),
    400,
    "REQUEST_ID",
    "Retry with the original request.",
  );
  assert(
    typeof c.reason === "string" &&
      c.reason.trim().length >= 3 &&
      c.reason.length <= 500,
    400,
    "REASON",
    "Add a reason of 3–500 characters.",
  );
  assert(
    Number.isInteger(c.expectedRevision) && c.expectedRevision >= 0,
    400,
    "REVISION",
    "Refresh these settings.",
  );
  for (let attempt = 0; attempt < 8; attempt++) {
    await superAdmin(db, a);
    const [college, version, prior] = await Promise.all([
      one(db, "SELECT revision FROM colleges WHERE id=?", a.collegeId),
      one(
        db,
        "SELECT revision FROM admin_revisions WHERE college_id=?",
        a.collegeId,
      ),
      one(
        db,
        "SELECT fingerprint,result FROM mutations WHERE college_id=? AND user_id=? AND id=?",
        a.collegeId,
        a.id,
        key,
      ),
    ]);
    const fp = JSON.stringify(c);
    if (prior) {
      assert(
        prior.fingerprint === fp,
        409,
        "IDEMPOTENCY_CONFLICT",
        "This request key was already used.",
      );
      return JSON.parse(prior.result);
    }
    assert(
      Number(version?.revision ?? 0) === c.expectedRevision,
      409,
      "REVISION_CONFLICT",
      "Another admin changed these records. Refresh before saving.",
    );
    const revision = c.expectedRevision + 1,
      guard = crypto.randomUUID(),
      now = stamp(),
      writes: Statement[] = [
        db
          .prepare(
            "INSERT INTO transaction_guards(id,college_id,expected_revision) VALUES(?,?,?)",
          )
          .bind(guard, a.collegeId, college!.revision),
      ];
    let subject = "college";
    const priorSettings=c.kind==="settings"?await collegeSettings(db,a.collegeId):null;
    if (c.kind === "club") {
      assert(
        ["verify", "reject"].includes(c.decision) &&
          typeof c.clubId === "string",
        400,
        "VALIDATION",
        "Choose a club decision.",
      );
      assert(
        await one(
          db,
          "SELECT 1 FROM clubs WHERE college_id=? AND id=?",
          a.collegeId,
          c.clubId,
        ),
        404,
        "NOT_FOUND",
        "Club unavailable.",
      );
      subject = c.clubId;
      writes.push(
        db
          .prepare("UPDATE clubs SET verified=? WHERE college_id=? AND id=?")
          .bind(c.decision === "verify" ? 1 : 0, a.collegeId, c.clubId),
        db
          .prepare(
            "INSERT INTO club_reviews(college_id,club_id,decision,reason,revision) VALUES(?,?,?,?,?) ON CONFLICT(college_id,club_id) DO UPDATE SET decision=excluded.decision,reason=excluded.reason,revision=excluded.revision",
          )
          .bind(
            a.collegeId,
            c.clubId,
            c.decision === "verify" ? "verified" : "rejected",
            c.reason.trim(),
            revision,
          ),
        enqueueAdministrationNotice(db, {
          id: "club-review:" + a.collegeId + ":" + a.id + ":" + key,
          college: a.collegeId,
          club: c.clubId,
          title:
            c.decision === "verify"
              ? "Club verified"
              : "Club verification declined",
          message: c.reason.trim(),
        }),
      );
    } else if (c.kind === "staff") {
      subject = c.userId;
      assert(
        typeof c.userId === "string" &&
          [
            null,
            "faculty",
            "hod",
            "resource-admin",
            "department-reviewer",
            "super-admin",
          ].includes(c.role),
        400,
        "VALIDATION",
        "Choose a supported staff role.",
      );
      assert(
        await one(
          db,
          "SELECT 1 FROM college_memberships WHERE college_id=? AND user_id=? AND active=1",
          a.collegeId,
          c.userId,
        ),
        404,
        "NOT_FOUND",
        "Choose an existing signed-in member of your college.",
      );
      const previous = await one(
        db,
        "SELECT role FROM workflow_staff WHERE college_id=? AND user_id=?",
        a.collegeId,
        c.userId,
      );
      if (previous?.role === "super-admin" && c.role !== "super-admin") {
        const count = await one(
          db,
          "SELECT count(*) n FROM workflow_staff s JOIN college_memberships m ON m.college_id=s.college_id AND m.user_id=s.user_id WHERE s.college_id=? AND s.role='super-admin' AND m.active=1",
          a.collegeId,
        );
        assert(
          Number(count!.n) > 1,
          409,
          "LAST_ADMIN",
          "Assign another super admin before removing the last one.",
        );
        const configured = await one(
          db,
          "SELECT 1 FROM college_settings WHERE college_id=?",
          a.collegeId,
        );
        if (configured)
          assert(
            await one(
              db,
              "SELECT 1 FROM workflow_staff s JOIN users u ON u.id=s.user_id JOIN college_memberships m ON m.college_id=s.college_id AND m.user_id=s.user_id AND m.active=1 JOIN college_domains d ON d.college_id=s.college_id WHERE s.college_id=? AND s.user_id<>? AND s.role='super-admin' AND LOWER(u.email) LIKE '%@'||d.domain LIMIT 1",
              a.collegeId,
              c.userId,
            ),
            409,
            "LAST_ADMIN_DOMAIN",
            "Keep an allowed account for at least one active super admin.",
          );
      }
      for (const values of [c.clubs, c.departments, c.venues])
        assert(
          Array.isArray(values) &&
            values.length <= 20 &&
            values.every(
              (x) => typeof x === "string" && x.length > 0 && x.length <= 100,
            ) &&
            new Set(values).size === values.length,
          400,
          "VALIDATION",
          "Choose up to 20 distinct scope values.",
        );
      for (const [table, ids] of [
        ["clubs", c.clubs],
        ["venue_resources", c.venues],
      ] as const)
        for (const id of ids)
          assert(
            await one(
              db,
              `SELECT 1 FROM ${table} WHERE college_id=? AND id=?`,
              a.collegeId,
              id,
            ),
            400,
            "SCOPE",
            "That assignment is outside your college.",
          );
      if (c.role === "faculty")
        assert(
          c.clubs.length + c.departments.length + c.venues.length > 0,
          400,
          "SCOPE",
          "Choose a club, department or venue.",
        );
      if (c.role === "hod" || c.role === "department-reviewer")
        assert(c.departments.length > 0, 400, "SCOPE", "Choose a department.");
      if (c.role === "resource-admin")
        assert(c.venues.length > 0, 400, "SCOPE", "Choose at least one venue.");
      if (c.role)
        writes.push(
          db
            .prepare(
              "INSERT INTO workflow_staff(college_id,user_id,role,departments,venues,clubs) VALUES(?,?,?,?,?,?) ON CONFLICT(college_id,user_id) DO UPDATE SET role=excluded.role,departments=excluded.departments,venues=excluded.venues,clubs=excluded.clubs",
            )
            .bind(
              a.collegeId,
              c.userId,
              c.role,
              JSON.stringify(c.departments),
              JSON.stringify(c.venues),
              JSON.stringify(c.clubs),
            ),
        );
      else
        writes.push(
          db
            .prepare(
              "DELETE FROM workflow_staff WHERE college_id=? AND user_id=?",
            )
            .bind(a.collegeId, c.userId),
        );
    } else {
      if(c.profile) writes.push(...profileWrites(db,a,c.profile));
      let legacyPolicy: unknown;
      try {
        legacyPolicy = JSON.parse(env.BOOKING_REMINDER_MINUTES ?? "[60,15]");
      } catch {
        throw new HttpError(
          503,
          "CONFIGURATION",
          "The existing reminder policy needs operator review.",
        );
      }
      assert(
        Array.isArray(legacyPolicy) &&
          legacyPolicy.length <= 5 &&
          legacyPolicy.every((n) => Number.isInteger(n) && n > 0 && n <= 10080),
        503,
        "CONFIGURATION",
        "The existing reminder policy needs operator review.",
      );
      assert(
        Array.isArray(c.domains) &&
          c.domains.length > 0 &&
          c.domains.length <= 20 &&
          c.domains.every(
            (d) =>
              typeof d === "string" &&
              d.length <= 253 &&
              d.split(".").every((label) => label.length <= 63) &&
              /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(d),
          ) &&
          new Set(c.domains).size === c.domains.length,
        400,
        "DOMAINS",
        "Enter valid lowercase college email domains, without @ or wildcards.",
      );
      assert(
        Number.isInteger(c.expiryDays) &&
          c.expiryDays >= 1 &&
          c.expiryDays <= 7,
        400,
        "VALIDATION",
        "Request expiry must be 1–7 days.",
      );
      assert(
        Array.isArray(c.reminderMinutes) &&
          c.reminderMinutes.length >= 1 &&
          c.reminderMinutes.length <= 5 &&
          c.reminderMinutes.every(
            (n) => Number.isInteger(n) && n >= 1 && n < c.expiryDays * 1440,
          ) &&
          new Set(c.reminderMinutes).size === c.reminderMinutes.length,
        400,
        "VALIDATION",
        "Choose 1–5 distinct reminder times before expiry.",
      );
      const admins = await one(
        db,
        `SELECT 1 FROM workflow_staff s JOIN users u ON u.id=s.user_id JOIN college_memberships m ON m.college_id=s.college_id AND m.user_id=s.user_id WHERE s.college_id=? AND s.role='super-admin' AND m.active=1 AND (${c.domains.map(() => "LOWER(u.email) LIKE ?").join(" OR ")}) LIMIT 1`,
        a.collegeId,
        ...c.domains.map((d) => "%@" + d),
      );
      // Production checks verified existing staff directly. Keep the domain
      // guard on changes to the allowlist, but let those admins edit metadata.
      const sameDomains = env.productionInviteRequired && priorSettings?.domains.length === c.domains.length &&
        c.domains.every(domain => priorSettings.domains.includes(domain));
      assert(
        admins || sameDomains,
        409,
        "LAST_ADMIN_DOMAIN",
        "Keep an allowed domain for at least one active super admin.",
      );
      writes.push(
        db
          .prepare("DELETE FROM college_domains WHERE college_id=?")
          .bind(a.collegeId),
        ...c.domains.map((d) =>
          db
            .prepare(
              "INSERT INTO college_domains(college_id,domain) VALUES(?,?)",
            )
            .bind(a.collegeId, d),
        ),
        db
          .prepare(
            "INSERT INTO college_settings(college_id,revision,expiry_days,reminder_minutes,legacy_reminder_minutes,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(college_id) DO UPDATE SET revision=excluded.revision,expiry_days=excluded.expiry_days,reminder_minutes=excluded.reminder_minutes,updated_at=excluded.updated_at",
          )
          .bind(
            a.collegeId,
            revision,
            c.expiryDays,
            JSON.stringify(c.reminderMinutes),
            env.BOOKING_REMINDER_MINUTES ?? "[60,15]",
            now,
          ),
      );
    }
    const result = { id: subject, status: "saved", revision };
    writes.push(
      db
        .prepare(
          "INSERT INTO admin_revisions(college_id,revision) VALUES(?,?) ON CONFLICT(college_id) DO UPDATE SET revision=excluded.revision",
        )
        .bind(a.collegeId, revision),
      db
        .prepare("INSERT INTO administration_audit VALUES(?,?,?,?,?,?,?,?)")
        .bind(
          a.collegeId,
          a.id + ":" + key,
          a.id,
          subject,
          c.kind,
          c.reason.trim(),
          now,
          JSON.stringify(
            c.kind === "staff"
              ? {
                  role: c.role,
                  clubs: c.clubs,
                  departments: c.departments,
                  venues: c.venues,
                }
              : c.kind === "settings"
                ? {
                    before:priorSettings,after:{profile:c.profile??priorSettings?.profile,domains:c.domains,expiryDays:c.expiryDays,reminderMinutes:c.reminderMinutes},
                    domains: c.domains,
                    expiryDays: c.expiryDays,
                    reminderMinutes: c.reminderMinutes,
                  }
                : { decision: c.decision },
          ),
        ),
      db
        .prepare("INSERT INTO mutations VALUES(?,?,?,?,?,?)")
        .bind(a.collegeId, a.id, key, fp, JSON.stringify(result), now),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    );
    try {
      await db.batch(writes);
      return result;
    } catch (e) {
      if (
        /REVISION_CONFLICT|UNIQUE constraint failed: mutations/.test(
          (e as Error).message,
        )
      )
        continue;
      throw e;
    }
  }
  throw new HttpError(
    409,
    "REVISION_CONFLICT",
    "Records changed. Refresh before saving.",
  );
}
export async function deleteAccount(
  db: Database,
  identity: Identity,
  key: string,
  env: Env,
  locked = false,
): Promise<DeletionResult> {
  if (db.withAccountWrite && !locked)
    return db.withAccountWrite(identity.id, () =>
      deleteAccount(db, identity, key, env, true),
    );
  assert(
    /^[\w-]{8,100}$/.test(key),
    400,
    "REQUEST_ID",
    "Retry with the original request.",
  );
  const grace = Number(env.CAMPUS_ACCOUNT_DELETION_GRACE_HOURS ?? 24);
  assert(
    Number.isInteger(grace) && grace >= 0 && grace <= 72,
    503,
    "CONFIGURATION",
    "The account deletion grace period is not configured correctly.",
  );
  for (let attempt = 0; attempt < 8; attempt++) {
    const prior = await one(
      db,
      "SELECT finalize_at,grace_hours FROM account_deletions WHERE user_id=?",
      identity.id,
    );
    if (prior)
      return {
        deleted: true,
        finalizeAt: prior.finalize_at,
        graceHours: Number(prior.grace_hours),
      };
    const memberships = await all(
      db,
      "SELECT m.college_id,c.revision FROM college_memberships m JOIN colleges c ON c.id=m.college_id WHERE m.user_id=? ORDER BY m.college_id LIMIT 101",
      identity.id,
    );
    assert(
      memberships.length > 0,
      403,
      "PERMISSION",
      "Sign in with your college account to delete it.",
    );
    assert(
      memberships.length <= 100,
      409,
      "REVIEW_REQUIRED",
      "Please contact support to review your college memberships before deletion.",
    );
    for (const m of memberships) {
      const sole = await one(
        db,
        "SELECT 1 FROM club_memberships cm WHERE cm.college_id=? AND cm.user_id=? AND cm.role='lead' AND NOT EXISTS(SELECT 1 FROM club_memberships other JOIN college_memberships access ON access.college_id=other.college_id AND access.user_id=other.user_id AND access.active=1 WHERE other.college_id=cm.college_id AND other.club_id=cm.club_id AND other.role='lead' AND other.user_id<>cm.user_id) AND(EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=cm.college_id AND json_extract(b.data,'$.clubId')=cm.club_id AND b.date>=? AND(b.status='confirmed' OR(b.status='pending' AND b.expires_at>?))) OR EXISTS(SELECT 1 FROM volunteer_roles r WHERE r.college_id=cm.college_id AND r.club_id=cm.club_id AND r.status<>'cancelled' AND r.end_ms>?)) LIMIT 1",
        m.college_id,
        identity.id,
        new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date()),
        stamp(),
        Date.now(),
      );
      assert(
        !sole,
        409,
        "HANDOVER_REQUIRED",
        "You are the only lead of a club with open bookings or volunteer roles. Hand over club lead access before deleting your account.",
      );
      const staff = await one(
        db,
        "SELECT 1 FROM workflow_staff WHERE college_id=? AND user_id=? AND role='super-admin'",
        m.college_id,
        identity.id,
      );
      if (staff) {
        const n = await one(
          db,
          "SELECT count(*) n FROM workflow_staff s JOIN college_memberships cm ON cm.college_id=s.college_id AND cm.user_id=s.user_id WHERE s.college_id=? AND s.role='super-admin' AND cm.active=1",
          m.college_id,
        );
        assert(
          Number(n!.n) > 1,
          409,
          "LAST_ADMIN",
          "Assign another super admin before deleting your account.",
        );
      }
    }
    const now = stamp(),
      finalizeAt = new Date(Date.now() + grace * 3600000).toISOString(),
      guards = memberships.map(() => crypto.randomUUID()),
      json = (values: Record<string, string>) =>
        db.dialect === "postgres"
          ? `(data::jsonb||jsonb_build_object(${Object.entries(values)
              .map(([k, v]) => `'${k}','${v}'`)
              .join(",")}))::text`
          : `json_set(data,${Object.entries(values)
              .map(([k, v]) => `'$.${k}','${v}'`)
              .join(",")})`;
    const writes: Statement[] = [
      ...memberships.map((m, i) =>
        db
          .prepare(
            "INSERT INTO transaction_guards(id,college_id,expected_revision) VALUES(?,?,?)",
          )
          .bind(guards[i], m.college_id, m.revision),
      ),
      db
        .prepare(
          "INSERT INTO account_deletions(user_id,requested_at,finalize_at,grace_hours,state) VALUES(?,?,?,?,'deleted')",
        )
        .bind(identity.id, now, finalizeAt, grace),
      db
        .prepare(
          "INSERT INTO users(id,email,name,created_at) VALUES('deleted-account','deleted@invalid.test','Deleted account',?) ON CONFLICT(id) DO NOTHING",
        )
        .bind(now),
      ...memberships.map((m) =>
        db
          .prepare(
            "INSERT INTO college_memberships(college_id,user_id,year,active) VALUES(?,'deleted-account',0,0) ON CONFLICT DO NOTHING",
          )
          .bind(m.college_id),
      ),
    ];
    // Retain waitlist promotion work in the outbox; no synchronous fan-out.
    writes.push(
      db
        .prepare(
          "INSERT INTO notification_outbox(id,college_id,event_id,kind,title,message,created_at,available_at,audience_cutoff,club_id,audience_kind) SELECT 'deleted-promotion:'||r.college_id||':'||r.id,r.college_id,r.event_id,'promotion:'||r.id,'Registration promoted','A place is now available.',?,?,COALESCE((SELECT max(id) FROM delivery_clock),0)+1,e.club_id,'all' FROM registrations r JOIN events e ON e.college_id=r.college_id AND e.id=r.event_id WHERE r.user_id=? AND r.status='registered' ON CONFLICT DO NOTHING",
        )
        .bind(now, now, identity.id),
      db
        .prepare(
          `UPDATE registrations SET status='cancelled',data=${json({ status: "cancelled" })} WHERE user_id=? AND status IN('registered','waitlisted')`,
        )
        .bind(identity.id),
      db
        .prepare(
          "UPDATE volunteer_role_applications SET status='withdrawn',active_shift=0,reason='Account deleted',revision=revision+1,updated_at=? WHERE user_id=? AND status IN('applied','accepted')",
        )
        .bind(now, identity.id),
      db
        .prepare("DELETE FROM volunteer_applications WHERE user_id=?")
        .bind(identity.id),
      db.prepare("DELETE FROM notifications WHERE user_id=?").bind(identity.id),
      db
        .prepare("DELETE FROM system_notifications WHERE user_id=?")
        .bind(identity.id),
      db.prepare("DELETE FROM notice_reads WHERE user_id=?").bind(identity.id),
      ...(env.productionInviteRequired
        ? [db.prepare("DELETE FROM student_registration WHERE user_id=?").bind(identity.id)]
        : []),
      db
        .prepare("DELETE FROM member_profiles WHERE user_id=?")
        .bind(identity.id),
      db
        .prepare(
          "DELETE FROM invitations WHERE email=(SELECT email FROM users WHERE id=?)",
        )
        .bind(identity.id),
      db.prepare("DELETE FROM interests WHERE user_id=?").bind(identity.id),
      db.prepare("DELETE FROM saved_events WHERE user_id=?").bind(identity.id),
      db.prepare("DELETE FROM follows WHERE user_id=?").bind(identity.id),
      db
        .prepare("DELETE FROM workflow_staff WHERE user_id=?")
        .bind(identity.id),
      db
        .prepare("DELETE FROM club_memberships WHERE user_id=?")
        .bind(identity.id),
      db.prepare("DELETE FROM mutations WHERE user_id=?").bind(identity.id),
      db
        .prepare(
          "UPDATE college_memberships SET active=0,year=0 WHERE user_id=?",
        )
        .bind(identity.id),
      db
        .prepare("UPDATE users SET name='Deleted account',email=? WHERE id=?")
        .bind("deleted-" + crypto.randomUUID() + "@invalid.test", identity.id),
    );
    writes.push(
      db
        .prepare(
          `UPDATE booking_audit SET actor_id='deleted-account',data=${json({ actorId: "deleted-account", actorName: "Deleted account", reason: "Personal note removed after account deletion." })} WHERE actor_id=?`,
        )
        .bind(identity.id),
      db
        .prepare(
          "UPDATE volunteer_audit SET actor_id=CASE WHEN actor_id=? THEN 'deleted-account' ELSE actor_id END,application_user_id=NULL,reason='Personal note removed after account deletion.' WHERE actor_id=? OR application_user_id=?",
        )
        .bind(identity.id, identity.id, identity.id),
      db
        .prepare(
          "UPDATE audit_records SET user_id='deleted-account' WHERE user_id=?",
        )
        .bind(identity.id),
      db
        .prepare(
          "UPDATE administration_audit SET actor_id=CASE WHEN actor_id=? THEN 'deleted-account' ELSE actor_id END,subject_id=CASE WHEN subject_id=? THEN 'deleted-account' ELSE subject_id END,reason='Personal note removed after account deletion.',data='{}' WHERE actor_id=? OR subject_id=?",
        )
        .bind(identity.id, identity.id, identity.id, identity.id),
    );
    for (const m of memberships)
      writes.push(
        db
          .prepare("INSERT INTO administration_audit VALUES(?,?,?,?,?,?,?,?)")
          .bind(
            m.college_id,
            crypto.randomUUID(),
            "deleted-account",
            "deleted-account",
            "account-delete",
            "Account deleted at the owner’s request.",
            now,
            "{}",
          ),
      );
    writes.push(
      ...guards.map((g) =>
        db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(g),
      ),
    );
    try {
      await db.batch(writes);
      return { deleted: true, finalizeAt, graceHours: grace };
    } catch (e) {
      if (/HANDOVER_REQUIRED/.test((e as Error).message))
        throw new HttpError(
          409,
          "HANDOVER_REQUIRED",
          "Hand over your club lead access before deleting your account.",
        );
      if (/LAST_ADMIN/.test((e as Error).message))
        throw new HttpError(
          409,
          "LAST_ADMIN",
          "Assign another super admin before deleting your account.",
        );
      if (
        /REVISION_CONFLICT|UNIQUE constraint failed:.*account_deletions/.test(
          (e as Error).message,
        )
      )
        continue;
      throw e;
    }
  }
  throw new HttpError(
    409,
    "REVISION_CONFLICT",
    "Your records changed. Retry account deletion.",
  );
}

export async function administrationAudit(
  db: Database,
  a: Account,
  q: URLSearchParams,
) {
  await superAdmin(db, a);
  const [time, id] = token(q.get("cursor") ?? "");
  const rows = await all(
    db,
    "SELECT r.id,COALESCE(u.name,'Deleted account') actor,r.operation,r.reason,r.created_at FROM administration_audit r LEFT JOIN users u ON u.id=r.actor_id WHERE r.college_id=? AND(?='' OR r.created_at<? OR(r.created_at=? AND r.id>?)) ORDER BY r.created_at DESC,r.id LIMIT 21",
    a.collegeId,
    time,
    time,
    time,
    id,
  );
  const items = rows.slice(0, 20).map((r) => ({
    id: r.id,
    actor: r.actor,
    operation: r.operation,
    reason: r.reason,
    createdAt: r.created_at,
  }));
  return {
    items,
    nextCursor:
      rows.length > 20
        ? JSON.stringify([items.at(-1)!.createdAt, items.at(-1)!.id])
        : null,
  };
}

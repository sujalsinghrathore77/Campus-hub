import {openReports,waitingBefore} from "./adminOversight";
import type { Account, Database, Statement } from "../types";
import { assert, HttpError } from "../http/errors";
import { superAdmin } from "./accounts";
import { enqueueAdministrationNotice } from "../jobs/administrationNotices";

const stamp = () => new Date().toISOString();
const roles = [
  "faculty",
  "hod",
  "resource-admin",
  "department-reviewer",
  "lead",
];
type Input = Record<string, unknown>;
const required = (s: unknown, label: string, max = 160) => {
  assert(
    typeof s === "string" && s.trim() && s.trim().length <= max,
    400,
    "VALIDATION",
    "Enter a valid " + label + ".",
  );
  return s.trim();
};
function queries(db: Database) {
  const stmt = (sql: string, ...args: unknown[]) =>
    db.prepare(sql).bind(...args);
  return {
    stmt,
    one: (sql: string, ...args: unknown[]) =>
      stmt(sql, ...args).first<Record<string, string | number>>(),
    rows: async (sql: string, ...args: unknown[]) =>
      (await stmt(sql, ...args).all<Record<string, string | number>>()).results,
  };
}
export async function startAdmin(db: Database, a: Account) {
  await superAdmin(db, a);
  const token = crypto.randomUUID(),
    expires = new Date(Date.now() + 15 * 60000).toISOString();
  await db.batch([
    db
      .prepare(
        "DELETE FROM admin_sessions WHERE token IN(SELECT token FROM admin_sessions WHERE expires_at<? ORDER BY expires_at LIMIT 50)",
      )
      .bind(stamp()),
    db
      .prepare("INSERT INTO admin_sessions VALUES(?,?,?,?)")
      .bind(token, a.collegeId, a.id, expires),
  ]);
  return { token, expires, name: a.name, college: a.collegeName };
}
export async function checkAdmin(
  db: Database,
  a: Account,
  token: string | null,
) {
  await superAdmin(db, a);
  assert(
    token &&
      (await db
        .prepare(
          "SELECT 1 FROM admin_sessions WHERE token=? AND college_id=? AND user_id=? AND expires_at>?",
        )
        .bind(token, a.collegeId, a.id, stamp())
        .first()),
    401,
    "ADMIN_SESSION",
    "Your console session expired. Open the console again.",
  );
}
const clubStatus =
  "COALESCE(l.state,r.decision,CASE WHEN c.verified=1 THEN 'verified' ELSE 'pending' END)";
const clubs =
  "FROM clubs c LEFT JOIN admin_club_state l ON l.college_id=c.college_id AND l.club_id=c.id LEFT JOIN club_reviews r ON r.college_id=c.college_id AND r.club_id=c.id";
const people =
  "FROM college_memberships m JOIN users u ON u.id=m.user_id LEFT JOIN workflow_staff s ON s.college_id=m.college_id AND s.user_id=m.user_id";
const week = () =>
  new Date(Date.now() + 19800000 - 6 * 86400000).toISOString().slice(0, 10);
const overdue = () => new Date(Date.now() - 48 * 3600000).toISOString();
export async function adminRead(
  db: Database,
  a: Account,
  section: string,
  q: URLSearchParams,
) {
  const { rows, one } = queries(db),
    col = a.collegeId;
  if (section === "dashboard") {
    const count = async (sql: string, ...args: unknown[]) =>
      Number((await one("SELECT COUNT(*) n " + sql, col, ...args))?.n ?? 0);
    const month =
      new Date(Date.now() + 19800000).toISOString().slice(0, 7) + "%";
    const [
      users,
      active,
      events,
      bookings,
      pending,
      applications,
      verification,
      waiting,
      reports,
      deletions,
      jobs,
      days,
    ] = await Promise.all([
      count("FROM college_memberships WHERE college_id=? AND active=1"),
      one(
        "SELECT COUNT(DISTINCT user_id) n FROM admin_activity WHERE college_id=? AND day>=?",
        col,
        week(),
      ).then((x) => Number(x?.n)),
      count("FROM events WHERE college_id=? AND status='published'"),
      count("FROM booking_requests WHERE college_id=? AND date LIKE ?", month),
      count(
        "FROM booking_requests WHERE college_id=? AND date LIKE ? AND status='pending'",
        month,
      ),
      count("FROM volunteer_role_applications WHERE college_id=?"),
      count(clubs + " WHERE c.college_id=? AND " + clubStatus + "='pending'"),
      count(
        "FROM booking_requests WHERE college_id=? AND status='pending' AND json_extract(data,'$.createdAt')<? AND expires_at>?",
        waitingBefore(),
        stamp(),
      ),
      one("SELECT COUNT(DISTINCT r.question_id) n "+openReports,col).then(r=>Number(r?.n??0)),
      count(
        "FROM college_memberships m JOIN account_deletions d ON d.user_id=m.user_id WHERE m.college_id=? AND d.state='deleted'",
      ),
      one(
        "SELECT COUNT(*) n FROM notification_outbox WHERE college_id=? AND done=0",
        col,
      ),
      rows(
        "SELECT day,COUNT(*) n FROM admin_activity WHERE college_id=? AND day>=? GROUP BY day ORDER BY day LIMIT 7",
        col,
        week(),
      ),
    ]);
    return {
      users,
      active,
      events,
      bookings,
      pending,
      applications,
      verification,
      waiting,
      reports,
      deletions,
      queued: Number(jobs?.n),
      days,
    };
  }
  const cursor = q.get("cursor") ?? "",
    search = "%" + (q.get("q") ?? "").slice(0, 100).toLowerCase() + "%",
    filter = q.get("filter") ?? "all";
  assert(cursor.length <= 160, 400, "CURSOR", "Invalid cursor.");
  let list;
  if (section === "clubs")
    list = await rows(
      "SELECT c.id,c.name," +
        clubStatus +
        " status,COALESCE(u.name,'Unassigned') coordinator,(SELECT lu.name FROM club_memberships lm JOIN users lu ON lu.id=lm.user_id WHERE lm.college_id=c.college_id AND lm.club_id=c.id AND lm.role='lead' ORDER BY lm.user_id LIMIT 1) lead_name,(SELECT COUNT(*) FROM club_memberships lm WHERE lm.college_id=c.college_id AND lm.club_id=c.id AND lm.role='lead') lead_count,(SELECT COUNT(*) FROM club_memberships m WHERE m.college_id=c.college_id AND m.club_id=c.id) members " +
        clubs +
        " LEFT JOIN users u ON u.id=COALESCE(l.coordinator,r.coordinator_id," +
        coordinatorFallback +
        ") WHERE c.college_id=? AND c.id>? AND LOWER(c.name) LIKE ? AND (?='all' OR " +
        clubStatus +
        "=?) ORDER BY c.id LIMIT 21",
      col,
      cursor,
      search,
      filter,
      filter,
    );
  else if (section === "leads")
    list = await rows(
      "SELECT u.id,u.name,u.email FROM club_memberships m JOIN users u ON u.id=m.user_id WHERE m.college_id=? AND m.club_id=? AND m.role='lead' AND u.id>? ORDER BY u.id LIMIT 21",
      col,
      q.get("club") ?? "",
      cursor,
    );
  else if (section === "staff" || section === "students")
    list = await rows(
      "SELECT u.id,u.name,u.email,m.active,s.role,s.departments,s.clubs,s.venues " +
        people +
        " WHERE m.college_id=? AND u.id>? AND s.role IS " +
        (section === "staff" ? "NOT NULL" : "NULL") +
        " AND (LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ?) AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=u.id) ORDER BY u.id LIMIT 21",
      col,
      cursor,
      search,
      search,
    );
  else if (section === "invites")
    list = await rows(
      "SELECT id,email,role,scope,state FROM admin_invites WHERE college_id=? AND id>? AND state='pending' ORDER BY id LIMIT 21",
      col,
      cursor,
    );
  else if (section === "deletions")
    list = await rows(
      "SELECT d.user_id id,d.state,d.requested_at,d.finalize_at FROM account_deletions d JOIN college_memberships m ON m.user_id=d.user_id WHERE m.college_id=? AND d.user_id>? AND d.state='deleted' ORDER BY d.user_id LIMIT 21",
      col,
      cursor,
    );
  else if (section === "bookings")
    list = await rows(
      "SELECT id,json_extract(data,'$.eventName') name,status,date FROM booking_requests WHERE college_id=? AND id>? AND status='pending' AND json_extract(data,'$.createdAt')<? AND expires_at>? ORDER BY id LIMIT 21",
      col,
      cursor,
      overdue(),
      stamp(),
    );
  else if (section === "audit")
    list = await rows(
      "SELECT id,operation,reason,created_at FROM administration_audit WHERE college_id=? AND id>? ORDER BY id LIMIT 21",
      col,
      cursor,
    );
  else throw new HttpError(404, "NOT_FOUND", "Unknown console page.");
  return {
    items: list.slice(0, 20),
    next: list.length > 20 ? list[19].id : null,
  };
}
const coordinatorFallback =
  "(SELECT fs.user_id FROM workflow_staff fs WHERE fs.college_id=c.college_id AND fs.role='faculty' AND c.id IN (SELECT j.value FROM json_each(fs.clubs) AS j) ORDER BY fs.user_id LIMIT 1)";
async function guard(db: Database, col: string) {
  const { one, stmt } = queries(db),
    id = crypto.randomUUID();
  const rev = await one("SELECT revision FROM colleges WHERE id=?", col);
  return {
    begin: stmt(
      "INSERT INTO transaction_guards VALUES(?,?,?)",
      id,
      col,
      rev!.revision,
    ),
    end: [stmt("INSERT INTO admin_revisions(college_id,revision) VALUES(?,1) ON CONFLICT(college_id) DO UPDATE SET revision=admin_revisions.revision+1",col),stmt("DELETE FROM transaction_guards WHERE id=?", id)],
  };
}
function audit(
  db: Database,
  col: string,
  actor: string,
  subject: string,
  action: string,
  reason: string,
) {
  return db
    .prepare("INSERT INTO administration_audit VALUES(?,?,?,?,?,?,?,?)")
    .bind(
      col,
      crypto.randomUUID(),
      actor,
      subject,
      action,
      reason,
      stamp(),
      "{}",
    );
}
export async function adminWrite(
  db: Database,
  a: Account,
  x: Input,
  key: string,
) {
  const col = a.collegeId,
    { stmt, one } = queries(db),
    g = await guard(db, col);
  await superAdmin(db, a);
  assert(
    /^[a-zA-Z0-9_-]{8,100}$/.test(key),
    400,
    "REQUEST_ID",
    "Retry with the original request key.",
  );
  const fingerprint = "admin:" + JSON.stringify(x);
  const prior = await one(
    "SELECT fingerprint,result FROM mutations WHERE college_id=? AND user_id=? AND id=?",
    col,
    a.id,
    key,
  );
  if (prior) {
    assert(
      prior.fingerprint === fingerprint,
      409,
      "CONFLICT",
      "This request key has already been used.",
    );
    return JSON.parse(String(prior.result)) as { id: string };
  }
  assert(
    Object.keys(x).every((k) =>
      [
        "action",
        "reason",
        "id",
        "confirm",
        "name",
        "email",
        "scope",
        "role",
        "replace",
      ].includes(k),
    ),
    400,
    "VALIDATION",
    "Unsupported action fields.",
  );
  const action = required(x.action, "action"),
    reason = required(x.reason, "reason", 500);
  assert(x.confirm === true, 400, "CONFIRM", "Confirm this change first.");
  let subject = typeof x.id === "string" ? x.id : "",
    club = "",
    title = "";
  const writes: Statement[] = [];
  if (action === "add-club") {
    const name = required(x.name, "club name", 120);
    subject = club = crypto.randomUUID();
    writes.push(
      stmt(
        "INSERT INTO clubs(college_id,id,name,initials,verified) VALUES(?,?,?,?,0)",
        col,
        club,
        name,
        name
          .split(/\s+/)
          .map((w) => w[0])
          .join("")
          .slice(0, 2)
          .toUpperCase(),
      ),
    );
  } else if (
    ["verify", "reject", "suspend-club", "archive", "coordinator"].includes(
      action,
    )
  ) {
    club = subject;
    const row = await one(
      "SELECT " +
        clubStatus +
        " status,COALESCE(l.coordinator,r.coordinator_id," +
        coordinatorFallback +
        ") prior " +
        clubs +
        " WHERE c.college_id=? AND c.id=?",
      col,
      club,
    );
    assert(
      row && row.status !== "archived",
      404,
      "NOT_FOUND",
      "Club unavailable.",
    );
    const state = (
      {
        verify: "verified",
        reject: "rejected",
        "suspend-club": "suspended",
        archive: "archived",
      } as Record<string, string>
    )[action];
    if (action === "coordinator") {
      const email = required(x.email, "faculty email").toLowerCase();
      const faculty = await one(
        "SELECT u.id,s.clubs " +
          people +
          " WHERE m.college_id=? AND m.active=1 AND LOWER(u.email)=? AND s.role='faculty'",
        col,
        email,
      );
      assert(
        faculty,
        400,
        "VALIDATION",
        "Choose an active faculty coordinator from this college.",
      );
      if (row.prior && row.prior !== faculty.id) {
        const old = await one(
          "SELECT clubs FROM workflow_staff WHERE college_id=? AND user_id=? AND role='faculty'",
          col,
          row.prior,
        );
        if (old)
          writes.push(
            stmt(
              "UPDATE workflow_staff SET clubs=? WHERE college_id=? AND user_id=?",
              JSON.stringify(
                (JSON.parse(String(old.clubs)) as string[]).filter(
                  (id) => id !== club,
                ),
              ),
              col,
              row.prior,
            ),
          );
      }
      writes.push(
        stmt(
          "UPDATE workflow_staff SET clubs=? WHERE college_id=? AND user_id=?",
          JSON.stringify([
            ...new Set([...JSON.parse(String(faculty.clubs)), club]),
          ]),
          col,
          faculty.id,
        ),
      );
      writes.push(
        stmt(
          "INSERT INTO admin_club_state VALUES(?,?,?,?) ON CONFLICT(college_id,club_id) DO UPDATE SET coordinator=excluded.coordinator",
          col,
          club,
          row.status,
          faculty.id,
        ),
      );
    } else {
      writes.push(
        stmt(
          "INSERT INTO admin_club_state(college_id,club_id,state) VALUES(?,?,?) ON CONFLICT(college_id,club_id) DO UPDATE SET state=excluded.state",
          col,
          club,
          state,
        ),
        stmt(
          "UPDATE clubs SET verified=? WHERE college_id=? AND id=?",
          state === "verified" ? 1 : 0,
          col,
          club,
        ),
      );
    }
  } else if (action === "invite") {
    const email = required(x.email, "college email", 254).toLowerCase(),
      role = required(x.role, "role"),
      scope = required(x.scope, "scope");
    assert(
      roles.includes(role) &&
        /^[^\s@]+@[^\s@]+$/.test(email) &&
        (await one(
          "SELECT 1 FROM college_domains WHERE college_id=? AND domain=?",
          col,
          email.split("@")[1],
        )),
      400,
      "VALIDATION",
      "Choose an allowed college email and role.",
    );
    if (role === "lead") {
      club = scope;
      assert(
        await one(
          "SELECT c.id " +
            clubs +
            " WHERE c.college_id=? AND c.id=? AND " +
            clubStatus +
            " NOT IN ('archived','suspended')",
          col,
          club,
        ),
        404,
        "NOT_FOUND",
        "Club unavailable.",
      );
    }
    if (role === "resource-admin")
      assert(
        await one(
          "SELECT id FROM venue_resources WHERE college_id=? AND id=?",
          col,
          scope,
        ),
        400,
        "VALIDATION",
        "Enter a venue ID in your college.",
      );
    const member = await one(
      "SELECT u.id,s.role,m.active " +
        people +
        " WHERE m.college_id=? AND LOWER(u.email)=?",
      col,
      email,
    );
    assert(
      !member || member.active === 1,
      400,
      "VALIDATION",
      "The invited account must be active.",
    );
    assert(
      role === "lead" || !member?.role || member.role === role,
      409,
      "CONFLICT",
      "Remove the existing staff role before inviting this account to another.",
    );
    const replace = x.replace ? required(x.replace, "current lead") : null;
    assert(
      !replace || replace !== member?.id,
      400,
      "VALIDATION",
      "Choose a different replacement lead.",
    );
    if (replace)
      assert(
        role === "lead" &&
          (await one(
            "SELECT 1 FROM club_memberships WHERE college_id=? AND club_id=? AND user_id=? AND role='lead'",
            col,
            club,
            replace,
          )),
        400,
        "VALIDATION",
        "Choose a current lead.",
      );
    assert(
      !(await one(
        "SELECT 1 FROM admin_invites WHERE college_id=? AND email=? AND role=? AND scope=? AND state='pending'",
        col,
        email,
        role,
        scope,
      )),
      409,
      "CONFLICT",
      "A pending invite already exists.",
    );
    subject = crypto.randomUUID();
    writes.push(
      stmt(
        "INSERT INTO admin_invites VALUES(?,?,?,?,?,?,'pending',?)",
        col,
        subject,
        email,
        role,
        scope,
        replace,
        stamp(),
      ),
    );
  } else if (action === "resend" || action === "revoke") {
    const inv = await one(
      "SELECT role,scope,email FROM admin_invites WHERE college_id=? AND id=? AND state='pending'",
      col,
      subject,
    );
    assert(inv, 404, "NOT_FOUND", "Pending invite unavailable.");
    if (inv.role === "lead") club = String(inv.scope);
    writes.push(
      stmt(
        "UPDATE admin_invites SET updated_at=?,state=? WHERE college_id=? AND id=?",
        stamp(),
        action === "resend" ? "pending" : "revoked",
        col,
        subject,
      ),
    );
  } else if (["remove-role", "suspend-student", "unsuspend"].includes(action)) {
    const target = await one(
      "SELECT m.active,s.role " +
        people +
        " WHERE m.college_id=? AND u.id=? AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=u.id)",
      col,
      subject,
    );
    assert(target, 404, "NOT_FOUND", "Account unavailable.");
    if (action === "remove-role") {
      assert(target.role, 400, "VALIDATION", "Choose a staff account.");
      if (target.role === "super-admin")
        assert(
          await one(
            "SELECT 1 " +
              people +
              " WHERE m.college_id=? AND u.id<>? AND s.role='super-admin' AND m.active=1 LIMIT 1",
            col,
            subject,
          ),
          409,
          "LAST_ADMIN",
          "Keep at least one active super admin.",
        );
      writes.push(
        stmt(
          "DELETE FROM workflow_staff WHERE college_id=? AND user_id=?",
          col,
          subject,
        ),
      );
    } else {
      assert(!target.role, 403, "PERMISSION", "Choose a student account.");
      writes.push(
        stmt(
          "UPDATE college_memberships SET active=? WHERE college_id=? AND user_id=?",
          action === "unsuspend" ? 1 : 0,
          col,
          subject,
        ),
      );
    }
  } else
    throw new HttpError(
      400,
      "VALIDATION",
      "Unsupported administrative action.",
    );
  if (action === "invite" || action === "resend") {
    const email =
      action === "invite"
        ? String(x.email).trim().toLowerCase()
        : (
            await one(
              "SELECT email FROM admin_invites WHERE college_id=? AND id=?",
              col,
              subject,
            )
          )?.email;
    const nid = crypto.randomUUID();
    writes.push(
      stmt(
        "INSERT INTO system_notifications(college_id,id,user_id,created_at,data) SELECT m.college_id,?,m.user_id,?,? FROM college_memberships m JOIN users u ON u.id=m.user_id WHERE m.college_id=? AND LOWER(u.email)=? AND m.active=1",
        nid,
        stamp(),
        JSON.stringify({
          id: nid,
          title: "College role invitation",
          text: "Sign in with your invited college account to activate the assigned role.",
          createdAt: stamp(),
          read: false,
        }),
        col,
        email,
      ),
    );
  }
  if (club) {
    title = "Club administration · " + action;
    writes.push(
      enqueueAdministrationNotice(db, {
        id: crypto.randomUUID(),
        college: col,
        club,
        title,
        message: reason,
      }),
    );
  }
  await db.batch([
    g.begin,
    ...writes,
    audit(db, col, a.id, subject, action, reason),
    stmt(
      "INSERT INTO mutations VALUES(?,?,?,?,?,?)",
      col,
      a.id,
      key,
      fingerprint,
      JSON.stringify({ id: subject }),
      stamp(),
    ),
    ...g.end,
  ]);
  return { id: subject };
}
export async function acceptAdminInvites(db: Database, a: Account) {
  const col = a.collegeId,
    { rows, stmt, one } = queries(db);
  const invites = await rows(
    "SELECT id FROM admin_invites WHERE college_id=? AND email=? AND state='pending' ORDER BY id LIMIT 20",
    col,
    a.email.toLowerCase(),
  );
  for (const { id } of invites) {
    const g = await guard(db, col);
    const invite = await one(
      "SELECT * FROM admin_invites WHERE college_id=? AND email=? AND id=? AND state='pending'",
      col,
      a.email.toLowerCase(),
      id,
    );
    if (!invite) continue;
    const { role, scope, replace_user } = invite,
      writes: Statement[] = [];
    if (role === "lead") {
      if (
        !(await one(
          "SELECT c.id " +
            clubs +
            " WHERE c.college_id=? AND c.id=? AND " +
            clubStatus +
            " NOT IN ('suspended','archived')",
          col,
          scope,
        ))
      )
        continue;
      writes.push(
        stmt(
          "INSERT INTO club_memberships VALUES(?,?,?,?,'lead') ON CONFLICT(college_id,club_id,user_id) DO UPDATE SET role='lead'",
          col,
          crypto.randomUUID(),
          scope,
          a.id,
        ),
      );
      if (replace_user && replace_user !== a.id)
        writes.push(
          stmt(
            "UPDATE club_memberships SET role='member' WHERE college_id=? AND club_id=? AND user_id=?",
            col,
            scope,
            replace_user,
          ),
        );
      writes.push(
        enqueueAdministrationNotice(db, {
          id: "accepted:" + id,
          college: col,
          club: String(scope),
          title: "Club lead assigned",
          message: a.name + " accepted the invitation.",
        }),
      );
    } else {
      const existing = await one(
        "SELECT role,venues,departments FROM workflow_staff WHERE college_id=? AND user_id=?",
        col,
        a.id,
      );
      if (existing && existing.role !== role) continue;
      const field = role === "resource-admin" ? "venues" : "departments";
      const scopes = JSON.stringify([
        ...new Set([
          ...(JSON.parse(String(existing?.[field] ?? "[]")) as string[]),
          scope,
        ]),
      ]);
      writes.push(
        stmt(
          "INSERT INTO workflow_staff VALUES(?,?,?,?,?,?) ON CONFLICT(college_id,user_id) DO UPDATE SET " +
            field +
            "=excluded." +
            field,
          col,
          a.id,
          role,
          field === "departments" ? scopes : "[]",
          field === "venues" ? scopes : "[]",
          "[]",
        ),
      );
    }
    await db.batch([
      g.begin,
      ...writes,
      stmt(
        "UPDATE admin_invites SET state='accepted',updated_at=? WHERE college_id=? AND id=?",
        stamp(),
        col,
        id,
      ),
      audit(
        db,
        col,
        a.id,
        String(id),
        "accept-invite",
        "Matching college account signed in.",
      ),
      ...g.end,
    ]);
  }
}

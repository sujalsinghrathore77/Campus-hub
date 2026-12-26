import { acceptsRegistrations } from "../../src/features/events/eventQueries";
import type { Account, Database, Statement } from "../types";
import { assert, HttpError } from "../http/errors";
import { enqueue } from "../data/targeted/outbox";
import type {
  VolunteerRole,
  VolunteerCommand,
  RoleInput,
  ApplicantPage,
  RolePage,
  VolunteerHub,
} from "../../src/services/volunteering/contracts";
type Row = Record<string, any>;
const one = async (db: Database, sql: string, ...args: unknown[]) =>
  db
    .prepare(sql)
    .bind(...args)
    .first<Row>();
const many = async (db: Database, sql: string, ...args: unknown[]) =>
  (
    await db
      .prepare(sql)
      .bind(...args)
      .all<Row>()
  ).results;
const visible =
  "NOT EXISTS(SELECT 1 FROM admin_club_state ac WHERE ac.college_id=e.college_id AND ac.club_id=e.club_id AND ac.state IN ('archived','suspended')) AND e.status='published' AND COALESCE(json_extract(e.data,'$.details.historicalDemo'),'false') NOT IN ('true','1')";
async function access(db: Database, a: Account) {
  assert(
    await one(
      db,
      "SELECT 1 FROM college_memberships WHERE college_id=? AND user_id=? AND active=1 LIMIT 1",
      a.collegeId,
      a.id,
    ),
    403,
    "PERMISSION",
    "Active college access required.",
  );
}
async function lead(db: Database, a: Account, club: string) {
  assert(
    await one(
      db,
      "SELECT 1 FROM club_memberships WHERE college_id=? AND user_id=? AND club_id=? AND role='lead' LIMIT 1",
      a.collegeId,
      a.id,
      club,
    ),
    403,
    "PERMISSION",
    "Only an assigned lead of the owning club can manage this role.",
  );
}
function decodeCursor(raw: string) {
  if (!raw) return ["", ""];
  try {
    const v = JSON.parse(raw);
    assert(
      Array.isArray(v) &&
        v.length === 2 &&
        v.every((x) => typeof x === "string" && x.length <= 150),
      400,
      "CURSOR",
      "Invalid volunteer page cursor.",
    );
    return v as string[];
  } catch {
    throw new HttpError(400, "CURSOR", "Invalid volunteer page cursor.");
  }
}
function projection(r: Row): VolunteerRole {
  return {
    id: r.id,
    eventId: r.event_id,
    clubId: r.club_id,
    title: r.title,
    description: r.description,
    spots: Number(r.spots),
    filled: Number(r.filled),
    startMs: Number(r.start_ms),
    endMs: Number(r.end_ms),
    deadlineMs: Number(r.deadline_ms),
    status: r.status,
    pauseReason: r.pause_reason,
    revision: Number(r.revision),
    createdAt: r.created_at,
    eventTitle: r.event_title,
    venue: r.venue ?? "",
    ownStatus: r.own_status ?? null,
    ownRevision: r.own_revision ? Number(r.own_revision) : null,
  };
}
const roleSelect = `SELECT r.*,(SELECT count(*) FROM volunteer_role_applications x WHERE x.college_id=r.college_id AND x.role_id=r.id AND x.status='accepted') filled,json_extract(e.data,'$.title') event_title,CASE WHEN json_extract(e.data,'$.details.venueMode')='tbc' THEN 'Venue to be confirmed' ELSE json_extract(e.data,'$.details.venueName') END venue,own.status own_status,own.revision own_revision FROM volunteer_roles r JOIN events e ON e.college_id=r.college_id AND e.id=r.event_id LEFT JOIN volunteer_role_applications own ON own.college_id=r.college_id AND own.role_id=r.id AND own.user_id=?`;
export async function volunteerRoles(
  db: Database,
  a: Account,
  q: URLSearchParams,
): Promise<RolePage> {
  await access(db, a);
  const event = q.get("eventId") ?? "",
    id = q.get("roleId") ?? "",
    mine = q.get("manage") === "1",
    c = decodeCursor(q.get("cursor") ?? "");
  const club=q.get("clubId")??"";
  if(mine && club)await lead(db,a,club);
  const pending=mine && club ? await one(db,"SELECT count(*) total FROM volunteer_role_applications x JOIN volunteer_roles r ON r.college_id=x.college_id AND r.id=x.role_id WHERE r.college_id=? AND r.club_id=? AND x.status='applied'",a.collegeId,club):null;
  const rows = await many(
    db,
    (mine ? roleSelect.replace("SELECT r.*,","SELECT r.*,(SELECT count(*) FROM volunteer_role_applications x WHERE x.college_id=r.college_id AND x.role_id=r.id AND x.status<>'withdrawn') applicant_count,") : roleSelect) +
      ` WHERE r.college_id=? AND (?='' OR r.club_id=?) AND (?='' OR r.event_id=?) AND (?='' OR r.id=?) AND ${mine ? "EXISTS(SELECT 1 FROM club_memberships cm WHERE cm.college_id=r.college_id AND cm.club_id=r.club_id AND cm.user_id=? AND cm.role='lead')" : visible} AND (?='' OR r.created_at>? OR(r.created_at=? AND r.id>?)) ORDER BY r.created_at,r.id LIMIT 21`,
    a.id,
    a.collegeId,club,club,
    event,
    event,
    id,
    id,
    ...(mine ? [a.id] : []),
    c[0],
    c[0],
    c[0],
    c[1],
  );
  const page = rows.slice(0, 20);
  return {
    items: page.map(row=>({...projection(row), ...(mine ? {applicantCount:Number(row.applicant_count)} : {})})),
    ...(pending?{pendingApplicants:Number(pending.total)}:{}),
    nextCursor:
      rows.length > 20
        ? JSON.stringify([page.at(-1)!.created_at, page.at(-1)!.id])
        : null,
  };
}
export async function volunteerApplicants(
  db: Database,
  a: Account,
  q: URLSearchParams,
): Promise<ApplicantPage> {
  await access(db, a);
  const id = q.get("roleId") ?? "",
    r = await one(
      db,
      roleSelect + " WHERE r.college_id=? AND r.id=? LIMIT 1",
      a.id,
      a.collegeId,
      id,
    );
  assert(r, 404, "NOT_FOUND", "Volunteer role unavailable.");
  await lead(db, a, r.club_id);
  const c = decodeCursor(q.get("cursor") ?? "");
  const rows = await many(
    db,
    `SELECT x.*,u.name,m.year,EXISTS(SELECT 1 FROM volunteer_role_applications z WHERE z.college_id=x.college_id AND z.user_id=x.user_id AND z.role_id<>x.role_id AND z.status='accepted' AND z.active_shift=1 AND z.start_ms<? AND z.end_ms>?) overlap FROM volunteer_role_applications x JOIN users u ON u.id=x.user_id JOIN college_memberships m ON m.college_id=x.college_id AND m.user_id=x.user_id WHERE x.college_id=? AND x.role_id=? AND (?='' OR x.created_at>? OR(x.created_at=? AND x.user_id>?)) ORDER BY x.created_at,x.user_id LIMIT 21`,
    r.end_ms,
    r.start_ms,
    a.collegeId,
    id,
    c[0],
    c[0],
    c[0],
    c[1],
  );
  const page = rows.slice(0, 20);
  return {
    role: projection(r),
    items: page.map((x) => ({
      userId: x.user_id,
      name: x.name,
      year: Number(x.year),
      status: x.status,
      reason: x.reason,
      revision: Number(x.revision),
      createdAt: x.created_at,
      overlap: !!Number(x.overlap),
    })),
    nextCursor:
      rows.length > 20
        ? JSON.stringify([page.at(-1)!.created_at, page.at(-1)!.user_id])
        : null,
  };
}
export async function volunteerHub(
  db: Database,
  a: Account,
): Promise<VolunteerHub> {
  await access(db, a);
  const r = await one(
    db,
    roleSelect +
      ` WHERE r.college_id=? AND own.status='accepted' AND own.active_shift=1 AND r.status<>'cancelled' AND r.end_ms>? AND ${visible} ORDER BY r.start_ms,r.id LIMIT 1`,
    a.id,
    a.collegeId,
    Date.now(),
  );
  return {
    next: r ? projection(r) : null,
    hours: 0,
    points: 0,
    certificates: [],
  };
}
function input(v: RoleInput, event: Row) {
  assert(
    v &&
      Object.keys(v).sort().join(",") ===
        "deadlineMs,description,endMs,spots,startMs,title",
    400,
    "VALIDATION",
    "Check the role fields.",
  );
  assert(
    typeof v.title === "string" &&
      v.title.trim().length >= 2 &&
      v.title.length <= 100 &&
      typeof v.description === "string" &&
      v.description.trim().length >= 5 &&
      v.description.length <= 2000,
    400,
    "VALIDATION",
    "Enter a title and role description.",
  );
  assert(
    Number.isInteger(v.spots) && v.spots >= 1 && v.spots <= 5000,
    400,
    "VALIDATION",
    "Choose between 1 and 5,000 places.",
  );
  const e = JSON.parse(event.data).details,
    start = Date.parse(e.eventDate + "T" + e.startTime + ":00+05:30"),
    end = Date.parse(e.eventDate + "T" + e.endTime + ":00+05:30");
  assert(Number.isFinite(start) && Number.isFinite(end) && end > start,
    400, "VOLUNTEER_WINDOW", "Set an end time after the start time on the published event before posting a volunteer call.");
  const now = Date.now();
  assert(Number.isSafeInteger(v.startMs) && v.startMs >= start && v.startMs < end && v.startMs > now,
    400, "VOLUNTEER_WINDOW", "Shift start must be in the future and within the event window (IST).");
  assert(Number.isSafeInteger(v.endMs) && v.endMs > v.startMs && v.endMs <= end,
    400, "VOLUNTEER_WINDOW", "Shift end must be after shift start and no later than the event end (IST).");
  assert(Number.isSafeInteger(v.deadlineMs) && v.deadlineMs > now && v.deadlineMs <= v.startMs,
    400, "VOLUNTEER_WINDOW", "The application deadline must be in the future and no later than shift start (IST).");
  assert(
    event.status === "published" && acceptsRegistrations(e) && e.venueState !== "changed",
    409,
    "VOLUNTEER_CLOSED",
    "Use a published event with an available venue.",
  );
}
const fields: Record<string, string[]> = {
  create: ["eventId", "id", "input"],
  edit: ["roleId", "expectedRevision", "input"],
  close: ["roleId", "expectedRevision", "reason"],
  cancel: ["roleId", "expectedRevision", "reason"],
  apply: ["roleId"],
  withdraw: ["roleId", "expectedRevision", "reason"],
  accept: ["roleId", "userId", "expectedRevision", "reason"],
  decline: ["roleId", "userId", "expectedRevision", "reason"],
};
export async function volunteerCommand(
  db: Database,
  a: Account,
  cmd: VolunteerCommand,
  key: string,
  locked = false,
): Promise<{ roleId: string; status: string }> {
  assert(
    cmd &&
      Object.hasOwn(fields, cmd.kind) &&
      Object.keys(cmd).length === fields[cmd.kind].length + 1 &&
      Object.keys(cmd).every(
        (k) => k === "kind" || fields[cmd.kind].includes(k),
      ),
    400,
    "VALIDATION",
    "Use only the supported role fields. Identity and permissions come from the server.",
  );
  assert(
    /^[\w-]{8,100}$/.test(key),
    400,
    "REQUEST_ID",
    "Use a stable request key.",
  );
  const roleId = cmd.kind === "create" ? cmd.id : cmd.roleId;
  assert(
    typeof roleId === "string" && /^[\w-]{1,100}$/.test(roleId),
    400,
    "VALIDATION",
    "Choose a valid role.",
  );
  if ("reason" in cmd)
    assert(
      typeof cmd.reason === "string" &&
        cmd.reason.trim().length >= 3 &&
        cmd.reason.length <= 500,
      400,
      "REASON",
      "Add a reason of 3–500 characters.",
    );
  if ("expectedRevision" in cmd)
    assert(
      Number.isInteger(cmd.expectedRevision) && cmd.expectedRevision > 0,
      400,
      "REVISION",
      "Refresh the current revision.",
    );
  const initial =
    cmd.kind === "create"
      ? null
      : await one(
          db,
          "SELECT event_id FROM volunteer_roles WHERE college_id=? AND id=? LIMIT 1",
          a.collegeId,
          roleId,
        );
  const eventId = cmd.kind === "create" ? cmd.eventId : initial?.event_id;
  assert(
    typeof eventId === "string",
    404,
    "NOT_FOUND",
    "Volunteer role unavailable.",
  );
  const student = "userId" in cmd ? cmd.userId : a.id;
  assert(
    typeof student === "string" && student.length <= 100,
    400,
    "VALIDATION",
    "Choose a valid applicant.",
  );
  if (db.withCommunityWrite && !locked)
    return db.withCommunityWrite(
      a,
      "requestConnection",
      [eventId, student],
      () => volunteerCommand(db, a, cmd, key, true),
    );
  for (let attempt = 0; attempt < 12; attempt++) {
    await access(db, a);
    const guardScopes = [
      ...new Set(["event:" + eventId, "student:" + student]),
    ].sort();
    const revisions = await Promise.all(
      guardScopes.map((s) =>
        one(
          db,
          "SELECT revision FROM volunteer_write_guards WHERE college_id=? AND scope=? LIMIT 1",
          a.collegeId,
          s,
        ),
      ),
    );
    const event = await one(
      db,
      "SELECT * FROM events WHERE college_id=? AND id=? LIMIT 1",
      a.collegeId,
      eventId,
    );
    assert(event, 404, "NOT_FOUND", "Event unavailable.");
    const r =
      cmd.kind === "create"
        ? null
        : await one(
            db,
            "SELECT * FROM volunteer_roles WHERE college_id=? AND id=? LIMIT 1",
            a.collegeId,
            roleId,
          );
    assert(cmd.kind === "create" || r, 404, "NOT_FOUND", "Role unavailable.");
    const managing = [
      "create",
      "edit",
      "close",
      "cancel",
      "accept",
      "decline",
    ].includes(cmd.kind);
    if (managing) await lead(db, a, event.club_id);
    else
      assert(
        cmd.kind === "withdraw" || event.status === "published",
        404,
        "NOT_FOUND",
        "Volunteer role unavailable.",
      );
    if(cmd.kind==='create'||cmd.kind==='edit')assert(await one(db,'SELECT 1 FROM clubs WHERE college_id=? AND id=? AND verified=1',a.collegeId,event.club_id),403,'CLUB_UNVERIFIED','Your club must be verified before posting a volunteer call.');
    const fp = JSON.stringify(["volunteering", cmd]);
    const prior = await one(
      db,
      "SELECT fingerprint,result FROM mutations WHERE college_id=? AND user_id=? AND id=? LIMIT 1",
      a.collegeId,
      a.id,
      key,
    );
    if (prior) {
      assert(
        prior.fingerprint === fp,
        409,
        "IDEMPOTENCY_CONFLICT",
        "This key was used for another operation.",
      );
      return JSON.parse(prior.result);
    }
    const now = new Date().toISOString(),
      writes: Statement[] = guardScopes.map((scope, i) =>
        db
          .prepare("INSERT INTO volunteer_checks VALUES(?,?,?,?,?,?,?)")
          .bind(
            key + ":" + i,
            a.collegeId,
            scope,
            Number(revisions[i]?.revision ?? 0),
            a.id,
            event.club_id,
            managing ? 1 : 0,
          ),
      );
    const app = r
      ? await one(
          db,
          "SELECT * FROM volunteer_role_applications WHERE college_id=? AND role_id=? AND user_id=? LIMIT 1",
          a.collegeId,
          roleId,
          student,
        )
      : null;
    let status = cmd.kind;
    if (cmd.kind === "create") {
      assert(
        !(await one(
          db,
          "SELECT 1 FROM volunteer_roles WHERE college_id=? AND id=? LIMIT 1",
          a.collegeId,
          roleId,
        )),
        409,
        "ROLE_EXISTS",
        "That role already exists.",
      );
      input(cmd.input, event);
      const v = cmd.input;
      writes.push(
        db
          .prepare(
            "INSERT INTO volunteer_roles(college_id,id,event_id,club_id,title,description,spots,start_ms,end_ms,deadline_ms,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,'open',?,?)",
          )
          .bind(
            a.collegeId,
            roleId,
            eventId,
            event.club_id,
            v.title.trim(),
            v.description.trim(),
            v.spots,
            v.startMs,
            v.endMs,
            v.deadlineMs,
            now,
            now,
          ),
      );
      writes.push(enqueue(db,{id:JSON.stringify(["call",a.collegeId,roleId]),college:a.collegeId,event:eventId,club:event.club_id,kind:"call",title:"Volunteer call: "+v.title.trim(),message:JSON.parse(event.data).title,audience:"followers"}));
      status = "create";
    } else if (
      cmd.kind === "edit" ||
      cmd.kind === "close" ||
      cmd.kind === "cancel"
    ) {
      assert(
        r!.revision === ("expectedRevision" in cmd ? cmd.expectedRevision : 0),
        409,
        "STALE",
        "Role changed. Refresh before retrying.",
      );
      assert(
        r!.status !== "cancelled",
        409,
        "VOLUNTEER_CLOSED",
        "Cancelled roles cannot be changed.",
      );
      if (cmd.kind === "edit") {
        input(cmd.input, event);
        const v = cmd.input,
          filled = await one(
            db,
            "SELECT count(*) n FROM volunteer_role_applications WHERE college_id=? AND role_id=? AND status='accepted'",
            a.collegeId,
            roleId,
          );
        assert(
          v.spots >= Number(filled?.n ?? 0),
          409,
          "VOLUNTEER_FULL",
          "Places cannot be reduced below accepted volunteers.",
        );
        assert(
          !Number(filled?.n ?? 0) ||
            (v.startMs === Number(r!.start_ms) &&
              v.endMs === Number(r!.end_ms)),
          409,
          "VOLUNTEER_ACCEPTED_WINDOW",
          "Accepted shifts cannot be moved. Close or cancel the role and contact volunteers.",
        );
        writes.push(
          db
            .prepare(
              "UPDATE volunteer_roles SET title=?,description=?,spots=?,start_ms=?,end_ms=?,deadline_ms=?,status='open',pause_reason='',revision=revision+1,updated_at=? WHERE college_id=? AND id=?",
            )
            .bind(
              v.title.trim(),
              v.description.trim(),
              v.spots,
              v.startMs,
              v.endMs,
              v.deadlineMs,
              now,
              a.collegeId,
              roleId,
            ),
        );
      } else
        writes.push(
          db
            .prepare(
              "UPDATE volunteer_roles SET status=?,revision=revision+1,updated_at=? WHERE college_id=? AND id=?",
            )
            .bind(
              cmd.kind === "close" ? "closed" : "cancelled",
              now,
              a.collegeId,
              roleId,
            ),
        );
    } else {
      if (cmd.kind === "apply" || cmd.kind === "accept") {
        assert(
          (cmd.kind === "accept"
            ? r!.status !== "cancelled"
            : r!.status === "open") &&
            !r!.pause_reason &&
            event.status === "published" &&
            JSON.parse(event.data).details.venueState !== "changed" &&
            Date.now() < Number(r!.start_ms),
          409,
          "VOLUNTEER_CLOSED",
          "This role is closed, paused or has started.",
        );
        const n = await one(
          db,
          "SELECT count(*) n FROM volunteer_role_applications WHERE college_id=? AND role_id=? AND status='accepted'",
          a.collegeId,
          roleId,
        );
        assert(
          Number(n?.n ?? 0) < Number(r!.spots) ||
            (cmd.kind === "apply" && app?.status === "accepted"),
          409,
          "VOLUNTEER_FULL",
          "All places are filled.",
        );
      }
      if (cmd.kind === "apply") {
        assert(
          Date.now() < Number(r!.deadline_ms),
          409,
          "DEADLINE",
          "The application deadline has passed.",
        );
        assert(
          !app || ["applied", "accepted", "withdrawn"].includes(app.status),
          409,
          "DECLINED",
          "The club has declined this application.",
        );
        if (!app || app.status === "withdrawn")
          writes.push(
            db
              .prepare(
                "INSERT INTO volunteer_role_applications(college_id,role_id,user_id,status,created_at,updated_at) VALUES(?,?,?,'applied',?,?) ON CONFLICT(college_id,role_id,user_id) DO UPDATE SET status='applied',reason='',revision=volunteer_role_applications.revision+1,start_ms=NULL,end_ms=NULL,active_shift=0,updated_at=excluded.updated_at",
              )
              .bind(a.collegeId, roleId, a.id, now, now),
          );
      } else {
        assert(app, 404, "NOT_FOUND", "Volunteer role unavailable.");
        assert(
          app.revision ===
            ("expectedRevision" in cmd ? cmd.expectedRevision : 0),
          409,
          "STALE",
          "Application changed. Refresh before retrying.",
        );
        assert(
          ["applied", "accepted"].includes(app.status),
          409,
          "APPLICATION_STATE",
          "This application is no longer active.",
        );
        if (cmd.kind === "accept") {
          await access(db, { ...a, id: student });
          assert(
            app.status === "applied",
            409,
            "APPLICATION_STATE",
            "Only a pending application can be accepted.",
          );
          assert(
            !(await one(
              db,
              "SELECT 1 FROM volunteer_role_applications WHERE college_id=? AND user_id=? AND status='accepted' AND active_shift=1 AND role_id<>? AND start_ms<? AND end_ms>? LIMIT 1",
              a.collegeId,
              student,
              roleId,
              r!.end_ms,
              r!.start_ms,
            )),
            409,
            "VOLUNTEER_OVERLAP",
            "This student already has an overlapping accepted shift.",
          );
        }
        writes.push(
          db
            .prepare(
              "UPDATE volunteer_role_applications SET status=?,reason=?,revision=revision+1,updated_at=?,start_ms=?,end_ms=?,active_shift=? WHERE college_id=? AND role_id=? AND user_id=?",
            )
            .bind(
              cmd.kind === "accept"
                ? "accepted"
                : cmd.kind === "decline"
                  ? "declined"
                  : "withdrawn",
              cmd.reason.trim(),
              now,
              cmd.kind === "accept" ? r!.start_ms : null,
              cmd.kind === "accept" ? r!.end_ms : null,
              cmd.kind === "accept" ? 1 : 0,
              a.collegeId,
              roleId,
              student,
            ),
        );
        if (cmd.kind === "accept" || cmd.kind === "decline")
          writes.push(
            enqueue(db, {
              id:
                "volunteer-decision:" +
                a.collegeId +
                ":" +
                roleId +
                ":" +
                student +
                ":" +
                (Number(app.revision) + 1),
              college: a.collegeId,
              event: eventId,
              club: event.club_id,
              kind:
                "volunteer-decision:" +
                roleId +
                ":" +
                student +
                ":" +
                (Number(app.revision) + 1),
              title:
                cmd.kind === "accept"
                  ? "Volunteer application accepted"
                  : "Volunteer application declined",
              message: r!.title + ": " + cmd.reason.trim(),
              userId: student,
            }),
          );
      }
    }
    const result = { roleId, status };
    writes.push(
      db
        .prepare("INSERT INTO volunteer_audit VALUES(?,?,?,?,?,?,?,?)")
        .bind(
          a.collegeId,
          a.id + ":" + key,
          roleId,
          a.id,
          managing && !["accept", "decline"].includes(cmd.kind)
            ? null
            : student,
          cmd.kind,
          "reason" in cmd ? cmd.reason.trim() : "Role " + cmd.kind,
          now,
        ),
      db
        .prepare("INSERT INTO mutations VALUES(?,?,?,?,?,?)")
        .bind(a.collegeId, a.id, key, fp, JSON.stringify(result), now),
      ...guardScopes.map((_, i) =>
        db
          .prepare("DELETE FROM volunteer_checks WHERE id=?")
          .bind(key + ":" + i),
      ),
    );
    try {
      await db.batch(writes);
      return result;
    } catch (e) {
      const message = (e as Error).message;
      if (/VOLUNTEER_PERMISSION/.test(message))
        throw new HttpError(
          403,
          "PERMISSION",
          "Your active membership or club lead assignment changed.",
        );
      if (/VOLUNTEER_RETRY/.test(message)) {
        if (attempt < 11) continue;
        throw new HttpError(
          409,
          "RETRY_CONFLICT",
          "This role changed. Retry using the same request key.",
        );
      }
      if (/volunteer_no_overlap|VOLUNTEER_OVERLAP/.test(message))
        throw new HttpError(
          409,
          "VOLUNTEER_OVERLAP",
          "This student has an overlapping accepted shift.",
        );
      if (/VOLUNTEER_FULL/.test(message))
        throw new HttpError(409, "VOLUNTEER_FULL", "All places are filled.");
      if (/VOLUNTEER_(CLOSED|WINDOW|ACCEPTED_WINDOW)/.test(message))
        throw new HttpError(
          409,
          "VOLUNTEER_CONFLICT",
          "The role window or status changed. Refresh and retry.",
        );
      throw e;
    }
  }
  throw new HttpError(409, "RETRY_CONFLICT", "Refresh and retry.");
}

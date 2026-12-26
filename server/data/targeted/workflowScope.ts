import type { Account, Database, Env, Snapshot } from "../../types";
import { assert, HttpError } from "../../http/errors";
import { loadScope } from "./scope";
import type {
  Actor,
  WorkflowState,
  WorkflowBooking,
  WorkflowVenue,
} from "../../../src/services/workflow/engine";
export type Selection = {
  id?: string;
  venueId?: string;
  date?: string;
  clubId?: string;
  facultyId?: string;
  reviewerIds?: string[];
  cursor?: string;
  maintenance?: boolean;
  command?: boolean;
};
export const encode = (v: unknown) => btoa(JSON.stringify(v));
export function decode(s: string) {
  try {
    assert(s.length <= 8000, 400, "CURSOR", "Invalid page cursor.");
    const v = JSON.parse(atob(s));
    assert(
      v &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        Object.values(v).every((x) => typeof x === "string" && x.length <= 200),
      400,
      "CURSOR",
      "Invalid page cursor.",
    );
    return v as Record<string, string>;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "CURSOR", "Invalid page cursor.");
  }
}
/** SQL scope precedes pagination; no college snapshot or silent 100-row cap. */
export async function workflowScope(
  db: Database,
  a: Account,
  env: Env,
  q: Selection = {},
) {
  const col = a.collegeId,
    u = a.id,
    cursors = q.cursor ? decode(q.cursor) : {},
    next: Record<string, string> = {};
  const staff = await db
    .prepare(
      "SELECT * FROM workflow_staff WHERE college_id=? AND user_id=? LIMIT 1",
    )
    .bind(col, u)
    .first();
  const lead = await db
    .prepare(
      "SELECT m.club_id FROM club_memberships m WHERE m.college_id=? AND m.user_id=? AND m.role='lead' AND NOT EXISTS(SELECT 1 FROM admin_club_state st WHERE st.college_id=m.college_id AND st.club_id=m.club_id AND st.state IN ('archived','suspended')) ORDER BY m.club_id",
    )
    .bind(col, u)
    .all<{club_id:string}>();
  const actor: Actor = {
    id: u,
    name: a.name,
    collegeId: col,
    role: (staff?.role ?? (lead.results.length ? "lead" : "student")) as Actor["role"],
    clubIds: staff
      ? JSON.parse(String(staff.clubs))
      : lead.results.map(row=>row.club_id),
    departments: staff ? JSON.parse(String(staff.departments)) : [],
    venueIds: staff ? JSON.parse(String(staff.venues)) : [],
  };
  const target = q.id
    ? await db
        .prepare(
          "SELECT * FROM booking_requests WHERE college_id=? AND id=? LIMIT 1",
        )
        .bind(col, q.id)
        .first()
    : null;
  const venueId = q.venueId ?? String(target?.venue_id ?? ""),
    date = q.date ?? String(target?.date ?? "");
  const snapshot = await loadScope(db, a, {
    venueId,
    date,
    bookingId: q.id,
    clubId:
      q.clubId ?? (target ? JSON.parse(String(target.data)).clubId : undefined),
    otherUserId: target ? String(target.user_id) : undefined,
  });
  if (staff)
    for (const m of snapshot.directory.memberships)
      if (m.userId===u && m.role==="lead" && !actor.clubIds.includes(m.clubId))
        actor.clubIds.push(m.clubId);
  let filter = "1=0",
    v: unknown[] = [];
  if (q.maintenance) {
    const ttl = Number(env.HOLD_TTL_MINUTES ?? 120);
    let thresholds: number[];
    try {
      thresholds = JSON.parse(
        env.BOOKING_REMINDER_MINUTES ??
          JSON.stringify([60, 15].filter((n) => n <= ttl)),
      );
    } catch {
      throw new HttpError(
        503,
        "CONFIGURATION",
        "Reminder thresholds are invalid.",
      );
    }
    filter =
      "((b.status='pending' AND (EXISTS(SELECT 1 FROM booking_reminder_schedule rs WHERE rs.college_id=b.college_id AND rs.booking_id=b.id AND rs.done=0 AND rs.due_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') AND NOT EXISTS(SELECT 1 FROM booking_notices fired WHERE fired.college_id=rs.college_id AND fired.id='reminder:'||rs.booking_id||':'||rs.threshold)) OR b.expires_at<=? " +
      thresholds
        .map(
          () =>
            "OR(b.expires_at<=? AND NOT EXISTS(SELECT 1 FROM booking_notices bn WHERE bn.college_id=b.college_id AND bn.id='reminder:'||b.id||':'||?))",
        )
        .join(" ") +
      " OR(json_extract(b.data,'$.chainVersion') IS NULL AND wc.version>0))) OR EXISTS(SELECT 1 FROM events le WHERE le.college_id=b.college_id AND json_extract(le.data,'$.details.linkedBookingId')=b.id AND b.status<>'confirmed' AND COALESCE(json_extract(le.data,'$.details.venueState'),'')<>'changed'))";
    v = [
      new Date(Date.now()).toISOString(),
      ...thresholds.flatMap((n) => [
        new Date(Date.now() + n * 60000).toISOString(),
        String(n),
      ]),
    ];
  } else if (venueId && q.command) {
    filter =
      "b.venue_id=? AND(b.id=? OR(b.date=? AND b.status IN('pending','confirmed')))";
    v = [venueId, q.id ?? "", date];
  } else if (actor.role === "super-admin") {
    filter = "1=1";
  } else if (actor.role === "lead") {
    filter =
      "(EXISTS(SELECT 1 FROM club_memberships lm WHERE lm.college_id=b.college_id AND lm.user_id=? AND lm.role='lead' AND lm.club_id=json_extract(b.data,'$.clubId')) OR(b.user_id=? AND json_extract(b.data,'$.clubId') IS NULL))";
    v = [u, u];
  } else if (["faculty", "hod", "resource-admin"].includes(actor.role)) {
    if (actor.role === "resource-admin") {
      filter = "b.venue_id IN(SELECT j.value FROM json_each(?) AS j)";
      v = [JSON.stringify(actor.venueIds)];
    } else {
      const department = "COALESCE(json_extract(b.data,'$.department'),json_extract(vr.data,'$.department'),'unassigned') IN(SELECT value FROM json_each(?))";
      // A committed faculty snapshot survives coordinator changes and is private to that reviewer.
      const savedFaculty = `(SELECT json_extract(reviewer.value,'$.id')
        FROM json_each(b.data,'$.chain') step
        JOIN json_each(b.data,'$.reviewAssignments') reviewer ON reviewer.key=json_extract(step.value,'$.id')
        WHERE json_extract(step.value,'$.role')='faculty' AND json_extract(b.data,'$.clubId')<>'' LIMIT 1)`;
      const venues = "(?='[]' OR b.venue_id IN(SELECT value FROM json_each(?)))";
      filter = actor.role === "faculty"
        ? `COALESCE(${savedFaculty},CASE WHEN ${department} OR json_extract(b.data,'$.clubId') IN(SELECT value FROM json_each(?)) THEN ? END)=? AND ${venues}`
        : `${department} AND ${venues}`;
      v = [
        JSON.stringify(actor.departments),
        ...(actor.role === "faculty" ? [JSON.stringify(actor.clubIds), u, u] : []),
        JSON.stringify(actor.venueIds),
        JSON.stringify(actor.venueIds),
      ];
      if (actor.role === "hod")
        filter +=
          " AND replace(COALESCE(json_extract(b.data,'$.chain'),wc.steps,''),' ','') LIKE '%\"role\":\"hod\"%'";
      filter = "("+filter+") OR b.user_id=?";
      v.push(u);
    }
  }
  if (q.id && !q.command && !q.maintenance) {
    filter = "(" + filter + ") AND b.id=?";
    v.push(q.id);
  }
  const rr = await db
    .prepare(
      `SELECT b.* FROM booking_requests b LEFT JOIN venue_resources vr ON vr.college_id=b.college_id AND vr.id=b.venue_id LEFT JOIN workflow_chains wc ON wc.college_id=b.college_id AND wc.venue_id=b.venue_id WHERE b.college_id=? AND (${filter}) AND b.id>? AND ?<>'~' ORDER BY b.id LIMIT ?`,
    )
    .bind(
      col,
      ...v,
      cursors.requests ?? "",
      cursors.requests ?? "",
      q.maintenance ? 10 : 101,
    )
    .all();
  if (rr.results.length > 100) next.requests = String(rr.results[99].id);
  else next.requests = "~";
  const rows = rr.results.slice(0, 100);
  const configs = await db
    .prepare(
      "SELECT v.*,c.version,c.steps FROM venue_resources v LEFT JOIN workflow_chains c ON c.college_id=v.college_id AND c.venue_id=v.id WHERE v.college_id=? AND NOT EXISTS(SELECT 1 FROM admin_resources ar WHERE ar.college_id=v.college_id AND ar.venue_id=v.id AND ar.archived=1) AND v.id>? AND(?='' OR v.id=?) ORDER BY v.id LIMIT 101",
    )
    .bind(col, cursors.venues ?? "", venueId, venueId)
    .all();
  if (configs.results.length > 100)
    next.venues = String(configs.results[99].id);
  else next.venues = "~";
  const vr = [...configs.results.slice(0, 100)],
    missingVenues = [...new Set(rows.map((r) => String(r.venue_id)))].filter(
      (id) => !vr.some((v) => v.id === id),
    );
  for (let n = 0; n < missingVenues.length; n += 40) {
    const chunk = missingVenues.slice(n, n + 40);
    const v = await db
      .prepare(
        `SELECT v.*,c.version,c.steps FROM venue_resources v LEFT JOIN workflow_chains c ON c.college_id=v.college_id AND c.venue_id=v.id WHERE v.college_id=? AND NOT EXISTS(SELECT 1 FROM admin_resources ar WHERE ar.college_id=v.college_id AND ar.venue_id=v.id AND ar.archived=1) AND v.id IN(${chunk.map(() => "?").join(",")}) LIMIT 40`,
      )
      .bind(col, ...chunk)
      .all();
    vr.push(...v.results);
  }
  const venues: WorkflowVenue[] = vr.map((v) => ({
    id: String(v.id),
    name: String(v.name),
    department: String(JSON.parse(String(v.data)).department ?? "unassigned"),
    capacity: JSON.parse(String(v.data)).capacity,
    version: Number(v.version ?? 0),
    steps: v.steps ? JSON.parse(String(v.steps)) : [],
    hours: {
      opens: Number(v.opens_minutes) / 60,
      closes: Number(v.closes_minutes) / 60,
      increment: Number(v.increment_minutes) / 60,
    },
  }));
  const requests: WorkflowBooking[] = [];
  const legacy: string[] = [];
  const legacyOwners = new Map<string, string>();
  const missing = rows
    .filter((r) => {const b=JSON.parse(String(r.data));return !b.clubId&&b.bookFor!=="department"})
    .map((r) => String(r.id));
  for (let n = 0; n < missing.length; n += 40) {
    const chunk = missing.slice(n, n + 40);
    const ms = await db
      .prepare(
        `SELECT b.id,MIN(m.club_id) club_id,COUNT(m.club_id) n FROM booking_requests b LEFT JOIN club_memberships m ON m.college_id=b.college_id AND m.user_id=b.user_id AND m.role='lead' WHERE b.college_id=? AND b.id IN(${chunk.map(() => "?").join(",")}) GROUP BY b.id LIMIT 40`,
      )
      .bind(col, ...chunk)
      .all();
    for (const r of ms.results)
      legacyOwners.set(
        String(r.id),
        Number(r.n) === 1 ? String(r.club_id) : "",
      );
  }
  const legacyPolicy=rows.some(r=>!JSON.parse(String(r.data)).reminderMinutes)?await db.prepare('SELECT legacy_reminder_minutes FROM college_settings WHERE college_id=?').bind(col).first<{legacy_reminder_minutes:string}>():null;
  const legacyReminders=JSON.parse(legacyPolicy?.legacy_reminder_minutes??env.BOOKING_REMINDER_MINUTES??'[60,15]');
  for (const r of rows) {
    const b = JSON.parse(String(r.data)),
      venue = venues.find((v) => v.id === r.venue_id);
    let club = b.clubId;
    if (!club && b.bookFor!=="department") club = legacyOwners.get(String(r.id)) ?? "";
    if (actor.role === "lead" && !venueId && !actor.clubIds.includes(club))
      actor.clubIds.push(club);
    const x = {
      ...b,
      reminderMinutes:b.reminderMinutes??legacyReminders,
      id: String(r.id),
      venueId: String(r.venue_id),
      ownerId: String(r.user_id),
      clubId: club,
      clubName: b.clubName ?? club ?? "Unassigned legacy request",
      department: b.department ?? venue?.department ?? "unassigned",
      date: String(r.date),
      start: Number(r.start_minutes) / 60,
      end: Number(r.end_minutes) / 60,
      status: String(r.status),
      expiresAt: String(r.expires_at),
      purpose:
        b.purpose ?? "Legacy hold · operator must verify club and purpose",
      attendees: b.attendees ?? 0,
      revision: b.revision ?? 1,
      chainVersion: b.chainVersion ?? venue?.version ?? 0,
      chain: b.chainVersion ? b.chain : structuredClone(venue?.steps ?? []),
      step: b.step ?? 0,
    } as WorkflowBooking;
    requests.push(x);
    if (r.status === "pending" && !b.chainVersion && venue?.version)
      legacy.push(x.id);
  }
  const ids = requests.map((r) => r.id),
    events: Snapshot["state"]["events"] = [];
  for (let n = 0; n < ids.length; n += 40) {
    const chunk = ids.slice(n, n + 40),
      ph = chunk.map(() => "?").join(",");
    const ers = await db
      .prepare(
        `SELECT data FROM events WHERE college_id=? AND json_extract(data,'$.details.linkedBookingId') IN(${ph}) ORDER BY id LIMIT 40`,
      )
      .bind(col, ...chunk)
      .all();
    events.push(...ers.results.map((r) => JSON.parse(String(r.data))));
    const leads = await db
      .prepare(
        `SELECT m.id,m.user_id userId,m.club_id clubId,m.role FROM booking_requests b JOIN club_memberships m ON m.college_id=b.college_id AND m.user_id=CASE WHEN json_extract(b.data,'$.requestedByStaff') IS NOT NULL THEN (SELECT MIN(l.user_id) FROM club_memberships l WHERE l.college_id=b.college_id AND l.club_id=json_extract(b.data,'$.clubId') AND l.role='lead') ELSE b.user_id END AND m.club_id=json_extract(b.data,'$.clubId') AND m.role='lead' WHERE b.college_id=? AND b.id IN(${ph}) LIMIT 40`,
      )
      .bind(col, ...chunk)
      .all();
    snapshot.directory.memberships.push(...(leads.results as any));
  }
  const extra =
    !q.id && actor.role === "super-admin"
      ? " OR(b.id IS NULL AND(EXISTS(SELECT 1 FROM venue_resources av WHERE av.college_id=ar.college_id AND av.id=ar.request_id) OR EXISTS(SELECT 1 FROM resource_blocks ab WHERE ab.college_id=ar.college_id AND ab.id=ar.request_id)))"
      : !q.id && actor.role === "resource-admin"
        ? " OR(b.id IS NULL AND EXISTS(SELECT 1 FROM resource_blocks ab WHERE ab.college_id=ar.college_id AND ab.id=ar.request_id AND ab.venue_id IN(SELECT j.value FROM json_each(?) AS j)))"
        : "";
  const ar = await db
    .prepare(
      `SELECT ar.data,ar.id FROM booking_audit ar LEFT JOIN booking_requests b ON b.college_id=ar.college_id AND b.id=ar.request_id LEFT JOIN venue_resources vr ON vr.college_id=b.college_id AND vr.id=b.venue_id LEFT JOIN workflow_chains wc ON wc.college_id=b.college_id AND wc.venue_id=b.venue_id WHERE ar.college_id=? AND ((b.id IS NOT NULL AND (${filter}))${extra}) AND ar.id>? AND ?<>'~' ORDER BY ar.id LIMIT 101`,
    )
    .bind(
      col,
      ...v,
      ...(extra.includes("json_each(?)")
        ? [JSON.stringify(actor.venueIds)]
        : []),
      cursors.audit ?? "",
      cursors.audit ?? "",
    )
    .all();
  const audit: WorkflowState["audit"] = ar.results
    .slice(0, 100)
    .map((r) => JSON.parse(String(r.data)));
  if (ar.results.length > 100) next.audit = String(ar.results[99].id);
  else next.audit = "~";
  snapshot.state.events = events;
  const missingClubs = [...new Set(requests.map((r) => r.clubId))].filter(
    (id) => id && !snapshot.directory.clubs.some((c) => c.id === id),
  );
  for (let n = 0; n < missingClubs.length; n += 40) {
    const chunk = missingClubs.slice(n, n + 40);
    const cr = await db
      .prepare(
        `SELECT id,name,initials,verified FROM clubs WHERE college_id=? AND id IN(${chunk.map(() => "?").join(",")}) LIMIT 40`,
      )
      .bind(col, ...chunk)
      .all();
    snapshot.directory.clubs.push(
      ...(cr.results.map((r) => ({ ...r, verified: !!r.verified })) as any),
    );
  }
  for (const b of requests)
    b.clubName =
      snapshot.directory.clubs.find((c) => c.id === b.clubId)?.name ??
      b.clubName;
  const clubCoordinators=Object.fromEntries((await db.prepare(
    "SELECT club_id,coordinator FROM admin_club_state WHERE college_id=? AND coordinator IS NOT NULL AND coordinator<>'' AND club_id IN(SELECT value FROM json_each(?))")
    .bind(col,JSON.stringify(q.clubId ? [q.clubId] : actor.role==="lead" ? actor.clubIds : []))
    .all<{club_id:string;coordinator:string}>()).results.map(row=>[row.club_id,row.coordinator]));
  const explicitReviewers=[u,q.facultyId,...(q.reviewerIds??[]),...Object.values(clubCoordinators),
    ...(venues.find(venue=>venue.id===venueId)?.steps.map(step=>step.reviewerId)??[])].filter(Boolean);
  const reviewersRows = await db
    .prepare(
      "SELECT s.*,u.name FROM workflow_staff s JOIN users u ON u.id=s.user_id JOIN college_memberships m ON m.college_id=s.college_id AND m.user_id=s.user_id AND m.active=1 WHERE s.college_id=? AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=s.user_id) AND s.user_id>? AND(?='' OR s.user_id IN(SELECT value FROM json_each(?))) ORDER BY s.user_id LIMIT 101",
    )
    .bind(col, cursors.reviewers ?? "", venueId, JSON.stringify(explicitReviewers))
    .all();
  if (reviewersRows.results.length > 100)
    next.reviewers = String(reviewersRows.results[99].user_id);
  else next.reviewers = "~";
  const reviewers: Actor[] = reviewersRows.results
    .slice(0, 100)
    .map((r) => ({
      id: String(r.user_id),
      name: String(r.name),
      collegeId: col,
      role: String(r.role) as Actor["role"],
      clubIds: JSON.parse(String(r.clubs)),
      venueIds: JSON.parse(String(r.venues)),
      departments: JSON.parse(String(r.departments)),
    }));
  if (venueId) {
    const venue = venues.find((v) => v.id === venueId);
    for (const role of ["faculty", "hod", "resource-admin"]) {
      const witness = await db
        .prepare(
          "SELECT s.*,u.name FROM workflow_staff s JOIN users u ON u.id=s.user_id JOIN college_memberships m ON m.college_id=s.college_id AND m.user_id=s.user_id AND m.active=1 WHERE s.college_id=? AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=s.user_id) AND s.role=? AND ((s.role='resource-admin' AND ? IN(SELECT j.value FROM json_each(s.venues) AS j)) OR(s.role IN('faculty','hod') AND (s.venues='[]' OR ? IN(SELECT j.value FROM json_each(s.venues) AS j)) AND (? IN(SELECT j.value FROM json_each(s.departments) AS j) OR(s.role='faculty' AND((?='' AND s.clubs<>'[]') OR ? IN(SELECT j.value FROM json_each(s.clubs) AS j)))))) ORDER BY CASE WHEN ? IN(SELECT j.value FROM json_each(s.clubs) AS j) THEN 0 ELSE 1 END,s.user_id LIMIT 1",
        )
        .bind(
          col,
          role,
          venueId,
          venueId,
          venue?.department ?? "",
          q.clubId ?? requests.find((r) => r.id === q.id)?.clubId ?? "",
          q.clubId ?? requests.find((r) => r.id === q.id)?.clubId ?? "",
          q.clubId ?? requests.find((r) => r.id === q.id)?.clubId ?? "",
        )
        .first();
      if (witness && !reviewers.some((x) => x.id === witness.user_id))
        reviewers.push({
          id: String(witness.user_id),
          name: String(witness.name),
          collegeId: col,
          role: role as Actor["role"],
          clubIds: JSON.parse(String(witness.clubs)),
          venueIds: JSON.parse(String(witness.venues)),
          departments: JSON.parse(String(witness.departments)),
        });
    }
  }
  const blocks = await db
    .prepare(
      "SELECT data,id FROM resource_blocks WHERE college_id=? AND (?='' OR venue_id=?) AND id>? ORDER BY id LIMIT 101",
    )
    .bind(col, venueId, venueId, cursors.blocks ?? "")
    .all();
  if (blocks.results.length > 100) next.blocks = String(blocks.results[99].id);
  else next.blocks = "~";
  const notices = await db
    .prepare(
      "SELECT n.data,n.id FROM booking_notices n WHERE n.college_id=? AND n.id>? AND EXISTS(SELECT 1 FROM club_memberships m WHERE m.college_id=n.college_id AND m.club_id=n.club_id AND m.user_id=? AND m.role='lead') ORDER BY n.id LIMIT 101",
    )
    .bind(col, cursors.notices ?? "", u)
    .all();
  if (notices.results.length > 100)
    next.notices = String(notices.results[99].id);
  else next.notices = "~";
  if (q.maintenance) {
    let thresholds: number[];
    try {
      thresholds = JSON.parse(
        env.BOOKING_REMINDER_MINUTES ??
          JSON.stringify(
            [60, 15].filter((n) => n <= Number(env.HOLD_TTL_MINUTES ?? 120)),
          ),
      );
    } catch {
      throw new HttpError(
        503,
        "CONFIGURATION",
        "Reminder thresholds are invalid.",
      );
    }
    const receiptIds = requests.flatMap((b) =>
      (b.reminderMinutes??thresholds).map((n) => "reminder:" + b.id + ":" + n),
    );
    for (let n = 0; n < receiptIds.length; n += 40) {
      const chunk = receiptIds.slice(n, n + 40);
      const rs = await db
        .prepare(
          `SELECT data FROM booking_notices WHERE college_id=? AND id IN(${chunk.map(() => "?").join(",")}) LIMIT 40`,
        )
        .bind(col, ...chunk)
        .all();
      for (const r of rs.results) {
        const value = JSON.parse(String(r.data));
        if (
          !notices.results.some(
            (x) => JSON.parse(String(x.data)).id === value.id,
          )
        )
          notices.results.push({ data: r.data, id: value.id });
      }
    }
  }
  const ttl = Number(env.HOLD_TTL_MINUTES ?? 120);
  assert(
    Number.isFinite(ttl) && ttl >= 1 && ttl <= 10080,
    503,
    "CONFIGURATION",
    "Hold lifetime is invalid.",
  );
  let reminders: number[];
  try {
    reminders = JSON.parse(
      env.BOOKING_REMINDER_MINUTES ??
        JSON.stringify([60, 15].filter((x) => x <= ttl)),
    );
  } catch {
    throw new HttpError(
      503,
      "CONFIGURATION",
      "Reminder thresholds are invalid.",
    );
  }
  assert(
    reminders.every((x) => Number.isInteger(x) && x > 0 && x <= ttl),
    503,
    "CONFIGURATION",
    "Reminder thresholds are invalid.",
  );
  const s: WorkflowState = {
    schemaVersion: 1,
    collegeId: col,
    revision: snapshot.revision,
    ttlMinutes: ttl,
    reminderMinutes: reminders,
    reviewers,
    clubCoordinators,
    venues,
    requests,
    blocks: blocks.results.slice(0, 100).map((r) => {const block=JSON.parse(String(r.data));delete block.kept;return block;}),
    audit,
    notices: (q.maintenance
      ? notices.results
      : notices.results.slice(0, 100)
    ).map((r) => JSON.parse(String(r.data))),
    receipts: {},
  };
  return {
    s,
    actor,
    facultyClubIds: actor.role === "faculty" ? JSON.parse(String(staff?.clubs ?? "[]")) as string[] : [],
    snapshot: snapshot as Snapshot,
    legacy,
    page: {
      nextCursor: Object.values(next).some((x) => x !== "~")
        ? encode({ ...cursors, ...next })
        : null,
    },
  };
}

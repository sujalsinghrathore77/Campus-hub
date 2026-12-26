import type { Account, Database, Statement } from "../types";
import { assert } from "../http/errors";
import { workflowScope } from "../data/targeted/workflowScope";
import { writes, deliveries } from "./workflow";
import { stateDiff } from "../db/snapshot";
import { reconcileBookingEvents } from "../../src/services/bookingEvents/domain";
import {
  cancelWorkflowBooking,
  live,
} from "../../src/services/workflow/engine";
import type { WorkflowBooking } from "../../src/services/workflow/engine";

export const waitingBefore = () =>
  new Date(Date.now() - 48 * 3600000).toISOString();
export const openReports =
  "FROM moderation_reports r JOIN questions q ON q.college_id=r.college_id AND q.id=r.question_id LEFT JOIN admin_question_moderation m ON m.college_id=q.college_id AND m.question_id=q.id WHERE r.college_id=? AND COALESCE(m.status,'open')='open' AND json_extract(q.data,'$.deletedAt') IS NULL";
const iso = () => new Date().toISOString();
const sql =
  (db: Database) =>
  (query: string, ...values: unknown[]) =>
    db.prepare(query).bind(...values);
const status = (b: WorkflowBooking) =>
  b.status === "pending" && !live(b, Date.now()) ? "expired" : b.status;

function reviewers(b: WorkflowBooking) {
  const step = b.chain[b.step];
  return {
    predicate: `s.college_id=? AND s.role=? AND s.user_id<>? AND EXISTS(SELECT 1 FROM college_memberships m WHERE m.college_id=s.college_id AND m.user_id=s.user_id AND m.active=1) AND
    ((s.role='resource-admin' AND ? IN(SELECT j.value FROM json_each(s.venues) AS j)) OR
    (s.role IN ('faculty','hod') AND(s.venues='[]' OR ? IN(SELECT j.value FROM json_each(s.venues) AS j)) AND
    (? IN(SELECT j.value FROM json_each(s.departments) AS j) OR (s.role='faculty' AND ? IN(SELECT j.value FROM json_each(s.clubs) AS j)))))`,
    args: [
      step?.role ?? "",
      b.ownerId,
      b.venueId,
      b.venueId,
      b.department,
      b.clubId,
    ],
  };
}

export async function oversightRead(
  db: Database,
  a: Account,
  section: string,
  q: URLSearchParams,
) {
  const stmt = sql(db),
    col = a.collegeId,
    cursor = q.get("cursor") ?? "",
    id = q.get("id");
  assert(
    cursor.length <= 200 && (!id || id.length <= 200),
    400,
    "VALIDATION",
    "Invalid booking or page.",
  );
  const filter = q.get("filter") ?? "all";
  if (section === "bookings" && id) {
    const row = await stmt(
      "SELECT data FROM booking_requests WHERE college_id=? AND id=?",
      col,
      id,
    ).first<{ data: string }>();
    assert(row, 404, "NOT_FOUND", "Request unavailable.");
    const booking = JSON.parse(row.data) as WorkflowBooking;
    const { predicate, args } = reviewers(booking);
    const [history, eligible] = await Promise.all([
      stmt(
        "SELECT data FROM booking_audit WHERE college_id=? AND request_id=? ORDER BY created_at DESC,id DESC LIMIT 50",
        col,
        id,
      ).all<{ data: string }>(),
      status(booking) === "pending"
        ? stmt(
            "SELECT s.user_id id,u.name FROM workflow_staff s JOIN users u ON u.id=s.user_id WHERE " +
              predicate +
              " AND s.user_id>? ORDER BY s.user_id LIMIT 21",
            col,
            ...args,
            cursor,
          ).all<{ id: string; name: string }>()
        : null,
    ]);
    return {
      booking: { ...booking, status: status(booking) },
      history: history.results.map((r) => JSON.parse(r.data)),
      reviewers: eligible?.results.slice(0, 20) ?? [],
      next:
        eligible && eligible.results.length > 20
          ? eligible.results[19].id
          : null,
    };
  }
  if (section === "bookings") {
    const venue = q.get("venue") ?? "",
      club = q.get("club") ?? "";
    assert(
      venue.length <= 120 &&
        club.length <= 120 &&
        [
          "all",
          "pending",
          "waiting",
          "confirmed",
          "declined",
          "cancelled",
        ].includes(filter),
      400,
      "VALIDATION",
      "Invalid booking filter.",
    );
    const filters = ["b.college_id=?", "b.id>?"];
    const values: unknown[] = [col, cursor];
    if (venue) {
      filters.push("LOWER(COALESCE(v.name,b.venue_id)) LIKE ?");
      values.push("%" + venue.toLowerCase() + "%");
    }
    if (club) {
      filters.push(
        "LOWER(COALESCE(c.name,json_extract(b.data,'$.clubName'),'')) LIKE ?",
      );
      values.push("%" + club.toLowerCase() + "%");
    }
    if (filter === "waiting" || filter === "pending") {
      filters.push("b.status='pending' AND b.expires_at>?");
      values.push(iso());
    }
    if (filter === "waiting") {
      filters.push("json_extract(b.data,'$.createdAt')<?");
      values.push(waitingBefore());
    }
    if (["confirmed", "declined", "cancelled"].includes(filter)) {
      filters.push("b.status=?");
      values.push(filter);
    }
    const rows = (
      await stmt(
        `SELECT b.id,b.data,v.name venue,c.name club FROM booking_requests b
      LEFT JOIN venue_resources v ON v.college_id=b.college_id AND v.id=b.venue_id
      LEFT JOIN clubs c ON c.college_id=b.college_id AND c.id=json_extract(b.data,'$.clubId')
      WHERE ${filters.join(" AND ")} ORDER BY b.id LIMIT 21`,
        ...values,
      ).all<{ id: string; data: string; venue: string; club: string }>()
    ).results;
    return {
      items: rows.slice(0, 20).map((r) => {
        const b = JSON.parse(r.data) as WorkflowBooking;
        return {
          id: r.id,
          title: b.eventName,
          venue: r.venue,
          club: r.club ?? b.clubName,
          date: b.date,
          status: status(b),
        };
      }),
      next: rows.length > 20 ? rows[19].id : null,
    };
  }
  if (filter === "log") {
    const rows = (
      await stmt(
        "SELECT id,operation,reason,created_at,subject_id FROM administration_audit WHERE college_id=? AND id>? AND operation IN ('moderation-remove','moderation-restore','moderation-warn','moderation-keep') ORDER BY id LIMIT 21",
        col,
        cursor,
      ).all<{ id: string }>()
    ).results;
    return {
      items: rows.slice(0, 20),
      next: rows.length > 20 ? rows[19].id : null,
    };
  }
  assert(
    ["open", "removed", "all"].includes(filter),
    400,
    "VALIDATION",
    "Invalid report filter.",
  );
  const rows = (
    await stmt(
      `SELECT q.id,q.data,q.event_id,q.user_id,COALESCE(m.status,'open') status,
      (SELECT COUNT(DISTINCT r.user_id) FROM moderation_reports r WHERE r.college_id=q.college_id AND r.question_id=q.id) reporters,
      (SELECT json_extract(r.data,'$.reason') FROM moderation_reports r WHERE r.college_id=q.college_id AND r.question_id=q.id ORDER BY r.created_at,r.id LIMIT 1) reason,
      (SELECT COALESCE(SUM(h.removals),0) FROM admin_question_moderation h WHERE h.college_id=q.college_id AND h.author_id=q.user_id AND h.question_id<>q.id) earlier
      FROM questions q LEFT JOIN admin_question_moderation m ON m.college_id=q.college_id AND m.question_id=q.id
      WHERE q.college_id=? AND q.id>? AND EXISTS(SELECT 1 FROM moderation_reports r WHERE r.college_id=q.college_id AND r.question_id=q.id)
      AND ((?='removed' AND m.status='removed') OR (?<>'removed' AND json_extract(q.data,'$.deletedAt') IS NULL AND (?='all' OR m.status IS NULL)))
      ORDER BY q.id LIMIT 21`,
      col,
      cursor,
      filter,
      filter,
      filter,
    ).all<{ id: string; data: string }>()
  ).results;
  return {
    items: rows
      .slice(0, 20)
      .map(({ data, ...r }) => ({
        ...r,
        text: JSON.parse(data).text,
        removalReason: JSON.parse(data).adminRemovalReason,
      })),
    next: rows.length > 20 ? rows[19].id : null,
  };
}

export async function oversightWrite(
  db: Database,
  a: Account,
  section: string,
  body: Record<string, unknown>,
  key: string,
) {
  const { action, id, confirm, reason } = body;
  assert(
    typeof id === "string" &&
      id.length > 0 &&
      id.length <= 200 &&
      /^[\w-]{8,100}$/.test(key),
    400,
    "VALIDATION",
    "Invalid request identifier.",
  );
  assert(
    confirm === true &&
      typeof reason === "string" &&
      reason.trim().length >= 5 &&
      reason.length <= 500,
    400,
    "VALIDATION",
    "Confirm and enter a reason of 5–500 characters.",
  );
  const col = a.collegeId,
    stmt = sql(db),
    time = iso(),
    fingerprint = section + ":" + JSON.stringify(body);
  const prior = await stmt(
    "SELECT fingerprint,result FROM mutations WHERE college_id=? AND user_id=? AND id=?",
    col,
    a.id,
    key,
  ).first<{ fingerprint: string; result: string }>();
  if (prior) {
    assert(
      prior.fingerprint === fingerprint,
      409,
      "CONFLICT",
      "Request key already used.",
    );
    return JSON.parse(prior.result);
  }
  const rev = await stmt(
    "SELECT revision FROM colleges WHERE id=?",
    col,
  ).first();
  const guard = crypto.randomUUID();
  const statements: Statement[] = [
    stmt(
      "INSERT INTO transaction_guards VALUES(?,?,?)",
      guard,
      col,
      rev!.revision,
    ),
  ];
  const notice = (
    recipient: string,
    title: string,
    text: string,
    link: { requestId: string } | { eventId: string },
  ) =>
    stmt(
      "INSERT INTO system_notifications(college_id,id,user_id,created_at,data) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
      col,
      key + ":" + recipient,
      recipient,
      time,
      JSON.stringify({ title, text, read: false, ...link }),
    );
  let before: unknown, after: unknown;
  if (section === "bookings") {
    assert(
      ["remind", "reassign", "cancel"].includes(String(action)),
      403,
      "PERMISSION",
      "The console cannot decide approval steps.",
    );
    const { s, actor, snapshot, legacy } = await workflowScope(
      db,
      a,
      { DB: db },
      { id, command: true },
    );
    const next = structuredClone(s),
      b = next.requests.find((row) => row.id === id);
    assert(b, 404, "NOT_FOUND", "Request unavailable.");
    assert(
      b.revision === body.revision && live(b, Date.now()),
      409,
      "CONFLICT",
      "Request changed. Reopen the request to review it.",
    );
    before = { status: b.status, reviewer: b.assignedReviewer ?? null };
    if (action === "cancel") {
      cancelWorkflowBooking(next, actor, b, reason.trim(), Date.now());
      const community = structuredClone(snapshot.state);
      reconcileBookingEvents(next, community, snapshot.directory, Date.now());
      statements.push(
        ...deliveries(db, a, snapshot.state, community),
        ...writes(db, s, next, legacy),
        ...stateDiff(db, snapshot, community),
      );
      statements.push(
        stmt(
          `INSERT INTO system_notifications(college_id,id,user_id,created_at,data)
        SELECT ?,?||m.user_id,m.user_id,?,? FROM college_memberships m WHERE m.college_id=? AND m.active=1
        AND (m.user_id=? OR EXISTS(SELECT 1 FROM booking_audit ba WHERE ba.college_id=m.college_id AND ba.request_id=? AND ba.actor_id=m.user_id AND json_extract(ba.data,'$.action')='approve'))
        AND NOT EXISTS(SELECT 1 FROM club_memberships cm WHERE cm.college_id=m.college_id AND cm.user_id=m.user_id AND cm.club_id=? AND cm.role='lead') ON CONFLICT DO NOTHING`,
          col,
          "admin-cancel:" + id + ":",
          time,
          JSON.stringify({
            title: "Booking cancelled",
            text: reason.trim(),
            requestId: id,
            read: false,
          }),
          col,
          b.ownerId,
          id,
          b.clubId,
        ),
      );
    } else {
      assert(
        b.status === "pending" && b.chain[b.step],
        409,
        "CONFLICT",
        "No current approval step.",
      );
      const { predicate, args } = reviewers(b);
      if (action === "reassign") {
        assert(
          typeof body.reviewer === "string" &&
            body.reviewer !== b.assignedReviewer &&
            (await stmt(
              "SELECT 1 FROM workflow_staff s WHERE " +
                predicate +
                " AND s.user_id=?",
              col,
              ...args,
              body.reviewer,
            ).first()),
          400,
          "VALIDATION",
          "Choose another eligible reviewer.",
        );
        b.assignedReviewer = body.reviewer;
        b.revision++;
        statements.push(
          ...writes(db, s, next, legacy),
          notice(body.reviewer, "Booking review assigned", b.eventName, {
            requestId: id,
          }),
        );
      } else {
        const last = await stmt(
          "SELECT reminded_at FROM admin_booking_reminders WHERE college_id=? AND request_id=?",
          col,
          id,
        ).first<{ reminded_at: string }>();
        assert(
          !last || Date.parse(last.reminded_at) <= Date.now() - 86400000,
          429,
          "RATE_LIMIT",
          "A reviewer reminder was sent in the last 24 hours.",
        );
        assert(
          await stmt(
            "SELECT 1 FROM workflow_staff s WHERE " +
              predicate +
              " AND (?='' OR s.user_id=?) LIMIT 1",
            col,
            ...args,
            b.assignedReviewer ?? "",
            b.assignedReviewer ?? "",
          ).first(),
          409,
          "CONFLICT",
          "Assign an eligible reviewer first.",
        );
        statements.push(
          stmt(
            "INSERT INTO admin_booking_reminders VALUES(?,?,?) ON CONFLICT(college_id,request_id) DO UPDATE SET reminded_at=excluded.reminded_at",
            col,
            id,
            time,
          ),
          stmt(
            "INSERT INTO system_notifications(college_id,id,user_id,created_at,data) SELECT ?,?||s.user_id,s.user_id,?,? FROM workflow_staff s WHERE " +
              predicate +
              " AND (?='' OR s.user_id=?) ON CONFLICT DO NOTHING",
            col,
            key + ":",
            time,
            JSON.stringify({
              title: "Booking review reminder",
              text: b.eventName,
              requestId: id,
              read: false,
            }),
            col,
            ...args,
            b.assignedReviewer ?? "",
            b.assignedReviewer ?? "",
          ),
        );
      }
    }
    after = { status: b.status, reviewer: b.assignedReviewer ?? null };
  } else {
    assert(
      ["remove", "keep", "warn", "restore"].includes(String(action)),
      400,
      "VALIDATION",
      "Unknown moderation action.",
    );
    const row = await stmt(
      "SELECT q.data,q.user_id,q.event_id,m.status,m.previous_hidden_reason FROM questions q LEFT JOIN admin_question_moderation m ON m.college_id=q.college_id AND m.question_id=q.id WHERE q.college_id=? AND q.id=? AND EXISTS(SELECT 1 FROM moderation_reports r WHERE r.college_id=q.college_id AND r.question_id=q.id)",
      col,
      id,
    ).first<{
      data: string;
      user_id: string;
      event_id: string;
      status: string | null;
      previous_hidden_reason: string | null;
    }>();
    assert(row, 404, "NOT_FOUND", "Reported question unavailable.");
    const question = JSON.parse(row.data);
    assert(
      action === "restore"
        ? row.status === "removed"
        : row.status !== "removed" && !question.deletedAt,
      409,
      "CONFLICT",
      "This action is unavailable for the current status.",
    );
    const nextStatus =
      action === "remove"
        ? "removed"
        : action === "restore"
          ? "restored"
          : action === "keep"
            ? "kept"
            : "warned";
    before = { status: row.status ?? "open" };
    after = { status: nextStatus };
    statements.push(
      stmt(
        `INSERT INTO admin_question_moderation VALUES(?,?,?,?,?,?) ON CONFLICT(college_id,question_id) DO UPDATE
      SET status=excluded.status,previous_hidden_reason=excluded.previous_hidden_reason,removals=admin_question_moderation.removals+excluded.removals`,
        col,
        id,
        row.user_id,
        nextStatus,
        action === "remove"
          ? question.hiddenReason
          : row.previous_hidden_reason,
        action === "remove" ? 1 : 0,
      ),
    );
    if (action === "remove" || action === "restore") {
      if (action === "remove") {
        question.hiddenReason = reason.trim();
        question.adminRemovalReason = reason.trim();
      } else {
        question.hiddenReason = row.previous_hidden_reason;
        delete question.adminRemovalReason;
      }
      statements.push(
        stmt(
          "UPDATE questions SET data=? WHERE college_id=? AND id=?",
          JSON.stringify(question),
          col,
          id,
        ),
      );
    }
    if (action === "warn")
      statements.push(
        notice(row.user_id, "Administrator warning", reason.trim(), {
          eventId: row.event_id,
        }),
      );
  }
  statements.push(
    stmt(
      "INSERT INTO administration_audit VALUES(?,?,?,?,?,?,?,?)",
      col,
      guard,
      a.id,
      id,
      (section === "bookings" ? "booking-" : "moderation-") + action,
      reason.trim(),
      time,
      JSON.stringify({ before, after }),
    ),
    stmt(
      "INSERT INTO mutations VALUES(?,?,?,?,?,?)",
      col,
      a.id,
      key,
      fingerprint,
      JSON.stringify({ id }),
      time,
    ),
    stmt("DELETE FROM transaction_guards WHERE id=?", guard),
  );
  await db.batch(statements);
  return { id };
}

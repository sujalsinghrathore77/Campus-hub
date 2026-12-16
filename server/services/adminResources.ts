import type { Account, Database, Statement } from "../types";
import { assert, HttpError } from "../http/errors";
import { superAdmin } from "./accounts";
import { workflowScope } from "../data/targeted/workflowScope";
import { writes, deliveries } from "./workflow";
import { stateDiff } from "../db/snapshot";
import { reconcileBookingEvents } from "../../src/services/bookingEvents/domain";
import { overrideBooking } from "../../src/services/workflow/engine";
const now = () => new Date().toISOString();
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const string = (v: unknown, label: string, max = 120) => {
  assert(
    typeof v === "string" && v.trim().length > 0 && v.trim().length <= max,
    400,
    "VALIDATION",
    "Enter " + label + ".",
  );
  return v.trim();
};
const integer = (v: unknown, min: number, max: number, label: string) => {
  assert(
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max,
    400,
    "VALIDATION",
    "Check " + label + ".",
  );
  return v;
};
const date = (v: unknown) => {
  assert(
    typeof v === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v,
    400,
    "VALIDATION",
    "Choose a valid date.",
  );
  return v;
};
function range(from: unknown, to: unknown) {
  const start = date(from),
    end = date(to);
  assert(
    start >= today() &&
      end >= start &&
      (Date.parse(end) - Date.parse(start)) / 86400000 < 31,
    400,
    "VALIDATION",
    "Choose today or later, up to 31 days per block.",
  );
  return { start, end };
}
export async function affectedResources(
  db: Database,
  a: Account,
  id: string,
  from: string,
  to: string,
) {
  const rows = (
    await db
      .prepare(
        "SELECT id,status,date,data FROM booking_requests WHERE college_id=? AND venue_id=? AND date>=? AND date<=? AND (status='confirmed' OR(status='pending' AND expires_at>?)) ORDER BY date,id LIMIT 101",
      )
      .bind(a.collegeId, id, from, to, now())
      .all()
  ).results;
  assert(
    rows.length <= 100,
    409,
    "BATCH_LIMIT",
    "More than 100 bookings are affected. Use a shorter period.",
  );
  return rows.map((r) => ({
    id: String(r.id),
    eventName: String(JSON.parse(String(r.data)).eventName),
    revision: Number(JSON.parse(String(r.data)).revision ?? 1),
    status: r.status,
    date: r.date,
  }));
}
export async function resourceRead(
  db: Database,
  a: Account,
  q: URLSearchParams,
) {
  await superAdmin(db, a);
  const id = q.get("id");
  if (id) {
    assert(
      await db
        .prepare("SELECT 1 FROM venue_resources WHERE college_id=? AND id=?")
        .bind(a.collegeId, id)
        .first(),
      404,
      "NOT_FOUND",
      "Resource unavailable.",
    );
    const { start, end } =
      q.get("archive") === "1"
        ? { start: today(), end: "9999-12-31" }
        : range(q.get("from"), q.get("to"));
    return { items: await affectedResources(db, a, id, start, end) };
  }
  const filter = q.get("filter") || "Halls",
    cursor = q.get("cursor") || "";
  assert(
    ["Halls", "Sports", "Labs", "Equipment", "Archived"].includes(filter) &&
      cursor.length < 160,
    400,
    "VALIDATION",
    "Choose a resource type.",
  );
  const rows = (
    await db
      .prepare(
        `SELECT v.*,COALESCE(r.archived,0) archived,COALESCE(r.minimum_minutes,30) AS "minimumMinutes",COALESCE(r.maximum_minutes,660) AS "maximumMinutes",COALESCE(r.advance_minutes,0) AS "advanceMinutes",c.steps,c.version,(SELECT MAX(b.date) FROM resource_blocks b WHERE b.college_id=v.college_id AND b.venue_id=v.id AND b.date>=?) AS "blockedUntil",(SELECT u.name FROM workflow_staff s JOIN users u ON u.id=s.user_id WHERE s.college_id=v.college_id AND s.role='resource-admin' AND v.id IN(SELECT j.value FROM json_each(s.venues) AS j) ORDER BY s.user_id LIMIT 1) AS "resourceAdmin" FROM venue_resources v LEFT JOIN admin_resources r ON r.college_id=v.college_id AND r.venue_id=v.id LEFT JOIN workflow_chains c ON c.college_id=v.college_id AND c.venue_id=v.id WHERE v.college_id=? AND v.id>? AND ((?='Archived' AND r.archived=1) OR (?<>'Archived' AND COALESCE(r.archived,0)=0 AND json_extract(v.data,'$.category')=?)) ORDER BY v.id LIMIT 21`,
      )
      .bind(today(), a.collegeId, cursor, filter, filter, filter)
      .all()
  ).results;
  return {
    items: rows.slice(0, 20).map((r) => ({
      ...r,
      details: JSON.parse(String(r.data)),
      steps: JSON.parse(String(r.steps || "[]")),
    })),
    next: rows.length > 20 ? rows[19].id : null,
  };
}
export async function resourceWrite(
  db: Database,
  a: Account,
  x: Record<string, unknown>,
  key: string,
) {
  await superAdmin(db, a);
  const col = a.collegeId;
  assert(/^[\w-]{8,100}$/.test(key), 400, "REQUEST_ID", "Use a request key.");
  const fingerprint = JSON.stringify(x),
    prior = await db
      .prepare(
        "SELECT fingerprint,result FROM mutations WHERE college_id=? AND user_id=? AND id=?",
      )
      .bind(col, a.id, key)
      .first();
  if (prior) {
    assert(
      prior.fingerprint === fingerprint,
      409,
      "CONFLICT",
      "Request key already used.",
    );
    return JSON.parse(String(prior.result));
  }
  const reason = string(x.reason, "a reason", 500);
  assert(x.confirm === true, 400, "CONFIRM", "Confirm this change.");
  const action = string(x.action, "an action"),
    id =
      action === "add-resource"
        ? crypto.randomUUID()
        : string(x.id, "a resource");
  const rev = await db
    .prepare("SELECT revision FROM colleges WHERE id=?")
    .bind(col)
    .first();
  const before = await db
    .prepare(
      "SELECT v.*,r.minimum_minutes,r.maximum_minutes,r.advance_minutes,COALESCE(r.archived,0) archived FROM venue_resources v LEFT JOIN admin_resources r ON r.college_id=v.college_id AND r.venue_id=v.id WHERE v.college_id=? AND v.id=?",
    )
    .bind(col, id)
    .first();
  if (action !== "add-resource")
    assert(before, 404, "NOT_FOUND", "Resource unavailable.");
  if (before)
    assert(
      Boolean(before.archived) === (action === "restore-resource"),
      409,
      "CONFLICT",
      "Refresh the current resource status.",
    );
  const guard = crypto.randomUUID();
  const stmt = (sql: string, ...v: unknown[]) => db.prepare(sql).bind(...v);
  const changes: Statement[] = [];
  let after: unknown = x;
  if (action === "add-resource" || action === "edit-resource") {
    const name = string(x.name, "a resource name");
    assert(
      ["Halls", "Sports", "Labs", "Equipment"].includes(String(x.type)),
      400,
      "VALIDATION",
      "Choose a resource type.",
    );
    const capacity = integer(x.capacity, 1, 100000, "capacity"),
      opens = integer(x.opens, 0, 1430, "opening time"),
      closes = integer(x.closes, 1, 1440, "closing time");
    assert(
      closes > opens,
      400,
      "VALIDATION",
      "Closing time must follow opening time.",
    );
    const minimum = integer(x.minimumMinutes, 1, 1440, "minimum duration"),
      maximum = integer(x.maximumMinutes, minimum, 1440, "maximum duration"),
      advance = integer(x.advanceMinutes, 0, 525600, "advance notice");
    assert(
      !(await db
        .prepare(
          "SELECT 1 FROM venue_resources WHERE college_id=? AND id<>? AND lower(trim(name))=lower(trim(?))",
        )
        .bind(col, id, name)
        .first()),
      409,
      "DUPLICATE_RESOURCE",
      "A resource with this name already exists.",
    );
    const previous = before ? JSON.parse(String(before.data)) : {};
    const department = string(
      x.department ?? previous.department ?? "unassigned",
      "a department",
      80,
    );
    const increment = Number(before?.increment_minutes ?? 30);
    assert(
      Math.ceil(minimum / increment) * increment <=
        Math.min(maximum, closes - opens),
      400,
      "VALIDATION",
      "Opening hours and duration must allow at least one slot.",
    );
    const data = {
      ...previous,
      id,
      name,
      capacity,
      category: x.type,
      location: previous.location ?? department,
      department,
      availability: x.type === "Sports" ? "Coming soon" : "Check dates",
      tone: "green",
      approvals: before ? JSON.parse(String(before.approval_chain)) : [],
    };
    changes.push(
      before
        ? stmt(
            "UPDATE venue_resources SET name=?,data=?,opens_minutes=?,closes_minutes=? WHERE college_id=? AND id=?",
            name,
            JSON.stringify(data),
            opens,
            closes,
            col,
            id,
          )
        : stmt(
            "INSERT INTO venue_resources VALUES(?,?,?,?,?,?,?,?)",
            col,
            id,
            name,
            JSON.stringify(data),
            opens,
            closes,
            30,
            "[]",
          ),
    );
    changes.push(
      stmt(
        "INSERT INTO admin_resources VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(college_id,venue_id) DO UPDATE SET minimum_minutes=excluded.minimum_minutes,maximum_minutes=excluded.maximum_minutes,advance_minutes=excluded.advance_minutes,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
        col,
        id,
        0,
        minimum,
        maximum,
        advance,
        a.id,
        now(),
      ),
    );
    after = {
      ...data,
      type: x.type,
      opens,
      closes,
      minimumMinutes: minimum,
      maximumMinutes: maximum,
      advanceMinutes: advance,
    };
  } else if (action === "block-resource" || action === "archive-resource") {
    const span =
      action === "block-resource"
        ? range(x.from, x.to)
        : { start: today(), end: "9999-12-31" };
    const affected = await affectedResources(db, a, id, span.start, span.end);
    const expected = affected.map((b) => b.id + "@" + b.revision).sort();
    assert(
      Array.isArray(x.affected) &&
        JSON.stringify([...x.affected].sort()) === JSON.stringify(expected),
      409,
      "REVISION_CONFLICT",
      "Affected bookings changed. Review them again.",
    );
    assert(
      x.outcome === "keep" || x.outcome === "cancel",
      400,
      "VALIDATION",
      "Choose whether to keep or cancel bookings.",
    );
    if (action === "archive-resource")
      assert(
        !affected.length || x.outcome === "cancel",
        409,
        "FUTURE_BOOKINGS",
        "Cancel future bookings with a reason before archiving.",
      );
    if (action === "block-resource")
      assert(
        !(await stmt(
          "SELECT 1 FROM resource_blocks WHERE college_id=? AND venue_id=? AND date BETWEEN ? AND ? LIMIT 1",
          col,
          id,
          span.start,
          span.end,
        ).first()),
        409,
        "SLOT_CONFLICT",
        "An existing block overlaps these dates.",
      );
    const dates =
      action === "block-resource"
        ? Array.from(
            {
              length:
                (Date.parse(span.end) - Date.parse(span.start)) / 86400000 + 1,
            },
            (_, i) =>
              new Date(Date.parse(span.start) + i * 86400000)
                .toISOString()
                .slice(0, 10),
          )
        : [...new Set(affected.map((b) => String(b.date)))];
    const label =
      action === "block-resource" ? string(x.category, "a block reason") : "";
    const note =
      action === "block-resource"
        ? string(x.note, "a note for clubs", 500)
        : "";
    if (action === "block-resource")
      assert(
        ["Maintenance", "Exam", "Official event", "Other"].includes(label),
        400,
        "VALIDATION",
        "Choose a block reason.",
      );
    for (const day of dates) {
      const onDay = affected.filter((b) => b.date === day);
      const block = {
        id: crypto.randomUUID(),
        venueId: id,
        date: day,
        start: 0,
        end: 24,
        label,
        reason: note,
        kept: x.outcome === "keep" ? onDay.map((b) => b.id) : [],
      };
      // Kept reservations remain byte-for-byte unchanged. The block trigger checks
      // their IDs and rejects any unreviewed overlap in the same transaction.
      if (
        action === "block-resource" &&
        (!onDay.length || x.outcome === "keep")
      ) {
        changes.push(
          stmt(
            "INSERT INTO resource_blocks VALUES(?,?,?,?,?,?,?)",
            col,
            block.id,
            id,
            day,
            0,
            1440,
            JSON.stringify(block),
          ),
        );
        continue;
      }
      const { s, actor, snapshot, legacy } = await workflowScope(
        db,
        a,
        { DB: db },
        { venueId: id, date: day, command: true },
      );
      assert(
        !s.requests.some(
          (b) =>
            !affected.some((v) => v.id === b.id) &&
            b.date === day &&
            (b.status === "confirmed" ||
              (b.status === "pending" && Date.parse(b.expiresAt) > Date.now())),
        ),
        409,
        "REVISION_CONFLICT",
        "Bookings changed. Review again.",
      );
      const next = structuredClone(s);
      assert(
        affected
          .filter((item) => item.date === day)
          .every((item) =>
            next.requests.some(
              (b) => b.id === item.id && b.revision === item.revision,
            ),
          ),
        409,
        "REVISION_CONFLICT",
        "Review affected bookings again.",
      );
      if (x.outcome === "cancel")
        for (const b of next.requests.filter((b) =>
          expected.includes(b.id + "@" + b.revision),
        )) {
          const message =
            action === "block-resource" ? label + " · " + note : reason;
          overrideBooking(next, actor, b, message, Date.now());
          changes.push(
            stmt(
              "INSERT INTO system_notifications(college_id,id,user_id,created_at,data) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM club_memberships WHERE college_id=? AND user_id=? AND club_id=? AND role='lead') ON CONFLICT DO NOTHING",
              col,
              "override:" + b.id,
              b.ownerId,
              now(),
              JSON.stringify({
                id: "override:" + b.id,
                title: b.eventName,
                text: message,
                createdAt: now(),
                read: false,
              }),
              col,
              b.ownerId,
              b.clubId,
            ),
          );
        }
      if (action === "block-resource") next.blocks.push(block);
      const community = structuredClone(snapshot.state);
      reconcileBookingEvents(next, community, snapshot.directory, Date.now());
      changes.push(
        ...deliveries(db, a, snapshot.state, community),
        ...writes(db, s, next, legacy),
        ...stateDiff(db, snapshot, community),
      );
    }
    if (action === "archive-resource")
      changes.push(
        stmt(
          "INSERT INTO admin_resources(college_id,venue_id,archived,updated_by,updated_at) VALUES(?,?,1,?,?) ON CONFLICT(college_id,venue_id) DO UPDATE SET archived=1,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
          col,
          id,
          a.id,
          now(),
        ),
      );
    after = {
      status: action === "archive-resource" ? "Archived" : "Blocked",
      from: span.start,
      to: span.end,
      outcome: x.outcome,
      affectedCount: affected.length,
      category: x.category,
    };
  } else if (action === "restore-resource") {
    changes.push(
      stmt(
        "UPDATE admin_resources SET archived=0,updated_by=?,updated_at=? WHERE college_id=? AND venue_id=?",
        a.id,
        now(),
        col,
        id,
      ),
    );
    after = { archived: false };
  } else if (action === "unblock-resource") {
    const span = range(x.from, x.to);
    assert(
      await stmt(
        "SELECT 1 FROM resource_blocks WHERE college_id=? AND venue_id=? AND date BETWEEN ? AND ? LIMIT 1",
        col,
        id,
        span.start,
        span.end,
      ).first(),
      409,
      "NOT_BLOCKED",
      "Select dates with a block.",
    );
    changes.push(
      stmt(
        "DELETE FROM resource_blocks WHERE college_id=? AND venue_id=? AND date>=? AND date<=?",
        col,
        id,
        span.start,
        span.end,
      ),
    );
    after = { status: "Active", from: span.start, to: span.end };
  } else throw new HttpError(400, "VALIDATION", "Unknown resource action.");
  const result = { id };
  changes.push(
    stmt(
      "INSERT INTO administration_audit VALUES(?,?,?,?,?,?,?,?)",
      col,
      crypto.randomUUID(),
      a.id,
      id,
      action,
      reason,
      now(),
      JSON.stringify({
        before: before
          ? {
              ...JSON.parse(String(before.data)),
              type: JSON.parse(String(before.data)).category,
              opens: before.opens_minutes,
              closes: before.closes_minutes,
              minimumMinutes: before.minimum_minutes ?? 30,
              maximumMinutes: before.maximum_minutes ?? 660,
              advanceMinutes: before.advance_minutes ?? 0,
              archived: before.archived,
            }
          : null,
        after,
      }),
    ),
  );
  changes.push(
    stmt(
      "INSERT INTO mutations VALUES(?,?,?,?,?,?)",
      col,
      a.id,
      key,
      fingerprint,
      JSON.stringify(result),
      now(),
    ),
  );
  try {
    await db.batch([
      stmt(
        "INSERT INTO transaction_guards VALUES(?,?,?)",
        guard,
        col,
        rev!.revision,
      ),
      ...changes,
      stmt("DELETE FROM transaction_guards WHERE id=?", guard),
    ]);
  } catch (e) {
    if (
      e instanceof Error &&
      /SLOT_CONFLICT|REVISION_CONFLICT|DUPLICATE_RESOURCE/.test(e.message)
    )
      throw new HttpError(
        409,
        "CONFLICT",
        "Availability or configuration changed. Review and retry.",
      );
    throw e;
  }
  return result;
}

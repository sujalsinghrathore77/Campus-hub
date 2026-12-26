import type { Account, Database, Snapshot } from "../../types";
import { emptyState } from "../../db/tables";
import type {
  EventPost,
  Membership,
  DemoUser,
  Club,
} from "../../../src/data/models";
export type Scope = {
  operation?: string;
  eventId?: string;
  clubId?: string;
  membershipId?: string;
  questionId?: string;
  connectionId?: string;
  notificationId?: string;
  otherUserId?: string;
  venueId?: string;
  date?: string;
  bookingId?: string;
};
export type ScopedSnapshot = Snapshot & { registeredAdjustment: number };
/** A mutation read model: one event/entity/pair, at most 100 promotion candidates.
 * Never materialise a college directory, audience, history or registration list. */
export async function loadScope(
  db: Database,
  a: Account,
  spec: Scope,
): Promise<ScopedSnapshot> {
  const col = a.collegeId,
    user = a.id,
    op = spec.operation ?? "";
  let eventId = spec.eventId ?? "",
    other = spec.otherUserId ?? "";
  const state = emptyState();
  if (spec.questionId) {
    const row = await db
      .prepare(
        "SELECT data,event_id FROM questions WHERE college_id=? AND id=? LIMIT 1",
      )
      .bind(col, spec.questionId)
      .first<{ data: string; event_id: string }>();
    if (row) {
      state.questions = [JSON.parse(row.data)];
      eventId = row.event_id;
    }
  }
  if (spec.connectionId) {
    const row = await db
      .prepare(
        "SELECT data,event_id FROM connection_requests WHERE college_id=? AND id=? LIMIT 1",
      )
      .bind(col, spec.connectionId)
      .first<{ data: string; event_id: string }>();
    if (row) {
      const r = JSON.parse(row.data);
      state.connections = [r];
      eventId = row.event_id;
      other = r.fromUserId === user ? r.toUserId : r.fromUserId;
    }
  }
  if (spec.notificationId) {
    const row = await db
      .prepare(
        "SELECT data,event_id FROM notifications WHERE college_id=? AND id=? AND user_id=? LIMIT 1",
      )
      .bind(col, spec.notificationId, user)
      .first<{ data: string; event_id: string }>();
    if (row) {
      state.notifications = [JSON.parse(row.data)];
      eventId = row.event_id;
    }
  }
  // Read the write guard before the event. A concurrent post edit or pause
  // must invalidate the snapshot before this request can commit.
  const [version, eventRows] = await db.batch([
    db.prepare("SELECT revision FROM colleges WHERE id=? LIMIT 1").bind(col),
    db.prepare("SELECT data FROM events WHERE college_id=? AND id=? AND ?<>'' LIMIT 1").bind(col,eventId,eventId),
  ]);
  const event = eventRows.results[0];
  if (event) state.events = [JSON.parse(String(event.data)) as EventPost];
  const e = state.events[0],
    club = spec.clubId ?? e?.details.clubId ?? "";
  const initial = await db.batch([
    db
      .prepare(
        "SELECT u.id,u.name,m.year FROM users u JOIN college_memberships m ON m.user_id=u.id AND m.college_id=? WHERE m.active=1 AND (u.id=? OR u.id=?) LIMIT 2",
      )
      .bind(col, user, other),
    db
      .prepare(
        "SELECT id,name,initials,verified FROM clubs WHERE college_id=? AND (id=? OR id=(SELECT club_id FROM club_memberships WHERE college_id=? AND id=? AND user_id=?)) LIMIT 2",
      )
      .bind(col, club, col, spec.membershipId ?? "", user),
    db
      .prepare(
        "SELECT id,club_id clubId,user_id userId,role FROM club_memberships WHERE college_id=? AND (user_id=? OR user_id=?) AND(club_id=? OR id=?) LIMIT 4",
      )
      .bind(col, user, other, club, spec.membershipId ?? ""),
  ]);
  state.revision = Number(version.results[0]?.revision ?? 0);
  const memberships = initial[2].results as unknown as Membership[],
    users = initial[0].results.map((r) => ({
      ...r,
      label: r.name,
    })) as unknown as DemoUser[],
    clubs = initial[1].results.map((r) => ({
      ...r,
      verified: !!r.verified,
    })) as unknown as Club[];
  const read = async (
    key: keyof typeof state,
    table: string,
    where: string,
    values: unknown[],
    order = "created_at,id",
    limit = 2,
  ) => {
    const rows = await db
      .prepare(
        `SELECT data FROM ${table} WHERE college_id=? AND (${where}) ORDER BY ${order} LIMIT ?`,
      )
      .bind(col, ...values, limit)
      .all<{ data: string }>();
    (state as any)[key] = rows.results.map((r) => JSON.parse(r.data));
  };
  if (e) {
    if (
      [
        "register",
        "cancelRegistration",
        "setInterest",
        "setSaved",
        "setCompany",
        "applyVolunteer",
      ].includes(op) ||
      spec.connectionId ||
      op === "introduction"
    )
      await read(
        "registrations",
        "registrations",
        "event_id=? AND user_id=?",
        [eventId, user],
        "queue_order,id",
      );
    if (op === "cancelRegistration") {
      const limit = 1;
      const waiting = await db
        .prepare(
          "SELECT r.data,u.id,u.name,m.year FROM registrations r JOIN college_memberships m ON m.college_id=r.college_id AND m.user_id=r.user_id JOIN users u ON u.id=r.user_id WHERE r.college_id=? AND r.event_id=? AND r.status='waitlisted' AND m.active=1 AND (?<>'year-1' OR m.year=1) AND (?<>'club-members' OR EXISTS(SELECT 1 FROM club_memberships cm WHERE cm.college_id=r.college_id AND cm.user_id=r.user_id AND cm.club_id=?)) ORDER BY r.queue_order,r.id LIMIT ?",
        )
        .bind(
          col,
          eventId,
          e.details.eligibilityRule,
          e.details.eligibilityRule,
          club,
          limit,
        )
        .all<{ data: string; id: string; name: string; year: number }>();
      for (const r of waiting.results) {
        const v = JSON.parse(r.data);
        if (!state.registrations.some((x) => x.id === v.id))
          state.registrations.push(v);
        if (!users.some((x) => x.id === r.id))
          users.push({ id: r.id, name: r.name, year: r.year, label: r.name });
      }
      if (e.details.eligibilityRule === "club-members")
        for (let offset = 0; offset < waiting.results.length; offset += 40) {
          const ids = waiting.results
            .slice(offset, offset + 40)
            .map((r) => r.id);
          const rows = await db
            .prepare(
              `SELECT id,club_id clubId,user_id userId,role FROM club_memberships WHERE college_id=? AND club_id=? AND user_id IN(${ids.map(() => "?").join(",")}) LIMIT 40`,
            )
            .bind(col, club, ...ids)
            .all();
          memberships.push(...(rows.results as unknown as Membership[]));
        }
    }
    if (op === "ask")
      await read(
        "questions",
        "questions",
        "user_id=? AND created_at>?",
        [user, new Date(Date.now() - 60000).toISOString()],
        "created_at,id",
        6,
      );
    if (op === "setInterest")
      await read("interests", "interests", "event_id=? AND user_id=?", [
        eventId,
        user,
      ]);
    if (op === "setSaved")
      await read("saved", "saved_events", "event_id=? AND user_id=?", [
        eventId,
        user,
      ]);
    if (op === "applyVolunteer")
      await read(
        "volunteerApplications",
        "volunteer_applications",
        "event_id=? AND user_id=?",
        [eventId, user],
      );
    if (["saveDraft", "configureRegistration", "postUpdate", "lifecycle"].includes(op))
      await read(
        "updates",
        "event_updates",
        "event_id=?",
        [eventId],
        "created_at DESC,id DESC",
        1,
      );
    if (spec.questionId && op === "report")
      await read(
        "reports",
        "moderation_reports",
        "question_id=? AND user_id=?",
        [spec.questionId, user],
      );
    if (
      [
        "setCompany",
        "requestConnection",
        "respondConnection",
        "introduction",
      ].includes(op) ||
      spec.connectionId
    ) {
      await read(
        "company",
        "company_opt_ins",
        "event_id=? AND(user_id=? OR user_id=?)",
        [eventId, user, other],
      );
      if (other && !spec.connectionId)
        await read(
          "connections",
          "connection_requests",
          "event_id=? AND((from_user_id=? AND to_user_id=?) OR(from_user_id=? AND to_user_id=?))",
          [eventId, user, other, other, user],
        );
    }
  }
  if (op === "setFollow")
    await read("follows", "follows", "club_id=? AND user_id=?", [club, user]);
  if (other)
    await read(
      "blocks",
      "user_blocks",
      "(user_id=? AND blocked_user_id=?) OR(user_id=? AND blocked_user_id=?)",
      [user, other, other, user],
    );
  const linked = spec.bookingId ?? e?.details.linkedBookingId ?? "";
  const rows = await db
    .prepare(
      "SELECT * FROM booking_requests WHERE college_id=? AND(id=? OR(venue_id=? AND date=? AND(status='confirmed' OR(status='pending' AND expires_at>?)))) ORDER BY id LIMIT 200",
    )
    .bind(
      col,
      linked,
      spec.venueId ?? "",
      spec.date ?? "",
      new Date(Date.now()).toISOString(),
    )
    .all();
  const bookings = rows.results.map((r) => ({
    ...JSON.parse(String(r.data)),
    id: String(r.id),
    userId: String(r.user_id),
    status: String(r.status),
    venueId: String(r.venue_id),
    date: String(r.date),
    start: Number(r.start_minutes) / 60,
    end: Number(r.end_minutes) / 60,
    expiresAt: String(r.expires_at),
  }));
  const venueId = spec.venueId ?? bookings[0]?.venueId ?? "";
  const vr = await db
    .prepare(
      "SELECT * FROM venue_resources WHERE college_id=? AND id=? LIMIT 1",
    )
    .bind(col, venueId)
    .first();
  const venues = vr
    ? [
        {
          ...JSON.parse(String(vr.data)),
          id: String(vr.id),
          name: String(vr.name),
          opens: Number(vr.opens_minutes) / 60,
          closes: Number(vr.closes_minutes) / 60,
          increment: Number(vr.increment_minutes) / 60,
          approvalChain: JSON.parse(String(vr.approval_chain)),
        },
      ]
    : [];
  const count = e
    ? await db
        .prepare(
          "SELECT COUNT(*) n FROM registrations WHERE college_id=? AND event_id=? AND status='registered'",
        )
        .bind(col, eventId)
        .first<{ n: number }>()
    : null;
  return {
    collegeId: col,
    revision: state.revision,
    state,
    directory: { users, clubs, memberships },
    bookings,
    venues,
    registeredAdjustment:
      Number(count?.n ?? 0) -
      state.registrations.filter((r) => r.status === "registered").length,
  };
}

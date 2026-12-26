import {canReadPost,restrictAnnouncementNotices} from "./postAudience";
import { encode, decode } from "../data/targeted/workflowScope";
import {
  decorateBooking,
  type BookingSource,
} from "../../src/services/bookingEvents/domain";
import type { Account, Database, SharedSession } from "../types";
import { collections, emptyState } from "../db/tables";
import type { EventPost, Membership, DemoUser } from "../../src/data/models";
import { eventCounts } from "../../src/features/events/eventQueries";
import { assert } from "../http/errors";
/** Bounded read model. Public events and own/manageable private events only. */
export async function sessionPage(
  db: Database,
  a: Account,
  params: URLSearchParams,
): Promise<SharedSession> {
  const col = a.collegeId,
    user = a.id,
    limit = Math.max(1, Math.min(50, Number(params.get("limit")) || 20)),
    cursor = params.get("cursor") || "",
    target = params.get("eventId") || "";
  const registrationTarget = target && params.get("registration") === "1" && !!await db.prepare(
    "SELECT 1 FROM workflow_staff WHERE college_id=? AND user_id=? AND role='super-admin'",
  ).bind(col,user).first() ? target : "";
  const dc = params.get("directoryCursor")
      ? decode(params.get("directoryCursor")!)
      : {},
    directoryOnly = params.get("directoryOnly") === "1";
  assert(
    !params.get("detailOffset") ||
      Number(params.get("detailOffset")) === 0 ||
      !!params.get("detailCursor"),
    400,
    "CURSOR",
    "Use the returned detail cursor to continue this list.",
  );
  const detailToken = params.get("detailCursor")
    ? decode(params.get("detailCursor")!)
    : {};
  const directoryNext: Record<string, string> = {};
  const leadEvent = "(json_extract(e.data,'$.details.draftDeletedAt') IS NULL AND EXISTS(SELECT 1 FROM club_memberships m WHERE m.college_id=e.college_id AND m.club_id=e.club_id AND m.user_id=? AND m.role='lead'))";
  const visibility = a.externalStaffOnly ? "0=1" : a.externalLeadOnly ? leadEvent :
    `((e.status='published' AND ${canReadPost("e","?")}) OR (e.status IN('cancelled','archived') AND EXISTS(SELECT 1 FROM registrations r WHERE r.college_id=e.college_id AND r.event_id=e.id AND r.user_id=? AND r.status!='cancelled')) OR ${leadEvent})`;
  const viewers = a.externalStaffOnly ? [] : a.externalLeadOnly ? [user] : [user,user,user];
  const clubScope = a.externalLeadOnly ? "AND EXISTS(SELECT 1 FROM club_memberships lm WHERE lm.college_id=c.college_id AND lm.club_id=c.id AND lm.user_id=? AND lm.role='lead')" : "";
  const initial = await db.batch([
    db.prepare("SELECT revision FROM colleges WHERE id=?").bind(col),
    db
      .prepare(
        `SELECT id,name,initials,verified FROM clubs c WHERE NOT EXISTS(SELECT 1 FROM admin_club_state ac WHERE ac.college_id=c.college_id AND ac.club_id=c.id AND ac.state IN ('archived','suspended')) AND college_id=? AND id>? ${clubScope} ORDER BY id LIMIT 101`,
      )
      .bind(col, dc.clubs ?? "", ...(a.externalLeadOnly?[user]:[])),
    db
      .prepare(
        `SELECT id,club_id clubId,user_id userId,role FROM club_memberships WHERE college_id=? AND user_id=? AND id>? ${a.externalLeadOnly ? "AND role='lead' AND NOT EXISTS(SELECT 1 FROM admin_club_state s WHERE s.college_id=club_memberships.college_id AND s.club_id=club_memberships.club_id AND s.state IN ('archived','suspended'))" : ""} ORDER BY id LIMIT 101`,
      )
      .bind(col, user, dc.memberships ?? ""),
    db
      .prepare(
        "SELECT venue_resources.*,(SELECT steps FROM workflow_chains wc WHERE wc.college_id=venue_resources.college_id AND wc.venue_id=venue_resources.id) steps FROM venue_resources WHERE college_id=? AND NOT EXISTS(SELECT 1 FROM admin_resources ar WHERE ar.college_id=venue_resources.college_id AND ar.venue_id=venue_resources.id AND ar.archived=1) AND id>? ORDER BY id LIMIT 101",
      )
      .bind(col, dc.venues ?? ""),
    db
      .prepare(
        `SELECT e.id,e.created_at FROM events e WHERE NOT EXISTS(SELECT 1 FROM admin_club_state ac WHERE ac.college_id=e.college_id AND ac.club_id=e.club_id AND ac.state IN ('archived','suspended')) AND e.college_id=? AND e.id=? AND ${visibility}`,
      )
      .bind(col, cursor, ...viewers),
  ]);
  const anchor = initial[4].results[0];
  assert(
    !cursor || anchor,
    400,
    "CURSOR",
    "This page cursor is no longer available. Refresh the list.",
  );
  const page = await db
    .prepare(
      `SELECT e.data FROM events e WHERE NOT EXISTS(SELECT 1 FROM admin_club_state ac WHERE ac.college_id=e.college_id AND ac.club_id=e.club_id AND ac.state IN ('archived','suspended')) AND e.college_id=? AND ${visibility} AND (?='' OR e.created_at<? OR(e.created_at=? AND e.id>?)) ORDER BY e.created_at DESC,e.id LIMIT ?`,
    )
    .bind(
      col,
      ...viewers,
      cursor,
      anchor?.created_at ?? "",
      anchor?.created_at ?? "",
      cursor,
      directoryOnly ? 0 : limit + 1,
    )
    .all<{ data: string }>();
  const all = (directoryOnly ? [] : page.results)
      .slice(0, limit)
      .map((r) => JSON.parse(r.data) as EventPost),
    next =
      !directoryOnly && page.results.length > limit ? all.at(-1)!.id : null;
  if (!directoryOnly && target && !all.some((e) => e.id === target)) {
    const row = await db
      .prepare(
        `SELECT e.data FROM events e WHERE NOT EXISTS(SELECT 1 FROM admin_club_state ac WHERE ac.college_id=e.college_id AND ac.club_id=e.club_id AND ac.state IN ('archived','suspended')) AND e.college_id=? AND e.id=? AND json_extract(e.data,'$.details.draftDeletedAt') IS NULL AND ((e.id=?) OR ${visibility})`,
      )
      .bind(col, target, registrationTarget, ...viewers)
      .first<{ data: string }>();
    if (row) all.push(JSON.parse(row.data));
  }
  const state = emptyState();
  state.revision = Number(initial[0].results[0]?.revision ?? 0);
  state.events = all;
  for (const [key, index] of [
    ["clubs", 1],
    ["memberships", 2],
    ["venues", 3],
  ] as const) {
    if (initial[index].results.length > 100)
      directoryNext[key] = String(initial[index].results[99].id);
    else
      directoryNext[key] = String(
        initial[index].results.at(-1)?.id ?? dc[key] ?? "",
      );
    initial[index].results = initial[index].results.slice(0, 100);
  }
  const hasDirectoryMore = [1, 2, 3].some(
    (index) =>
      initial[index].results.length === 100 &&
      directoryNext[["", "clubs", "memberships", "venues"][index]] !==
        dc[["", "clubs", "memberships", "venues"][index]],
  );
  const own = initial[2].results as unknown as Membership[];
  const manage =
    "EXISTS(SELECT 1 FROM events me JOIN club_memberships mm ON mm.college_id=me.college_id AND mm.club_id=me.club_id WHERE me.college_id=? AND me.id=event_id AND mm.user_id=? AND mm.role='lead')";
  const ids = all.map((e) => e.id),
    ph = ids.map(() => "?").join(",") || "''",
    detail = Math.max(
      0,
      Math.min(100000, Number(params.get("detailOffset")) || 0),
    );
  const conditions: Record<string, { sql: string; v: unknown[] }> = {
    interests: { sql: `event_id IN(${ph}) AND user_id=?`, v: [...ids, user] },
    saved: { sql: `event_id IN(${ph}) AND user_id=?`, v: [...ids, user] },
    follows: { sql: "user_id=?", v: [user] },
    registrations: {
      sql: `event_id IN(${ph}) AND(user_id=? OR event_id=? OR ${manage})`,
      v: [...ids, user, registrationTarget, col, user],
    },
    questions: {
      sql: `event_id IN(${ph}) AND ((json_extract(data,'$.deletedAt') IS NULL AND (json_extract(data,'$.hiddenReason') IS NULL OR json_extract(data,'$.adminRemovalReason') IS NOT NULL)) OR ${manage})`,
      v: [...ids, col, user],
    },
    reports: {
      sql: `EXISTS(SELECT 1 FROM questions rq JOIN events re ON re.college_id=rq.college_id AND re.id=rq.event_id JOIN club_memberships rm ON rm.college_id=re.college_id AND rm.club_id=re.club_id WHERE rq.college_id=? AND rq.event_id IN(${ph}) AND rq.id=question_id AND rm.user_id=? AND rm.role='lead')`,
      v: [col, ...ids, user],
    },
    updates: { sql: `event_id IN(${ph})`, v: ids },
    notifications: {
      sql: `user_id=? AND ${restrictAnnouncementNotices("notifications")} AND NOT EXISTS(SELECT 1 FROM questions q WHERE q.college_id=notifications.college_id AND q.id=json_extract(notifications.data,'$.questionId') AND json_extract(q.data,'$.adminRemovalReason') IS NOT NULL)`,
      v: [user],
    },
    company: {
      sql: `event_id IN(${ph}) AND(user_id=? OR (EXISTS(SELECT 1 FROM company_opt_ins co WHERE co.college_id=? AND co.event_id=company_opt_ins.event_id AND co.user_id=?) AND NOT EXISTS(SELECT 1 FROM user_blocks ub WHERE ub.college_id=? AND ((ub.user_id=? AND ub.blocked_user_id=company_opt_ins.user_id) OR(ub.blocked_user_id=? AND ub.user_id=company_opt_ins.user_id)))))`,
      v: [...ids, user, col, user, col, user, user],
    },
    connections: {
      sql: `event_id IN(${ph}) AND(from_user_id=? OR to_user_id=?)`,
      v: [...ids, user, user],
    },
    blocks: { sql: "user_id=?", v: [user] },
    volunteerApplications: {
      sql: `event_id IN(${ph}) AND user_id=?`,
      v: [...ids, user],
    },
  };
  const cols = collections.filter((c) => c.key !== "events");
  const detailNext: Record<string, string> = {};
  const listStatements = cols.map((c) => {
      const cond = conditions[c.key];
      let anchor = ["", ""];
      if (detailToken[c.key] && detailToken[c.key] !== "~") {
        try {
          const parsed = JSON.parse(detailToken[c.key]);
          assert(
            Array.isArray(parsed) &&
              parsed.length === 2 &&
              parsed.every((x) => typeof x === "string" && x.length <= 100),
            400,
            "CURSOR",
            "Invalid detail cursor.",
          );
          anchor = parsed;
        } catch {
          assert(false, 400, "CURSOR", "Invalid detail cursor.");
        }
      }
      return db
        .prepare(
          `SELECT data,id,created_at FROM ${c.table} WHERE college_id=? AND (${cond.sql.replace("me.id=event_id", "me.id=" + c.table + ".event_id")}) AND (?<> '~') AND(created_at>? OR(created_at=? AND id>?)) ORDER BY created_at,id LIMIT 101`,
        )
        .bind(
          col,
          ...cond.v,
          detailToken[c.key] ?? "",
          anchor[0],
          anchor[0],
          anchor[1],
        );
    });
  const countStatements = ["registrations", "interests", "questions"].map(t=>db.prepare(
    `SELECT event_id${t === "registrations" ? ",status" : ""},COUNT(*) n FROM ${t} WHERE college_id=? AND event_id IN(${ph}) ${t === "questions" ? "AND json_extract(data,'$.deletedAt') IS NULL AND json_extract(data,'$.hiddenReason') IS NULL AND json_extract(data,'$.reply') IS NULL" : ""} GROUP BY event_id${t === "registrations" ? ",status" : ""}`)
    .bind(col,...ids));
  const linked=all.flatMap(event=>event.details.linkedBookingId ? [event.details.linkedBookingId] : []);
  const records=await db.batch([...listStatements,...countStatements,
    db.prepare(`SELECT data FROM registrations WHERE college_id=? AND user_id=? AND event_id IN(${ph}) LIMIT 51`)
      .bind(col,user,...ids),
    db.prepare("SELECT data,id FROM booking_requests WHERE college_id=? AND user_id=? AND id>? AND ?<>'~' ORDER BY id LIMIT 101")
      .bind(col,user,detailToken.bookings??"",detailToken.bookings??""),
    ...(linked.length ? [db.prepare(`SELECT data,status FROM booking_requests WHERE college_id=? AND id IN(${linked.map(()=>"?").join(",")})`).bind(col,...linked)] : []),
  ]);
  const results=records.slice(0,cols.length);
  const counts=records.slice(cols.length,cols.length+countStatements.length);
  const [ownRegs,bookings,linkedResults]=records.slice(cols.length+countStatements.length);
  const linkedRows=linkedResults?.results??[];
  let more = false;
  cols.forEach((c, i) => {
    more ||= results[i].results.length > 100;
    detailNext[c.key] =
      results[i].results.length > 100
        ? JSON.stringify([
            results[i].results[99].created_at,
            results[i].results[99].id,
          ])
        : "~";
    (state as any)[c.key] = results[i].results
      .slice(0, 100)
      .map((r) => {
        const value=JSON.parse(String(r.data));
        if(c.key==="questions" && value.adminRemovalReason) return {...value,text:"",reply:null};
        return value;
      });
  });
  for (const e of all) {
    const base = eventCounts(e, emptyState());
    const cancelled=e.details.status==="cancelled";
    e.sharedCounts = {
      ...base,
      registered:
        cancelled ? 0 : base.registered +
        counts[0].results
          .filter((r) => r.event_id === e.id && r.status === "registered")
          .reduce((n, r) => n + Number(r.n), 0),
      waitlisted: cancelled ? 0 : counts[0].results
        .filter((r) => r.event_id === e.id && r.status === "waitlisted")
        .reduce((n, r) => n + Number(r.n), 0),
      interested:
        base.interested +
        Number(counts[1].results.find((r) => r.event_id === e.id)?.n || 0),
      unanswered: Number(
        counts[2].results.find((r) => r.event_id === e.id)?.n || 0,
      ),
    };
  }
  // Own action remains available even beyond the organiser's current page.
  for (const row of ownRegs.results) {
    const r = JSON.parse(String(row.data));
    if (!state.registrations.some((x) => x.id === r.id))
      state.registrations.push(r);
  }
  // Cancellation is authoritative while delivery finishes persisting each participant's status.
  const cancelledEvents=new Map(all.filter(event=>event.details.status==="cancelled").map(event=>[event.id,event.details.updatedAt]));
  for (const registration of state.registrations) {
    const changedAt=cancelledEvents.get(registration.eventId);
    if (changedAt && ["registered","waitlisted"].includes(registration.status)) {
      registration.status="event-cancelled";
      registration.changedAt=changedAt;
    }
  }
  const exposed = [
    ...new Set([
      user,
      ...state.questions.map((q) => q.userId),
      ...state.registrations.map((r) => r.userId),
      ...state.company.map((r) => r.userId),
    ]),
  ];
  const userRows: Record<string, unknown>[] = [];
  for (let i = 0; i < exposed.length; i += 80) {
    const chunk = exposed.slice(i, i + 80);
    const r = await db
      .prepare(
        `SELECT u.id,u.name,m.year FROM users u JOIN college_memberships m ON m.user_id=u.id AND m.college_id=? WHERE m.active=1 AND u.id IN(${chunk.map(() => "?").join(",")}) LIMIT 80`,
      )
      .bind(col, ...chunk)
      .all();
    userRows.push(...r.results);
  }
  const venueRows = initial[3].results.map((r) => ({
    ...JSON.parse(String(r.data)),
    id: r.id,
    name: r.name,
    opens: Number(r.opens_minutes) / 60,
    closes: Number(r.closes_minutes) / 60,
    increment: Number(r.increment_minutes) / 60,
    approvals: r.steps ? JSON.parse(String(r.steps)).map((step:{label:string})=>step.label) : JSON.parse(String(r.approval_chain)),
    approvalChain: r.steps ? JSON.parse(String(r.steps)).map((step:{label:string})=>step.label) : JSON.parse(String(r.approval_chain)),
  }));
  state.events = all.map((e) =>
    decorateBooking(e, {
      bookings: linkedRows.map((r) => ({
        ...JSON.parse(String(r.data)),
        status: r.status,
      })) as BookingSource[],
      venues: venueRows,
    }),
  );
  detailNext.bookings =
    bookings.results.length > 100 ? String(bookings.results[99].id) : "~";
  more ||= bookings.results.length > 100;
  return {
    user: { id: user, name: a.name, year: a.year, label: a.name },
    college: { id: col, name: a.collegeName, pilot: a.pilot },
    clubs: initial[1].results.map((r) => ({
      ...r,
      verified: !!r.verified,
    })) as any,
    memberships: own,
    users: userRows.map((r) => ({
      ...r,
      label: r.name,
    })) as unknown as DemoUser[],
    venues: venueRows,
    state,
    bookings: {
      bookings: bookings.results
        .slice(0, 100)
        .map((r) => JSON.parse(String(r.data))),
      applications: [],
      registrations: [],
    },
    serverTime: new Date().toISOString(),
    page: {
      limit,
      nextCursor: next,
      nextDetailOffset: more ? detail + 100 : null,
      nextDetailCursor: more ? encode(detailNext) : null,
      nextDirectoryCursor: hasDirectoryMore ? encode(directoryNext) : null,
    },
  };
}

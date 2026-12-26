import {canReadPost} from "../../services/postAudience";
import {drainAdministrationNotices} from "../../jobs/administrationNotices";
import type { Database, Statement } from "../../types";
/** Enqueue within the same batch/transaction as the authoritative change. */
export type DeliveryInput = {
  id: string;
  college: string;
  event: string;
  club: string;
  kind: string;
  title: string;
  message: string;
  audience?: "all" | "registered" | "followers";
  leads?: boolean;
  userId?: string;
};
export function deliveryInsert(x: DeliveryInput) {
  const now = new Date(Date.now()).toISOString();
  const followersOnly = x.audience === "followers";
  return {
    sql: "INSERT INTO notification_outbox(id,college_id,event_id,kind,title,message,created_at,available_at,audience_cutoff,club_id,audience_kind,with_leads) SELECT ?,?,?,?,?,?,?,?,COALESCE(MAX(id),0)+1,?,?,? FROM delivery_clock WHERE 1=1" + (followersOnly ? " HAVING EXISTS (SELECT 1 FROM follows WHERE college_id=? AND club_id=?)" : "") + " ON CONFLICT DO NOTHING",
    values: [
      x.id,
      x.college,
      x.event,
      x.kind,
      x.title,
      x.message,
      now,
      now,
      x.club,
      x.userId ? "user:" + x.userId : (x.audience ?? "all"),
      x.leads ? 1 : 0,
      ...(followersOnly ? [x.college,x.club] : []),
    ],
  };
}
export function enqueue(db: Database, x: DeliveryInput): Statement {
  const s = deliveryInsert(x);
  return db.prepare(s.sql).bind(...s.values);
}

type Job = {
  id: string;
  college_id: string;
  event_id: string;
  club_id: string;
  kind: string;
  title: string;
  message: string;
  created_at: string;
  cursor_order: number;
  cursor_id: string;
  audience_cutoff: number;
  audience_mode: string;
  audience_kind: string;
  with_leads: number;
  phase: number;
  lease_token: string;
  booking_request_id?: string;
};
const batches = <T>(rows: T[], size = 10) =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
    rows.slice(i * size, i * size + size),
  );
/** Leased, bounded worker for either D1 or Postgres. Never exposed to a browser. */
export async function drainDeliveries(
  db: Database,
  size = 100,
  budgetMs = 1000,
) {
  const start = performance.now();
  let recipients = 0,
    jobs = 0,
    batchCount = 0,
    audienceRows = 0;
  const take = Math.max(1, Math.min(100, Math.floor(size)));
  recipients+=await drainAdministrationNotices(db,take);
  while (performance.now() - start < budgetMs) {
    const now = new Date(Date.now()).toISOString(),
      token = crypto.randomUUID();
    const job = await db
      .prepare(
        "UPDATE notification_outbox SET lease_token=?,lease_until=? WHERE id=(SELECT id FROM notification_outbox WHERE NOT done AND available_at<=? AND(lease_token IS NULL OR lease_until<=?) ORDER BY available_at,id LIMIT 1) AND(lease_token IS NULL OR lease_until<=?) RETURNING *",
      )
      .bind(token, new Date(Date.now() + 30000).toISOString(), now, now, now)
      .first<Job>();
    if (!job) break;
    const guard = crypto.randomUUID(),
      writes: Statement[] = [
        db
          .prepare("INSERT INTO delivery_guards VALUES(?,?,?)")
          .bind(guard, job.id, token),
      ];
    const notificationWrites = new Set<Statement>();
    const notice = (stmt: Statement) => {
      notificationWrites.add(stmt);
      return stmt;
    };
    let cursor = Number(job.cursor_order),
      done = false,
      phase = job.phase;
    try {
      if (job.booking_request_id) {
        const userId = job.audience_kind.slice("user:".length);
        const data = {id:job.id, userId, requestId:job.booking_request_id, title:job.title,
          text:job.message, createdAt:job.created_at, read:false};
        const delivery = db.prepare(
          "INSERT INTO system_notifications(college_id,id,user_id,created_at,data) SELECT college_id,?,user_id,?,? FROM college_memberships WHERE college_id=? AND user_id=? AND active=1 ON CONFLICT DO NOTHING"
        ).bind(job.id,job.created_at,JSON.stringify(data),job.college_id,userId);
        writes.push(notice(delivery));
        done = true;
      } else if (job.kind.startsWith("promotion:")) {
        const event = await db
          .prepare(
            "SELECT data FROM events WHERE college_id=? AND id=? LIMIT 1",
          )
          .bind(job.college_id, job.event_id)
          .first<{ data: string }>();
        const e = event ? JSON.parse(event.data) : null;
        const { eventEnded } =
          await import("../../../src/features/events/eventQueries");
        if (
          !e ||
          e.details.status !== "published" ||
          e.details.registrationsClosed ||
          e.details.venueState === "changed" ||
          eventEnded(e, Date.now()) ||
          Date.now() >= Date.parse(e.details.registrationClosesAt)
        )
          done = true;
        else {
          const revision = await db
            .prepare("SELECT revision FROM colleges WHERE id=? LIMIT 1")
            .bind(job.college_id)
            .first<{ revision: number }>();
          const count = await db
            .prepare(
              "SELECT count(*) n FROM registrations WHERE college_id=? AND event_id=? AND status='registered'",
            )
            .bind(job.college_id, job.event_id)
            .first<{ n: number }>();
          const free =
            e.details.capacity === null
              ? take
              : Math.max(
                  0,
                  Math.min(
                    take,
                    e.details.capacity -
                      e.details.seedRegistrationCount -
                      Number(count?.n ?? 0),
                  ),
                );
          if (!free) done = true;
          else {
            const rows = (
              await db
                .prepare(
                  "SELECT r.id,r.user_id,r.data FROM registrations r JOIN college_memberships m ON m.college_id=r.college_id AND m.user_id=r.user_id WHERE r.college_id=? AND r.event_id=? AND r.status='waitlisted' AND m.active=1 AND (?<>'year-1' OR m.year=1) AND (?<>'club-members' OR EXISTS(SELECT 1 FROM club_memberships cm WHERE cm.college_id=r.college_id AND cm.user_id=r.user_id AND cm.club_id=?)) ORDER BY r.queue_order,r.id LIMIT ?",
                )
                .bind(
                  job.college_id,
                  job.event_id,
                  e.details.eligibilityRule,
                  e.details.eligibilityRule,
                  e.details.clubId,
                  free,
                )
                .all<{ id: string; user_id: string; data: string }>()
            ).results;
            const cas = crypto.randomUUID();
            writes.push(
              db
                .prepare("INSERT INTO transaction_guards VALUES(?,?,?)")
                .bind(cas, job.college_id, Number(revision?.revision ?? 0)),
            );
            for (const group of batches(rows)) {
              writes.push(
                db
                  .prepare(
                    "UPDATE registrations SET status='registered',data=CASE id " +
                      group.map(() => "WHEN ? THEN ?").join(" ") +
                      " END WHERE college_id=? AND status='waitlisted' AND id IN(" +
                      group.map(() => "?").join(",") +
                      ")",
                  )
                  .bind(
                    ...group.flatMap((r) => [
                      r.id,
                      JSON.stringify({
                        ...JSON.parse(r.data),
                        status: "registered",
                        changedAt: now,
                      }),
                    ]),
                    job.college_id,
                    ...group.map((r) => r.id),
                  ),
              );
              const values = group.flatMap((r) => {
                const id = job.kind.startsWith("volunteer-event:")
                  ? JSON.stringify([
                      "volunteer-event",
                      job.college_id,
                      job.event_id,
                      job.kind.includes(":role:")
                        ? job.kind.slice(0, job.kind.lastIndexOf(":role:"))
                        : job.kind,
                      r.user_id,
                    ])
                  : job.id + ":" + r.user_id;
                return [
                  job.college_id,
                  id,
                  job.event_id,
                  r.user_id,
                  now,
                  JSON.stringify({
                    id,
                    userId: r.user_id,
                    eventId: job.event_id,
                    title: "A place is yours",
                    text: "You were promoted from the waitlist.",
                    createdAt: now,
                    read: false,
                  }),
                ];
              });
              writes.push(
                notice(
                  db
                    .prepare(
                      "INSERT INTO notifications(college_id,id,event_id,user_id,created_at,data) VALUES" +
                        group.map(() => "(?,?,?,?,?,?)").join(",") +
                        " ON CONFLICT DO NOTHING",
                    )
                    .bind(...values),
                ),
              );
            }
            writes.push(
              db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(cas),
            );
            done = rows.length < free;
          }
        }
      } else if (phase === 0) {
        const args =
          job.audience_mode === "snapshot"
            ? [
                job.college_id,
                "job",
                job.id,
                cursor,
                job.audience_cutoff,
                job.audience_cutoff,
                job.college_id,
                job.club_id,
                cursor,
                job.audience_cutoff,
                job.audience_cutoff,
                0,
                take,
              ]
            : [
                job.college_id,
                job.audience_kind.startsWith("volunteer:")
                  ? "volunteer"
                  : "event",
                job.audience_kind.startsWith("volunteer:")
                  ? job.audience_kind.slice(10)
                  : job.event_id,
                cursor,
                job.audience_cutoff,
                job.audience_cutoff,
                job.college_id,
                job.club_id,
                cursor,
                job.audience_cutoff,
                job.audience_cutoff,
                job.with_leads,
                take,
              ];
        const rows = job.audience_kind === "followers"
          ? (await db.prepare(`SELECT 0 AS id,f.user_id FROM follows f JOIN events e ON e.college_id=f.college_id AND e.club_id=f.club_id AND e.id=? WHERE f.college_id=? AND f.club_id=? AND f.user_id>? AND f.created_at<=? AND ${canReadPost("e","f.user_id")} ORDER BY f.user_id LIMIT ?`)
              .bind(job.event_id,job.college_id,job.club_id,job.cursor_id || "",job.created_at,take).all<{id:number;user_id:string}>()).results
          : job.audience_kind.startsWith("user:")
          ? cursor < 0
            ? [{ id: 0, user_id: job.audience_kind.slice(5) }]
            : []
          : (
              await db
                .prepare(
                  `SELECT id,user_id FROM delivery_audience WHERE college_id=? AND scope_kind=? AND scope_id=? AND id>? AND joined<? AND(departed IS NULL OR departed>=?) ${job.audience_kind === "registered" ? "AND status='registered'" : ""} UNION ALL SELECT id,user_id FROM delivery_audience WHERE college_id=? AND scope_kind='lead' AND scope_id=? AND id>? AND joined<? AND(departed IS NULL OR departed>=?) AND ?=1 ORDER BY id LIMIT ?`,
                )
                .bind(...args)
                .all<{ id: number; user_id: string }>()
            ).results;
        for (const group of batches(rows)) {
          const values = group.flatMap((r) => {
            const id = job.kind.startsWith("volunteer-event:")
              ? JSON.stringify([
                  "volunteer-event",
                  job.college_id,
                  job.event_id,
                  job.kind.includes(":role:")
                    ? job.kind.slice(0, job.kind.lastIndexOf(":role:"))
                    : job.kind,
                  r.user_id,
                ])
              : job.id + ":" + r.user_id;
            return [
              job.college_id,
              id,
              job.event_id,
              r.user_id,
              now,
              JSON.stringify({
                id,
                userId: r.user_id,
                eventId: job.event_id,
                title: job.title,
                text: job.message,
                createdAt: now,
                read: false,
              }),
            ];
          });
          writes.push(
            notice(
              db
                .prepare(
                  "INSERT INTO notifications(college_id,id,event_id,user_id,created_at,data) VALUES" +
                    group.map(() => "(?,?,?,?,?,?)").join(",") +
                    " ON CONFLICT DO NOTHING",
                )
                .bind(...values),
            ),
          );
          if (job.kind.startsWith("cancellation:")) {
            const users = group.map((r) => r.user_id),
              regs = (
                await db
                  .prepare(
                    `SELECT id,data FROM registrations WHERE college_id=? AND event_id=? AND user_id IN(${users.map(() => "?").join(",")}) AND status IN('registered','waitlisted') LIMIT 10`,
                  )
                  .bind(job.college_id, job.event_id, ...users)
                  .all<{ id: string; data: string }>()
              ).results;
            if (regs.length)
              writes.push(
                db
                  .prepare(
                    "UPDATE registrations SET status='event-cancelled',data=CASE id " +
                      regs.map(() => "WHEN ? THEN ?").join(" ") +
                      " END WHERE college_id=? AND status IN('registered','waitlisted') AND id IN(" +
                      regs.map(() => "?").join(",") +
                      ")",
                  )
                  .bind(
                    ...regs.flatMap((r) => [
                      r.id,
                      JSON.stringify({
                        ...JSON.parse(r.data),
                        status: "event-cancelled",
                        changedAt: now,
                      }),
                    ]),
                    job.college_id,
                    ...regs.map((r) => r.id),
                  ),
              );
          }
        }
        if (rows.length) {
          if (job.audience_kind === "followers") job.cursor_id = rows.at(-1)!.user_id;
          cursor = Number(rows.at(-1)!.id);
          audienceRows += rows.length;
        } else if (job.kind.startsWith("cancellation:")) {
          phase = 1;
          cursor = -1;
        } else done = true;
      } else {
        const table = phase === 1 ? "connection_requests" : "company_opt_ins",
          condition =
            phase === 1 ? " AND json_extract(data,'$.status')='pending'" : "";
        const rows = (
          await db
            .prepare(
              `SELECT id,data FROM ${table} WHERE college_id=? AND event_id=? AND id>?${condition} ORDER BY id LIMIT ?`,
            )
            .bind(job.college_id, job.event_id, job.cursor_id || "", take)
            .all<{ id: string; data: string }>()
        ).results;
        for (const group of batches(rows)) {
          if (phase === 1) {
            writes.push(
              db
                .prepare(
                  "UPDATE connection_requests SET data=CASE id " +
                    group.map(() => "WHEN ? THEN ?").join(" ") +
                    " END WHERE college_id=? AND id IN(" +
                    group.map(() => "?").join(",") +
                    ")",
                )
                .bind(
                  ...group.flatMap((r) => [
                    r.id,
                    JSON.stringify({
                      ...JSON.parse(r.data),
                      status: "declined",
                    }),
                  ]),
                  job.college_id,
                  ...group.map((r) => r.id),
                ),
            );
          } else
            writes.push(
              db
                .prepare(
                  `DELETE FROM company_opt_ins WHERE college_id=? AND id IN(${group.map(() => "?").join(",")})`,
                )
                .bind(job.college_id, ...group.map((r) => r.id)),
            );
        }
        if (rows.length) job.cursor_id = rows.at(-1)!.id;
        else if (phase === 1) {
          phase = 2;
          job.cursor_id = "";
        } else done = true;
      }
      writes.push(
        db
          .prepare(
            "UPDATE notification_outbox SET cursor_order=?,cursor_id=?,phase=?,done=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?",
          )
          .bind(
            cursor,
            job.cursor_id ?? "",
            phase,
            done ? 1 : 0,
            job.id,
            token,
          ),
      );
      writes.push(
        db.prepare("DELETE FROM delivery_guards WHERE id=?").bind(guard),
      );
      const results = await db.batch(writes);
      for (let i = 0; i < writes.length; i++)
        if (notificationWrites.has(writes[i]))
          recipients += Number(results[i].meta?.changes ?? 0);
      batchCount++;
      if (done) jobs++;
    } catch (e) {
      await db
        .prepare(
          "UPDATE notification_outbox SET lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?",
        )
        .bind(job.id, token)
        .run()
        .catch((error) => {
          console.error(
            JSON.stringify({
              operation: "outbox_lease_release",
              jobId: job.id,
              errorType: error instanceof Error ? error.name : "unknown",
            }),
          );
        });
      throw e;
    }
  }
  return {
    recipients,
    audienceRows,
    jobs,
    batches: batchCount,
    durationMs: performance.now() - start,
  };
}

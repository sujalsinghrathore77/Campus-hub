import {canReadPost,restrictAnnouncementNotices} from "../../services/postAudience";
import {runBookingReminders} from "../../jobs/bookingReminders";
import {HttpError} from '../../http/errors';
import {deliveryInsert,drainDeliveries} from '../targeted/outbox';
import {postgresSQL} from './sql';
import { metric, PublicReadCache } from "../operations";
import type pg from "pg";
import { assert } from "../../http/errors";
import type { Account } from "../../types";
import type { EventPost, Registration } from "../../../src/data/models";
import {
  eventEnded,
  eventInstant,
} from "../../../src/features/events/eventQueries";
import { PostgresDatabase } from "./database";
type Row = Record<string, any>;
const iso = () => new Date().toISOString();
const data = <T>(r: Row): T => JSON.parse(r.data);
const limitOf = (n = 20) =>
  Math.max(1, Math.min(100, Number.isFinite(n) ? Math.floor(n) : 20));
/** Server-only account input. Never construct it from a browser JSON body. */
export class PostgresRepository {
  private cache = new PublicReadCache();
  constructor(readonly db: PostgresDatabase) {}
  private async epoch(col: string) {
    return String(
      (
        await this.db.pool.query(
          "SELECT version FROM cache_epochs WHERE college_id=$1",
          [col],
        )
      ).rows[0]?.version ?? 0,
    );
  }
  private async active(c: pg.PoolClient, a: Account) {
    assert(
      (
        await c.query(
          "SELECT 1 FROM college_memberships WHERE college_id=$1 AND user_id=$2 AND active=1 FOR SHARE",
          [a.collegeId, a.id],
        )
      ).rowCount,
      403,
      "COLLEGE_ACCESS_REQUIRED",
      "Your college access is inactive.",
    );
  }
  private async lead(c: pg.PoolClient, a: Account, club: string) {
    await this.active(c, a);
    assert(
      (
        await c.query(
          "SELECT 1 FROM club_memberships WHERE college_id=$1 AND user_id=$2 AND club_id=$3 AND role='lead' FOR SHARE",
          [a.collegeId, a.id, club],
        )
      ).rowCount,
      403,
      "PERMISSION",
      "Only an assigned club lead can perform this action.",
    );
  }
  private async receipt(
    c: pg.PoolClient,
    a: Account,
    key: string,
    fingerprint: string,
  ) {
    assert(
      /^[\w-]{8,100}$/.test(key),
      400,
      "REQUEST_ID",
      "Use a stable request ID.",
    );
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      a.collegeId + ":" + a.id + ":" + key,
    ]);
    const r = (
      await c.query(
        "SELECT fingerprint,result FROM mutations WHERE college_id=$1 AND user_id=$2 AND id=$3",
        [a.collegeId, a.id, key],
      )
    ).rows[0];
    if (r) {
      assert(
        r.fingerprint === fingerprint,
        409,
        "IDEMPOTENCY_CONFLICT",
        "Request ID already used for different input.",
      );
      return { value: JSON.parse(r.result) };
    }
    return null;
  }
  private async finish(
    c: pg.PoolClient,
    a: Account,
    key: string,
    fp: string,
    result: unknown,
    op: string,
  ) {
    await c.query("INSERT INTO mutations VALUES($1,$2,$3,$4,$5,$6)", [
      a.collegeId,
      a.id,
      key,
      fp,
      JSON.stringify(result),
      iso(),
    ]);
    await c.query("INSERT INTO audit_records VALUES($1,$2,$3,$4,$5,$6)", [
      crypto.randomUUID(),
      a.collegeId,
      a.id,
      op,
      key,
      iso(),
    ]);
    return result;
  }
  async feed(
    a: Account,
    cursor?: { createdAt: string; id: string },
    limit = 20,
  ) {
    return this.cache.get(
      a.collegeId,
      "feed",
      await this.epoch(a.collegeId),
      JSON.stringify([a.id,cursor,limit]),
      async () => {
        const rows = await this.db.pool.query(
          `SELECT e.data,e.created_at FROM events e WHERE NOT EXISTS(SELECT 1 FROM admin_club_state ac WHERE ac.college_id=e.college_id AND ac.club_id=e.club_id AND ac.state IN ('archived','suspended')) AND e.college_id=$1 AND e.status='published' AND ${postgresSQL(canReadPost("e","$5"))} AND ($2::text IS NULL OR e.created_at<$2 OR(e.created_at=$2 AND e.id>$3)) ORDER BY e.created_at DESC,e.id LIMIT $4`,
          [
            a.collegeId,
            cursor?.createdAt ?? null,
            cursor?.id ?? "",
            limitOf(limit) + 1,
            a.id,
          ],
        );
        const more = rows.rows.length > limitOf(limit),
          page = rows.rows.slice(0, limitOf(limit));
        return {
          items: page.map((r) => data<EventPost>(r)),
          next: more
            ? {
                createdAt: page.at(-1)!.created_at,
                id: JSON.parse(page.at(-1)!.data).id,
              }
            : null,
        };
      },
    );
  }
  async availability(a: Account, venue: string, date: string) {
    return this.cache.get(
      a.collegeId,
      "availability",
      await this.epoch(a.collegeId),
      JSON.stringify([venue, date]),
      async () => {
        const r = await this.db.pool.query(
          `SELECT start_minutes,end_minutes,status FROM booking_requests WHERE college_id=$1 AND venue_id=$2 AND date=$3 AND(status='confirmed' OR(status='pending' AND expires_at>$4)) UNION ALL SELECT start_minutes,end_minutes,'blocked' FROM resource_blocks WHERE college_id=$1 AND venue_id=$2 AND date=$3 ORDER BY start_minutes LIMIT 200`,
          [a.collegeId, venue, date, iso()],
        );
        return r.rows.map((r) => ({
          start: Number(r.start_minutes) / 60,
          end: Number(r.end_minutes) / 60,
          kind:
            r.status === "confirmed"
              ? "booked"
              : r.status === "pending"
                ? "held"
                : "blocked",
          label:
            r.status === "confirmed"
              ? "Confirmed booking"
              : r.status === "pending"
                ? "Pending hold"
                : "Blocked · Official event",
        }));
      },
    );
  }
  async clubBookings(a: Account, club: string, after = "", limit = 20) {
    return this.db.transaction(async (c) => {
      await this.lead(c, a, club);
      const r = await c.query(
        "SELECT data FROM booking_requests WHERE college_id=$1 AND data::jsonb->>'clubId'=$2 AND id>$3 ORDER BY id LIMIT $4",
        [a.collegeId, club, after, limitOf(limit) + 1],
      );
      return this.page(r.rows, limit);
    });
  }
  async queue(a: Account, after = "", limit = 20) {
    return this.db.transaction(async (c) => {
      await this.active(c, a);
      const staff = (
        await c.query(
          "SELECT * FROM workflow_staff WHERE college_id=$1 AND user_id=$2",
          [a.collegeId, a.id],
        )
      ).rows[0];
      assert(
        staff &&
          ["faculty", "hod", "resource-admin", "super-admin"].includes(
            staff.role,
          ),
        403,
        "PERMISSION",
        "Staff assignment required.",
      );
      const departments = JSON.parse(staff.departments),
        venues = JSON.parse(staff.venues),
        clubs = JSON.parse(staff.clubs);
      const access =
        staff.role === "super-admin"
          ? "TRUE"
          : staff.role === "resource-admin"
            ? "b.venue_id=ANY($4::text[])"
            : `(b.data::jsonb->>'department'=ANY($5::text[]) ${staff.role === "faculty" ? "OR b.data::jsonb->>'clubId'=ANY($6::text[])" : ""}) AND(cardinality($4::text[])=0 OR b.venue_id=ANY($4::text[]))`;
      const r = await c.query(
        `WITH typed AS(SELECT $4::text[],$5::text[],$6::text[]) SELECT b.data FROM booking_requests b WHERE b.college_id=$1 AND b.status='pending' AND b.id>$2 AND b.expires_at>$3 AND (${access}) AND((b.data::jsonb#>>ARRAY['chain',b.data::jsonb->>'step','role']=$7 AND (b.data::jsonb->>'assignedReviewer' IS NULL OR b.data::jsonb->>'assignedReviewer'=$9)) OR $7='super-admin') ORDER BY b.id LIMIT $8`,
        [
          a.collegeId,
          after,
          iso(),
          venues,
          departments,
          clubs,
          staff.role,
          limitOf(limit) + 1,
          a.id,
        ],
      );
      return this.page(r.rows, limit);
    });
  }
  async registrations(
    a: Account,
    eventId: string,
    afterOrder = -1,
    afterId = "",
    limit = 20,
  ) {
    return this.db.transaction(async (c) => {
      const e = (
        await c.query(
          "SELECT club_id FROM events WHERE college_id=$1 AND id=$2",
          [a.collegeId, eventId],
        )
      ).rows[0];
      assert(e, 404, "NOT_FOUND", "Event unavailable.");
      await this.lead(c, a, e.club_id);
      const r = await c.query(
        "SELECT data FROM registrations WHERE college_id=$1 AND event_id=$2 AND(queue_order,id)>($3,$4) ORDER BY queue_order,id LIMIT $5",
        [a.collegeId, eventId, afterOrder, afterId, limitOf(limit) + 1],
      );
      return this.page(r.rows, limit);
    });
  }
  async notifications(
    a: Account,
    cursor?: { createdAt: string; id: string },
    limit = 20,
  ) {
    const r = await this.db.pool.query(
      `SELECT data FROM notifications WHERE college_id=$1 AND user_id=$2 AND ${postgresSQL(restrictAnnouncementNotices("notifications"))} AND($3::text IS NULL OR created_at<$3 OR(created_at=$3 AND id>$4)) ORDER BY created_at DESC,id LIMIT $5`,
      [
        a.collegeId,
        a.id,
        cursor?.createdAt ?? null,
        cursor?.id ?? "",
        limitOf(limit) + 1,
      ],
    );
    return this.page(r.rows, limit);
  }
  private page(rows: Row[], limit: number) {
    const n = limitOf(limit);
    return {
      items: rows.slice(0, n).map((r) => data(r)),
      hasMore: rows.length > n,
    };
  }
  async register(a: Account, eventId: string, key: string, ack: boolean) {
    try {
      const r = await this.db.pool.query(
        `WITH member AS MATERIALIZED (
           SELECT user_id FROM college_memberships WHERE college_id=$1 AND user_id=$2 AND active=1 FOR SHARE
         ), visible AS MATERIALIZED (
           SELECT e.id FROM events e JOIN member ON true
           WHERE e.college_id=$1 AND e.id=$3 AND ${postgresSQL(canReadPost("e","member.user_id"))}
           FOR UPDATE OF e
         )
         SELECT EXISTS(SELECT 1 FROM member) active,
           (SELECT campus_register($1,$2,id,$4,$5,$6,$7) FROM visible) registration`,
        [a.collegeId,a.id,eventId,key,ack,JSON.stringify(["register",eventId,ack]),iso()],
      );
      assert(r.rows[0].active,403,"COLLEGE_ACCESS_REQUIRED","Your college access is inactive.");
      assert(r.rows[0].registration,404,"NOT_FOUND","Event unavailable.");
      return r.rows[0].registration as Registration;
    } catch (e) {
      const match = /^CAMPUS\|(\d+)\|(\w+)\|(.+)$/.exec((e as Error).message);
      if (match) throw new HttpError(Number(match[1]),match[2],match[3]);
      throw e;
    }
  }
  async cancelRegistration(a: Account, eventId: string, key: string) {
    return this.db.transaction(async (c) => {
      await this.active(c, a);
      const fp = JSON.stringify(["cancelRegistration", eventId]),
        prior = await this.receipt(c, a, key, fp);
      if (prior) return prior.value;
      const er = (
        await c.query(
          "SELECT * FROM events WHERE college_id=$1 AND id=$2 FOR UPDATE",
          [a.collegeId, eventId],
        )
      ).rows[0];
      assert(er, 404, "NOT_FOUND", "Event unavailable.");
      const e = data<EventPost>(er),
        r = (
          await c.query(
            "SELECT * FROM registrations WHERE college_id=$1 AND event_id=$2 AND user_id=$3",
            [a.collegeId, eventId, a.id],
          )
        ).rows[0];
      assert(r, 404, "NOT_FOUND", "Registration unavailable.");
      if (r.status === "cancelled")
        return this.finish(
          c,
          a,
          key,
          fp,
          { cancelled: true },
          "cancelRegistration",
        );
      await c.query(
        "UPDATE registrations SET status='cancelled',data=jsonb_set(jsonb_set(data::jsonb,'{status}','\"cancelled\"'),'{changedAt}',to_jsonb($4::text))::text WHERE college_id=$1 AND event_id=$2 AND user_id=$3",
        [a.collegeId, eventId, a.id, iso()],
      );
      if (r.status === "registered") {
        if (
          e.details.status === "published" &&
          e.details.venueState !== "changed" &&
          !e.details.registrationsClosed &&
          !eventEnded(e) &&
          Date.now() < Date.parse(e.details.registrationClosesAt)
        ) {
          const next = (
            await c.query(
              "SELECT r.* FROM registrations r JOIN college_memberships m ON m.college_id=r.college_id AND m.user_id=r.user_id WHERE r.college_id=$1 AND r.event_id=$2 AND r.status='waitlisted' AND m.active=1 AND ($3<>'year-1' OR m.year=1) AND ($3<>'club-members' OR EXISTS(SELECT 1 FROM club_memberships cm WHERE cm.college_id=r.college_id AND cm.user_id=r.user_id AND cm.club_id=$4)) ORDER BY r.queue_order,r.id LIMIT 1 FOR UPDATE OF r",
              [
                a.collegeId,
                eventId,
                e.details.eligibilityRule,
                e.details.clubId,
              ],
            )
          ).rows[0];
          if (next) {
            const d = data<Registration>(next);
            d.status = "registered";
            d.changedAt = iso();
            await c.query(
              "UPDATE registrations SET status='registered',data=$3 WHERE college_id=$1 AND id=$2",
              [a.collegeId, next.id, JSON.stringify(d)],
            );
            await this.notice(
              c,
              a.collegeId,
              eventId,
              next.user_id,
              "promotion:" + next.id,
              "A place is yours",
              "You were promoted from the waitlist.",
            );
          }
        }
      }
      return this.finish(
        c,
        a,
        key,
        fp,
        { cancelled: true },
        "cancelRegistration",
      );
    });
  }
  async enqueue(
    c: pg.PoolClient,
    college: string,
    eventId: string,
    kind: string,
    title: string,
    message: string,
  ) {
    const club=(await c.query('SELECT club_id FROM events WHERE college_id=$1 AND id=$2',[college,eventId])).rows[0];
    const stmt=deliveryInsert({id:crypto.randomUUID(),college,event:eventId,club:club.club_id,kind,title,message,leads:kind==='venue-changed'});await c.query(postgresSQL(stmt.sql),stmt.values);
  }
  private async notice(
    c: pg.PoolClient,
    col: string,
    event: string,
    user: string,
    id: string,
    title: string,
    text: string,
  ) {
    await c.query(
      "INSERT INTO notifications(college_id,id,event_id,user_id,created_at,data) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
      [
        col,
        id,
        event,
        user,
        iso(),
        JSON.stringify({
          id,
          userId: user,
          eventId: event,
          title,
          text,
          createdAt: iso(),
          read: false,
        }),
      ],
    );
  }
  async venueChanged(a: Account, eventId: string, key: string, reason: string) {
    return this.db.transaction(async (c) => {
      const er = (
        await c.query(
          "SELECT * FROM events WHERE college_id=$1 AND id=$2 FOR UPDATE",
          [a.collegeId, eventId],
        )
      ).rows[0];
      assert(er, 404, "NOT_FOUND", "Event unavailable.");
      await this.lead(c, a, er.club_id);
      const fp = JSON.stringify(["venueChanged", eventId, reason]),
        prior = await this.receipt(c, a, key, fp);
      if (prior) return prior.value;
      assert(reason.trim().length >= 5, 400, "VALIDATION", "Give a reason.");
      const e = data<EventPost>(er);
      e.details.venueState = "changed";
      e.details.venueChangedReason = reason;
      e.details.revision++;
      await c.query("UPDATE events SET data=$3 WHERE college_id=$1 AND id=$2", [
        a.collegeId,
        eventId,
        JSON.stringify(e),
      ]);
      await this.enqueue(
        c,
        a.collegeId,
        eventId,
        "venue-changed",
        "Venue changed · " + e.title,
        reason + " New registrations are paused.",
      );
      return this.finish(c, a, key, fp, { changed: true }, "venueChanged");
    });
  }
  private async drainOutboxBatch(batch=100,budgetMs=1000){return drainDeliveries(this.db,batch,budgetMs);}
  private async maintenanceBatch(limit = 100, budgetMs = 1000) {
    const start = Date.now();
    let expired = 0,reminders = 0;
    while (Date.now() - start < budgetMs) {
      const n = await this.db.transaction(async (c) => {
        const r = await c.query(
          `WITH due AS(SELECT college_id,id FROM booking_requests WHERE status='pending' AND expires_at<=$1 ORDER BY expires_at,college_id,id LIMIT $2 FOR UPDATE SKIP LOCKED) UPDATE booking_requests b SET status='expired',data=jsonb_set(b.data::jsonb,'{status}','"expired"')::text FROM due WHERE b.college_id=due.college_id AND b.id=due.id RETURNING b.id`,
          [iso(), limitOf(limit)],
        );
        return r.rowCount ?? 0;
      });
      expired += n;
      if (!n) break;
    }
    if(Date.now()-start<budgetMs)reminders=(await runBookingReminders(this.db,limit)).processed;
    // Threshold windows are indexed; unique receipts make resumes / retries harmless.
    for (const minutes of [60, 15])
      if (Date.now() - start < budgetMs)
        await this.db.transaction(async (c) => {
          const due = (
            await c.query(
              "SELECT * FROM booking_requests WHERE status='pending' AND data::jsonb->'reminderMinutes' IS NULL AND expires_at>$1 AND expires_at<=$2 AND NOT EXISTS(SELECT 1 FROM reminder_receipts rr WHERE rr.college_id=booking_requests.college_id AND rr.booking_id=booking_requests.id AND rr.threshold=$4) ORDER BY expires_at,college_id,id LIMIT $3 FOR UPDATE SKIP LOCKED",
              [
                iso(),
                new Date(Date.now() + minutes * 60000).toISOString(),
                limitOf(limit),
                minutes,
              ],
            )
          ).rows;
          for (const b of due) {
            const receipt = await c.query(
              "INSERT INTO reminder_receipts VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING booking_id",
              [b.college_id, b.id, minutes],
            );
            if (receipt.rowCount) {
              reminders++;
              const d = JSON.parse(b.data),
                id = "reminder:" + b.id + ":" + minutes;
              await c.query(
                "INSERT INTO booking_notices VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
                [
                  b.college_id,
                  id,
                  d.clubId,
                  b.id,
                  iso(),
                  JSON.stringify({
                    id,
                    clubId: d.clubId,
                    requestId: b.id,
                    createdAt: iso(),
                    message: `Booking expires within ${minutes} minutes.`,
                  }),
                ],
              );
            }
          }
        });
    return { expired, reminders, durationMs: Date.now() - start };
  }
  async drainOutbox(batch = 100, budgetMs = 1000) {
    const start = performance.now(),
      requestId = crypto.randomUUID();
    try {
      const result = await this.drainOutboxBatch(batch, budgetMs);
      const queueDepth = Number(
        (
          await this.db.pool.query(
            "SELECT count(*) n FROM(SELECT 1 FROM notification_outbox WHERE NOT done LIMIT 10001)q",
          )
        ).rows[0].n,
      );
      metric({
        operation: "outbox",
        requestId,
        status: 200,
        durationMs: performance.now() - start,
        jobDurationMs: result.durationMs,
        queueDepth,
      });
      return result;
    } catch (e) {
      metric({
        operation: "outbox",
        requestId,
        status: 503,
        durationMs: performance.now() - start,
        code: "JOB_FAILURE",
      });
      throw e;
    }
  }
  async maintenance(limit = 100, budgetMs = 1000) {
    const start = performance.now(),
      requestId = crypto.randomUUID();
    try {
      const result = await this.maintenanceBatch(limit, budgetMs);
      metric({
        operation: "maintenance",
        requestId,
        status: 200,
        durationMs: performance.now() - start,
        jobDurationMs: result.durationMs,
      });
      return result;
    } catch (e) {
      metric({
        operation: "maintenance",
        requestId,
        status: 503,
        durationMs: performance.now() - start,
        code: "JOB_FAILURE",
      });
      throw e;
    }
  }
  async eventWindow(e: EventPost) {
    return {
      start: eventInstant(e.details.eventDate, e.details.startTime),
      end: eventInstant(e.details.eventDate, e.details.endTime),
    };
  }
}

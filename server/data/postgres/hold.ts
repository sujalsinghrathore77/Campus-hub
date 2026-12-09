import {
  bookingWindow,
  dateError,
} from "../../../src/features/bookings/bookingCalendar";
import { assert } from "../../http/errors";
import type { Account, Env } from "../../types";
import type { PostgresDatabase } from "./database";
/** Compatibility endpoint for student holds; no inferred lead role or approval decision. */
export async function targetedHold(
  db: PostgresDatabase,
  a: Account,
  input: Record<string, unknown>,
  key: string,
  env: Env,
) {
  assert(
    Object.keys(input).every((k) =>
      ["venueId", "date", "start", "end", "eventName", "recruit"].includes(k),
    ),
    400,
    "VALIDATION",
    "Ownership and approvals are assigned by the server.",
  );
  assert(
    /^[\w-]{8,100}$/.test(key),
    400,
    "REQUEST_ID",
    "Use a stable request key.",
  );
  return db.transaction(async (c) => {
    assert(
      (
        await c.query(
          "SELECT 1 FROM college_memberships WHERE college_id=$1 AND user_id=$2 AND active=1 FOR SHARE",
          [a.collegeId, a.id],
        )
      ).rowCount,
      403,
      "PERMISSION",
      "College access required.",
    );
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      a.collegeId + ":" + a.id + ":" + key,
    ]);
    const fp = JSON.stringify(["holdBooking", input]),
      prior = (
        await c.query(
          "SELECT fingerprint,result FROM mutations WHERE college_id=$1 AND user_id=$2 AND id=$3",
          [a.collegeId, a.id, key],
        )
      ).rows[0];
    if (prior) {
      assert(
        prior.fingerprint === fp,
        409,
        "IDEMPOTENCY_CONFLICT",
        "Request key already used.",
      );
      return JSON.parse(prior.result);
    }
    const now = Date.now(),
      venueId = String(input.venueId ?? ""),
      date = String(input.date ?? ""),
      v = (
        await c.query(
          "SELECT * FROM venue_resources WHERE college_id=$1 AND id=$2 FOR UPDATE",
          [a.collegeId, venueId],
        )
      ).rows[0];
    assert(
      v,
      404,
      "VENUE_NOT_FOUND",
      "This venue is not available to your college.",
    );
    assert(
      !dateError(date, now),
      400,
      "BOOKING_WINDOW",
      dateError(date, now) ?? "",
    );
    const start = Number(input.start),
      end = Number(input.end),
      name = typeof input.eventName === "string" ? input.eventName.trim() : "";
    assert(
      name.length >= 1 && name.length <= 100,
      400,
      "VALIDATION",
      "Enter an event name, up to 100 characters.",
    );
    assert(
      Number.isFinite(start) &&
        Number.isFinite(end) &&
        start * 60 >= v.opens_minutes &&
        end * 60 <= v.closes_minutes &&
        end > start &&
        Number.isInteger(
          (start * 60 - v.opens_minutes) / v.increment_minutes,
        ) &&
        Number.isInteger((end * 60 - v.opens_minutes) / v.increment_minutes),
      400,
      "TIME_RANGE",
      "Choose valid venue hours and increments.",
    );
    const today = bookingWindow(now).min,
      parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now),
      part = (n: string) => Number(parts.find((p) => p.type === n)?.value);
    assert(
      date !== today ||
        start >= part("hour") + part("minute") / 60 + part("second") / 3600,
      400,
      "TIME_PASSED",
      "That start time has already passed today.",
    );
    const ttl = Number(env.HOLD_TTL_MINUTES ?? 120);
    assert(
      Number.isFinite(ttl) && ttl >= 1 && ttl <= 10080,
      503,
      "CONFIGURATION",
      "Invalid hold lifetime.",
    );
    await c.query(
      "UPDATE booking_requests SET status='expired',data=jsonb_set(data::jsonb,'{status}','\"expired\"')::text WHERE college_id=$1 AND venue_id=$2 AND status='pending' AND expires_at<=$3",
      [a.collegeId, venueId, new Date(now).toISOString()],
    );
    const booking = {
      id: crypto.randomUUID(),
      venueId,
      date,
      start,
      end,
      eventName: name,
      recruit: input.recruit === true,
      status: "pending",
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttl * 60000).toISOString(),
    };
    await c.query(
      "INSERT INTO booking_requests VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [
        a.collegeId,
        booking.id,
        a.id,
        venueId,
        date,
        start * 60,
        end * 60,
        "pending",
        booking.expiresAt,
        JSON.stringify(booking),
      ],
    );
    const result = { booking };
    await c.query("INSERT INTO mutations VALUES($1,$2,$3,$4,$5,$6)", [
      a.collegeId,
      a.id,
      key,
      fp,
      JSON.stringify(result),
      booking.createdAt,
    ]);
    await c.query("INSERT INTO audit_records VALUES($1,$2,$3,$4,$5,$6)", [
      crypto.randomUUID(),
      a.collegeId,
      a.id,
      "holdBooking",
      key,
      booking.createdAt,
    ]);
    return result;
  });
}
export async function targetedCancelHold(
  db: PostgresDatabase,
  a: Account,
  id: string,
  key: string,
) {
  return db.transaction(async (c) => {
    assert(
      (
        await c.query(
          "SELECT 1 FROM college_memberships WHERE college_id=$1 AND user_id=$2 AND active=1",
          [a.collegeId, a.id],
        )
      ).rowCount,
      403,
      "PERMISSION",
      "College access required.",
    );
    const b = (
      await c.query(
        "SELECT * FROM booking_requests WHERE college_id=$1 AND id=$2 FOR UPDATE",
        [a.collegeId, id],
      )
    ).rows[0];
    assert(
      b && b.user_id === a.id,
      403,
      "PERMISSION",
      "You can cancel only your own booking request.",
    );
    assert(
      !JSON.parse(b.data).chainVersion,
      409,
      "WORKFLOW_REQUIRED",
      "Use the booking workflow to cancel a club request.",
    );
    assert(
      /^[\w-]{8,100}$/.test(key),
      400,
      "REQUEST_ID",
      "Use a stable request key.",
    );
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[a.collegeId+':'+a.id+':'+key]);
    const fp=JSON.stringify(['cancelBooking',id]),receipt=(await c.query('SELECT fingerprint,result FROM mutations WHERE college_id=$1 AND user_id=$2 AND id=$3',[a.collegeId,a.id,key])).rows[0];
    if(receipt){assert(receipt.fingerprint===fp,409,'IDEMPOTENCY_CONFLICT','Request key already used.');return JSON.parse(receipt.result);}
    if (b.status !== "cancelled") {
      await c.query(
        "UPDATE booking_requests SET status='cancelled',data=jsonb_set(data::jsonb,'{status}','\"cancelled\"')::text WHERE college_id=$1 AND id=$2",
        [a.collegeId, id],
      );
      await c.query("INSERT INTO booking_audit VALUES($1,$2,$3,$4,$5,$6)", [
        a.collegeId,
        "cancel:" + id,
        a.id,
        id,
        new Date().toISOString(),
        JSON.stringify({
          id: "cancel:" + id,
          actorId: a.id,
          role: "requester",
          requestId: id,
          action: "cancel",
          previousState: b.status,
          newState: "cancelled",
          reason: "Cancelled by requester",
          occurredAt: new Date().toISOString(),
        }),
      ]);
    }
    const result={cancelled:true};await c.query('INSERT INTO mutations VALUES($1,$2,$3,$4,$5,$6)',[a.collegeId,a.id,key,fp,JSON.stringify(result),new Date().toISOString()]);
    await c.query('INSERT INTO audit_records VALUES($1,$2,$3,$4,$5,$6)',[crypto.randomUUID(),a.collegeId,a.id,'cancelBooking',key,new Date().toISOString()]);
    return result;
  });
}

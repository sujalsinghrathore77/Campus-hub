import {loadScope} from '../data/targeted/scope';
import { workflowCommand } from "./workflow";
import type { Account, Database, Env } from "../types";
import { HttpError, assert } from "../http/errors";
import { commit, priorMutation } from "../db/snapshot";
import {
  bookingWindow,
  dateError,
} from "../../src/features/bookings/bookingCalendar";
export async function availability(
  db: Database,
  account: Account,
  venueId: string,
  date: string,
) {
  const now = Date.now();
  assert(
    !dateError(date, now),
    400,
    "BOOKING_WINDOW",
    dateError(date, now) || "",
  );
  const row=await db.prepare("SELECT opens_minutes,closes_minutes,increment_minutes FROM venue_resources WHERE college_id=? AND id=? AND NOT EXISTS(SELECT 1 FROM admin_resources ar WHERE ar.college_id=venue_resources.college_id AND ar.venue_id=venue_resources.id AND ar.archived=1)").bind(account.collegeId,venueId).first();
  const venue=row?{opens:Number(row.opens_minutes)/60,closes:Number(row.closes_minutes)/60,increment:Number(row.increment_minutes)/60}:null;
  assert(
    venue,
    404,
    "VENUE_NOT_FOUND",
    "This venue is not available to your college.",
  );
  const official=await db.prepare("SELECT start_minutes,end_minutes,data FROM resource_blocks WHERE college_id=? AND venue_id=? AND date=? ORDER BY start_minutes,id LIMIT 200").bind(account.collegeId,venueId,date).all();
  const held=await db.prepare("SELECT start_minutes,end_minutes,status FROM booking_requests WHERE college_id=? AND venue_id=? AND date=? AND (status='confirmed' OR(status='pending' AND expires_at>?)) ORDER BY start_minutes LIMIT 200").bind(account.collegeId,venueId,date,new Date(now).toISOString()).all();
  return {
    date,
    venueId,
    serverTime: new Date(now).toISOString(),
    min: bookingWindow(now).min,
    max: bookingWindow(now).max,
    hours: {
      opens: venue.opens,
      closes: venue.closes,
      increment: venue.increment,
    },
    blocks: [...official.results.map(b=>({start:Math.max(venue.opens,Number(b.start_minutes)/60),end:Math.min(venue.closes,Number(b.end_minutes)/60),kind:"blocked",label:"Blocked · "+(JSON.parse(String(b.data)).label||"Official event")+(JSON.parse(String(b.data)).kept?" · "+JSON.parse(String(b.data)).reason:"")})), ...held.results.map(b=>({start:Number(b.start_minutes)/60,end:Number(b.end_minutes)/60,kind:b.status==='confirmed'?'booked':'held',label:b.status==='confirmed'?'Confirmed booking':'Pending hold'}))],
  };
}
export async function holdBooking(
  db: Database,
  account: Account,
  input: Record<string, unknown>,
  id: string,
  env: Env,
) {
  const fingerprint = JSON.stringify(["holdBooking", input]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const previous = await priorMutation(db, account, id, fingerprint);
    if (previous) return previous.result;
    const now = Date.now(),
      snapshot = await loadScope(db,account,{venueId:String(input.venueId??''),date:String(input.date??'')});
    const recent = await db
      .prepare(
        "SELECT COUNT(*) total FROM booking_requests WHERE college_id=? AND user_id=? AND json_extract(data,'$.createdAt')>?",
      )
      .bind(
        account.collegeId,
        account.id,
        new Date(now - 3600000).toISOString(),
      )
      .first<{ total: number }>();
    assert(
      Number(recent?.total || 0) < 30,
      429,
      "RATE_LIMIT",
      "Please wait before making more booking requests.",
    );
    assert(
      Object.keys(input).every((k) =>
        ["venueId", "date", "start", "end", "eventName", "recruit"].includes(k),
      ),
      400,
      "VALIDATION",
      "Ownership, expiry and approval are assigned on the server.",
    );
    const venueId = String(input.venueId || ""),
      date = String(input.date || ""),
      venue = snapshot.venues.find((v) => v.id === venueId);
    assert(
      venue,
      404,
      "VENUE_NOT_FOUND",
      "This venue is not available to your college.",
    );
    assert(
      !dateError(date, now),
      400,
      "BOOKING_WINDOW",
      dateError(date, now) || "",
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
        start >= venue.opens &&
        end <= venue.closes &&
        end > start &&
        Number.isInteger((start - venue.opens) / venue.increment) &&
        Number.isInteger((end - venue.opens) / venue.increment),
      400,
      "TIME_RANGE",
      "Choose a valid time within the venue's hours and increments.",
    );
    // Time policy is authoritative here; no client clock or approval field is trusted.
    const { min } = bookingWindow(now);
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const part = (name: string) =>
      Number(parts.find((p) => p.type === name)?.value);
    const hour =
      part("hour") +
      part("minute") / 60 +
      part("second") / 3600 +
      (now % 1000) / 3600000;
    assert(
      date !== min || start >= hour,
      400,
      "TIME_PASSED",
      "That start time has already passed today.",
    );
    const conflict = snapshot.bookings.find(
      (b) =>
        b.venueId === venueId &&
        b.date === date &&
        start < b.end &&
        end > b.start,
    );
    assert(
      !conflict,
      409,
      "SLOT_CONFLICT",
      "Another request holds this slot. Refresh availability and choose a different time.",
    );
    assert(
      !("status" in input) &&
        !("approval" in input) &&
        !("userId" in input) &&
        !("collegeId" in input),
      400,
      "VALIDATION",
      "Ownership and approval are assigned on the server.",
    );
    const ttl = Number(env.HOLD_TTL_MINUTES || 120);
    assert(
      Number.isFinite(ttl) && ttl >= 1 && ttl <= 10080,
      503,
      "CONFIGURATION",
      "Booking hold expiry is not configured correctly.",
    );
    const booking = {
      id: crypto.randomUUID(),
      venueId,
      date,
      start,
      end,
      eventName: name,
      recruit: input.recruit === true,
      status: "pending" as const,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttl * 60000).toISOString(),
    };
    try {
      await commit(
        db,
        snapshot,
        account,
        id,
        fingerprint,
        { booking },
        [
          db
            .prepare(
              "INSERT INTO booking_requests(college_id,id,user_id,venue_id,date,start_minutes,end_minutes,status,expires_at,data) VALUES(?,?,?,?,?,?,?,'pending',?,?)",
            )
            .bind(
              account.collegeId,
              booking.id,
              account.id,
              venueId,
              date,
              start * 60,
              end * 60,
              booking.expiresAt,
              JSON.stringify(booking),
            ),
        ],
        "holdBooking",
      );
      return { booking };
    } catch (error) {
      if (
        error instanceof Error &&
        /REVISION_CONFLICT|UNIQUE constraint failed: mutations/.test(
          error.message,
        )
      )
        continue;
      if(error instanceof Error && /SLOT_CONFLICT/.test(error.message))throw new HttpError(409,"SLOT_CONFLICT","This period is held, confirmed or blocked. Refresh availability.");
      throw error;
    }
  }
  throw new HttpError(
    409,
    "SLOT_CONFLICT",
    "Availability changed. Refresh and choose a free slot.",
  );
}
export async function cancelBooking(
  db: Database,
  account: Account,
  bookingId: string,
  id: string,
  env: Env = {},
) {
  const workflowRow=await db.prepare("SELECT data FROM booking_requests WHERE college_id=? AND id=?").bind(account.collegeId,bookingId).first<{data:string}>();
  if(workflowRow){const b=JSON.parse(workflowRow.data);if(b.chain && b.clubId){await workflowCommand(db,account,env, {kind:"cancel",id:bookingId,key:id,expectedRevision:b.revision,reason:"Cancelled by club lead"});return {cancelled:true};}}
  const fingerprint = JSON.stringify(["cancelBooking", bookingId]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const previous = await priorMutation(db, account, id, fingerprint);
    if (previous) return previous.result;
    const snapshot = await loadScope(db,account,{bookingId});
    const row = await db
      .prepare(
        "SELECT user_id FROM booking_requests WHERE college_id=? AND id=?",
      )
      .bind(account.collegeId, bookingId)
      .first<{ user_id: string }>();
    assert(
      row && row.user_id === account.id,
      403,
      "PERMISSION",
      "You can cancel only your own booking request.",
    );
    try {
      await commit(
        db,
        snapshot,
        account,
        id,
        fingerprint,
        { cancelled: true },
        [
          db
            .prepare(
              "UPDATE booking_requests SET status='cancelled' WHERE college_id=? AND id=? AND user_id=?",
            )
            .bind(account.collegeId, bookingId, account.id),
        ],
        "cancelBooking",
      );
      return { cancelled: true };
    } catch (e) {
      if (
        e instanceof Error &&
        /REVISION_CONFLICT|UNIQUE constraint failed: mutations/.test(e.message)
      )
        continue;
      throw e;
    }
  }
  throw new HttpError(
    409,
    "RETRY_CONFLICT",
    "Another change interrupted cancellation. Retry this request.",
  );
}

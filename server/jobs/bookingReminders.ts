import type { Database, Statement } from "../types";
/** Indexed, bounded immutable per-request policy schedule; no college-wide projection. */
export async function runBookingReminders(db: Database, limit = 100) {
  const now = new Date().toISOString(),
    rows = (
      await db
        .prepare(
          "SELECT s.college_id,s.booking_id,s.threshold,b.data FROM booking_reminder_schedule s JOIN booking_requests b ON b.college_id=s.college_id AND b.id=s.booking_id WHERE s.done=0 AND s.due_at<=? AND b.status='pending' AND b.expires_at>? ORDER BY s.due_at,s.college_id,s.booking_id,s.threshold LIMIT ?",
        )
        .bind(now, now, Math.max(1, Math.min(100, limit)))
        .all<{
          college_id: string;
          booking_id: string;
          threshold: number;
          data: string;
        }>()
    ).results;
  const writes: Statement[] = [];
  for (const r of rows) {
    if (db.dialect === "postgres")
      writes.push(
        db
          .prepare(
            "INSERT INTO reminder_receipts(college_id,booking_id,threshold) VALUES(?,?,?) ON CONFLICT DO NOTHING",
          )
          .bind(r.college_id, r.booking_id, r.threshold),
      );
    const b = JSON.parse(r.data),
      id = "reminder:" + r.booking_id + ":" + r.threshold;
    writes.push(
      db
        .prepare(
          "INSERT INTO booking_notices(college_id,id,club_id,request_id,created_at,data) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM booking_requests WHERE college_id=? AND id=? AND status='pending' AND expires_at>?) ON CONFLICT DO NOTHING",
        )
        .bind(
          r.college_id,
          id,
          b.clubId,
          r.booking_id,
          now,
          JSON.stringify({
            id,
            clubId: b.clubId,
            requestId: r.booking_id,
            createdAt: now,
            message: `Booking expires within ${r.threshold} minutes.`,
          }),
          r.college_id,
          r.booking_id,
          now,
        ),
      db
        .prepare(
          "UPDATE booking_reminder_schedule SET done=1 WHERE college_id=? AND booking_id=? AND threshold=?",
        )
        .bind(r.college_id, r.booking_id, r.threshold),
    );
  }
  if (writes.length) await db.batch(writes);
  return { processed: rows.length };
}

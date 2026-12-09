import type { Database } from "../types";
export function enqueueAdministrationNotice(
  db: Database,
  x: {
    id: string;
    college: string;
    club: string;
    title: string;
    message: string;
  },
) {
  const now = new Date().toISOString();
  return db
    .prepare(
      "INSERT INTO administration_outbox(id,college_id,club_id,title,message,created_at,audience_cutoff) SELECT ?,?,?,?,?,?,COALESCE(MAX(id),0)+1 FROM delivery_clock WHERE 1=1 ON CONFLICT DO NOTHING",
    )
    .bind(x.id, x.college, x.club, x.title, x.message, now);
}
/** One bounded page; duplicate workers are safe through recipient keys and monotonic compare-and-set. */
export async function drainAdministrationNotices(db: Database, limit = 100) {
  const job = await db
    .prepare(
      "SELECT * FROM administration_outbox WHERE done=0 ORDER BY created_at,id LIMIT 1",
    )
    .first<{
      id: string;
      college_id: string;
      club_id: string;
      title: string;
      message: string;
      created_at: string;
      audience_cutoff: number;
      cursor_order: number;
    }>();
  if (!job) return 0;
  const rows = (
    await db
      .prepare(
        "SELECT d.id,d.user_id FROM delivery_audience d JOIN college_memberships m ON m.college_id=d.college_id AND m.user_id=d.user_id AND m.active=1 WHERE d.college_id=? AND d.scope_kind='lead' AND d.scope_id=? AND d.id>? AND d.joined<? AND(d.departed IS NULL OR d.departed>=?) AND NOT EXISTS(SELECT 1 FROM account_deletions a WHERE a.user_id=d.user_id) ORDER BY d.id LIMIT ?",
      )
      .bind(
        job.college_id,
        job.club_id,
        job.cursor_order,
        job.audience_cutoff,
        job.audience_cutoff,
        Math.min(100, Math.max(1, limit)),
      )
      .all<{ id: number; user_id: string }>()
  ).results;
  const writes = rows.map((r) =>
    db
      .prepare(
        "INSERT INTO system_notifications(college_id,id,user_id,created_at,data) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
      )
      .bind(
        job.college_id,
        job.id + ":" + r.user_id,
        r.user_id,
        job.created_at,
        JSON.stringify({
          id: job.id + ":" + r.user_id,
          title: job.title,
          text: job.message,
          createdAt: job.created_at,
          read: false,
        }),
      ),
  );
  writes.push(
    db
      .prepare(
        "UPDATE administration_outbox SET cursor_order=?,done=? WHERE id=? AND cursor_order=?",
      )
      .bind(
        rows.at(-1)?.id ?? job.cursor_order,
        rows.length ? 0 : 1,
        job.id,
        job.cursor_order,
      ),
  );
  await db.batch(writes);
  return rows.length;
}

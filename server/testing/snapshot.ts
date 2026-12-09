import type {Account,Database,Snapshot} from "../types";
import {collections,emptyState} from "../db/tables";
import type {DemoUser,Club,Membership} from "../../src/data/models";
/** Test-only aggregate oracle; never imported by a runtime. */
export async function loadSnapshot(
  db: Database,
  account: Account,
  now: number,
): Promise<Snapshot> {
  const col = account.collegeId;
  const queries = [
    db.prepare("SELECT revision FROM colleges WHERE id=?").bind(col),
    db
      .prepare(
        "SELECT u.id,u.name,m.year FROM users u JOIN college_memberships m ON m.user_id=u.id WHERE m.college_id=? AND m.active=1",
      )
      .bind(col),
    db
      .prepare("SELECT id,name,initials,verified FROM clubs WHERE college_id=?")
      .bind(col),
    db
      .prepare(
        "SELECT id,club_id clubId,user_id userId,role FROM club_memberships WHERE college_id=?",
      )
      .bind(col),
    db.prepare("SELECT * FROM venue_resources WHERE college_id=?").bind(col),
    db
      .prepare(
        "SELECT data,user_id,expires_at,status,venue_id,date,start_minutes,end_minutes FROM booking_requests WHERE college_id=? AND (status='confirmed' OR (status='pending' AND expires_at>?)) ORDER BY id",
      )
      .bind(col, new Date(now).toISOString()),
    ...collections.map((c) =>
      db
        .prepare(
          `SELECT data FROM ${c.table} WHERE college_id=? ORDER BY ${c.table === "registrations" ? "queue_order," : "created_at,"}id`,
        )
        .bind(col),
    ),
  ];
  const results = await db.batch(queries);
  const state = emptyState();
  state.revision = Number(results[0].results[0]?.revision ?? 0);
  collections.forEach((c, i) => {
    (state as unknown as Record<string, unknown>)[c.key] = results[
      i + 6
    ].results.map((r) => JSON.parse(String(r.data)));
  });
  const users = results[1].results.map((r) => ({
    ...r,
    id: String(r.id),
    name: String(r.name),
    year: Number(r.year),
    label: String(r.name),
  })) as DemoUser[];
  const clubs = results[2].results.map((r) => ({
    ...r,
    verified: !!r.verified,
  })) as unknown as Club[];
  const memberships = results[3].results as unknown as Membership[];
  return {
    collegeId: col,
    revision: state.revision,
    state,
    directory: { users, clubs, memberships },
    bookings: results[5].results.map((r) => ({
      ...JSON.parse(String(r.data)),
      userId: r.user_id,
      status:String(r.status),venueId:String(r.venue_id),date:String(r.date),start:Number(r.start_minutes)/60,end:Number(r.end_minutes)/60,
      expiresAt: r.expires_at,
    })),
    venues: results[4].results.map((r) => ({
      ...JSON.parse(String(r.data)),
      id: String(r.id),
      name: String(r.name),
      opens: Number(r.opens_minutes) / 60,
      closes: Number(r.closes_minutes) / 60,
      increment: Number(r.increment_minutes) / 60,
      approvalChain: JSON.parse(String(r.approval_chain)),
    })),
  };
}

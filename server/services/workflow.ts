import {workflowSettingsEnv} from "./accounts";
import {workflowCommitted} from "../../src/services/workflow/committed";
import { workflowScope, type Selection } from "../data/targeted/workflowScope";
import { enqueue } from "../data/targeted/outbox";
import { AppError } from "../../src/lib/errors";
import { reconcileBookingEvents as reconcileDomain } from "../../src/services/bookingEvents/domain";
import type { Account, Database, Env, Statement } from "../types";
import { commit, priorMutation, stateDiff } from "../db/snapshot";
import { HttpError, assert } from "../http/errors";
import {
  applyWorkflow,
  maintain,
  projectWorkflow,
  WorkflowError,
  type WorkflowState,
  type WorkflowCommand,
} from "../../src/services/workflow/engine";

function reconcileBookingEvents(...args: Parameters<typeof reconcileDomain>) {
  try {
    return reconcileDomain(...args);
  } catch (e) {
    if (e instanceof AppError)
      throw new HttpError(e.code === "CONFLICT" ? 409 : 400, e.code, e.message);
    throw e;
  }
}
const read = (db: Database, a: Account, e: Env, q: Selection = {}) =>
  workflowScope(db, a, e, q);
export function deliveries(
  db: Database,
  a: Account,
  before: import("../../src/data/models").CommunityState,
  after: import("../../src/data/models").CommunityState,
) {
  const out: Statement[] = [];
  for (const e of after.events)
    if (
      e.details.venueState === "changed" &&
      before.events.find((x) => x.id === e.id)?.details.venueState !== "changed"
    )
      out.push(
        enqueue(db, {
          id: "venue-change:" + e.id,
          college: a.collegeId,
          event: e.id,
          club: e.details.clubId,
          kind: "venue-changed",
          title: "Venue changed · " + e.title,
          message:
            e.details.venueChangedReason +
            " New registrations are paused. Your existing registration is preserved; wait for the club’s update.",
          leads: true,
        }),
      );
  after.notifications = before.notifications;
  return out;
}
export function writes(
  db: Database,
  before: WorkflowState,
  after: WorkflowState,
  legacy: string[],
): Statement[] {
  const col = after.collegeId,
    out: Statement[] = [];
  for (const b of after.requests)
    if (
      legacy.includes(b.id) ||
      JSON.stringify(b) !==
        JSON.stringify(before.requests.find((x) => x.id === b.id))
    )
      out.push(before.requests.some(old=>old.id===b.id)
        ? db.prepare("UPDATE booking_requests SET status=?,expires_at=?,data=?,start_minutes=?,end_minutes=?,date=?,venue_id=? WHERE college_id=? AND id=?").bind(b.status,b.expiresAt,JSON.stringify(b),b.start*60,b.end*60,b.date,b.venueId,col,b.id)
        : db
          .prepare(
            "INSERT INTO booking_requests(college_id,id,user_id,venue_id,date,start_minutes,end_minutes,status,expires_at,data) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(college_id,id) DO UPDATE SET status=excluded.status,expires_at=excluded.expires_at,data=excluded.data,start_minutes=excluded.start_minutes,end_minutes=excluded.end_minutes,date=excluded.date,venue_id=excluded.venue_id",
          )
          .bind(
            col,
            b.id,
            b.ownerId,
            b.venueId,
            b.date,
            b.start * 60,
            b.end * 60,
            b.status,
            b.expiresAt,
            JSON.stringify(b),
          ),
      );
  for (const b of after.blocks)
    if (!before.blocks.some((x) => x.id === b.id))
      out.push(
        db
          .prepare(
            "INSERT INTO resource_blocks(college_id,id,venue_id,date,start_minutes,end_minutes,data) VALUES(?,?,?,?,?,?,?)",
          )
          .bind(
            col,
            b.id,
            b.venueId,
            b.date,
            b.start * 60,
            b.end * 60,
            JSON.stringify(b),
          ),
      );
  for (const e of after.audit)
    if (
      !(
        "dialect" in db &&
        db.dialect === "postgres" &&
        e.action === "expire"
      ) &&
      !before.audit.some((x) => x.id === e.id)
    )
      out.push(
        db
          .prepare(
            "INSERT INTO booking_audit(college_id,id,actor_id,request_id,created_at,data) VALUES(?,?,?,?,?,?)",
          )
          .bind(
            col,
            e.id,
            e.actorId,
            e.requestId,
            e.occurredAt,
            JSON.stringify(e),
          ),
      );
  for (const n of after.notices)
    if (
      !(
        "dialect" in db &&
        db.dialect === "postgres" &&
        n.message.startsWith("Hold expired · ")
      ) &&
      !before.notices.some((x) => x.id === n.id)
    )
      out.push(
        db
          .prepare(
            "INSERT INTO booking_notices(college_id,id,club_id,request_id,created_at,data) VALUES(?,?,?,?,?,?) ON CONFLICT(college_id,id) DO NOTHING",
          )
          .bind(
            col,
            n.id,
            n.clubId,
            n.requestId,
            n.createdAt,
            JSON.stringify(n),
          ),
      );
  for (const v of after.venues)
    if (
      JSON.stringify(v.steps) !==
      JSON.stringify(before.venues.find((x) => x.id === v.id)?.steps)
    )
      out.push(
        db
          .prepare(
            "INSERT INTO workflow_chains(college_id,venue_id,version,steps) VALUES(?,?,?,?) ON CONFLICT(college_id,venue_id) DO UPDATE SET version=excluded.version,steps=excluded.steps",
          )
          .bind(col, v.id, v.version, JSON.stringify(v.steps)),
      );
  return out;
}
const conflict = (e: unknown) =>
  e instanceof Error &&
  /REVISION_CONFLICT|UNIQUE constraint failed: mutations/.test(e.message);
export async function maintainWorkflow(
  db: Database,
  account: Account,
  env: Env,
) {
  for (let i = 0; i < 5; i++) {
    const { s, snapshot, legacy } = await read(db, account, env, {
        maintenance: true,
      }),
      next = structuredClone(s);
    for (const id of legacy) {
      const b = next.requests.find((b) => b.id === id)!;
      next.audit.push({
        id: crypto.randomUUID(),
        actorId: b.ownerId,
        actorName: snapshot.directory.users.find((u) => u.id === b.ownerId)
          ?.name,
        role: "legacy-requester",
        requestId: id,
        action: "import",
        previousState: b.status,
        newState: b.status,
        occurredAt: b.createdAt,
        reason:
          "Existing hold preserved. Club details require operator verification before approval.",
      });
    }
    maintain(next, Date.now());
    const community = structuredClone(snapshot.state);
    reconcileBookingEvents(next, community, snapshot.directory, Date.now());
    const changes = [
      ...deliveries(db, account, snapshot.state, community),
      ...writes(db, s, next, legacy),
      ...stateDiff(db, snapshot, community),
    ];
    if (!changes.length) return { remindersCreated: 0, holdsExpired: 0 };
    try {
      await commit(
        db,
        snapshot,
        account,
        crypto.randomUUID(),
        "workflow-maintenance",
        {},
        changes,
        "workflow-maintenance",
      );
      return {
        remindersCreated: next.notices.filter(
          (n) =>
            n.id.startsWith("reminder:") &&
            !s.notices.some((x) => x.id === n.id),
        ).length,
        holdsExpired: next.requests.filter(
          (b) =>
            b.status === "expired" &&
            s.requests.find((x) => x.id === b.id)?.status === "pending",
        ).length,
      };
    } catch (e) {
      if (conflict(e)) continue;
      throw e;
    }
  }
  throw new HttpError(
    409,
    "REVISION_CONFLICT",
    "Maintenance was interrupted; retry.",
  );
}
export async function workflowRead(
  db: Database,
  account: Account,
  env: Env,
  cursor = "",
  id = "",
) {
  await maintainWorkflow(db, account, env);
  const { s, actor, page, snapshot, facultyClubIds } = await read(db, account, env, { cursor, id });
  const deleted=new Set(snapshot.state.events.filter(event=>event.details.draftDeletedAt).map(event=>event.id));
  s.requests=s.requests.map(booking=>booking.eventId && deleted.has(booking.eventId) ? {...booking,eventDraftDeleted:true} : booking);
  const coordinatedClubs = facultyClubIds.length ? (await db.prepare(
    `SELECT c.id,c.name FROM clubs c WHERE c.college_id=? AND c.id IN(SELECT value FROM json_each(?))
      AND NOT EXISTS(SELECT 1 FROM admin_club_state a WHERE a.college_id=c.college_id AND a.club_id=c.id
        AND a.state IN ('suspended','archived')) ORDER BY c.name,c.id`
  ).bind(account.collegeId,JSON.stringify(facultyClubIds)).all<{id:string;name:string}>()).results : [];
  return { ...projectWorkflow(s, actor, Date.now()), audit: s.audit, page, coordinatedClubs };
}
export async function workflowCommand(
  db: Database,
  account: Account,
  env: Env,
  input: WorkflowCommand,
) {
  // Reject injected ownership/status/college fields instead of trusting structural TS types.
  const allowed: Record<string, string[]> = {
    submit: [
      "bookFor",
      "clubId",
      "facultyId",
      "venueId",
      "eventName",
      "purpose",
      "attendees",
      "date",
      "start",
      "end",
      "recruit",
    ],
    decide: ["id", "expectedRevision", "stepId", "decision", "reason"],
    cancel: ["id", "expectedRevision", "reason"],
    block: [
      "venueId",
      "date",
      "start",
      "end",
      "label",
      "reason",
      "override",
      "affected",
    ],
    chain: ["venueId", "expectedVersion", "steps"],
  };
  assert(
    input &&
      typeof input === "object" &&
      !Array.isArray(input) &&
      Object.hasOwn(allowed, input.kind) &&
      Object.keys(input).every((k) =>
        ["key", "kind", ...allowed[input.kind]].includes(k),
      ),
    400,
    "VALIDATION",
    "Identity, permissions, timestamps and booking state are assigned by the server.",
  );
  assert(
    typeof input.key === "string" && /^[\w-]{8,100}$/.test(input.key),
    400,
    "VALIDATION",
    "Use a stable workflow request key.",
  );
  await maintainWorkflow(db, account, env);
  if(input.kind==="submit")env=await workflowSettingsEnv(db,account,env);
  const fingerprint = JSON.stringify(input);
  for (let i = 0; i < 5; i++) {
    const { s, actor, snapshot, legacy } = await read(db, account, env, {
      command: true,
      id: "id" in input ? input.id : undefined,
      venueId: "venueId" in input ? input.venueId : undefined,
      date: "date" in input ? input.date : undefined,
      clubId: input.kind === "submit" ? input.clubId : undefined,
      facultyId: input.kind === "submit" && typeof input.facultyId==="string" ? input.facultyId : undefined,
      reviewerIds: input.kind==="chain" && Array.isArray(input.steps) ? input.steps.slice(0,3).flatMap(step=>
        typeof step?.reviewerId==="string" && step.reviewerId.length<=160 ? [step.reviewerId] : []) : undefined,
    });
    // Recheck access before a receipt replay; a revoked identity cannot retrieve old results.
    projectWorkflow(s, actor, Date.now());
    if(input.kind==="submit" && input.bookFor!=="department" && ["faculty","hod"].includes(actor.role)) assert(snapshot.directory.clubs.some(c=>c.id===input.clubId && c.verified),403,"PERMISSION","Choose a verified club at this college.");
    const prior = await priorMutation(db, account, input.key, fingerprint);
    if (prior)
      return prior.result.status ? prior.result : workflowCommitted(s,String(prior.result.id));
    const next = structuredClone(s);
    try {
      const id = applyWorkflow(next, actor, input, Date.now());
      if(input.kind==="submit")next.requests.find(b=>b.id===id)!.reminderMinutes=[...next.reminderMinutes];
      for (const b of next.requests)
        b.clubName =
          snapshot.directory.clubs.find((c) => c.id === b.clubId)?.name ??
          b.clubName;
      const community = structuredClone(snapshot.state);
      reconcileBookingEvents(next, community, snapshot.directory, Date.now());
      await commit(
        db,
        snapshot,
        account,
        input.key,
        fingerprint,
        workflowCommitted(next,id),
        [
          ...deliveries(db, account, snapshot.state, community),
          ...writes(db, s, next, legacy),
          ...stateDiff(db, snapshot, community),
        ],
        "workflow-" + input.kind,
      );
      return workflowCommitted(next,id);
    } catch (e) {
      if (conflict(e)) continue;
      if (e instanceof WorkflowError)
        throw new HttpError(e.status, e.code, e.message);
      if (e instanceof Error && /SLOT_CONFLICT/.test(e.message))
        throw new HttpError(
          409,
          "SLOT_CONFLICT",
          "Availability changed. Review the latest calendar.",
        );
      throw e;
    }
  }
  throw new HttpError(
    409,
    "REVISION_CONFLICT",
    "Another request changed the record. Refresh before retrying.",
  );
}
/** May be called by a configured Worker scheduled event; logical expiry also holds without it. */
export async function sweepColleges(db: Database, env: Env) {
  const start = performance.now(),
    now = new Date(Date.now()).toISOString();
  const cursor = await db
    .prepare(
      "SELECT cursor FROM job_cursors WHERE id='workflow-colleges' LIMIT 1",
    )
    .first<{ cursor: string }>();
  const query = `SELECT DISTINCT b.college_id FROM booking_requests b LEFT JOIN workflow_chains wc ON wc.college_id=b.college_id AND wc.venue_id=b.venue_id WHERE b.college_id>? AND ((b.status='pending' AND (b.expires_at<=? OR(json_extract(b.data,'$.chainVersion') IS NULL AND wc.version>0))) OR EXISTS(SELECT 1 FROM events e WHERE e.college_id=b.college_id AND json_extract(e.data,'$.details.linkedBookingId')=b.id AND b.status<>'confirmed' AND COALESCE(json_extract(e.data,'$.details.venueState'),'')<>'changed') OR (b.status='pending' AND b.expires_at<=? AND NOT EXISTS(SELECT 1 FROM booking_notices n WHERE n.college_id=b.college_id AND n.id='reminder:'||b.id||':'||?))) ORDER BY b.college_id LIMIT 20`;
  const ttl = Number(env.HOLD_TTL_MINUTES ?? 120),
    thresholds: number[] = JSON.parse(
      env.BOOKING_REMINDER_MINUTES ??
        JSON.stringify([60, 15].filter((n) => n <= ttl)),
    );
  let after = cursor?.cursor ?? "",
    processed = 0;
  // One bounded page per invocation, persistent keyset continuation, no directory sweep.
  const due = new Map<string, boolean>();
  for (const n of thresholds.length ? thresholds : [0]) {
    const rs = await db
      .prepare(query)
      .bind(
        after,
        now,
        new Date(Date.now() + n * 60000).toISOString(),
        String(n),
      )
      .all<{ college_id: string }>();
    for (const r of rs.results) due.set(r.college_id, true);
  }
  for (const col of [...due.keys()].sort().slice(0, 20)) {
    if (performance.now() - start >= 1000) break;
    const r = await db
      .prepare(
        "SELECT c.name college_name,u.id,u.email,u.name,m.year FROM colleges c JOIN college_memberships m ON m.college_id=c.id AND m.active=1 JOIN users u ON u.id=m.user_id WHERE c.id=? ORDER BY m.user_id LIMIT 1",
      )
      .bind(col)
      .first();
    if (r)
      await maintainWorkflow(
        db,
        {
          id: String(r.id),
          email: String(r.email),
          name: String(r.name),
          collegeId: col,
          collegeName: String(r.college_name),
          year: Number(r.year),
          pilot: false,
        },
        env,
      );
    after = col;
    processed++;
  }
  if (!processed) after = "";
  await db
    .prepare(
      "INSERT INTO job_cursors(id,cursor) VALUES('workflow-colleges',?) ON CONFLICT(id) DO UPDATE SET cursor=excluded.cursor",
    )
    .bind(after)
    .run();
  return { processed, next: after };
}

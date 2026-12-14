import {workflowSettingsEnv} from "../../services/accounts";
import {workflowCommitted} from "../../../src/services/workflow/committed";
import {deliveryInsert} from '../targeted/outbox';
import {postgresSQL} from './sql';
import type { Account, Env } from "../../types";
import { assert } from "../../http/errors";
import { PostgresDatabase } from "./database";
import {
  applyWorkflow,
  scope,
  type Actor,
  type WorkflowCommand,
  type WorkflowState,
  type WorkflowBooking,
  type WorkflowVenue,
} from "../../../src/services/workflow/engine";
import { blankDetails } from "../../../src/data/communityFixtures";
/** Event/venue-scoped command transaction. Domain validation reused, no college snapshot. */
export async function targetedWorkflow(
  db: PostgresDatabase,
  a: Account,
  input: WorkflowCommand,
  env: Env = {},
) {
  const fields: Record<string, string[]> = {
    submit: [
      "bookFor",
      "clubId",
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
      Object.hasOwn(fields, input.kind) &&
      Object.keys(input).every((k) =>
        ["kind", "key", ...fields[input.kind]].includes(k),
      ),
    400,
    "VALIDATION",
    "Identity and booking state come from server records.",
  );
  assert(
    /^[\w-]{8,100}$/.test(input.key),
    400,
    "REQUEST_ID",
    "Use a stable key.",
  );
  if(input.kind==="submit")env=await workflowSettingsEnv(db,a,env);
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
    const row =
      "id" in input
        ? (
            await c.query(
              "SELECT * FROM booking_requests WHERE college_id=$1 AND id=$2",
              [a.collegeId, input.id],
            )
          ).rows[0]
        : null;
    const own = (
      await c.query(
        "SELECT club_id FROM club_memberships WHERE college_id=$1 AND user_id=$2 AND role='lead' AND club_id=$3 FOR SHARE",
        [a.collegeId, a.id,input.kind==='submit'?input.clubId:row?JSON.parse(row.data).clubId??'':''],
      )
    ).rows.map((r) => r.club_id);
    const staff = (
      await c.query(
        "SELECT * FROM workflow_staff WHERE college_id=$1 AND user_id=$2 FOR SHARE",
        [a.collegeId, a.id],
      )
    ).rows[0];
    const actor: Actor = {
      id: a.id,
      name: a.name,
      collegeId: a.collegeId,
      role: staff?.role ?? (own.length ? "lead" : "student"),
      clubIds: staff ? JSON.parse(staff.clubs) : own,
      venueIds: staff ? JSON.parse(staff.venues) : [],
      departments: staff ? JSON.parse(staff.departments) : [],
    };
    const venueId = "venueId" in input ? input.venueId : row?.venue_id;
    assert(venueId, 404, "NOT_FOUND", "Booking unavailable.");
    // Match registration's event-before-booking lock order for cancellation / overrides.
    if (row)
      await c.query(
        "SELECT id FROM events WHERE college_id=$1 AND data::jsonb#>>'{details,linkedBookingId}'=$2 FOR UPDATE",
        [a.collegeId, row.id],
      );
    const vr = (
      await c.query(
        "SELECT * FROM venue_resources WHERE college_id=$1 AND id=$2 FOR UPDATE",
        [a.collegeId, venueId],
      )
    ).rows[0];
    assert(vr, 404, "NOT_FOUND", "Venue unavailable.");
    const fp = JSON.stringify(input);
    const prior = (
      await c.query(
        "SELECT fingerprint,result FROM mutations WHERE college_id=$1 AND user_id=$2 AND id=$3",
        [a.collegeId, a.id, input.key],
      )
    ).rows[0];
    // Receipt read is after role/scope verification, so revoked staff cannot replay privileged responses.
    if (row)
      assert(
        scope(actor, JSON.parse(row.data)),
        403,
        "PERMISSION",
        "Booking is outside your assignment.",
      );
    else if (input.kind === "submit")
      assert(
        (actor.role === "lead" && own.includes(input.clubId)) || ["faculty","hod"].includes(actor.role),
        403,
        "PERMISSION",
        "Lead assignment required.",
      );
    if(input.kind==='chain')assert(actor.role==='super-admin',403,'PERMISSION','Super admin access required.');
    if(input.kind==='block')assert(actor.role==='super-admin'||(actor.role==='resource-admin'&&actor.venueIds.includes(venueId)),403,'PERMISSION','Assigned resource admin access required.');
    if(input.kind==='decide'&&row)assert(JSON.parse(row.data).chain.some((step:{id:string;role:string})=>step.id===input.stepId&&step.role===actor.role),403,'PERMISSION','Your current staff role cannot replay this decision.');
    if(input.kind==='cancel'&&row)assert(actor.role==='lead'&&own.includes(JSON.parse(row.data).clubId),403,'PERMISSION','Only the owning club lead can cancel.');
    if (prior) {
      assert(
        prior.fingerprint === fp,
        409,
        "IDEMPOTENCY_CONFLICT",
        "Key already used.",
      );
      const result=JSON.parse(prior.result);
      if(result.status)return result;
      const committed=(await c.query('SELECT data,status FROM booking_requests WHERE college_id=$1 AND id=$2',[a.collegeId,result.id])).rows[0];
      const legacyChain=committed?null:(await c.query('SELECT version FROM workflow_chains WHERE college_id=$1 AND venue_id=$2',[a.collegeId,result.id])).rows[0];
      return {...result,status:committed?.status??(legacyChain?'configured':'blocked'),revision:committed?JSON.parse(committed.data).revision:Number(legacyChain?.version??0)};
    }
    const chain = (
        await c.query(
          "SELECT * FROM workflow_chains WHERE college_id=$1 AND venue_id=$2",
          [a.collegeId, venueId],
        )
      ).rows[0],
      vdata = JSON.parse(vr.data);
    const venue: WorkflowVenue = {
      id: venueId,
      name: vr.name,
      department: vdata.department ?? "unassigned",
      capacity: vdata.capacity,
      version: chain?.version ?? 0,
      steps: chain ? JSON.parse(chain.steps) : [],
      hours: {
        opens: vr.opens_minutes / 60,
        closes: vr.closes_minutes / 60,
        increment: vr.increment_minutes / 60,
      },
    };
    const clubId=input.kind==='submit'?input.clubId:row?JSON.parse(row.data).clubId??'':'';
    const reviewers=(await c.query(`SELECT DISTINCT ON(s.role) s.*,u.name FROM workflow_staff s JOIN users u ON u.id=s.user_id WHERE s.college_id=$1 AND s.role IN('faculty','hod','resource-admin') AND ((s.role='resource-admin' AND $2=ANY(ARRAY(SELECT jsonb_array_elements_text(s.venues::jsonb)))) OR(s.role IN('faculty','hod') AND (s.venues='[]' OR $2=ANY(ARRAY(SELECT jsonb_array_elements_text(s.venues::jsonb)))) AND ($3=ANY(ARRAY(SELECT jsonb_array_elements_text(s.departments::jsonb))) OR(s.role='faculty' AND(($4='' AND s.clubs<>'[]') OR $4=ANY(ARRAY(SELECT jsonb_array_elements_text(s.clubs::jsonb)))))))) ORDER BY s.role,s.user_id`,[a.collegeId,venueId,vdata.department??'unassigned',clubId])).rows;
    const actors: Actor[] = reviewers.map((r) => ({
      id: r.user_id,
      name: r.name,
      collegeId: a.collegeId,
      role: r.role,
      clubIds: JSON.parse(r.clubs),
      departments: JSON.parse(r.departments),
      venueIds: JSON.parse(r.venues),
    }));
    const date = "date" in input ? input.date : row?.date;
    // Release elapsed holds before enforcing the exclusion predicate; venue lock serializes with blocks.
    await c.query(
      "UPDATE booking_requests SET status='expired',data=jsonb_set(data::jsonb,'{status}','\"expired\"')::text WHERE college_id=$1 AND venue_id=$2 AND status='pending' AND expires_at<=$3",
      [a.collegeId, venueId, new Date().toISOString()],
    );
    const requested = await c.query(
      "SELECT * FROM booking_requests WHERE college_id=$1 AND venue_id=$2 AND (id=$3 OR (date=$4 AND status IN('pending','confirmed'))) ORDER BY id LIMIT 201",
      [a.collegeId, venueId, row?.id ?? "", date ?? ""],
    );
    assert(
      requested.rows.length <= 200,
      503,
      "LIMIT",
      "Venue day requires operator review.",
    );
    const requests: WorkflowBooking[] = requested.rows.map((r) => ({
      ...JSON.parse(r.data),
      reminderMinutes:JSON.parse(r.data).reminderMinutes??JSON.parse(env.BOOKING_LEGACY_REMINDER_MINUTES??env.BOOKING_REMINDER_MINUTES??"[60,15]"),
      status: r.status,
      expiresAt: r.expires_at,
    }));
    const blocks = (
      await c.query(
        "SELECT data FROM resource_blocks WHERE college_id=$1 AND venue_id=$2 AND date=$3 ORDER BY id LIMIT 200",
        [a.collegeId, venueId, date ?? ""],
      )
    ).rows.map((r) => JSON.parse(r.data));
    const ttl = Number(env.HOLD_TTL_MINUTES ?? 120);
    assert(
      Number.isFinite(ttl) && ttl >= 1 && ttl <= 10080,
      503,
      "CONFIGURATION",
      "Invalid hold lifetime.",
    );
    const state: WorkflowState = {
      schemaVersion: 1,
      collegeId: a.collegeId,
      revision: 0,
      ttlMinutes: ttl,
      reminderMinutes: env.BOOKING_REMINDER_MINUTES?JSON.parse(env.BOOKING_REMINDER_MINUTES):[60,15],
      venues: [venue],
      reviewers: actors,
      requests,
      blocks,
      audit: [],
      notices: [],
      receipts: {},
    };
    const before = structuredClone(state),
      id = applyWorkflow(state, actor, input, Date.now());
    if (input.kind === "submit") {
      state.requests.find(r=>r.id===id)!.reminderMinutes=[...state.reminderMinutes];
      if(input.bookFor!=="department"){
      const club = (
        await c.query("SELECT name,verified FROM clubs WHERE college_id=$1 AND id=$2 FOR SHARE", [
          a.collegeId,
          input.clubId,
        ])
      ).rows[0];
      assert(club && (actor.role==="lead" || club.verified),403,"PERMISSION","Choose a verified club at this college.");
      state.requests.find((r) => r.id === id)!.clubName = club.name;
      }
    }
    for (const b of state.requests)
      if (
        JSON.stringify(b) !==
        JSON.stringify(before.requests.find((r) => r.id === b.id))
      ) {
        await c.query(
          "INSERT INTO booking_requests VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(college_id,id) DO UPDATE SET status=excluded.status,data=excluded.data,expires_at=excluded.expires_at",
          [
            a.collegeId,
            b.id,
            b.ownerId,
            b.venueId,
            b.date,
            b.start * 60,
            b.end * 60,
            b.status,
            b.expiresAt,
            JSON.stringify(b),
          ],
        );
        if (b.status === "confirmed") {
          const author=b.requestedByStaff?(await c.query("SELECT user_id FROM club_memberships WHERE college_id=$1 AND club_id=$2 AND role='lead' ORDER BY user_id LIMIT 1",[a.collegeId,b.clubId])).rows[0]?.user_id:b.ownerId;
          if(!author)continue;
          const club = (
              await c.query(
                "SELECT * FROM clubs WHERE college_id=$1 AND id=$2",
                [a.collegeId, b.clubId],
              )
            ).rows[0],
            eid = "booking-event-" + b.id,
            d = blankDetails(b.clubId, author, new Date().toISOString()),
            clock = (n: number) =>
              `${Math.floor(n).toString().padStart(2, "0")}:${Math.round(
                (n % 1) * 60,
              )
                .toString()
                .padStart(2, "0")}`;
          Object.assign(d, {
            linkedBookingId: b.id,
            bookingId: b.id,
            venueMode: "booking",
            venueName: venue.name,
            eventDate: b.date,
            startTime: clock(b.start),
            endTime: clock(b.end),
            capacity: b.attendees,
            description: b.purpose,
            eligibility: "Members of this college",
            registrationOpensAt: new Date().toISOString(),
            registrationClosesAt: new Date(
              b.date + "T" + clock(b.start) + ":00+05:30",
            ).toISOString(),
          });
          const event = {
            id: eid,
            type: "event",
            title: b.eventName,
            club: club.name,
            initials: club.initials,
            venue: venue.name,
            date: b.date,
            time: d.startTime,
            details: d,
          };
          const inserted = await c.query(
            "INSERT INTO events VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id",
            [
              a.collegeId,
              eid,
              b.clubId,
              author,
              "draft",
              d.createdAt,
              JSON.stringify(event),
            ],
          );
          b.eventId = eid;
          await c.query(
            "UPDATE booking_requests SET data=$3 WHERE college_id=$1 AND id=$2",
            [a.collegeId, b.id, JSON.stringify(b)],
          );
          if (inserted.rowCount)
            state.audit.push({
              id: "event-draft:" + b.id,
              actorId: "system",
              role: "system",
              requestId: b.id,
              action: "event-draft",
              previousState: "none",
              newState: "draft",
              occurredAt: d.createdAt,
              reason: "Created from confirmed booking.",
            });
        }
        if (["cancelled", "expired", "overridden"].includes(b.status)) {
          const er = (
            await c.query(
              "SELECT data FROM events WHERE college_id=$1 AND data::jsonb#>>'{details,linkedBookingId}'=$2 FOR UPDATE",
              [a.collegeId, b.id],
            )
          ).rows[0];
          if (er) {
            const e = JSON.parse(er.data);
            if (e.details.venueState !== "changed") {
              e.details.venueState = "changed";
              e.details.venueChangedReason =
                "reason" in input
                  ? input.reason
                  : "Booking no longer confirmed.";
              e.details.venueChangedAt = new Date().toISOString();
              e.details.updatedAt = e.details.venueChangedAt;
              e.details.revision++;
              state.audit.push({
                id: "event-venue-changed:" + b.id,
                actorId: "system",
                actorName: "CampusEvent",
                role: "system",
                requestId: b.id,
                action: "venue-changed",
                previousState: e.details.status,
                newState: "Venue changed",
                occurredAt: e.details.updatedAt,
                reason: e.details.venueChangedReason,
              });
              await c.query(
                "UPDATE events SET data=$3 WHERE college_id=$1 AND id=$2",
                [a.collegeId, e.id, JSON.stringify(e)],
              );
              const msg=deliveryInsert({id:'venue-change:'+e.id,college:a.collegeId,event:e.id,club:e.details.clubId,kind:'venue-changed',title:'Venue changed · '+e.title,message:e.details.venueChangedReason+' New registrations are paused. Your existing registration is preserved; wait for the club’s update.',leads:true});await c.query(postgresSQL(msg.sql),msg.values);
            }
          }
        }
      }
    for (const b of state.blocks)
      if (!before.blocks.some((x) => x.id === b.id))
        await c.query(
          "INSERT INTO resource_blocks VALUES($1,$2,$3,$4,$5,$6,$7)",
          [
            a.collegeId,
            b.id,
            b.venueId,
            b.date,
            b.start * 60,
            b.end * 60,
            JSON.stringify(b),
          ],
        );
    for (const v of state.venues)
      if (JSON.stringify(v.steps) !== JSON.stringify(before.venues[0].steps))
        await c.query(
          "INSERT INTO workflow_chains VALUES($1,$2,$3,$4) ON CONFLICT(college_id,venue_id) DO UPDATE SET version=excluded.version,steps=excluded.steps",
          [a.collegeId, v.id, v.version, JSON.stringify(v.steps)],
        );
    for (const x of state.audit)
      await c.query(
        "INSERT INTO booking_audit VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
        [
          a.collegeId,
          x.id,
          x.actorId,
          x.requestId,
          x.occurredAt,
          JSON.stringify(x),
        ],
      );
    for (const x of state.notices)
      await c.query(
        "INSERT INTO booking_notices VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
        [
          a.collegeId,
          x.id,
          x.clubId,
          x.requestId,
          x.createdAt,
          JSON.stringify(x),
        ],
      );
    const result = workflowCommitted(state,id);
    await c.query("INSERT INTO mutations VALUES($1,$2,$3,$4,$5,$6)", [
      a.collegeId,
      a.id,
      input.key,
      fp,
      JSON.stringify(result),
      new Date().toISOString(),
    ]);
    return result;
  });
}

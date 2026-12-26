import { targetedHold, targetedCancelHold } from "./hold";
import { it, expect } from "vitest";
import { PostgresDatabase } from "./database";
import { migratePostgres } from "./migrate";
import { PostgresRepository } from "./repository";
import { targetedWorkflow } from "./workflow";
import { readWorkflow } from "./readWorkflow";
import { sessionPage } from "../../services/sessionPage";
import { SqliteDatabase } from "../../testing/sqlite";
import { seedTestDatabase } from "../../testing/seeds";
import { exportDatabase, transfer } from "../migration/transfer";
import { api } from "../../http/api";
import { postgresRuntime } from "./runtime";
import {
  addDays,
  todayIST,
} from "../../../src/features/bookings/bookingCalendar";
import { blankDetails } from "../../../src/data/communityFixtures";
const enabled = !!process.env.CAMPUS_TEST_POSTGRES_URL;
async function fixture() {
  const schema = "native_" + crypto.randomUUID().replaceAll("-", ""),
    db = new PostgresDatabase({
      connectionString: process.env.CAMPUS_TEST_POSTGRES_URL,
      max: 10,
      options: "-c search_path=" + schema + ",public",
    });
  await db.pool.query("CREATE SCHEMA " + schema);
  await migratePostgres(db);
  const source = new SqliteDatabase();
  source.migrate();
  seedTestDatabase(source);
  const bundle = await exportDatabase(source);
  source.close();
  expect((await transfer(db, bundle)).dryRun).toBe(true);
  await transfer(db, bundle, true);
  return {
    db,
    repo: new PostgresRepository(db),
    close: async () => {
      await db.pool.query("DROP SCHEMA " + schema + " CASCADE");
      await db.close();
    },
  };
}
const account = (id = "lead-a", collegeId = "alpha") => ({
  id,
  email: id + "@pilot.test",
  name: id,
  collegeId,
  collegeName: "Alpha",
  pilot: true,
  year: 1,
});
const check = it.runIf(enabled);
check(
  "runs native booking chain, forbids skipped steps and replays one decision once",
  async () => {
    const f = await fixture(),
      { db } = f;
    try {
      await db.pool.query(
        "UPDATE clubs SET verified=1 WHERE college_id='alpha'",
      );
      await db.pool.query(
        "UPDATE venue_resources SET data=jsonb_set(data::jsonb,'{department}','\"CSE\"')::text WHERE college_id='alpha' AND id='ana'",
      );
      await db.pool.query(
        `INSERT INTO workflow_staff VALUES('alpha','student-a','faculty','["CSE"]','[]','[]'),('alpha','student-b','resource-admin','[]','["ana"]','[]'),('alpha','student-c','hod','["CSE"]','[]','[]')`,
      );
      const steps = [
        {
          id: "faculty",
          role: "faculty",
          position: 0,
          label: "Faculty coordinator",
        },
        { id: "hod", role: "hod", position: 1, label: "Head of Department" },
        {
          id: "resource-admin",
          role: "resource-admin",
          position: 2,
          label: "Resource admin",
        },
      ];
      await db.pool.query(
        "INSERT INTO workflow_chains VALUES('alpha','ana',1,$1)",
        [JSON.stringify(steps)],
      );
      const { id } = await targetedWorkflow(db, account(), {
        kind: "submit",
        key: "native-submit",
        clubId: "club-a",
        venueId: "ana",
        date: addDays(todayIST(), 7),
        start: 16,
        end: 18,
        eventName: "Native workshop",
        purpose: "A real domain validation contract",
        attendees: 100,
        recruit: false,
      });
      const c = {
        kind: "decide" as const,
        key: "native-decision",
        id,
        expectedRevision: 1,
        stepId: "faculty",
        decision: "approve" as const,
        reason: "Reviewed native transaction",
      };
      await expect(
        targetedWorkflow(db, account("student-b"), {
          ...c,
          key: "skip-decision",
          stepId: "resource-admin",
        }),
      ).rejects.toMatchObject({ code: "WRONG_STEP" });
      expect((await f.repo.queue(account("student-a"))).items).toHaveLength(1);
      expect((await f.repo.queue(account("student-c"))).items).toHaveLength(0);
      expect(
        (await readWorkflow(db, account("student-a"), {})).requests,
      ).toHaveLength(1);
      await Promise.all([
        targetedWorkflow(db, account("student-a"), c),
        targetedWorkflow(db, account("student-a"), c),
      ]);
      expect(
        (
          await db.pool.query(
            "SELECT count(*) n FROM booking_audit WHERE data::jsonb->>'action'='approve'",
          )
        ).rows[0].n,
      ).toBe(1);
      expect((await f.repo.queue(account("student-c"))).items).toHaveLength(1);
      await targetedWorkflow(db, account("student-c"), {
        ...c,
        key: "native-hod",
        expectedRevision: 2,
        stepId: "hod",
      });
      expect((await f.repo.queue(account("student-b"))).items).toHaveLength(1);
      await targetedWorkflow(db, account("student-b"), {
        ...c,
        key: "native-final",
        expectedRevision: 3,
        stepId: "resource-admin",
      });
      const view = await readWorkflow(db, account(), {});
      expect(view.requests[0].status).toBe("confirmed");
      expect(
        (
          await db.pool.query(
            "SELECT count(*) n FROM events WHERE data::jsonb#>>'{details,linkedBookingId}'=$1",
            [id],
          )
        ).rows[0].n,
      ).toBe(1);
      expect(
        (await sessionPage(db, account(), new URLSearchParams())).state.events,
      ).toHaveLength(1);
      await expect(
        readWorkflow(db, account("outsider", "beta"), {}),
      ).rejects.toMatchObject({ status: 403 });
      for(const [requester,step,other,next] of [["student-a","faculty","student-c","hod"],["student-c","hod","student-a","faculty"]]){
        const input={kind:"submit" as const,key:crypto.randomUUID(),clubId:"club-a",venueId:"ana",date:addDays(todayIST(),requester==="student-a"?8:9),start:16,end:18,eventName:"Research forum",purpose:"Present student research",attendees:30,recruit:false};
        const result=await targetedWorkflow(db,account(requester),input);
        const b=(await readWorkflow(db,account("student-b"),{})).requests.find(r=>r.id===result.id)!;
        expect(b.requestedStepId).toBe(step);
        expect(b.ownerId).toBe(requester);
        await expect(targetedWorkflow(db,account(requester),{...c,id:b.id,key:crypto.randomUUID(),stepId:step})).rejects.toMatchObject({code:"PERMISSION"});
        await targetedWorkflow(db,account(other),{...c,id:b.id,key:crypto.randomUUID(),stepId:next});
        const after=await readWorkflow(db,account("student-b"),{});
        expect(after.requests.find(r=>r.id===b.id)!.step).toBe(2);
        expect(after.audit.some(a=>a.requestId===b.id&&a.action==="requested by"&&a.actorId===requester)).toBe(true);
        await targetedWorkflow(db,account("student-b"),{...c,id:b.id,key:crypto.randomUUID(),stepId:"resource-admin",expectedRevision:2});
        const draft=await db.pool.query("SELECT author_id FROM events WHERE college_id=$1 AND id=$2",["alpha","booking-event-"+b.id]);
        expect(draft.rows[0]?.author_id).toBe("lead-a");
      }
    } finally {
      await f.close();
    }
  },
);
check(
  "native HTTP registration persists, caches invalidate, audience survives cancellation, workers deduplicate",
  async () => {
    const f = await fixture(),
      { db, repo } = f;
    try {
      const d = blankDetails("club-a", "lead-a", new Date().toISOString());
      Object.assign(d, {
        status: "published",
        eventDate: addDays(todayIST(), 7),
        startTime: "16:00",
        endTime: "18:00",
        capacity: 1,
        postKind: "announcement",
        announcementAudience: "club-members",
        registrationEnabled: true,
        waitlistEnabled: true,
        registrationOpensAt: "2026-01-01T00:00:00Z",
        registrationClosesAt: "2030-01-01T00:00:00Z",
      });
      const e = {
        id: "native-event",
        title: "Native event",
        type: "event",
        details: d,
      };
      await db.pool.query(
        "INSERT INTO events VALUES('alpha','native-event','club-a','lead-a','published',$1,$2)",
        [d.createdAt, JSON.stringify(e)],
      );
      await db.pool.query(`INSERT INTO club_memberships VALUES
        ('alpha','registered-member-a','club-a','student-a','member'),
        ('alpha','registered-member-b','club-a','student-b','member')`);
      await expect(repo.register(account("student-c"), "native-event", "non-member-request", true))
        .rejects.toMatchObject({status:404});
      const req = new Request("https://campus.test/api/mutations", {
        method: "POST",
        headers: {
          "oai-authenticated-user-id": "student-a",
          "oai-authenticated-user-email": "student-a@pilot.test",
          Origin: "https://campus.test",
          "X-CampusEvent-CSRF": "same-origin",
          "Content-Type": "application/json",
          "Idempotency-Key": "http-register-key",
        },
        body: JSON.stringify({
          operation: "register",
          args: ["native-event", true],
        }),
      });
      const response = await api(req, { DB: db, DATA: postgresRuntime(db) });
      expect(response.status).toBe(200);
      expect(response.headers.get("X-Request-ID")).toBeTruthy();
      await repo.register(
        account("student-b"),
        "native-event",
        "student-b-native",
        true,
      );
      await db.pool.query(
        "UPDATE events SET data=jsonb_set(data::jsonb,'{details,eligibilityRule}','\"year-1\"')::text WHERE id='native-event'",
      );
      await repo.cancelRegistration(
        account("student-a"),
        "native-event",
        "native-cancel-key",
      );
      expect(
        (
          await db.pool.query(
            "SELECT status FROM registrations WHERE user_id='student-b'",
          )
        ).rows[0].status,
      ).toBe("waitlisted");
      await repo.register(
        account("student-a"),
        "native-event",
        "native-register-again",
        true,
      );
      await repo.venueChanged(
        account(),
        "native-event",
        "native-venue-key",
        "Official venue change",
      );
      await repo.cancelRegistration(
        account("student-b"),
        "native-event",
        "cancel-after-change",
      );
      await Promise.all([repo.drainOutbox(1), repo.drainOutbox(1)]);
      await repo.drainOutbox(1);
      expect(
        (
          await db.pool.query(
            "SELECT count(*) n FROM notifications WHERE event_id='native-event'",
          )
        ).rows[0].n,
      ).toBe(3);
      expect((await repo.feed(account("outsider", "beta"))).items).toEqual([]);
      const session = await sessionPage(
        db,
        account("student-a"),
        new URLSearchParams(),
      );
      expect(session.state.registrations[0].status).toBe("registered");
    } finally {
      await f.close();
    }
  },
);

check(
  "makes a stopped database visible with a request ID, never demo success",
  async () => {
    const db = new PostgresDatabase({
      host: "127.0.0.1",
      port: 1,
      user: "synthetic",
      database: "campus_test",
      connectionTimeoutMillis: 100,
    });
    try {
      const req = new Request("https://campus.test/api/session", {
        headers: {
          "oai-authenticated-user-id": "synthetic",
          "oai-authenticated-user-email": "synthetic@invalid.test",
        },
      });
      const r = await api(req, { DB: db, DATA: postgresRuntime(db) });
      expect(r.status).toBe(503);
      expect(r.headers.get("X-Request-ID")).toBeTruthy();
      expect((await r.json()).error).toMatchObject({
        code: "UNAVAILABLE",
        retryable: true,
      });
    } finally {
      await db.close();
    }
  },
);

check(
  "resumes indexed reminder batches and expires every hold once without a queue visit",
  async () => {
    const f = await fixture();
    try {
      await f.db.pool.query(
        `INSERT INTO booking_requests SELECT 'alpha','deadline-'||i,'lead-a','ana',to_char(date '2030-01-01'+i,'YYYY-MM-DD'),600,660,'pending',$1,json_build_object('id','deadline-'||i,'clubId','club-a','eventName','Synthetic deadline','status','pending','revision',1)::text FROM generate_series(1,150)i`,
        [new Date(Date.now() + 60000).toISOString()],
      );
      await f.repo.maintenance(100, 1000);
      await f.repo.maintenance(100, 1000);
      await f.repo.maintenance(100, 1000);
      expect(
        (await f.db.pool.query("SELECT count(*) n FROM reminder_receipts"))
          .rows[0].n,
      ).toBe(300);
      expect(
        (await f.db.pool.query("SELECT count(*) n FROM booking_notices"))
          .rows[0].n,
      ).toBe(300);
      await f.db.pool.query(
        "UPDATE booking_requests SET expires_at='2020-01-01T00:00:00Z'",
      );
      expect((await f.repo.maintenance(100, 1000)).expired).toBe(150);
      expect((await f.repo.maintenance(100, 1000)).expired).toBe(0);
      expect(
        (
          await f.db.pool.query(
            "SELECT count(*) n FROM booking_audit WHERE id LIKE 'expire:%'",
          )
        ).rows[0].n,
      ).toBe(150);
    } finally {
      await f.close();
    }
  },
);

check(
  "uses native legacy-hold receipts and database adjacency without aggregate reads",
  async () => {
    const f = await fixture();
    try {
      const input = {
        venueId: "ana",
        date: addDays(todayIST(), 7),
        start: 10,
        end: 12,
        eventName: "Native student hold",
        recruit: false,
      };
      const r = await targetedHold(
        f.db,
        account("student-a"),
        input,
        "native-hold-key",
        {},
      );
      expect(
        (
          await targetedHold(
            f.db,
            account("student-a"),
            input,
            "native-hold-key",
            {},
          )
        ).booking.id,
      ).toBe(r.booking.id);
      await expect(
        targetedHold(
          f.db,
          account("student-b"),
          input,
          "native-hold-conflict",
          {},
        ),
      ).rejects.toMatchObject({ code: "SLOT_CONFLICT" });
      await targetedHold(
        f.db,
        account("student-b"),
        { ...input, start: 12, end: 14 },
        "native-adjacent",
        {},
      );
      await targetedCancelHold(
        f.db,
        account("student-a"),
        r.booking.id,
        "native-cancel-hold",
      );
      await targetedCancelHold(
        f.db,
        account("student-a"),
        r.booking.id,
        "native-cancel-hold",
      );
      expect(
        (
          await f.db.pool.query(
            "SELECT count(*) n FROM booking_audit WHERE id LIKE 'cancel:%'",
          )
        ).rows[0].n,
      ).toBe(1);
    } finally {
      await f.close();
    }
  },
);
check(
  "migrates a partially delivered old outbox without losing its audience or duplicating prior notices",
  async () => {
    const { readFile, readdir } = await import("node:fs/promises");
    const schema = "migration_" + crypto.randomUUID().replaceAll("-", "");
    const db = new PostgresDatabase({
      connectionString: process.env.CAMPUS_TEST_POSTGRES_URL,
      max: 5,
      options: "-c search_path=" + schema + ",public",
    });
    try {
      await db.pool.query("CREATE SCHEMA " + schema);
      await db.pool.query(
        "CREATE TABLE campus_migrations(name text PRIMARY KEY,applied_at timestamptz DEFAULT now())",
      );
      for (const f of (await readdir("db/postgres"))
        .filter((f) => f.endsWith(".sql") && f < "007")
        .sort()) {
        await db.pool.query(await readFile("db/postgres/" + f, "utf8"));
        await db.pool.query("INSERT INTO campus_migrations(name) VALUES($1)", [
          f,
        ]);
      }
      await db.pool.query(
        "INSERT INTO colleges VALUES('alpha','Synthetic legacy college',1,0)",
      );
      for (let n = 1; n <= 3; n++) {
        await db.pool.query("INSERT INTO users VALUES($1,$2,$1,$3)", [
          "legacy-u" + n,
          "legacy-" + n + "@invalid.test",
          new Date().toISOString(),
        ]);
        await db.pool.query(
          "INSERT INTO college_memberships VALUES('alpha',$1,1,1)",
          ["legacy-u" + n],
        );
      }
      await db.pool.query(
        "INSERT INTO clubs VALUES('alpha','legacy-club','Legacy club','LC',0)",
      );
      await db.pool.query(
        "INSERT INTO club_memberships VALUES('alpha','legacy-lead','legacy-club','legacy-u1','lead')",
      );
      const d = {
          ...blankDetails("legacy-club", "legacy-u1", new Date().toISOString()),
          clubId: "legacy-club",
          authorId: "legacy-u1",
          status: "published",
          capacity: null,
          seedRegistrationCount: 0,
          eventDate: "2030-12-20",
          startTime: "16:00",
          endTime: "18:00",
        },
        event = {
          id: "legacy-event",
          title: "Synthetic legacy event",
          details: d,
        };
      await db.pool.query(
        "INSERT INTO events VALUES('alpha','legacy-event','legacy-club','legacy-u1','published',$1,$2)",
        [new Date().toISOString(), JSON.stringify(event)],
      );
      for (let n = 1; n <= 3; n++) {
        const r = {
          id: "legacy-reg" + n,
          eventId: event.id,
          userId: "legacy-u" + n,
          status: "registered",
          createdAt: new Date().toISOString(),
          changedAt: new Date().toISOString(),
        };
        await db.pool.query(
          "INSERT INTO registrations(college_id,id,event_id,user_id,status,queue_order,created_at,data) VALUES('alpha',$1,$2,$3,'registered',$4,$5,$6)",
          [r.id, r.eventId, r.userId, n, r.createdAt, JSON.stringify(r)],
        );
      }
      await db.pool.query(
        "INSERT INTO notification_outbox(id,college_id,event_id,kind,title,message,cursor_order,cursor_id,available_at) VALUES('old-pending','alpha','legacy-event','venue-changed','Venue changed','Synthetic migration test',999,'old-worker-cursor','2000-01-01T00:00:00Z')",
      );
      const notice = {
        id: "old-pending:legacy-u1",
        userId: "legacy-u1",
        eventId: event.id,
        title: "Venue changed",
        text: "Synthetic migration test",
        createdAt: new Date().toISOString(),
        read: false,
      };
      await db.pool.query(
        "INSERT INTO notifications(college_id,id,event_id,user_id,created_at,data) VALUES('alpha',$1,$2,$3,$4,$5)",
        [
          notice.id,
          notice.eventId,
          notice.userId,
          notice.createdAt,
          JSON.stringify(notice),
        ],
      );
      await migratePostgres(db);
      await new PostgresRepository(db).drainOutbox(100, 1000);
      expect(
        (
          await db.pool.query(
            "SELECT count(*) n,count(DISTINCT user_id) users FROM notifications",
          )
        ).rows[0],
      ).toMatchObject({ n: 3, users: 3 });
      expect(
        (await db.pool.query("SELECT count(*) n FROM registrations")).rows[0].n,
      ).toBe(3);
      expect(
        (
          await db.pool.query(
            "SELECT done FROM notification_outbox WHERE id='old-pending'",
          )
        ).rows[0].done,
      ).toBe(true);
    } finally {
      await db.pool.query("DROP SCHEMA " + schema + " CASCADE");
      await db.close();
    }
  },
);
check(
  "scoped community writes survive unrelated native writes, keep receipts and preserve concurrent question fields",
  async () => {
    const { mutateCommunity } = await import("../../services/community");
    const f = await fixture();
    try {
      const now = new Date().toISOString(),
        details = {
          ...blankDetails("club-a", "lead-a", now),
          status: "published",
          capacity: 1000,
          eventDate: addDays(todayIST(), 7),
          startTime: "16:00",
          endTime: "18:00",
          registrationOpensAt: new Date(Date.now() - 3600000).toISOString(),
          registrationClosesAt: new Date(Date.now() + 86400000).toISOString(),
        };
      for (const id of ["scoped-one", "scoped-two"])
        await f.db.pool.query(
          "INSERT INTO events VALUES('alpha',$1,'club-a','lead-a','published',$2,$3)",
          [
            id,
            now,
            JSON.stringify({
              id,
              title: "Synthetic scoped event",
              type: "event",
              club: "Pilot club A",
              initials: "CA",
              venue: "Venue to be confirmed",
              date: details.eventDate,
              time: details.startTime,
              details,
            }),
          ],
        );
      await f.db.pool.query(
        "INSERT INTO users SELECT 'scoped-user-'||i,'scoped-'||i||'@invalid.test','Synthetic participant',$1 FROM generate_series(0,49)i",
        [now],
      );
      await f.db.pool.query(
        "INSERT INTO college_memberships SELECT 'alpha','scoped-user-'||i,1,1 FROM generate_series(0,49)i",
      );
      const actor = (id: string) => ({
          id,
          name: id,
          email: id + "@invalid.test",
          collegeId: "alpha",
          collegeName: "Alpha",
          year: 1,
          pilot: false,
        }),
        keys = Array.from({ length: 50 }, () => crypto.randomUUID());
      const rows = await Promise.allSettled(
        Array.from({ length: 50 }, (_, i) => [
          f.repo.register(
            actor("scoped-user-" + i),
            "scoped-one",
            crypto.randomUUID(),
            true,
          ),
          mutateCommunity(
            f.db,
            actor("scoped-user-" + i),
            "ask",
            ["scoped-two", "Synthetic scoped question " + i],
            keys[i],
          ),
        ]).flat(),
      );
      expect(rows.every((x) => x.status === "fulfilled")).toBe(true);
      expect(
        (
          await f.db.pool.query(
            "SELECT count(*) n FROM questions WHERE event_id='scoped-two'",
          )
        ).rows[0].n,
      ).toBe(50);
      for (let i = 0; i < 50; i++)
        await mutateCommunity(
          f.db,
          actor("scoped-user-" + i),
          "ask",
          ["scoped-two", "Synthetic scoped question " + i],
          keys[i],
        );
      expect(
        (
          await f.db.pool.query(
            "SELECT count(*) n FROM questions WHERE event_id='scoped-two'",
          )
        ).rows[0].n,
      ).toBe(50);
      await f.db.pool.query(
        "INSERT INTO club_memberships VALUES('alpha','second-scoped-lead','club-a','student-c','lead')",
      );
      const q = (
        await f.db.pool.query(
          "SELECT id FROM questions WHERE event_id='scoped-two' ORDER BY id LIMIT 1",
        )
      ).rows[0].id;
      await mutateCommunity(
        f.db,
        actor("lead-a"),
        "reply",
        [q, "Initial synthetic answer"],
        crypto.randomUUID(),
      );
      await Promise.all([
        mutateCommunity(
          f.db,
          actor("lead-a"),
          "reply",
          [q, "Synthetic organiser reply"],
          crypto.randomUUID(),
        ),
        mutateCommunity(
          f.db,
          actor("student-c"),
          "pin",
          [q, "scoped-two"],
          crypto.randomUUID(),
        ),
      ]);
      const value = JSON.parse(
        (await f.db.pool.query("SELECT data FROM questions WHERE id=$1", [q]))
          .rows[0].data,
      );
      expect(value.reply.text).toBe("Synthetic organiser reply");
      expect(
        JSON.parse(
          (
            await f.db.pool.query(
              "SELECT data FROM events WHERE id='scoped-two'",
            )
          ).rows[0].data,
        ).details.pinnedQuestionId,
      ).toBe(q);
      await mutateCommunity(
        f.db,
        actor("student-c"),
        "hide",
        [q, "Synthetic moderation reason"],
        crypto.randomUUID(),
      );
      await expect(
        mutateCommunity(
          f.db,
          actor("lead-a"),
          "reply",
          [q, "A hidden question must reject this reply"],
          crypto.randomUUID(),
        ),
      ).rejects.toThrow("Question unavailable.");
      const hidden = JSON.parse(
        (await f.db.pool.query("SELECT data FROM questions WHERE id=$1", [q]))
          .rows[0].data,
      );
      expect(hidden.hiddenReason).toBe("Synthetic moderation reason");
      expect(hidden.reply.text).toBe("Synthetic organiser reply");
    } finally {
      await f.close();
    }
  },
);
check(
  "scoped community failure rolls back data, receipt and audit, then releases its event and actor locks",
  async () => {
    const { mutateCommunity } = await import("../../services/community");
    const f = await fixture();
    try {
      const now = new Date().toISOString(),
        details = {
          ...blankDetails("club-a", "lead-a", now),
          status: "published",
          eventDate: addDays(todayIST(), 7),
        };
      await f.db.pool.query(
        "INSERT INTO events VALUES('alpha','rollback-event','club-a','lead-a','published',$1,$2)",
        [
          now,
          JSON.stringify({
            id: "rollback-event",
            title: "Synthetic rollback event",
            type: "event",
            club: "Pilot club A",
            initials: "CA",
            venue: "Venue to be confirmed",
            date: details.eventDate,
            time: details.startTime,
            details,
          }),
        ],
      );
      await f.db.pool.query(
        "CREATE FUNCTION fail_scoped_question() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SCOPED_WRITE_FAILURE';END $$;CREATE TRIGGER fail_scoped_question BEFORE INSERT ON questions FOR EACH ROW EXECUTE FUNCTION fail_scoped_question()",
      );
      const actor = {
          id: "student-a",
          name: "Student",
          email: "student-a@pilot.test",
          collegeId: "alpha",
          collegeName: "Alpha",
          year: 1,
          pilot: false,
        },
        key = crypto.randomUUID();
      await expect(
        mutateCommunity(
          f.db,
          actor,
          "ask",
          ["rollback-event", "Synthetic failing question"],
          key,
        ),
      ).rejects.toThrow("SCOPED_WRITE_FAILURE");
      expect(
        (await f.db.pool.query("SELECT count(*) n FROM questions")).rows[0].n,
      ).toBe(0);
      expect(
        (
          await f.db.pool.query(
            "SELECT count(*) n FROM mutations WHERE id=$1",
            [key],
          )
        ).rows[0].n,
      ).toBe(0);
      expect(
        (
          await f.db.pool.query(
            "SELECT count(*) n FROM audit_records WHERE request_id=$1",
            [key],
          )
        ).rows[0].n,
      ).toBe(0);
      expect(f.db.scopedCommunityWrite).toBe(false);
      await f.db.pool.query("DROP TRIGGER fail_scoped_question ON questions");
      await mutateCommunity(
        f.db,
        actor,
        "ask",
        ["rollback-event", "Synthetic successful question"],
        key,
      );
      expect(
        (await f.db.pool.query("SELECT count(*) n FROM questions")).rows[0].n,
      ).toBe(1);
    } finally {
      await f.close();
    }
  },
);
check(
  "holds verified membership rows until commit and denies the next command after concurrent revocation",
  async () => {
    const { mutateCommunity } = await import("../../services/community");
    const f = await fixture();
    let release = () => {};
    try {
      const now = new Date().toISOString(),
        details = {
          ...blankDetails("club-a", "lead-a", now),
          status: "published",
          eventDate: addDays(todayIST(), 7),
        },
        actor = {
          id: "lead-a",
          name: "Lead",
          email: "lead-a@pilot.test",
          collegeId: "alpha",
          collegeName: "Alpha",
          year: 2,
          pilot: false,
        };
      await f.db.pool.query(
        "INSERT INTO events VALUES('alpha','permission-event','club-a','lead-a','published',$1,$2)",
        [
          now,
          JSON.stringify({
            id: "permission-event",
            title: "Synthetic permission event",
            type: "event",
            club: "Pilot club A",
            initials: "CA",
            venue: "Venue to be confirmed",
            date: details.eventDate,
            time: details.startTime,
            details,
          }),
        ],
      );
      let entered = () => {};
      const ready = new Promise<void>((r) => (entered = r)),
        gate = new Promise<void>((r) => (release = r));
      const held = f.db.withCommunityWrite(
        actor,
        "postUpdate",
        [
          "permission-event",
          "general",
          "A synthetic update authorised before revocation.",
        ],
        async () => {
          entered();
          await gate;
          return mutateCommunity(
            f.db,
            actor,
            "postUpdate",
            [
              "permission-event",
              "general",
              "A synthetic update authorised before revocation.",
            ],
            crypto.randomUUID(),
          );
        },
      );
      await ready;
      const revoked = f.db.pool.query(
        "DELETE FROM club_memberships /* scoped-revoke */ WHERE college_id='alpha' AND user_id='lead-a' AND club_id='club-a'",
      );
      let blocked = false;
      for (let i = 0; i < 100; i++) {
        const r = await f.db.pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND query LIKE '%scoped-revoke%' AND wait_event_type='Lock'",
        );
        if (r.rowCount) {
          blocked = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 10));
      }
      release();
      await held;
      await revoked;
      expect(blocked).toBe(true);
      await expect(
        mutateCommunity(
          f.db,
          actor,
          "postUpdate",
          [
            "permission-event",
            "general",
            "This command must fail after role revocation.",
          ],
          crypto.randomUUID(),
        ),
      ).rejects.toMatchObject({ code: "PERMISSION" });
      expect(
        (await f.db.pool.query("SELECT count(*) n FROM event_updates")).rows[0]
          .n,
      ).toBe(1);
    } finally {
      release();
      await f.close();
    }
  },
);

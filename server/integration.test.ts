import {drainDeliveries} from './data/targeted/outbox';
import { controlledSetup } from "./services/setup";
import { encode as png } from "fast-png";
import { createServer } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "./http/api";
import { SqliteDatabase, MemoryBucket } from "./testing/sqlite";
import { seedTestDatabase } from "./testing/seeds";
import { blankInput } from "../src/data/communityFixtures";
let db: SqliteDatabase, bucket: MemoryBucket;
const origin = "https://campus.test";
async function request(
  user: string | null,
  path: string,
  body?: unknown,
  id: string = crypto.randomUUID(),
) {
  const headers = new Headers();
  if (user) {
    headers.set("oai-authenticated-user-id", user);
    headers.set(
      "oai-authenticated-user-email",
      `${user}@${user === "outsider" ? "other" : "pilot"}.test`,
    );
    headers.set("oai-authenticated-user-full-name", user);
  }
  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
    headers.set("Origin", origin);
    headers.set("X-CampusEvent-CSRF", "same-origin");
    headers.set("Idempotency-Key", id);
  }
  return api(
    new Request(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { DB: db, BUCKET: bucket, HOLD_TTL_MINUTES: "120" },
  );
}
const mutate = (
  user: string,
  operation: string,
  args: unknown[],
  id?: string,
) => request(user, "/api/mutations", { operation, args }, id);
async function published(capacity = 1) {
  const draftId = `event-${crypto.randomUUID()}`;
  expect(
    (await mutate("lead-a", "createDraft", ["lead-membership-a", draftId]))
      .status,
  ).toBe(200);
  const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const input = {
    ...blankInput(),
    title: "Shared test event",
    caption: "Integration test.",
    description: "An isolated test event.",
    eventDate: date,
    startTime: "17:00",
    endTime: "19:00",
    eligibility: "College students",
    entryRules: "Bring student ID.",
    contact: "Use Ask club.",
    registrationOpensAt: new Date(Date.now() - 86400000).toISOString(),
    registrationClosesAt: new Date(Date.now() + 6 * 86400000).toISOString(),
    capacity,
  };
  const saved = await mutate("lead-a", "saveDraft", [draftId, input, 0]);
  expect(saved.status).toBe(200);
  expect((await mutate("lead-a", "publish", [draftId])).status).toBe(200);
  return { id: draftId, input };
}
beforeEach(() => {
  db = new SqliteDatabase();
  db.migrate();
  seedTestDatabase(db);
  bucket = new MemoryBucket();
});
afterEach(() => db.close());
describe("shared server/database boundaries", () => {
  it("rejects unauthenticated writes and non-invited accounts", async () => {
    expect((await request(null, "/api/mutations", {})).status).toBe(401);
    expect((await request("uninvited", "/api/session")).status).toBe(403);
  });
  it("prevents student publishing, role promotion and cross-club mutation", async () => {
    expect(
      (
        await mutate("student-a", "createDraft", [
          "lead-membership-a",
          "forbidden-event",
        ])
      ).status,
    ).toBe(403);
    expect((await mutate("student-a", "switchUser", ["lead-a"])).status).toBe(
      400,
    );
    const event = await published();
    expect(
      (await mutate("lead-b", "lifecycle", [event.id, "close"])).status,
    ).toBe(403);
  });
  it("rejects cross-college writes and hides private registrations", async () => {
    const e = await published();
    await mutate("student-a", "register", [e.id, true]);
    expect((await mutate("outsider", "register", [e.id, true])).status).toBe(
      404,
    );
    const student = (await (
      await request("student-b", "/api/session")
    ).json()) as any;
    expect(student.state.registrations).toEqual([]);
    expect(JSON.stringify(student)).not.toContain("student-a@");
  });
  it("allocates the final place under simultaneous requests and idempotent retries", async () => {
    const e = await published(),
      key = crypto.randomUUID();
    const responses = await Promise.all([
      mutate("student-a", "register", [e.id, true], key),
      mutate("student-b", "register", [e.id, true]),
    ]);
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect(
      (await mutate("student-a", "register", [e.id, true], key)).status,
    ).toBe(200);
    const rows = db.connection
      .prepare("SELECT status FROM registrations")
      .all();
    expect(rows.filter((r) => r.status === "registered")).toHaveLength(1);
    expect(rows.filter((r) => r.status === "waitlisted")).toHaveLength(1);
  });
  it("promotes deterministically under repeated cancellation", async () => {
    const e = await published();
    await mutate("student-a", "register", [e.id, true]);
    await mutate("student-b", "register", [e.id, true]);
    const id = crypto.randomUUID();
    const results = await Promise.all([
      mutate("student-a", "cancelRegistration", [e.id], id),
      mutate("student-a", "cancelRegistration", [e.id], id),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const row = db.connection
      .prepare("SELECT status FROM registrations WHERE user_id='student-b'")
      .get();
    expect(row?.status).toBe("registered");
  });
  it("keeps registration counts and participant history through close, cancellation and archive",async()=>{
    const event=await published(2);
    expect((await mutate("student-a","register",[event.id,true])).status).toBe(200);
    expect((await mutate("student-a","register",[event.id,true])).status).toBe(200);
    const page=async(user:string)=>await(await request(user,"/api/session?eventId="+event.id)).json();
    expect((await page("lead-a")).state.events[0].sharedCounts.registered).toBe(1);
    expect((await page("student-a")).state.registrations).toHaveLength(1);
    expect((await mutate("lead-a","lifecycle",[event.id,"close"])).status).toBe(200);
    expect((await mutate("student-b","register",[event.id,true])).status).toBe(409);
    expect((await mutate("lead-a","lifecycle",[event.id,"cancel","Venue rescheduled"])).status).toBe(200);
    expect((await mutate("lead-a","lifecycle",[event.id,"archive"])).status).toBe(200);
    expect((await page("student-a")).state.registrations[0].status).toBe("event-cancelled");
    expect((await page("lead-a")).state.events[0]).toMatchObject({details:{leadArchivedAt:expect.any(String)},sharedCounts:{registered:0}});
    await drainDeliveries(db);
    expect(db.connection.prepare("SELECT status FROM registrations WHERE event_id=?").get(event.id)?.status).toBe("event-cancelled");
  });
  it("serialises overlapping holds and allows adjacent intervals", async () => {
    const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      input = {
        venueId: "ana",
        date,
        start: 9,
        end: 12,
        eventName: "Shared hold",
        recruit: false,
      };
    expect((await request("student-a", "/api/bookings", input)).status).toBe(403);
    const results = await Promise.all([
      request("lead-a", "/api/bookings", input),
      request("lead-b", "/api/bookings", input),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      (
        await request("lead-b", "/api/bookings", {
          ...input,
          start: 12,
          end: 14,
        })
      ).status,
    ).toBe(200);
    expect(
      db.connection.prepare("SELECT COUNT(*) n FROM booking_requests").get()?.n,
    ).toBe(2);
  });
  it("rejects direct cancellation by a student even for a legacy booking under their identity", async () => {
    const date = new Date(Date.now()+2*86400000).toISOString().slice(0,10);
    const input = {venueId:"ana",date,start:9,end:10,eventName:"Private booking",recruit:false};
    expect((await request("lead-a","/api/bookings",input)).status).toBe(200);
    const row = db.connection.prepare("SELECT id FROM booking_requests").get()!;
    db.connection.prepare("UPDATE booking_requests SET user_id='student-a' WHERE id=?").run(String(row.id));
    expect((await request("student-a","/api/bookings/cancel",{bookingId:row.id})).status).toBe(403);
    expect(db.connection.prepare("SELECT status FROM booking_requests").get()?.status).toBe("pending");
  });
  it("delivers one publication notice only to the follower and persists read state", async () => {
    expect((await mutate("student-a","setFollow",["club-a",true])).status).toBe(200);
    const event = await published();
    await drainDeliveries(db);
    await drainDeliveries(db);
    const path="/api/account/notifications";
    expect((await (await request("student-a","/api/session")).json()).unreadNotifications).toBe(1);
    const notices=await (await request("student-a",path)).json();
    expect(notices.items).toEqual([expect.objectContaining({read:false,href:"/events/"+event.id})]);
    for(const other of ["student-b","outsider"]) {
      expect((await (await request(other,path)).json()).items).toEqual([]);
      expect((await request(other,"/api/account/read-notice",{id:notices.items[0].id})).status).toBe(404);
    }
    expect((await request("student-a","/api/account/read-notice",{id:notices.items[0].id})).status).toBe(200);
    expect((await (await request("student-a",path)).json()).items[0].read).toBe(true);
    expect((await (await request("student-a","/api/session")).json()).unreadNotifications).toBe(0);
  });
  it("excludes expired holds and prevents another user cancellation", async () => {
    const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      body = {
        venueId: "ana",
        date,
        start: 9,
        end: 12,
        eventName: "Expire test",
        recruit: false,
      };
    const response = await request("lead-a", "/api/bookings", body);
    const result = (await response.json()) as any;
    expect(
      (
        await request("student-b", "/api/bookings/cancel", {
          bookingId: result.booking.id,
        })
      ).status,
    ).toBe(403);
    db.connection
      .prepare("UPDATE booking_requests SET expires_at='2020-01-01T00:00:00Z'")
      .run();
    const avail = (await (
      await request(
        "student-b",
        `/api/bookings/availability?venueId=ana&date=${date}`,
      )
    ).json()) as any;
    expect(avail.blocks).toEqual([]);
    expect((await request("lead-b", "/api/bookings", body)).status).toBe(
      200,
    );
  });
  it("rejects invalid mutation types and failed transactions without success", async () => {
    const e = await published();
    expect(
      (await mutate("lead-a", "saveDraft", [e.id, { title: 42 }, 2])).status,
    ).toBe(400);
    db.connection.exec(
      "CREATE TRIGGER fail_write BEFORE INSERT ON registrations BEGIN SELECT RAISE(ABORT,'TEST_WRITE_FAILED'); END;",
    );
    expect((await mutate("student-a", "register", [e.id, true])).status).toBe(
      500,
    );
    expect(
      db.connection.prepare("SELECT COUNT(*) n FROM registrations").get()?.n,
    ).toBe(0);
  });
});

async function upload(
  user: string,
  eventId: string,
  file: File,
  id: string = crypto.randomUUID(),
) {
  const form = new FormData();
  form.set("eventId", eventId);
  form.set("file", file);
  return api(
    new Request(origin + "/api/assets", {
      method: "POST",
      headers: {
        "oai-authenticated-user-id": user,
        "oai-authenticated-user-email": `${user}@pilot.test`,
        Origin: origin,
        "X-CampusEvent-CSRF": "same-origin",
        "Idempotency-Key": id,
      },
      body: form,
    }),
    { DB: db, BUCKET: bucket },
  );
}
const poster = () =>
  new File(
    [
      new Uint8Array(
        png({
          width: 2,
          height: 2,
          data: new Uint8Array(16).fill(255),
          channels: 4,
        }),
      ).buffer,
    ],
    "poster.png",
    { type: "image/png" },
  );
describe("shared pilot security and storage", () => {
  it("enrols exact invitations as students and keeps disabled members disabled", async () => {
    db.connection
      .prepare(
        "INSERT INTO invitations(college_id,email,year) VALUES('alpha','new-student@pilot.test',1)",
      )
      .run();
    const value = (await (
      await request("new-student", "/api/session")
    ).json()) as any;
    expect(value.user.id).toBe("new-student");
    expect(value.memberships).toEqual([]);
    db.connection
      .prepare(
        "UPDATE college_memberships SET active=0 WHERE user_id='new-student'",
      )
      .run();
    expect((await request("new-student", "/api/session")).status).toBe(403);
  });
  it("enforces revoked lead assignments on subsequent requests", async () => {
    const e = await published();
    db.connection
      .prepare("DELETE FROM club_memberships WHERE user_id='lead-a'")
      .run();
    expect((await mutate("lead-a", "lifecycle", [e.id, "close"])).status).toBe(
      403,
    );
  });
  it("rejects CSRF, oversized requests and reused keys with changed input", async () => {
    const e = await published(),
      key = crypto.randomUUID();
    expect(
      (await mutate("student-a", "setSaved", [e.id, true], key)).status,
    ).toBe(200);
    expect(
      (await mutate("student-a", "setSaved", [e.id, false], key)).status,
    ).toBe(409);
    const headers = {
      "oai-authenticated-user-id": "student-a",
      "oai-authenticated-user-email": "student-a@pilot.test",
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    };
    expect(
      (
        await api(
          new Request(origin + "/api/mutations", {
            method: "POST",
            headers,
            body: "{}",
          }),
          { DB: db },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request("student-a", "/api/mutations", {
          operation: "ask",
          args: [e.id, "x".repeat(65000)],
        })
      ).status,
    ).toBe(413);
    expect((await request("student-a", "/api/unknown")).status).toBe(404);
  });
  it("decodes uploads, scopes ownership, protects draft assets and replays retries", async () => {
    const id = "asset-test-event";
    await mutate("lead-a", "createDraft", ["lead-membership-a", id]);
    const key = crypto.randomUUID();
    expect((await upload("student-a", id, poster())).status).toBe(403);
    expect((await upload("lead-b", id, poster())).status).toBe(403);
    expect(
      (
        await upload(
          "lead-a",
          id,
          new File(["not png"], "bad.png", { type: "image/png" }),
        )
      ).status,
    ).toBe(400);
    const first = await upload("lead-a", id, poster(), key),
      asset = (await first.json()) as any;
    expect(first.status).toBe(200);
    expect(
      ((await (await upload("lead-a", id, poster(), key)).json()) as any).id,
    ).toBe(asset.id);
    expect(bucket.data.size).toBe(3); // Original plus two immutable resized variants; retry adds none.
    const thumb=await request("lead-a",`/api/assets/${asset.id}?width=320`);expect(thumb.status).toBe(200);expect(thumb.headers.get('Cache-Control')).toBe('private, no-store');
    expect((await request("student-a",`/api/assets/${asset.id}?width=320`)).status).toBe(404);
    expect(db.connection.prepare('SELECT COUNT(*) n FROM poster_variants WHERE asset_id=?').get(asset.id)?.n).toBe(2);
    expect((await request("student-a", `/api/assets/${asset.id}`)).status).toBe(
      404,
    );
    expect((await request("lead-a", `/api/assets/${asset.id}`)).status).toBe(
      200,
    );
    const input = {
      ...blankInput(),
      posterId: asset.id,
      posterAlt: "Small white test image",
    };
    expect((await mutate("lead-a", "saveDraft", [id, input, 0])).status).toBe(
      200,
    );
    expect(
      (await request("lead-a", `/api/assets/${asset.id}`, {})).status,
    ).toBe(409);
    expect(
      (await request("lead-b", `/api/assets/${asset.id}`, {})).status,
    ).toBe(403);
    const e = await published();
    expect((await mutate("lead-b", "saveDraft", [e.id, input, 2])).status).toBe(
      403,
    );
  });
  it("publishes announcements with optional private images, without granting registration", async () => {
    for (const withImage of [false,true]) {
      const id = "announcement-" + withImage;
      const input = {...blankInput(),postKind:"announcement" as const,title:"Club announcement",description:"Our club meets this week."};
      const draft = await mutate("lead-a","createDraft",["lead-membership-a",id,input]);
      expect(draft.status).toBe(200);
      let assetId: string | undefined;
      if (withImage) {
        const stored=await upload("lead-a",id,poster());
        expect(stored.status).toBe(200);
        assetId=(await stored.json()).id;
        expect((await request("student-a","/api/assets/"+assetId)).status).toBe(404);
        expect((await mutate("lead-a","saveDraft",[id,{...input,posterId:assetId,posterAlt:"Club artwork"},1])).status).toBe(200);
      }
      const key=crypto.randomUUID();
      expect((await mutate("lead-a","publish",[id],key)).status).toBe(200);
      expect((await mutate("lead-a","publish",[id],key)).status).toBe(200);
      const student=await(await request("student-a","/api/session?eventId="+id)).json();
      expect(student.state.events).toEqual(expect.arrayContaining([expect.objectContaining({id,details:expect.objectContaining({
        postKind:"announcement",registrationClosesAt:"",status:"published",
      })})]));
      expect((await mutate("student-a","register",[id,true])).status).toBe(409);
      expect((await mutate("lead-a","saveDraft",[id,{...input,postKind:undefined},withImage?3:2])).status).toBe(400);
      if (assetId) {
        expect((await request("student-a","/api/assets/"+assetId)).status).toBe(200);
        expect((await request("outsider","/api/assets/"+assetId)).status).toBe(404);
      }
    }
    expect(db.connection.prepare("SELECT count(*) n FROM registrations").get()?.n).toBe(0);
  });
  it("atomically attaches and replaces a club-only announcement poster and protects the object",async()=>{
    const id="private-announcement";
    db.connection.prepare("INSERT INTO club_memberships VALUES('alpha','member-a','club-a','student-a','member')").run();
    const input={...blankInput(),postKind:"announcement" as const,announcementAudience:"club-members" as const,
      title:"Member update",category:"Sports",description:"Member information."};
    expect((await mutate("lead-a","createDraft",["lead-membership-a",id,input])).status).toBe(200);
    const send=(user:string,revision:number,key=crypto.randomUUID())=>{
      const data=new FormData();
      data.set("eventId",id);data.set("file",poster());data.set("revision",String(revision));data.set("alt","Club artwork");
      return api(new Request(origin+"/api/assets",{method:"POST",headers:{origin,"X-CampusEvent-CSRF":"same-origin",
        "Idempotency-Key":key,"oai-authenticated-user-id":user,"oai-authenticated-user-email":user+"@pilot.test"},body:data}),{DB:db,BUCKET:bucket});
    };
    expect((await send("lead-b",1)).status).toBe(403);
    expect((await send("lead-a",0)).status).toBe(409);
    expect(bucket.data.size).toBe(0);
    const retry=crypto.randomUUID(),first=await send("lead-a",1,retry);
    expect(first.status).toBe(200);
    const attached=await first.json();
    expect(attached.event.details).toMatchObject({posterId:attached.id,posterAlt:"Club artwork",revision:2});
    expect((await (await send("lead-a",1,retry)).json()).id).toBe(attached.id);
    expect(bucket.data.size).toBe(1);
    expect((await request("student-a","/api/assets/"+attached.id)).status).toBe(404);
    expect((await mutate("lead-a","publish",[id])).status).toBe(200);
    expect((await request("student-a","/api/assets/"+attached.id)).status).toBe(200);
    expect((await request("student-b","/api/assets/"+attached.id)).status).toBe(404);
    const publicPage=await(await request("student-b","/api/session?eventId="+id)).json();
    expect(publicPage.state.events).toEqual([]);
    expect((await mutate("student-b","setSaved",[id,true])).status).toBe(404);
    const replacement=await send("lead-a",3);
    expect(replacement.status).toBe(200);
    const next=await replacement.json();
    expect((await request("lead-a","/api/assets/"+next.id,{})).status).toBe(409);
    expect((await request("lead-a","/api/assets/"+attached.id,{})).status).toBe(200);
    expect(bucket.data.size).toBe(1);
    expect((await mutate("lead-a","lifecycle",[id,"cancel","Announcement withdrawn"])).status).toBe(200);
    expect((await request("student-a","/api/assets/"+next.id)).status).toBe(404);
  });
  it("adds registration to the same published announcement and preserves its poster, audiences and participants", async () => {
    const id = "announcement-registration";
    const draft = {...blankInput(),postKind:"announcement" as const,announcementAudience:"club-members" as const,
      title:"Club poster announcement",description:"Original announcement copy.",category:"Sports"};
    const settings = {
      eventDate:new Date(Date.now()+7*86400000).toISOString().slice(0,10),startTime:"17:00",endTime:"19:00",
      registrationOpensAt:new Date(Date.now()-60000).toISOString(),
      registrationClosesAt:new Date(Date.now()+6*86400000).toISOString(),
      capacity:2,waitlistEnabled:true,
    };
    const post = async (user: string) => (await (await request(user,"/api/session?eventId="+id)).json()).state.events.find((event: {id:string})=>event.id===id);
    db.connection.exec(`INSERT INTO club_memberships VALUES
      ('alpha','event-member-a','club-a','student-a','member'),('alpha','event-member-b','club-a','student-b','member'),
      ('alpha','event-member-c','club-a','student-c','member');`);
    expect((await mutate("lead-a","createDraft",["lead-membership-a",id,{...draft,registrationEnabled:true}])).status).toBe(200);
    expect((await post("lead-a")).details.registrationEnabled).toBeUndefined();
    const form = new FormData();
    form.set("eventId",id);form.set("file",poster());form.set("revision","1");form.set("alt","The club poster");
    const image = await api(new Request(origin+"/api/assets",{method:"POST",headers:{origin,"X-CampusEvent-CSRF":"same-origin",
      "Idempotency-Key":crypto.randomUUID(),"oai-authenticated-user-id":"lead-a","oai-authenticated-user-email":"lead-a@pilot.test"},body:form}),{DB:db,BUCKET:bucket});
    expect(image.status).toBe(200);
    const asset = await image.json();
    expect((await mutate("lead-a","publish",[id])).status).toBe(200);
    const before = await post("student-a");
    expect(before.details.posterId).toBe(asset.id);
    expect((await mutate("student-a","register",[id,true])).status).toBe(409);
    expect((await mutate("student-a","setSaved",[id,true])).status).toBe(200);
    for (const identity of ["lead-b","student-a","outsider"])
      expect((await mutate(identity,"configureRegistration",[id,settings,before.details.revision])).status).toBe(403);
    const apply = await mutate("lead-a","configureRegistration",[id,{...settings,title:"Ignore title",posterId:"ignore",announcementAudience:"college"},before.details.revision]);
    expect(apply.status).toBe(200);
    const after = await post("student-a");
    expect(after).toMatchObject({id,title:before.title,club:before.club,details:{
      description:before.details.description,publishedAt:before.details.publishedAt,posterId:asset.id,posterAlt:"The club poster",
      postKind:"announcement",announcementAudience:"club-members",registrationEnabled:true,registrationsClosed:false,
    }});
    expect((await request("student-a","/api/assets/"+asset.id)).status).toBe(200);
    expect((await request("outsider","/api/assets/"+asset.id)).status).toBe(404);
    expect(db.connection.prepare("SELECT count(*) n FROM events").get()?.n).toBe(1);
    const registers = await Promise.all(["student-a","student-b","student-c"].map(user=>mutate(user,"register",[id,true])));
    expect(registers.map(result=>result.status)).toEqual([200,200,200]);
    expect(db.connection.prepare("SELECT count(*) n FROM registrations WHERE event_id=? AND status='registered'").get(id)?.n).toBe(2);
    expect((await mutate("student-a","register",[id,true])).status).toBe(200);
    expect(db.connection.prepare("SELECT count(*) n FROM registrations WHERE event_id=?").get(id)?.n).toBe(3);
    expect((await mutate("lead-a","configureRegistration",[id,{capacity:1},after.details.revision])).status).toBe(400);
    expect((await mutate("lead-a","configureRegistration",[id,{contact:"Ask the club"},before.details.revision])).status).toBe(409);
    const setState = async (action: string) => {
      const current = await post("lead-a");
      const response = await mutate("lead-a","setRegistrationState",[id,action,current.details.revision]);
      expect(response.status).toBe(200);
      return (await response.json()).result.details;
    };
    expect(await setState("pause")).toMatchObject({registrationsClosed:true,registrationsPaused:true});
    const first = db.connection.prepare("SELECT user_id FROM registrations WHERE event_id=? AND status='registered' LIMIT 1").get(id);
    const waitlisted = db.connection.prepare("SELECT user_id FROM registrations WHERE event_id=? AND status='waitlisted'").get(id);
    expect(first?.user_id).toBeTruthy();
    expect(waitlisted?.user_id).toBeTruthy();
    expect((await mutate(String(first!.user_id),"cancelRegistration",[id])).status).toBe(200);
    await drainDeliveries(db);
    expect(db.connection.prepare("SELECT status FROM registrations WHERE event_id=? AND user_id=?").get(id,waitlisted!.user_id)?.status).toBe("waitlisted");
    expect(await setState("reopen")).toMatchObject({registrationsClosed:false});
    await drainDeliveries(db);
    expect(db.connection.prepare("SELECT status FROM registrations WHERE event_id=? AND user_id=?").get(id,waitlisted!.user_id)?.status).toBe("registered");
    const latest = await post("student-a");
    expect((await mutate("lead-a","saveDraft",[id,{...draft,...settings,posterId:asset.id,posterAlt:"The club poster",
      contact:"Find the organisers in Campus Hub."},latest.details.revision])).status).toBe(200);
    expect((await post("student-a")).details.registrationEnabled).toBe(true);
    expect(await setState("close")).toMatchObject({registrationsClosed:true});
    expect((await mutate(String(first!.user_id),"register",[id,true])).status).toBe(409);
    const leadPage = await (await request("lead-a","/api/session?eventId="+id)).json();
    expect(leadPage.state.registrations.filter((row: {eventId:string})=>row.eventId===id)).toHaveLength(3);
    expect(leadPage.state.events[0].sharedCounts.registered).toBe(2);
    expect(bucket.data.size).toBe(1);
  });
  it("scopes administrator registration access to the requested post and supports enabling a draft before publish", async () => {
    const id="admin-private-draft";
    db.connection.prepare("INSERT INTO workflow_staff VALUES('alpha','student-c','super-admin','[]','[]','[]')").run();
    const draft={...blankInput(),postKind:"announcement" as const,announcementAudience:"club-members" as const,
      title:"Member announcement draft",description:"An unpublished announcement."};
    expect((await mutate("lead-a","createDraft",["lead-membership-a",id,draft])).status).toBe(200);
    const settings={
      eventDate:new Date(Date.now()+7*86400000).toISOString().slice(0,10),startTime:"19:00",
      registrationOpensAt:new Date(Date.now()-60000).toISOString(),registrationClosesAt:new Date(Date.now()+86400000).toISOString(),
    };
    const page=async (user:string,query:string) => (await (await request(user,"/api/session?eventId="+id+query)).json()).state;
    expect((await page("student-c","")).events).toEqual([]);
    expect((await page("student-c","&registration=1")).events).toHaveLength(1);
    expect((await page("student-a","&registration=1")).events).toEqual([]);
    expect((await mutate("student-c","configureRegistration",[id,settings,1])).status).toBe(200);
    expect((await page("student-a","&registration=1")).events).toEqual([]);
    expect((await mutate("lead-a","publish",[id])).status).toBe(200);
    expect((await mutate("student-a","register",[id,true])).status).toBe(404);
    db.connection.prepare("INSERT INTO club_memberships VALUES('alpha','admin-private-member','club-a','student-a','member')").run();
    expect((await mutate("student-a","register",[id,true])).status).toBe(200);
    expect((await page("student-c","&registration=1")).registrations).toHaveLength(1);
    expect((await page("lead-b","&registration=1")).registrations).toEqual([]);
  });
  it("does not leave successful metadata for failed object or database writes", async () => {
    const id = "failing-upload-event";
    await mutate("lead-a", "createDraft", ["lead-membership-a", id]);
    bucket.fail = true;
    expect((await upload("lead-a", id, poster())).status).toBe(500);
    expect(
      db.connection.prepare("SELECT COUNT(*) n FROM poster_assets").get()?.n,
    ).toBe(0);
    bucket.fail = false;
    db.connection.exec(
      "CREATE TRIGGER fail_asset BEFORE INSERT ON poster_assets BEGIN SELECT RAISE(ABORT,'ASSET_WRITE_FAILURE'); END;",
    );
    expect((await upload("lead-a", id, poster())).status).toBe(500);
    expect(bucket.data.size).toBe(0);
  });
  it("rejects closed, cancelled and ended event registration", async () => {
    const closed = await published();
    await mutate("lead-a", "lifecycle", [closed.id, "close"]);
    expect(
      (await mutate("student-a", "register", [closed.id, true])).status,
    ).toBe(409);
    const cancelled = await published();
    await mutate("lead-a", "lifecycle", [
      cancelled.id,
      "cancel",
      "Integration cancellation",
    ]);
    expect(
      (await mutate("student-a", "register", [cancelled.id, true])).status,
    ).toBe(404);
    const ended = await published();
    const row = db.connection
      .prepare("SELECT data FROM events WHERE id=?")
      .get(ended.id)!;
    const data = JSON.parse(String(row.data));
    data.details.eventDate = "2020-01-01";
    db.connection
      .prepare("UPDATE events SET data=? WHERE id=?")
      .run(JSON.stringify(data), ended.id);
    expect(
      (await mutate("student-a", "register", [ended.id, true])).status,
    ).toBe(409);
  });
  it("rejects capacity reductions below commitments without removing students", async () => {
    const e = await published(2);
    await mutate("student-a", "register", [e.id, true]);
    await mutate("student-b", "register", [e.id, true]);
    const data = JSON.parse(
      String(
        db.connection.prepare("SELECT data FROM events WHERE id=?").get(e.id)!
          .data,
      ),
    );
    expect(
      (
        await mutate("lead-a", "saveDraft", [
          e.id,
          { ...e.input, capacity: 1 },
          data.details.revision,
        ])
      ).status,
    ).toBe(400);
    expect((await mutate("student-c", "register", [e.id, true])).status).toBe(
      200,
    );
    expect(
      db.connection
        .prepare(
          "SELECT COUNT(*) n FROM registrations WHERE status='registered'",
        )
        .get()?.n,
    ).toBe(2);
    expect(
      db.connection
        .prepare("SELECT status FROM registrations WHERE user_id='student-c'")
        .get()?.status,
    ).toBe("waitlisted");
  });
  it("gates introductions on mutual consent and rechecks opt-out", async () => {
    const e = await published();
    await mutate("student-a", "setCompany", [e.id, true]);
    await mutate("student-b", "setCompany", [e.id, true]);
    const response = await mutate("student-a", "requestConnection", [
      e.id,
      "student-b",
    ]);
    expect(response.status).toBe(200);
    const row = db.connection
      .prepare("SELECT id FROM connection_requests")
      .get()!;
    const id = String(row.id);
    expect((await request("student-a", `/api/connections/${id}`)).status).toBe(
      403,
    );
    await mutate("student-b", "respondConnection", [id, "accepted"]);
    expect((await request("student-a", `/api/connections/${id}`)).status).toBe(
      200,
    );
    expect((await request("student-c", `/api/connections/${id}`)).status).toBe(
      403,
    );
    await mutate("student-b", "setCompany", [e.id, false]);
    expect((await request("student-a", `/api/connections/${id}`)).status).toBe(
      403,
    );
  });
  it("creates notifications once on retried updates and supports bounded event pages", async () => {
    const e = await published();
    await mutate("student-a", "register", [e.id, true]);
    const key = crypto.randomUUID();
    await mutate(
      "lead-a",
      "lifecycle",
      [e.id, "cancel", "Shared cancellation"],
      key,
    );
    await mutate(
      "lead-a",
      "lifecycle",
      [e.id, "cancel", "Shared cancellation"],
      key,
    );
    await drainDeliveries(db);
    expect(
      db.connection.prepare("SELECT COUNT(*) n FROM notifications").get()?.n,
    ).toBe(1);
    const page = (await (
      await request("student-a", "/api/session?limit=1")
    ).json()) as any;
    expect(page.state.events).toHaveLength(1);
    expect(page.state.notifications).toHaveLength(1);
  });
  it("runs concurrent requests through a real HTTP listener with an isolated SQLite database", async () => {
    const event = await published();
    const server = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const response = await api(
        new Request(`http://${req.headers.host}${req.url}`, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
        }),
        { DB: db, BUCKET: bucket },
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address() as { port: number },
      url = `http://127.0.0.1:${address.port}`;
    try {
      const calls = ["student-a", "student-b"].map((id) =>
        fetch(url + "/api/mutations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: url,
            "X-CampusEvent-CSRF": "same-origin",
            "Idempotency-Key": crypto.randomUUID(),
            "oai-authenticated-user-id": id,
            "oai-authenticated-user-email": `${id}@pilot.test`,
          },
          body: JSON.stringify({
            operation: "register",
            args: [event.id, true],
          }),
        }),
      );
      expect((await Promise.all(calls)).map((r) => r.status)).toEqual([
        200, 200,
      ]);
      expect(
        db.connection
          .prepare(
            "SELECT COUNT(*) n FROM registrations WHERE status='registered'",
          )
          .get()?.n,
      ).toBe(1);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

describe("controlled setup and pagination", () => {
  it("assigns only a known matching active account and supports explicit revocation", async () => {
    await controlledSetup(
      db,
      JSON.stringify({
        collegeId: "alpha",
        assignments: [
          {
            userId: "student-a",
            email: "wrong@pilot.test",
            clubId: "club-a",
            role: "lead",
          },
          {
            userId: "never-authenticated",
            email: "new@pilot.test",
            clubId: "club-a",
            role: "lead",
          },
        ],
      }),
    );
    expect(
      db.connection
        .prepare(
          "SELECT COUNT(*) n FROM club_memberships WHERE user_id='student-a'",
        )
        .get()?.n,
    ).toBe(0);
    expect(
      db.connection
        .prepare("SELECT 1 FROM users WHERE id='never-authenticated'")
        .get(),
    ).toBeUndefined();
    const config = {
      collegeId: "alpha",
      assignments: [
        {
          userId: "student-a",
          email: "student-a@pilot.test",
          clubId: "club-a",
          role: "lead" as string | null,
        },
      ],
      venues: [
        {
          id: "real-config-test",
          name: "Configured room",
          capacity: 80,
          location: "Block A",
          category: "Halls",
          opens: 10,
          closes: 18,
          increment: 0.5,
          approvals: ["Reviewer"],
        },
      ],
    };
    await controlledSetup(db, JSON.stringify(config));
    const member = db.connection
      .prepare("SELECT id FROM club_memberships WHERE user_id='student-a'")
      .get()!;
    expect(
      (
        await mutate("student-a", "createDraft", [
          String(member.id),
          "controlled-test-event",
        ])
      ).status,
    ).toBe(200);
    config.assignments[0].role = null;
    await controlledSetup(db, JSON.stringify(config));
    expect(
      (await mutate("student-a", "publish", ["controlled-test-event"])).status,
    ).toBe(403);
    expect(
      db.connection
        .prepare(
          "SELECT opens_minutes FROM venue_resources WHERE id='real-config-test'",
        )
        .get()?.opens_minutes,
    ).toBe(600);
  });
  it("uses stable event cursors and bounded nested pages without leaking registrants", async () => {
    const first = await published(),
      second = await published();
    const page = (await (
      await request("student-a", "/api/session?limit=1")
    ).json()) as any;
    expect(page.state.events).toHaveLength(1);
    expect(page.page.nextCursor).toBeTruthy();
    const next = (await (
      await request(
        "student-a",
        `/api/session?limit=1&cursor=${page.page.nextCursor}`,
      )
    ).json()) as any;
    expect(next.state.events[0].id).not.toBe(page.state.events[0].id);
    const now = new Date().toISOString();
    for (let i = 0; i < 101; i++) {
      const q = {
        id: `q-${i}`,
        eventId: first.id,
        userId: "student-b",
        text: "A useful test question",
        createdAt: now,
        deletedAt: null,
        hiddenReason: null,
        reply: null,
      };
      db.connection
        .prepare(
          "INSERT INTO questions(college_id,id,event_id,user_id,created_at,data) VALUES(?,?,?,?,?,?)",
        )
        .run("alpha", q.id, first.id, q.userId, now, JSON.stringify(q));
    }
    const detail = (await (
      await request("student-a", `/api/session?eventId=${first.id}`)
    ).json()) as any;
    expect(detail.state.questions).toHaveLength(100);
    expect(detail.page.nextDetailOffset).toBe(100);
    expect(detail.page.nextDetailCursor).toBeTruthy();
    const more = (await (
      await request(
        "student-a",
        `/api/session?eventId=${first.id}&detailCursor=${encodeURIComponent(detail.page.nextDetailCursor)}`,
      )
    ).json()) as any;
    expect(more.state.questions).toHaveLength(1);
    expect(more.state.registrations).toEqual([]);
    expect(second.id).toBeTruthy();
  });
});

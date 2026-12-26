import {studentVenues} from "./services/studentVenues";
import {drainDeliveries} from './data/targeted/outbox';
import {api} from "./http/api";
import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {SqliteDatabase} from "./testing/sqlite";
import {seedTestDatabase} from "./testing/seeds";
import {workflowCommand,maintainWorkflow} from "./services/workflow";
import {mutateCommunity} from "./services/community";
import {loadSnapshot} from "./testing/snapshot";
import {projectSession} from "./testing/sessionOracle";
import {inputFromEvent,registrationAvailability} from "../src/features/events/eventQueries";
import {addDays,todayIST} from "../src/features/bookings/bookingCalendar";
import type {Account,Env} from "./types";
import type {WorkflowBooking,WorkflowCommand} from "../src/services/workflow/engine";
import type {EventPost} from "../src/data/models";
let db:SqliteDatabase,env:Env;
const account=(id:string,collegeId="alpha"):Account=>({id,email:id+"@pilot.test",name:id,collegeId,collegeName:collegeId,year:1,pilot:false});
const roles=["faculty","hod","resource-admin"];
beforeEach(()=>{db=new SqliteDatabase();db.migrate();seedTestDatabase(db);env={DB:db};
 for(const id of roles){db.connection.prepare("INSERT INTO users VALUES(?,?,?,?)").run(id,id+"@pilot.test",id,new Date().toISOString());db.connection.prepare("INSERT INTO college_memberships VALUES('alpha',?,1,1)").run(id);db.connection.prepare("INSERT INTO workflow_staff VALUES('alpha',?,?,?,?,?)").run(id,id,'["CS"]','["ana"]','[]');}
 db.connection.prepare("UPDATE venue_resources SET data=json_set(data,'$.department','CS')").run();
 db.connection.prepare("INSERT INTO workflow_chains VALUES('alpha','ana',1,?)").run(JSON.stringify(roles.map((role,position)=>({id:role,role,position,label:role}))));
});
afterEach(()=>{vi.restoreAllMocks();db.close();});
async function submit(){return (await workflowCommand(db,account("lead-a"),env,{kind:"submit",key:crypto.randomUUID(),clubId:"club-a",venueId:"ana",eventName:"Booking linked campus event",purpose:"Presentations and discussion for college students.",attendees:60,date:addDays(todayIST(),7),start:16,end:18,recruit:false})).id;}
async function booking(id:string){return JSON.parse((await db.prepare("SELECT data FROM booking_requests WHERE college_id='alpha' AND id=?").bind(id).first<{data:string}>())!.data) as WorkflowBooking;}
async function decide(id:string,role:string){const b=await booking(id),command:WorkflowCommand={kind:"decide",key:crypto.randomUUID(),id,stepId:b.chain[b.step].id,expectedRevision:b.revision,decision:"approve",reason:"Reviewed for the event journey"};await workflowCommand(db,account(role),env,command);return command;}
async function confirm(){const id=await submit();for(const r of roles)await decide(id,r);return id;}
async function event(id:string){return JSON.parse((await db.prepare("SELECT data FROM events WHERE college_id='alpha' AND json_extract(data,'$.details.linkedBookingId')=?").bind(id).first<{data:string}>())!.data) as EventPost;}
async function publish(id:string){let e=await event(id);e=await mutateCommunity(db,account("lead-a"),"saveDraft",[e.id,{...inputFromEvent(e),caption:"Come and share your ideas.",description:"A full presentation and discussion event for our college.",entryRules:"Bring your college ID.",contact:"Ask the organising club."},e.details.revision],crypto.randomUUID()) as EventPost;await mutateCommunity(db,account("lead-a"),"publish",[e.id],crypto.randomUUID());return event(id);}
it("atomically creates one prefilled draft under concurrent final confirmations and retries",async()=>{
 const id=await submit();await decide(id,"faculty");await decide(id,"hod");const b=await booking(id),command:WorkflowCommand={kind:"decide",key:crypto.randomUUID(),id,stepId:"resource-admin",expectedRevision:b.revision,decision:"approve",reason:"Final review"};
 const results=await Promise.allSettled([workflowCommand(db,account("resource-admin"),env,command),workflowCommand(db,account("resource-admin"),env,command)]);expect(results.some(x=>x.status==="fulfilled")).toBe(true);await workflowCommand(db,account("resource-admin"),env,command);
 const e=await event(id);expect(e.details).toMatchObject({status:"draft",clubId:"club-a",linkedBookingId:id,venueName:"Pilot seminar room",capacity:60,eventDate:b.date,startTime:"16:00",endTime:"18:00"});expect(e.title).toBe(b.eventName);expect(db.connection.prepare("SELECT COUNT(*) n FROM events").get()?.n).toBe(1);
 const duplicate={...e,id:"another-event"};expect(()=>db.connection.prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?)").run("alpha",duplicate.id,"club-a","lead-a","draft",e.details.createdAt,JSON.stringify(duplicate))).toThrow(/UNIQUE/);
});
it.each(["pending","declined","cancelled","expired"])("a %s request never creates a draft",async status=>{
 const id=await submit(),b=await booking(id);
 if(status==="declined")await workflowCommand(db,account("faculty"),env,{kind:"decide",key:crypto.randomUUID(),id,expectedRevision:b.revision,stepId:"faculty",decision:"decline",reason:"Revise the event plan"});
 if(status==="cancelled")await workflowCommand(db,account("lead-a"),env,{kind:"cancel",key:crypto.randomUUID(),id,expectedRevision:b.revision,reason:"Event rescheduled"});
 if(status==="expired"){vi.spyOn(Date,"now").mockReturnValue(Date.parse(b.expiresAt)+1);await maintainWorkflow(db,account("student-a"),env);}
 expect(db.connection.prepare("SELECT COUNT(*) n FROM events").get()?.n).toBe(0);
});
it("enforces venue capacity, immutable place/time, ownership and client flag rejection",async()=>{
 const id=await confirm(),e=await event(id),input=inputFromEvent(e);
 for(const values of [{...input,capacity:121},{...input,eventDate:addDays(e.details.eventDate,1)},{...input,venueName:"Another room"},{...input,bookingId:"forged"}])await expect(mutateCommunity(db,account("lead-a"),"saveDraft",[e.id,values,e.details.revision],crypto.randomUUID())).rejects.toThrow();
 for(const user of ["lead-b","student-a"])for(const op of ["saveDraft","publish"] as const)await expect(mutateCommunity(db,account(user),op,op==="saveDraft"?[e.id,input,e.details.revision]:[e.id],crypto.randomUUID())).rejects.toMatchObject({code:"PERMISSION"});
 await mutateCommunity(db,account("lead-a"),"saveDraft",[e.id,{...input,venueConfirmed:true,linkedBookingId:"forged",venueState:"changed"},e.details.revision],crypto.randomUUID());const saved=await event(id);expect(saved.details.linkedBookingId).toBe(id);expect(saved.details.venueState).toBeUndefined();expect((saved as unknown as {venueConfirmed?:boolean}).venueConfirmed).toBeUndefined();
});
it("edits registration without unlinking or rescheduling an approved venue booking",async()=>{
 const id=await confirm(),initial=await publish(id);
 const before=await booking(id);
 const configure=(settings:object)=>mutateCommunity(db,account("lead-a"),"configureRegistration",
   [initial.id,settings,initial.details.revision],crypto.randomUUID());
 await expect(configure({startTime:"17:00"})).rejects.toMatchObject({status:400});
 await configure({capacity:40,waitlistEnabled:true});
 const current=await event(id);
 expect(current.details).toMatchObject({linkedBookingId:id,bookingId:initial.details.bookingId,
   eventDate:before.date,startTime:"16:00",endTime:"18:00",capacity:40,waitlistEnabled:true});
 const restored=await mutateCommunity(db,account("lead-a"),"configureRegistration",
   [initial.id,{capacity:null},current.details.revision],crypto.randomUUID()) as EventPost;
 expect(restored.details.capacity).toBe(before.attendees);
 expect(await booking(id)).toEqual(before);
});
it.each(["cancel","override"])("%s cascades once while preserving registrations and blocking new ones",async action=>{
 const id=await confirm(),e=await publish(id);await mutateCommunity(db,account("student-a"),"register",[e.id,true],crypto.randomUUID());const b=await booking(id);
 const c:WorkflowCommand=action==="cancel"?{kind:"cancel",key:crypto.randomUUID(),id,expectedRevision:b.revision,reason:"Venue is needed for an official examination"}:{kind:"block",key:crypto.randomUUID(),venueId:b.venueId,date:b.date,start:b.start,end:b.end,label:"Semester exam",reason:"Venue is needed for an official examination",override:true,affected:[b.id+"@"+b.revision]};
 const actor=account(action==="cancel"?"lead-a":"resource-admin");await workflowCommand(db,actor,env,c);await workflowCommand(db,actor,env,c);await maintainWorkflow(db,account("student-a"),env);
 expect((await event(id)).details).toMatchObject({status:"published",venueState:"changed",venueChangedReason:expect.stringContaining("examination")});
 await drainDeliveries(db);const snap=await loadSnapshot(db,account("student-a"),Date.now());expect(snap.state.registrations.find(r=>r.eventId===e.id)?.status).toBe("registered");expect(snap.state.notifications.filter(n=>n.eventId===e.id&&n.userId==="student-a")).toHaveLength(1);expect(snap.state.notifications.filter(n=>n.eventId===e.id&&n.userId==="lead-a")).toHaveLength(1);
 await expect(mutateCommunity(db,account("student-b"),"register",[e.id,true],crypto.randomUUID())).rejects.toThrow(/Venue changed/);
 await expect(mutateCommunity(db,account("lead-a"),"publish",[e.id],crypto.randomUUID())).rejects.toThrow(/booking/);
});
it("derives confirmed venue metadata only from the college booking and leaves unlinked events unchanged",async()=>{
 const id=await confirm();await publish(id);const s=await loadSnapshot(db,account("student-a"),Date.now()),view=projectSession(s,account("student-a"),new URLSearchParams());expect(view.state.events[0].venueBooking?.status).toBe("confirmed");expect(s.state.events[0].venueBooking).toBeUndefined();
 const other=projectSession(await loadSnapshot(db,account("outsider","beta"),Date.now()),account("outsider","beta"),new URLSearchParams());expect(other.state.events).toEqual([]);
 const e=await mutateCommunity(db,account("lead-b"),"createDraft",["lead-membership-b","unlinked-event"],crypto.randomUUID()) as EventPost;expect(e.details.linkedBookingId).toBeUndefined();expect(e.venue).toBe("Venue to be confirmed");
 expect(registrationAvailability({...view.state.events[0],details:{...view.state.events[0].details,venueState:"changed"}},view.state,"student-b").allowed).toBe(false);
});
it("rolls confirmation, draft and audit back if event persistence fails",async()=>{
 const id=await submit();await decide(id,"faculty");await decide(id,"hod");const original=db.prepare.bind(db);vi.spyOn(db,"prepare").mockImplementation(sql=>original(sql.startsWith("INSERT INTO events(")?"INSERT INTO events(no_such_column) VALUES(1)":sql));
 await expect(decide(id,"resource-admin")).rejects.toThrow();vi.restoreAllMocks();expect((await booking(id)).status).toBe("pending");expect(db.connection.prepare("SELECT COUNT(*) n FROM events").get()?.n).toBe(0);
});
it("rolls a cancellation cascade back if transactional outbox persistence fails",async()=>{
 const id=await confirm(),e=await publish(id);await mutateCommunity(db,account("student-a"),"register",[e.id,true],crypto.randomUUID());const b=await booking(id),c:WorkflowCommand={kind:"cancel",key:crypto.randomUUID(),id,expectedRevision:b.revision,reason:"Venue required for examinations"};
 const original=db.prepare.bind(db);vi.spyOn(db,"prepare").mockImplementation(sql=>original(sql.startsWith("INSERT INTO notification_outbox(")?"INSERT INTO notification_outbox(no_such_column) VALUES(1)":sql));
 await expect(workflowCommand(db,account("lead-a"),env,c)).rejects.toThrow();vi.restoreAllMocks();expect((await booking(id)).status).toBe("confirmed");expect((await event(id)).details.venueState).toBeUndefined();
 await workflowCommand(db,account("lead-a"),env,c);await drainDeliveries(db);const s=await loadSnapshot(db,account("student-a"),Date.now());expect(s.state.notifications.filter(n=>n.eventId===e.id&&n.userId==="student-a")).toHaveLength(1);
});
it("uses database status for publication/registration checks and guards direct event updates",async()=>{
 const id=await confirm(),e=await publish(id);expect(()=>db.connection.prepare("UPDATE booking_requests SET start_minutes=900 WHERE id=?").run(id)).toThrow(/NEW_BOOKING_REQUIRED/);const tampered=structuredClone(e);tampered.details.startTime="15:00";expect(()=>db.connection.prepare("UPDATE events SET data=? WHERE id=?").run(JSON.stringify(tampered),e.id)).toThrow(/EVENT_BOOKING_INVALID/);
 db.connection.prepare("UPDATE booking_requests SET status='cancelled' WHERE id=?").run(id);
 await expect(mutateCommunity(db,account("lead-a"),"publish",[e.id],crypto.randomUUID())).rejects.toThrow(/booking/);
 expect(()=>db.connection.prepare("INSERT INTO registrations VALUES(?,?,?,?,?,?,?,?)").run("alpha","forged-register",e.id,"student-b","registered",100,new Date().toISOString(),JSON.stringify({id:"forged-register",eventId:e.id,userId:"student-b",status:"registered",createdAt:new Date().toISOString(),changedAt:new Date().toISOString()}))).toThrow();
});
it("preserves unrelated events, registrations and pending bookings byte-for-byte",async()=>{
 db.connection.prepare("UPDATE clubs SET verified=1 WHERE college_id='alpha' AND id='club-b'").run();
 let e=await mutateCommunity(db,account("lead-b"),"createDraft",["lead-membership-b","legacy-event"],crypto.randomUUID()) as EventPost;
 e=await mutateCommunity(db,account("lead-b"),"saveDraft",[e.id,{...inputFromEvent(e),title:"Unlinked online talk",category:"Talk",caption:"An online college talk",description:"The original event remains available.",eventDate:addDays(todayIST(),8),startTime:"16:00",endTime:"18:00",venueMode:"tbc",eligibility:"College students",entryRules:"Bring ID",contact:"Ask club",registrationOpensAt:new Date(Date.now()-3600000).toISOString(),registrationClosesAt:new Date(Date.now()+86400000).toISOString()},e.details.revision],crypto.randomUUID()) as EventPost;
 await mutateCommunity(db,account("lead-b"),"publish",[e.id],crypto.randomUUID());await mutateCommunity(db,account("student-b"),"register",[e.id,true],crypto.randomUUID());
 const other=(await workflowCommand(db,account("lead-b"),env,{kind:"submit",key:crypto.randomUUID(),clubId:"club-b",venueId:"ana",eventName:"Existing unrelated booking",purpose:"An existing student meeting request.",attendees:30,date:addDays(todayIST(),7),start:10,end:12,recruit:false})).id;
 const bytes=()=>JSON.stringify([db.connection.prepare("SELECT * FROM events WHERE id=?").get(e.id),db.connection.prepare("SELECT * FROM registrations WHERE event_id=?").all(e.id),db.connection.prepare("SELECT * FROM booking_requests WHERE id=?").get(other)]);const before=bytes();await confirm();expect(bytes()).toBe(before);
});
it("does not return a private event receipt to a revoked lead",async()=>{
 const id=await confirm(),e=await event(id),key=crypto.randomUUID(),input=inputFromEvent(e);await mutateCommunity(db,account("lead-a"),"saveDraft",[e.id,input,e.details.revision],key);
 db.connection.prepare("DELETE FROM club_memberships WHERE user_id='lead-a'").run();await expect(mutateCommunity(db,account("lead-a"),"saveDraft",[e.id,input,e.details.revision],key)).rejects.toMatchObject({code:"PERMISSION"});
});
it("rejects a stale publication receipt after the venue is lost",async()=>{
 const id=await confirm();await publish(id);const e=await event(id),key=crypto.randomUUID();await mutateCommunity(db,account("lead-a"),"publish",[e.id],key);const b=await booking(id);await workflowCommand(db,account("lead-a"),env,{kind:"cancel",key:crypto.randomUUID(),id,expectedRevision:b.revision,reason:"Venue no longer available"});await expect(mutateCommunity(db,account("lead-a"),"publish",[e.id],key)).rejects.toMatchObject({code:"CONFLICT"});
});
it("an expired linked booking cascades before event end without deleting registrations",async()=>{
 const id=await confirm(),e=await publish(id);await mutateCommunity(db,account("student-a"),"register",[e.id,true],crypto.randomUUID());db.connection.prepare("UPDATE booking_requests SET status='expired' WHERE id=?").run(id);await maintainWorkflow(db,account("student-a"),env);expect((await event(id)).details.venueState).toBe("changed");await drainDeliveries(db);const s=await loadSnapshot(db,account("student-a"),Date.now());expect(s.state.registrations.find(r=>r.eventId===e.id)?.status).toBe("registered");expect(s.state.notifications.filter(n=>n.userId==="student-a"&&n.eventId===e.id)).toHaveLength(1);
});
it("HTTP sessions hide the private booking draft and reject a different club's publication",async()=>{
 const id=await confirm(),e=await event(id);
 const call=(user:string,path:string,body?:unknown)=>api(new Request("https://campus.test"+path,{method:body?"POST":"GET",headers:{"oai-authenticated-user-id":user,"oai-authenticated-user-email":user+"@pilot.test",...(body?{Origin:"https://campus.test","Content-Type":"application/json","X-CampusEvent-CSRF":"same-origin","Idempotency-Key":crypto.randomUUID()}:{})},body:body?JSON.stringify(body):undefined}),env);
 for(const user of ["student-a","lead-b"]){const session=await(await call(user,"/api/session?eventId="+e.id)).json();expect(session.state.events.some((x:{id:string})=>x.id===e.id)).toBe(false);expect((await call(user,"/api/mutations",{operation:"publish",args:[e.id]})).status).toBe(403);}
 const own=await(await call("lead-a","/api/session?eventId="+e.id)).json();expect(own.state.events.find((x:{id:string})=>x.id===e.id).venueBooking.status).toBe("confirmed");
});

it("writes exactly one expiry audit and notice across both maintenance adapters and retries",async()=>{const id=await submit(),b=await booking(id);vi.spyOn(Date,'now').mockReturnValue(Date.parse(b.expiresAt)+1);await maintainWorkflow(db,account('student-a'),env);await maintainWorkflow(db,account('student-a'),env);expect(db.connection.prepare("SELECT count(*) n FROM booking_audit WHERE request_id=? AND json_extract(data,'$.action')='expire'").get(id)?.n).toBe(1);expect(db.connection.prepare("SELECT count(*) n FROM booking_notices WHERE request_id=? AND json_extract(data,'$.message') LIKE 'Hold expired%'").get(id)?.n).toBe(1);});

it("projects active college venues, public events and private occupancy",async()=>{
  const id=await confirm(), request=await booking(id);
  const params=new URLSearchParams({venueId:"ana",date:request.date});
  const student=account("student-a");
  expect((await studentVenues(db,student,params)).events).toEqual([]);
  const e=await publish(id);
  const view=await studentVenues(db,student,params);
  expect(view.items[0]).toMatchObject({name:"Pilot seminar room",hours:{opens:540,closes:1200,increment:30}});
  expect(view.events).toEqual([expect.objectContaining({id:e.id,start:960,end:1080})]);
  expect(view.schedule?.blocks).toEqual([{start:16,end:18,kind:"booked",label:"Occupied"}]);
  expect(JSON.stringify(view)).not.toContain("Presentations and discussion");
  expect((await studentVenues(db,account("outsider","beta"),new URLSearchParams())).items).toEqual([]);
  await expect(studentVenues(db,account("outsider","beta"),params)).rejects.toMatchObject({status:404});
  db.connection.prepare("UPDATE venue_resources SET data=json_set(data,'$.studentVisible',0)").run();
  expect((await studentVenues(db,student,new URLSearchParams())).items).toEqual([]);
  await expect(studentVenues(db,student,params)).rejects.toMatchObject({status:404});
});

it("returns the right category and never estimates hours for an unavailable resource",async()=>{
  const student = account("student-a");
  const list = (category:string) => studentVenues(db,student,new URLSearchParams({category}));
  expect((await list("Sports")).items).toEqual([]);
  expect((await list("Halls")).items[0]).toMatchObject({id:"ana",approvals:["Faculty","HOD","Admin"]});
  db.connection.prepare("UPDATE venue_resources SET name=?,data=json_set(data,'$.category','Labs','$.location','Updated block','$.capacity',95),opens_minutes=555,closes_minutes=1185 WHERE id='ana'")
    .run("Updated room");
  expect((await list("Halls")).items).toEqual([]);
  expect((await list("Labs")).items[0]).toMatchObject({
    id:"ana",name:"Updated room",capacity:95,location:"Updated block",hours:{opens:555,closes:1185},
  });
  db.connection.prepare("UPDATE venue_resources SET closes_minutes=opens_minutes WHERE id='ana'").run();
  expect((await list("Labs")).items[0]).toMatchObject({hours:null,status:{kind:"unknown"}});
  expect((await studentVenues(db,student,new URLSearchParams({venueId:"ana"}))).schedule).toBeNull();
  db.connection.prepare("UPDATE venue_resources SET data=json_set(data,'$.approved',0) WHERE id='ana'").run();
  expect((await list("Labs")).items).toEqual([]);
});

it("refreshes private holds, approvals, blocks and replacement bookings for an independent student read",async()=>{
  const id = await submit();
  const b = await booking(id);
  const student = account("student-a");
  const read = (date = b.date) => studentVenues(db,student,new URLSearchParams({venueId:"ana",date}));
  const range = {start:16,end:18,label:"Occupied"};
  const initial = await read();
  expect(initial.schedule?.blocks).toEqual([{...range,kind:"held"}]);
  expect(initial.events).toEqual([]);
  expect(initial.days?.find(day=>day.date===b.date)?.status).toBe("partly");
  expect((await read(addDays(b.date,1))).schedule?.blocks).toEqual([]);

  for (const role of roles) await decide(id,role);
  expect((await read()).schedule?.blocks).toEqual([{...range,kind:"booked"}]);
  const published = await publish(id);
  expect((await read()).events).toEqual([expect.objectContaining({id:published.id})]);

  const current = await booking(id);
  await workflowCommand(db,account("lead-a"),env,{kind:"cancel",key:crypto.randomUUID(),id,
    expectedRevision:current.revision,reason:"Move the event to another day"});
  expect((await read()).schedule?.blocks).toEqual([]);
  expect((await read()).events).toEqual([]);
  const next = addDays(b.date,1);
  const replacement = await workflowCommand(db,account("lead-a"),env,{kind:"submit",key:crypto.randomUUID(),
    clubId:"club-a",venueId:"ana",eventName:"Replacement venue request",purpose:"Presentations and discussion for college students.",
    attendees:60,date:next,start:16,end:18,recruit:false});
  expect((await read()).schedule?.blocks).toEqual([]);
  expect((await read(next)).schedule?.blocks).toEqual([{...range,kind:"held"}]);
  for (const role of roles) await decide(replacement.id,role);
  await workflowCommand(db,account("resource-admin"),env,{kind:"block",key:crypto.randomUUID(),venueId:"ana",
    date:next,start:12,end:13,label:"Confidential exam",reason:"Restricted details for staff only",override:false,affected:[]});
  const refreshed = await read(next);
  expect(refreshed.schedule?.blocks).toEqual([{start:12,end:13,kind:"blocked",label:"Occupied"},{...range,kind:"booked"}]);
  expect(JSON.stringify(refreshed)).not.toMatch(/Confidential exam|Restricted details|Replacement venue request/);
});

it("releases expired holds in the read model before a maintenance sweep",async()=>{
  const id = await submit(), b = await booking(id);
  vi.spyOn(Date,"now").mockReturnValue(Date.parse(b.expiresAt));
  const view = await studentVenues(db,account("student-a"),new URLSearchParams({venueId:"ana",date:b.date}));
  expect(view.schedule?.blocks).toEqual([]);
  expect(view.days?.find(day=>day.date===b.date)?.status).toBe("free");
  expect((await booking(id)).status).toBe("pending");
});

it("deletes only the authorized revision of an unpublished draft while preserving its booking and audit",async()=>{
  const id=await confirm(), draft=await event(id), before=await booking(id);
  const args=[draft.id,"delete-draft",String(draft.details.revision)];
  for(const [user,college,status] of [["student-a","alpha",403],["lead-b","alpha",403],["outsider","beta",404]] as const)
    await expect(mutateCommunity(db,account(user,college),"lifecycle",args,crypto.randomUUID())).rejects.toMatchObject({status});
  await expect(mutateCommunity(db,account("lead-a"),"lifecycle",[...args.slice(0,2),"999"],crypto.randomUUID())).rejects.toMatchObject({status:409});
  const key=crypto.randomUUID();
  await mutateCommunity(db,account("lead-a"),"lifecycle",args,key);
  await mutateCommunity(db,account("lead-a"),"lifecycle",args,key);
  expect((await event(id)).details.draftDeletedAt).toBeTruthy();
  expect(await booking(id)).toEqual(before);
  expect(db.connection.prepare("SELECT COUNT(*) n FROM booking_audit WHERE request_id=? AND json_extract(data,'$.newState')='draft deleted'").get(id)?.n).toBe(1);
  const {workflowRead}=await import("./services/workflow");
  expect((await workflowRead(db,account("lead-a"),env)).requests.find(item=>item.id===id)?.eventDraftDeleted).toBe(true);
  await expect(mutateCommunity(db,account("lead-a"),"saveDraft",[draft.id,inputFromEvent(draft),1],crypto.randomUUID())).rejects.toMatchObject({status:404});
  const response=await api(new Request("https://campus.test/api/session?eventId="+draft.id,{headers:{
    "oai-authenticated-user-id":"lead-a","oai-authenticated-user-email":"lead-a@pilot.test",
  }}),env);
  expect((await response.json()).state.events.map((item:EventPost)=>item.id)).not.toContain(draft.id);
});

it("archives an ended event only for lead organization and preserves student history and booking data",async()=>{
  const id=await confirm(), published=await publish(id);
  await mutateCommunity(db,account("student-a"),"register",[published.id,true],crypto.randomUUID());
  await mutateCommunity(db,account("lead-a"),"lifecycle",[published.id,"close"],crypto.randomUUID());
  await expect(mutateCommunity(db,account("lead-a"),"lifecycle",[published.id,"archive"],crypto.randomUUID())).rejects.toMatchObject({status:409});
  await expect(mutateCommunity(db,account("lead-a"),"lifecycle",[published.id,"delete-draft",String(published.details.revision)],crypto.randomUUID())).rejects.toMatchObject({status:409});
  const original=await booking(id);
  const registrations=db.connection.prepare("SELECT * FROM registrations WHERE event_id=?");
  const before=registrations.all(published.id);
  vi.spyOn(Date,"now").mockReturnValue(Date.parse(published.details.eventDate+"T18:00:00+05:30"));
  await mutateCommunity(db,account("lead-a"),"lifecycle",[published.id,"archive"],crypto.randomUUID());
  expect((await event(id)).details).toMatchObject({status:"published",leadArchivedAt:expect.any(String)});
  const response=await api(new Request("https://campus.test/api/session?eventId="+published.id,{headers:{
    "oai-authenticated-user-id":"student-a","oai-authenticated-user-email":"student-a@pilot.test",
  }}),env);
  expect((await response.json()).state.events.map((item:EventPost)=>item.id)).toContain(published.id);
  expect(registrations.all(published.id)).toEqual(before);
  expect(await booking(id)).toEqual(original);
});

it("creates a populated first draft atomically and retains it on an idempotent retry",async()=>{
  const {blankInput}=await import("../src/data/communityFixtures");
  const owner=account("lead-a"), id=crypto.randomUUID(), token=crypto.randomUUID();
  await expect(mutateCommunity(db,owner,"createDraft",["lead-membership-a",id,{...blankInput(),venueMode:"unsupported"}],token)).rejects.toMatchObject({status:400});
  expect(db.connection.prepare("SELECT COUNT(*) n FROM events").get()?.n).toBe(0);
  const args=["lead-membership-a",id,{...blankInput(),title:"First intentional save",description:"Retain this authored draft."}];
  const draft=await mutateCommunity(db,owner,"createDraft",args,token) as EventPost;
  expect(draft).toMatchObject({id,title:"First intentional save",details:{revision:1}});
  expect(await mutateCommunity(db,owner,"createDraft",args,token)).toEqual(draft);
  expect(db.connection.prepare("SELECT COUNT(*) n FROM events").get()?.n).toBe(1);
});

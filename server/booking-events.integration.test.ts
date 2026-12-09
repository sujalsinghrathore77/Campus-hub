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

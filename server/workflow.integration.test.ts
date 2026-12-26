import {createStaffService} from "../src/services/workflow/contractAdapter";
import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {SqliteDatabase} from "./testing/sqlite";
import {seedTestDatabase} from "./testing/seeds";
import {workflowRead,workflowCommand,maintainWorkflow} from "./services/workflow";
import {controlledStaffSetup} from "./services/staffSetup";
import {availability} from "./services/bookings";
import {api} from "./http/api";
import {addDays,todayIST} from "../src/features/bookings/bookingCalendar";
import type {Account,Env} from "./types";
import type {WorkflowCommand,WorkflowBooking} from "../src/services/workflow/engine";
let db:SqliteDatabase;let env:Env;
const account=(id:string,collegeId="alpha"):Account=>({id,email:id+"@pilot.test",name:id,collegeId,collegeName:collegeId,year:1,pilot:false});
const roles=["faculty","hod","resource-admin","super-admin"] as const;
beforeEach(()=>{
  db=new SqliteDatabase();db.migrate();seedTestDatabase(db);env={DB:db,HOLD_TTL_MINUTES:"120",BOOKING_REMINDER_MINUTES:"[60,15]"};
  const c=db.connection;
  for(const id of [...roles,"wrong-resource"]){c.prepare("INSERT INTO users VALUES(?,?,?,?)").run(id,id+"@pilot.test",id,new Date().toISOString());c.prepare("INSERT INTO college_memberships VALUES('alpha',?,1,1)").run(id);}
  c.prepare("UPDATE venue_resources SET data=json_set(data,'$.department','CS') WHERE college_id='alpha'").run();
  for(const id of ["main","mech"])c.prepare("INSERT INTO venue_resources VALUES(?,?,?,?,?,?,?,?)").run("alpha",id,id,JSON.stringify({id,name:id,department:"CS",capacity:800,location:"Test block",category:"Halls",approvals:["Faculty","HOD","Admin"],availability:"",tone:"green"}),540,1200,30,'[]');
  for(const id of roles)c.prepare("INSERT INTO workflow_staff VALUES('alpha',?,?,?,?,?)").run(id,id,'["CS"]','["main","ana","mech"]','[]');
  c.prepare("INSERT INTO workflow_staff VALUES(?,?,?,?,?,?)").run("alpha","wrong-resource","resource-admin","[]",JSON.stringify(["mech"]),"[]");
  for(const id of ["main","ana","mech"]){const steps=(id==="main"?["faculty","hod","resource-admin"]:["faculty","resource-admin"]).map((role,position)=>({id:role,role,position,label:role==="resource-admin"&&id!=="main"?"Block in-charge":role}));c.prepare("INSERT INTO workflow_chains VALUES('alpha',?,1,?)").run(id,JSON.stringify(steps));}
});
afterEach(()=>{vi.restoreAllMocks();db.close();});
async function submit(venueId="main",start=16,end=18){
  const c:WorkflowCommand={kind:"submit",key:crypto.randomUUID(),clubId:"club-a",venueId,eventName:"Isolated booking journey",purpose:"A student discussion and learning session.",attendees:60,date:addDays(todayIST(),7),start,end,recruit:false};
  return (await workflowCommand(db,account("lead-a"),env,c)).id;
}
async function booking(id:string){const row=await db.prepare("SELECT data FROM booking_requests WHERE id=?").bind(id).first<{data:string}>();return JSON.parse(row!.data) as WorkflowBooking;}
async function decision(id:string,role:string,decision:"approve"|"decline"="approve",reason="Reviewed and suitable"){
  const b=await booking(id),c:WorkflowCommand={kind:"decide",key:crypto.randomUUID(),id,expectedRevision:b.revision,stepId:b.chain[b.step]?.id,decision,reason};
  return workflowCommand(db,account(role),env,c);
}
it("confirms the full auditorium journey with auditable actors and preserves confirmation after expiry",async()=>{
  const id=await submit();for(const r of roles.slice(0,3))await decision(id,r);
  expect((await booking(id)).status).toBe("confirmed");
  const view=await workflowRead(db,account("lead-a"),env);
  expect(view.audit.filter(e=>e.requestId===id&&e.action==="approve").map(e=>e.actorId).sort()).toEqual(["faculty","hod","resource-admin"]);
  expect(view.notices.some(n=>n.requestId===id&&n.message.startsWith("Confirmed"))).toBe(true);
  db.connection.prepare("UPDATE booking_requests SET expires_at=? WHERE id=?").run(new Date(Date.now()-60000).toISOString(),id);
  const blocks=await availability(db,account("student-a"),"main",(await booking(id)).date);expect(blocks.blocks).toHaveLength(1);expect(blocks.blocks[0].kind).toBe("booked");
});
it("seminar chain skips HOD and final resource approval confirms it",async()=>{
  const id=await submit("ana");await decision(id,"faculty");
  await expect(decision(id,"hod")).rejects.toMatchObject({code:"PERMISSION"});
  const hod=await workflowRead(db,account("hod"),env);expect(hod.requests.filter(b=>b.status==="pending"&&b.chain[b.step]?.role==="hod")).toEqual([]);
  await decision(id,"resource-admin");expect((await booking(id)).status).toBe("confirmed");
});
it("decline needs a reason, releases availability, records history and notifies the club",async()=>{
  const id=await submit();await expect(decision(id,"faculty","decline","")).rejects.toMatchObject({code:"VALIDATION"});
  await decision(id,"faculty","decline","Attendance plan needs revision");
  const view=await workflowRead(db,account("lead-a"),env);
  expect(view.notices.at(-1)?.message).toContain("Attendance plan");expect(view.audit.some(e=>e.requestId===id&&e.reason==="Attendance plan needs revision")).toBe(true);
  expect((await availability(db,account("student-a"),"main",(await booking(id)).date)).blocks).toEqual([]);
});
it("expires and reminds without opening a reviewer queue and never resurrects the request",async()=>{
  const id=await submit(),b=await booking(id);const base=Date.now();vi.spyOn(Date,"now").mockReturnValue(base+110*60000);
  await maintainWorkflow(db,account("student-a"),env);await maintainWorkflow(db,account("student-a"),env);
  expect(db.connection.prepare("SELECT COUNT(*) n FROM booking_notices WHERE request_id=?").get(id)?.n).toBe(2);
  vi.spyOn(Date,"now").mockReturnValue(base+121*60000);
  await availability(db,account("student-a"),b.venueId,b.date); // SQL expiry protection is independent of a reviewer page.
  await maintainWorkflow(db,account("student-a"),env);expect((await booking(id)).status).toBe("expired");
  await expect(decision(id,"faculty")).rejects.toMatchObject({code:"EXPIRED"});
});
it("cancellation is atomic, terminal and visible in the club tracker",async()=>{
  const id=await submit(),b=await booking(id);
  await workflowCommand(db,account("lead-a"),env,{kind:"cancel",key:crypto.randomUUID(),id,expectedRevision:b.revision,reason:"Event rescheduled"});
  expect((await booking(id)).status).toBe("cancelled");await expect(decision(id,"faculty")).rejects.toMatchObject({code:"TERMINAL"});
  expect((await workflowRead(db,account("lead-a"),env)).notices.some(n=>n.message.startsWith("Booking cancelled"))).toBe(true);
});
it("commits an override, official block, audit and affected-club notice together",async()=>{
  const id=await submit(),b=await booking(id);
  const c:WorkflowCommand={kind:"block",key:crypto.randomUUID(),venueId:"main",date:b.date,start:16,end:18,label:"Official examination",reason:"Required examination timetable",override:true,affected:[id+"@1"]};
  await workflowCommand(db,account("resource-admin"),env,c);
  expect((await booking(id)).status).toBe("overridden");expect(db.connection.prepare("SELECT COUNT(*) n FROM resource_blocks").get()?.n).toBe(1);
  const view=await workflowRead(db,account("lead-a"),env);expect(view.notices.some(n=>n.message.includes("examination timetable"))).toBe(true);
  expect(view.audit.some(e=>e.action==="override"&&e.previousState==="pending"&&e.newState==="overridden")).toBe(true);
  await expect(submit()).rejects.toMatchObject({code:"SLOT_CONFLICT"});
});
it("chain edits apply only to new requests and keep an older pending chain snapshot",async()=>{
  const old=await submit(),admin=await workflowRead(db,account("super-admin"),env),v=admin.venues.find(v=>v.id==="main")!;
  await workflowCommand(db,account("super-admin"),env,{kind:"chain",key:crypto.randomUUID(),venueId:"main",expectedVersion:1,steps:v.steps.filter(s=>s.role!=="hod")});
  const next=await submit("main",18,20);
  expect((await booking(old)).chain.map(s=>s.role)).toEqual(["faculty","hod","resource-admin"]);expect((await booking(next)).chain.map(s=>s.role)).toEqual(["faculty","resource-admin"]);expect((await booking(next)).chainVersion).toBe(2);
});
it.each(["student-a","lead-b","wrong-resource","hod"])("rejects an unassigned or wrong-step decision by %s",async actor=>{
  const id=await submit();await expect(decision(id,actor)).rejects.toMatchObject({code:actor==="hod"?"WRONG_STEP":"PERMISSION"});expect((await booking(id)).step).toBe(0);
});
it("blocks wrong club, department, venue and cross-college access",async()=>{
  const id=await submit();
  expect((await workflowRead(db,account("lead-b"),env)).requests).toEqual([]);
  expect((await workflowRead(db,account("wrong-resource"),env)).requests).toEqual([]);
  db.connection.prepare("UPDATE workflow_staff SET departments=?,clubs='[]' WHERE user_id='faculty'").run(JSON.stringify(["ME"]));
  expect((await workflowRead(db,account("faculty"),env)).requests).toEqual([]);
  await expect(decision(id,"faculty")).rejects.toMatchObject({code:"PERMISSION"});
  await expect(workflowRead(db,account("outsider","beta"),env)).rejects.toMatchObject({code:"PERMISSION"});
});
it("serializes simultaneous decisions and replays a committed key without advancing twice",async()=>{
  const id=await submit(),c:WorkflowCommand={kind:"decide",id,key:crypto.randomUUID(),expectedRevision:1,stepId:"faculty",decision:"approve",reason:"Reviewed"};
  const c2={...c,key:crypto.randomUUID()};
  const results=await Promise.allSettled([workflowCommand(db,account("faculty"),env,c),workflowCommand(db,account("faculty"),env,c2)]);
  expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);expect((await booking(id)).step).toBe(1);
  const successful=results[0].status==="fulfilled"?c:c2;
  await workflowCommand(db,account("faculty"),env,successful);
  expect((await booking(id)).step).toBe(1);expect(db.connection.prepare("SELECT COUNT(*) n FROM booking_audit WHERE json_extract(data,'$.action')='approve'").get()?.n).toBe(1);
});
it("rolls back booking, notice, audit and receipt if the final audit insert fails",async()=>{
  const id=await submit("ana");await decision(id,"faculty");const b=await booking(id);
  db.connection.exec("CREATE TRIGGER test_failure BEFORE INSERT ON booking_audit WHEN json_extract(NEW.data,'$.action')='approve' BEGIN SELECT RAISE(ABORT,'TEST_AUDIT_FAILURE'); END;");
  const key=crypto.randomUUID();
  await expect(workflowCommand(db,account("resource-admin"),env,{kind:"decide",key,id,expectedRevision:b.revision,stepId:"resource-admin",decision:"approve",reason:"Reviewed"})).rejects.toThrow("TEST_AUDIT_FAILURE");
  expect((await booking(id)).status).toBe("pending");expect((await booking(id)).step).toBe(1);
  expect(db.connection.prepare("SELECT COUNT(*) n FROM booking_notices").get()?.n).toBe(0);expect(db.connection.prepare("SELECT COUNT(*) n FROM mutations WHERE id=?").get(key)?.n).toBe(0);
});
it("database prevents insert and update overlaps with confirmations, permits adjacency, and protects immutable audit",async()=>{
  const id=await submit("ana");await decision(id,"faculty");await decision(id,"resource-admin");
  const adjacent=await submit("ana",18,20),b=await booking(id);
  expect(()=>db.connection.prepare("UPDATE booking_requests SET start_minutes=1020 WHERE id=?").run(adjacent)).toThrow("SLOT_CONFLICT");
  expect(()=>db.connection.prepare("INSERT INTO booking_requests VALUES(?,?,?,?,?,?,?,?,?,?)").run("alpha","rogue","lead-a","ana",b.date,960,1020,"pending",new Date(Date.now()+3600000).toISOString(),JSON.stringify(b))).toThrow("SLOT_CONFLICT");
  expect(()=>db.connection.prepare("UPDATE booking_requests SET status='pending' WHERE id=?").run(id)).toThrow("TERMINAL_BOOKING");
  expect(()=>db.connection.prepare("UPDATE booking_audit SET data='{}'").run()).toThrow("IMMUTABLE_AUDIT");
});
it("API rejects injected ownership/approval fields and operator setup never creates unknown accounts",async()=>{
  const c={kind:"submit",key:crypto.randomUUID(),clubId:"club-a",venueId:"main",eventName:"Test event",purpose:"A campus discussion session",attendees:50,date:addDays(todayIST(),7),start:16,end:18,recruit:false,role:"super-admin",ownerId:"lead-a"};
  const response=await api(new Request("https://campus.test/api/workflow",{method:"POST",headers:{"oai-authenticated-user-id":"student-a","oai-authenticated-user-email":"student-a@pilot.test","Origin":"https://campus.test","X-CampusEvent-CSRF":"same-origin","Content-Type":"application/json"},body:JSON.stringify(c)}),env);
  expect(response.status).toBe(400);
  await controlledStaffSetup(db,JSON.stringify({collegeId:"alpha",assignments:[{userId:"unknown",email:"unknown@pilot.test",role:"super-admin",departments:[],venues:[],clubs:[]}]}));
  expect(db.connection.prepare("SELECT COUNT(*) n FROM users WHERE id='unknown'").get()?.n).toBe(0);
});

it("implements the M1 pending/details/history/decision contracts on the real service",async()=>{
 const id=await submit("ana"),faculty=account("faculty"),service=createStaffService({load:()=>workflowRead(db,faculty,env),command:c=>workflowCommand(db,faculty,env,c)});
 const queue=await service.pending({venueId:"ana"});expect(queue.items[0].purpose).toContain("student discussion");expect(queue.items[0].activeStepId).toBe("faculty");
 const result=await service.decide({bookingId:id,stepId:"faculty",decision:"approve",reason:"Contract review",expectedRevision:1,idempotencyKey:crypto.randomUUID()});
 expect(result.auditId).toBeTruthy();expect(result.details.chain.activeStepId).toBe("resource-admin");expect((await service.history({bookingId:id})).entries.some(e=>e.reason==="Contract review")).toBe(true);
 await expect(service.details({bookingId:"not-authorized"})).rejects.toMatchObject({code:"NOT_FOUND"});
});
it("rolls an override back if its notification fails and protects updates against blocked periods",async()=>{
 const id=await submit(),b=await booking(id),command:WorkflowCommand={kind:"block",key:crypto.randomUUID(),venueId:"main",date:b.date,start:16,end:18,label:"Exam",reason:"Official exam timetable",override:true,affected:[id+"@1"]};
 db.connection.exec("CREATE TRIGGER fail_notice BEFORE INSERT ON booking_notices BEGIN SELECT RAISE(ABORT,'TEST_NOTICE_FAILURE'); END;");
 await expect(workflowCommand(db,account("resource-admin"),env,command)).rejects.toThrow("TEST_NOTICE_FAILURE");
 expect((await booking(id)).status).toBe("pending");expect(db.connection.prepare("SELECT COUNT(*) n FROM resource_blocks").get()?.n).toBe(0);
 db.connection.exec("DROP TRIGGER fail_notice");await workflowCommand(db,account("resource-admin"),env,command);
 const other=await submit("main",18,20);expect(()=>db.connection.prepare("UPDATE booking_requests SET start_minutes=1020 WHERE id=?").run(other)).toThrow("SLOT_CONFLICT");
 expect(()=>db.connection.prepare("UPDATE resource_blocks SET end_minutes=1140").run()).toThrow("SLOT_CONFLICT");
 expect((await availability(db,account("student-a"),"main",b.date)).blocks.some(x=>x.kind==="blocked")).toBe(true);
});
it("snapshots a legacy pending hold without resetting it when a chain changes",async()=>{
 const date=addDays(todayIST(),8),old={id:"legacy-club-hold",venueId:"main",date,start:10,end:12,eventName:"Existing pending hold",recruit:false,status:"pending",createdAt:new Date(Date.now()-86400000).toISOString()};
 db.connection.prepare("INSERT INTO booking_requests VALUES(?,?,?,?,?,?,?,?,?,?)").run("alpha",old.id,"lead-a","main",date,600,720,"pending",new Date(Date.now()+3600000).toISOString(),JSON.stringify(old));
 await maintainWorkflow(db,account("student-a"),env);const imported=await booking(old.id);expect(imported.createdAt).toBe(old.createdAt);expect(imported.clubId).toBe("club-a");expect(imported.chain).toHaveLength(3);
 const view=await workflowRead(db,account("super-admin"),env),venue=view.venues.find(v=>v.id==="main")!;
 await workflowCommand(db,account("super-admin"),env,{kind:"chain",key:crypto.randomUUID(),venueId:"main",expectedVersion:1,steps:venue.steps.filter(s=>s.role!=="hod")});
 expect((await booking(old.id)).chain).toHaveLength(3);expect((await booking(old.id)).status).toBe("pending");await expect(decision(old.id,"faculty")).rejects.toMatchObject({code:"CONFIGURATION"});
});
it("removes revoked staff access and refuses malformed commands without exposing cached records",async()=>{
 const id=await submit();db.connection.prepare("DELETE FROM workflow_staff WHERE user_id='faculty'").run();
 await expect(workflowRead(db,account("faculty"),env)).rejects.toMatchObject({code:"PERMISSION"});
 for(const body of [{kind:"__proto__",key:crypto.randomUUID()},{kind:"decide",key:crypto.randomUUID(),id,expectedRevision:1,stepId:"faculty",decision:"approve",reason:7}]){
  const r=await api(new Request("https://campus.test/api/workflow",{method:"POST",headers:{"oai-authenticated-user-id":"faculty","oai-authenticated-user-email":"faculty@pilot.test","Origin":"https://campus.test","X-CampusEvent-CSRF":"same-origin","Content-Type":"application/json"},body:JSON.stringify(body)}),env);expect([400,403]).toContain(r.status);
 }
});
it.each(["faculty","hod"])("allows %s to request a verified club and audits requester step",async role=>{
 const input:WorkflowCommand={kind:"submit",key:crypto.randomUUID(),clubId:"club-a",venueId:"main",date:addDays(todayIST(),8),start:10,end:12,eventName:"Student research forum",purpose:"Showcase student research",attendees:35,recruit:false};
 const {id}=await workflowCommand(db,account(role),env,input);
 let view=await workflowRead(db,account("resource-admin"),env);
 const b=view.requests.find(r=>r.id===id)!;expect(b.ownerId).toBe(role);expect(b.requestedStepId).toBeTruthy();
 expect(view.audit.some(a=>a.requestId===id&&a.action==="requested by"&&a.actorId===role)).toBe(true);
 await expect(workflowCommand(db,account(role),env,{...input,key:crypto.randomUUID(),clubId:"another-college-club"})).rejects.toMatchObject({status:403});
});

async function staffApi(user:string,path:string,body?:unknown){
  return api(new Request("https://campus.test"+path,{method:body?"POST":"GET",headers:{"oai-authenticated-user-id":user,"oai-authenticated-user-email":user+"@pilot.test","Origin":"https://campus.test","X-CampusEvent-CSRF":"same-origin","Content-Type":"application/json"},body:body?JSON.stringify(body):undefined}),env);
}
it("validates department submissions through the API, skips faculty and refuses overlaps",async()=>{
  const c={kind:"submit",key:crypto.randomUUID(),bookFor:"department",clubId:"",venueId:"main",date:addDays(todayIST(),9),start:10,end:12,eventName:"Department seminar",purpose:"Research progress presentations",attendees:25,recruit:false};
  const result=await staffApi("faculty","/api/workflow",c);
  expect(result.status).toBe(200);
  const b=JSON.parse(String(db.connection.prepare("SELECT data FROM booking_requests WHERE user_id='faculty'").get()?.data));
  expect(b).toMatchObject({ownerId:"faculty",step:1,clubName:"CS department"});
  expect((await staffApi("faculty","/api/workflow",{...c,key:crypto.randomUUID()})).status).toBe(409);
  expect((await staffApi("lead-a","/api/workflow",{...c,key:crypto.randomUUID()})).status).toBe(403);
  expect((await staffApi("faculty","/api/workflow",{...c,key:crypto.randomUUID(),bookFor:"club",clubId:"outside"})).status).toBe(403);
  await decision(b.id,"hod");await decision(b.id,"resource-admin");expect((await booking(b.id)).status).toBe("confirmed");
  expect(await (await staffApi("hod","/api/staff/decision-count")).json()).toEqual({count:1});
});
it("paginates personal history by a stable tie-breaker and scopes mentees to their faculty",async()=>{
  db.connection.exec("INSERT INTO mentor_assignments VALUES('test-mentor','alpha','student-a','faculty','hod',CURRENT_DATE,NULL,'A001')");
  const get=async(user:string,path:string)=>{const r=await staffApi(user,path);expect(r.status).toBe(200);return r.json()};
  expect(JSON.stringify(await get("faculty","/api/staff/mentees"))).toContain("A001");
  expect((await staffApi("hod","/api/staff/mentees")).status).toBe(403);
  expect((await staffApi("student-a","/api/staff/history")).status).toBe(403);
  const id=await submit();for(let i=0;i<22;i++){db.connection.prepare("INSERT INTO booking_audit VALUES('alpha',?,'faculty',?,?,?)").run("review-"+i,id,"2026-01-01T00:00:00Z",JSON.stringify({action:"approve",reason:"Reviewed"}))}
  const first=await get("faculty","/api/staff/history?tab=decisions");expect(first.items).toHaveLength(20);
  const second=await get("faculty","/api/staff/history?tab=decisions&cursor="+encodeURIComponent(first.next));expect(second.items).toHaveLength(2);
  expect(new Set([...first.items,...second.items].map(r=>r.id)).size).toBe(22);expect((await get("hod","/api/staff/history?tab=decisions")).items).toHaveLength(0);
});
it("lets an HOD read their own seminar chain while other HODs cannot approve a missing step",async()=>{
 const input:WorkflowCommand={kind:"submit",key:crypto.randomUUID(),clubId:"club-a",venueId:"ana",date:addDays(todayIST(),8),start:10,end:12,eventName:"Engineering seminar",purpose:"Department research session",attendees:35,recruit:false};
 const {id}=await workflowCommand(db,account("hod"),env,input);
 expect((await workflowRead(db,account("hod"),env)).requests.some(b=>b.id===id)).toBe(true);
 await expect(decision(id,"hod")).rejects.toMatchObject({code:"PERMISSION"});
});
it("keeps individual student summaries private to an assigned faculty mentor",async()=>{
 db.connection.exec("INSERT INTO mentor_assignments VALUES('test-mentor','alpha','student-a','faculty','hod',CURRENT_DATE,NULL,'A001')");
 expect((await staffApi("faculty","/api/staff/mentee-record?id=student-a")).status).toBe(200);
 expect((await staffApi("faculty","/api/staff/mentee-record?id=student-b")).status).toBe(404);
 expect((await staffApi("hod","/api/staff/mentee-record?id=student-a")).status).toBe(404);
});

it("delivers booking handoffs only to assigned recipients, once across command and worker replay", async()=>{
  const {drainDeliveries}=await import("./data/targeted/outbox");
  const {noticePage}=await import("./services/accounts");
  const c=db.connection;
  c.exec("INSERT INTO workflow_staff VALUES('alpha','student-b','faculty','[\"CS\"]','[\"mech\"]','[]')");
  const id=await submit();
  const notices=async(user:string)=>(await noticePage(db,account(user),new URLSearchParams())).items.filter(n=>n.href==="/workflow/requests/"+id);
  await drainDeliveries(db,1);
  expect(await notices("faculty")).toHaveLength(1);
  expect(await notices("student-b")).toHaveLength(0);
  expect(await notices("hod")).toHaveLength(0);
  const command:WorkflowCommand={kind:"decide",key:crypto.randomUUID(),id,expectedRevision:1,stepId:"faculty",decision:"approve",reason:"Reviewed"};
  await workflowCommand(db,account("faculty"),env,command);
  await workflowCommand(db,account("faculty"),env,command);
  await drainDeliveries(db,1);
  c.prepare("UPDATE notification_outbox SET done=0 WHERE booking_request_id=?").run(id);
  await drainDeliveries(db,1);
  expect(await notices("hod")).toHaveLength(1);
  expect(await notices("lead-a")).toHaveLength(1);
  expect((await notices("lead-a"))[0].text).toMatch(/faculty approved.*hod/i);
  await decision(id,"hod","decline","Exam timetable conflict");
  await drainDeliveries(db,1);
  expect((await notices("faculty")).filter(n=>n.text.includes("Exam timetable conflict"))).toHaveLength(1);
  expect(await notices("wrong-resource")).toHaveLength(0);
  expect(await notices("hod")).toHaveLength(1);
});
it("reset restores both seminar routes and the auditorium in the isolated preview",async()=>{
  const {previewDatabase,resetPreview}=await import("./preview/fixtures");
  const preview=previewDatabase();
  try {
    const read=()=>preview.connection.prepare("SELECT v.name,c.steps FROM venue_resources v JOIN workflow_chains c ON v.college_id=c.college_id AND v.id=c.venue_id ORDER BY v.name").all().map(r=>[r.name,JSON.parse(String(r.steps)).map((s:{role:string})=>s.role)]);
    const two=["faculty","hod"],three=[...two,"resource-admin"];
    const expected=[["ANA Seminar Hall",two],["ECE Seminar Hall",three],["Main Auditorium",three],["Mech Seminar Hall",two]];
    expect(read()).toEqual(expected);
    preview.connection.exec("UPDATE workflow_chains SET steps='[]' WHERE venue_id='ana-seminar'");
    resetPreview(preview);
    expect(read()).toEqual(expected);
  }finally{preview.close();}
});

it.each(["expire","override"] as const)("sends %s only to earlier approvers and retains the terminal club notice",async(outcome)=>{
  const {drainDeliveries}=await import("./data/targeted/outbox");
  const {noticePage}=await import("./services/accounts");
  const id=await submit();
  await decision(id,"faculty");
  if(outcome==="expire"){
    vi.setSystemTime(Date.parse((await booking(id)).expiresAt)+1);
    try {await maintainWorkflow(db,account("faculty"),env);}
    finally {vi.useRealTimers();}
  }else{
    await decision(id,"hod");
    await decision(id,"resource-admin");
    await drainDeliveries(db);
    const count=await db.prepare("SELECT COUNT(*) AS n FROM system_notifications WHERE user_id='faculty'").first<{n:number}>();
    expect(count?.n).toBe(1);
    const b=await booking(id);
    await workflowCommand(db,account("resource-admin"),env,{kind:"block",key:crypto.randomUUID(),venueId:b.venueId,date:b.date,start:b.start,end:b.end,label:"Semester exam",reason:"Exam timetable changed",override:true,affected:[id+"@"+b.revision]});
  }
  // The worker uses server time to claim eligible jobs.
  if(outcome==="expire")vi.spyOn(Date,"now").mockReturnValue(Date.parse((await booking(id)).expiresAt)+1000);
  await drainDeliveries(db);
  const inbox=async(user:string)=>(await noticePage(db,account(user),new URLSearchParams())).items.filter(n=>n.href==="/workflow/requests/"+id);
  const terminal=outcome==="expire"?/expired/i:/overrid/i;
  expect((await inbox("faculty")).filter(n=>terminal.test(n.text))).toHaveLength(1);
  expect((await inbox("hod")).filter(n=>terminal.test(n.text))).toHaveLength(outcome==="override"?1:0);
  expect((await inbox("resource-admin")).filter(n=>terminal.test(n.text))).toHaveLength(outcome==="override"?1:0);
  expect((await inbox("wrong-resource")).filter(n=>terminal.test(n.text))).toHaveLength(0);
  expect((await inbox("lead-a")).filter(n=>terminal.test(n.text))).toHaveLength(1);
});

it("uses admin-created venues for leads and checks active reviewers before holding a slot",async()=>{
  const origin="https://campus.test";
  const call=(who:string,path:string,data?:object,token="")=>api(new Request(origin+path,{
    method:data?"POST":"GET",
    headers:{origin,"X-CampusEvent-CSRF":"same-origin","X-Campus-Admin-Session":token,
      "Idempotency-Key":crypto.randomUUID(),"Content-Type":"application/json",
      "oai-authenticated-user-id":who,"oai-authenticated-user-email":who+"@pilot.test"},
    body:data?JSON.stringify(data):undefined,
  }),env);
  const session=await call("super-admin","/api/admin/session",{});
  expect(session.status).toBe(200);
  const {token}=await session.json();
  const ids:string[]=[];
  for (let i=0;i<3;i++) {
    const response=await call("super-admin","/api/admin/console/resources",{
      action:"add-resource",name:"Configured Hall "+i,type:"Halls",capacity:90,department:"CS",
      opens:540,closes:1200,minimumMinutes:30,maximumMinutes:240,advanceMinutes:0,
      reason:"Test venue configuration",confirm:true,
    },token);
    expect(response.status,await response.clone().text()).toBe(200);
    ids.push((await response.json()).id);
  }
  const projected=await (await call("lead-a","/api/workflow")).json();
  expect(projected.venues.filter((v:{id:string})=>ids.includes(v.id))).toHaveLength(3);
  const venueId=ids[0];
  db.connection.prepare("UPDATE workflow_staff SET venues=? WHERE user_id='resource-admin'").run(JSON.stringify([venueId]));
  db.connection.prepare("UPDATE workflow_staff SET venues='[]' WHERE user_id IN ('faculty','hod')").run();
  const steps=[{id:"faculty",role:"faculty",label:"Faculty"},{id:"hod",role:"hod",label:"HOD"},{id:"resource-admin",role:"resource-admin",label:"Resource admin"}];
  const config=await call("super-admin","/api/workflow",{kind:"chain",key:crypto.randomUUID(),venueId,expectedVersion:0,steps},token);
  expect(config.status,await config.clone().text()).toBe(200);
  db.connection.prepare("UPDATE college_memberships SET active=0 WHERE user_id='hod'").run();
  await expect(submit(venueId)).rejects.toThrow(/Missing: HOD/);
  db.connection.prepare("UPDATE college_memberships SET active=1 WHERE user_id='hod'").run();
  const id=await submit(venueId);
  await expect(submit(venueId)).rejects.toMatchObject({code:"SLOT_CONFLICT"});
  for(const role of roles.slice(0,3))await decision(id,role);
  const {drainDeliveries}=await import("./data/targeted/outbox");
  const {noticePage}=await import("./services/accounts");
  await drainDeliveries(db);
  await drainDeliveries(db);
  const notices=async (who:string)=>(await noticePage(db,account(who),new URLSearchParams())).items.filter(n=>n.href==="/workflow/requests/"+id);
  for (const who of roles.slice(0,3)) {
    expect((await notices(who)).filter(n=>n.text.startsWith("Awaiting your approval"))).toHaveLength(1);
  }
  expect((await notices("lead-a")).filter(n=>n.text.startsWith("Faculty approved"))).toHaveLength(1);
  expect((await notices("lead-a")).filter(n=>n.text.startsWith("HOD approved"))).toHaveLength(1);
  expect((await notices("lead-a")).filter(n=>n.text.startsWith("Confirmed"))).toHaveLength(1);
  const confirmed=await booking(id);
  expect(confirmed.status).toBe("confirmed");
  expect(confirmed.eventId).toBeTruthy();
  expect((await availability(db,account("student-a"),venueId,confirmed.date)).blocks).toMatchObject([{kind:"booked",start:16,end:18}]);
});

it.each(["main","ana","mech"])("pins the selected faculty and configured handoffs for %s",async venueId=>{
  const {drainDeliveries}=await import("./data/targeted/outbox");
  const {noticePage}=await import("./services/accounts");
  const {studentVenues}=await import("./services/studentVenues");
  db.connection.prepare("INSERT INTO workflow_staff VALUES('alpha','student-b','faculty','[\"CS\"]','[]','[]')").run();
  if(venueId==="mech")db.connection.prepare("UPDATE workflow_chains SET steps=? WHERE venue_id='mech' AND college_id='alpha'").run(JSON.stringify([
    {id:"faculty",role:"faculty",label:"Faculty",position:0},{id:"hod",role:"hod",label:"HOD",position:1},
  ]));
  const date=addDays(todayIST(),5);
  const command:WorkflowCommand={kind:"submit",key:crypto.randomUUID(),clubId:"club-a",venueId,date,start:11,end:13,
    eventName:"Private team rehearsal",purpose:"Prepare for a student program.",attendees:20,recruit:false,facultyId:"student-b"};
  await expect(workflowCommand(db,account("lead-a"),env,{...command,facultyId:"resource-admin"})).rejects.toMatchObject({status:403});
  await expect(workflowCommand(db,account("student-a"),env,command)).rejects.toMatchObject({status:403});
  await expect(workflowCommand(db,account("lead-b"),env,command)).rejects.toMatchObject({status:403});
  const result=await workflowCommand(db,account("lead-a"),env,command);
  const id=result.id;
  expect((await workflowCommand(db,account("lead-a"),env,command)).id).toBe(id);
  const original=await booking(id);
  expect(original.assignedReviewer).toBe("student-b");
  expect(original.reviewAssignments?.faculty.id).toBe("student-b");
  const publicRead=(leadClub?:string,who="student-a")=>studentVenues(db,account(who),new URLSearchParams({venueId,date,...leadClub?{leadClub}:{}}));
  expect(JSON.stringify(await publicRead())).not.toMatch(/Private team rehearsal|student-b|Prepare for/);
  expect(JSON.stringify(await publicRead("club-a","lead-a"))).toContain("Private team rehearsal");
  expect(JSON.stringify(await publicRead("club-b","lead-b"))).not.toContain("Private team rehearsal");
  await expect(publicRead("club-a")).rejects.toMatchObject({status:403});
  await expect(publicRead("club-a","lead-b")).rejects.toMatchObject({status:403});
  await drainDeliveries(db);
  const notes=async(who:string)=>(await noticePage(db,account(who),new URLSearchParams())).items.filter(n=>n.href==="/workflow/requests/"+id);
  expect(await notes("student-b")).toHaveLength(1);
  expect(await notes("faculty")).toHaveLength(0);
  expect(await notes("resource-admin")).toHaveLength(0);
  await expect(decision(id,"faculty")).rejects.toMatchObject({status:403});
  await decision(id,"student-b");
  if(venueId!=="ana"){
    expect((await booking(id)).assignedReviewer).toBe("hod");
    await drainDeliveries(db);
    expect(await notes("hod")).toHaveLength(1);
    await expect(decision(id,"resource-admin")).rejects.toMatchObject({status:403});
    await decision(id,"hod");
  } else {
    expect((await notes("hod")).length).toBe(0);
  }
  if(venueId==="mech"){
    await drainDeliveries(db);
    expect(await notes("resource-admin")).toHaveLength(0);
  }else{
    expect((await booking(id)).assignedReviewer).toBe("resource-admin");
    await drainDeliveries(db);
    expect(await notes("resource-admin")).toHaveLength(1);
    await decision(id,"resource-admin");
  }
  expect((await booking(id)).status).toBe("confirmed");
  const draft=(await booking(id)).eventId;
  expect(draft).toBeTruthy();
  expect((await publicRead()).schedule?.blocks).toMatchObject([{kind:"booked",start:11,end:13}]);
  expect((await publicRead()).events).toEqual([]);
  await expect(workflowCommand(db,account("lead-a"),env,{...command,key:crypto.randomUUID()})).rejects.toMatchObject({code:"SLOT_CONFLICT"});
  const record=await db.prepare("SELECT count(*) n FROM events WHERE college_id='alpha' AND json_extract(data,'$.details.linkedBookingId')=?").bind(id).first();
  expect(record?.n).toBe(1);
});

it("saves eligible venue reviewers and routes Sahitya-style club requests through the assigned faculty and selected HOD",async()=>{
  db.connection.exec(`
    INSERT INTO workflow_staff VALUES('alpha','student-b','hod','["CS"]','[]','[]');
    INSERT INTO workflow_staff VALUES('alpha','lead-b','faculty','[]','[]','["club-a"]');
    INSERT INTO admin_club_state VALUES('alpha','club-a','verified','lead-b')
    ON CONFLICT(college_id,club_id) DO UPDATE SET coordinator=excluded.coordinator;
    DELETE FROM workflow_chains WHERE college_id='alpha' AND venue_id='main';`);
  const request:WorkflowCommand={kind:"submit",key:crypto.randomUUID(),clubId:"club-a",venueId:"main",
    date:addDays(todayIST(),9),start:10,end:12,attendees:20,eventName:"Student workshop",purpose:"A workshop for our college students",recruit:false,facultyId:"lead-b"};
  await expect(workflowCommand(db,account("lead-a"),env,request)).rejects.toMatchObject({code:"CONFIGURATION"});
  const steps=[
    {id:"faculty",position:0,role:"faculty",label:"Faculty"},
    {id:"hod",position:1,role:"hod",label:"HOD",reviewerId:"student-b"},
  ] as const;
  const config:WorkflowCommand={kind:"chain",key:crypto.randomUUID(),venueId:"main",expectedVersion:0,steps:[...steps]};
  await expect(workflowCommand(db,account("super-admin"),env,{...config,steps:[steps[0],{...steps[1],reviewerId:"student-a"}]})).rejects.toMatchObject({code:"CONFIGURATION"});
  await expect(workflowCommand(db,account("lead-a"),env,config)).rejects.toMatchObject({code:"PERMISSION"});
  await workflowCommand(db,account("super-admin"),env,config);
  expect((await workflowRead(db,account("super-admin"),env)).venues.find(venue=>venue.id==="main")?.steps).toEqual(steps);
  await expect(workflowCommand(db,account("lead-a"),env,{...request,facultyId:"faculty"})).rejects.toMatchObject({code:"PERMISSION"});
  const {id}=await workflowCommand(db,account("lead-a"),env,request);
  expect((await booking(id)).assignedReviewer).toBe("lead-b");
  await decision(id,"lead-b");
  expect((await booking(id)).assignedReviewer).toBe("student-b");
  await expect(decision(id,"hod")).rejects.toMatchObject({code:"WRONG_STEP"});
  await decision(id,"student-b");
  expect((await booking(id)).status).toBe("confirmed");
  expect((await workflowRead(db,account("lead-a"),env,"",id)).audit.filter(entry=>entry.action==="approve").map(entry=>entry.actorId).sort())
    .toEqual(["lead-b","student-b"]);
  expect((await availability(db,account("student-a"),"main",request.date)).blocks).toMatchObject([{kind:"booked",start:10,end:12}]);
});

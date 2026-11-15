import {AppError} from "../../src/lib/errors";
import {reconcileBookingEvents as reconcileDomain} from "../../src/services/bookingEvents/domain";
import type { Account,Database,Env,Statement } from "../types";
import { loadSnapshot,commit,priorMutation,stateDiff } from "../db/snapshot";
import { HttpError,assert } from "../http/errors";
import { applyWorkflow,maintain,projectWorkflow,WorkflowError,type Actor,type WorkflowState,type WorkflowCommand,type WorkflowBooking } from "../../src/services/workflow/engine";
import type { ApprovalStep } from "../../src/services/contracts/staff";
function reconcileBookingEvents(...args:Parameters<typeof reconcileDomain>){try{return reconcileDomain(...args);}catch(e){if(e instanceof AppError)throw new HttpError(e.code==="CONFLICT"?409:400,e.code,e.message);throw e;}}
async function read(db:Database,account:Account,env:Env){
  const snapshot=await loadSnapshot(db,account,Date.now()),col=account.collegeId;
  const names=["workflow_staff","workflow_chains","booking_requests","resource_blocks","booking_audit","booking_notices"];
  const rows=await db.batch(names.map(n=>db.prepare("SELECT * FROM "+n+" WHERE college_id=?"+(["booking_audit","booking_notices"].includes(n)?" ORDER BY created_at,id":"")).bind(col)));
  const staff:Actor[]=[];
  for(const r of rows[0].results){const user=snapshot.directory.users.find(u=>u.id===r.user_id);if(user)staff.push({id:user.id,name:user.name,collegeId:col,role:String(r.role) as Actor["role"],clubIds:JSON.parse(String(r.clubs)),departments:JSON.parse(String(r.departments)),venueIds:JSON.parse(String(r.venues))});}
  const leads=snapshot.directory.memberships.filter(m=>m.userId===account.id&&m.role==="lead").map(m=>m.clubId);
  const actor=staff.find(a=>a.id===account.id)??{id:account.id,name:account.name,collegeId:col,role:leads.length?"lead" as const:"student" as const,clubIds:leads,departments:[],venueIds:[]};
  const ttl=Number(env.HOLD_TTL_MINUTES||120);
  assert(Number.isFinite(ttl)&&ttl>=1&&ttl<=10080,503,"CONFIGURATION","Hold lifetime is invalid.");
  let reminders:number[];try{reminders=JSON.parse(env.BOOKING_REMINDER_MINUTES||JSON.stringify([60,15].filter(n=>n<=ttl)));}catch{throw new HttpError(503,"CONFIGURATION","Reminder thresholds are invalid.");}
  assert(Array.isArray(reminders)&&reminders.every(n=>Number.isInteger(n)&&n>0&&n<=ttl)&&new Set(reminders).size===reminders.length,503,"CONFIGURATION","Reminder thresholds are invalid.");
  const s:WorkflowState={schemaVersion:1,collegeId:col,revision:snapshot.revision,ttlMinutes:ttl,reminderMinutes:reminders,reviewers:staff,venues:snapshot.venues.map(v=>{const row=rows[1].results.find(r=>r.venue_id===v.id);return{id:v.id,name:v.name,capacity:v.capacity,department:String((v as unknown as {department?:string}).department||"unassigned"),version:Number(row?.version||0),steps:row?JSON.parse(String(row.steps)) as ApprovalStep[]:[],hours:{opens:v.opens,closes:v.closes,increment:v.increment}};}),requests:[],blocks:rows[3].results.map(r=>JSON.parse(String(r.data))),audit:rows[4].results.map(r=>JSON.parse(String(r.data))),notices:rows[5].results.map(r=>JSON.parse(String(r.data))),receipts:{}};
  s.requests=rows[2].results.map(r=>{
    const b=JSON.parse(String(r.data)),v=s.venues.find(v=>v.id===r.venue_id),club=snapshot.directory.memberships.filter(m=>m.userId===r.user_id&&m.role==="lead");
    const clubId=b.clubId??(club.length===1?club[0].clubId:"");
    return {...b,id:String(r.id),venueId:String(r.venue_id),date:String(r.date),start:Number(r.start_minutes)/60,end:Number(r.end_minutes)/60,status:String(r.status),expiresAt:String(r.expires_at),ownerId:String(r.user_id),clubId,clubName:snapshot.directory.clubs.find(c=>c.id===clubId)?.name??"Unassigned legacy request",department:b.department??v?.department??"unassigned",purpose:b.purpose??"Legacy hold · operator must verify club and purpose",attendees:b.attendees??0,revision:b.revision??1,chainVersion:b.chainVersion||v?.version||0,chain:b.chainVersion?b.chain:structuredClone(v?.steps??[]),step:b.step??0} as WorkflowBooking;
  });
  return {s,actor,snapshot,legacy:rows[2].results.filter(r=>r.status==="pending"&&!JSON.parse(String(r.data)).chainVersion&&s.venues.some(v=>v.id===r.venue_id&&v.version>0)).map(r=>String(r.id))};
}
function writes(db:Database,before:WorkflowState,after:WorkflowState,legacy:string[]):Statement[]{
  const col=after.collegeId,out:Statement[]=[];
  for(const b of after.requests)if(legacy.includes(b.id)||JSON.stringify(b)!==JSON.stringify(before.requests.find(x=>x.id===b.id)))out.push(db.prepare("INSERT INTO booking_requests(college_id,id,user_id,venue_id,date,start_minutes,end_minutes,status,expires_at,data) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(college_id,id) DO UPDATE SET status=excluded.status,expires_at=excluded.expires_at,data=excluded.data,start_minutes=excluded.start_minutes,end_minutes=excluded.end_minutes,date=excluded.date,venue_id=excluded.venue_id").bind(col,b.id,b.ownerId,b.venueId,b.date,b.start*60,b.end*60,b.status,b.expiresAt,JSON.stringify(b)));
  for(const b of after.blocks)if(!before.blocks.some(x=>x.id===b.id))out.push(db.prepare("INSERT INTO resource_blocks(college_id,id,venue_id,date,start_minutes,end_minutes,data) VALUES(?,?,?,?,?,?,?)").bind(col,b.id,b.venueId,b.date,b.start*60,b.end*60,JSON.stringify(b)));
  for(const e of after.audit)if(!before.audit.some(x=>x.id===e.id))out.push(db.prepare("INSERT INTO booking_audit(college_id,id,actor_id,request_id,created_at,data) VALUES(?,?,?,?,?,?)").bind(col,e.id,e.actorId,e.requestId,e.occurredAt,JSON.stringify(e)));
  for(const n of after.notices)if(!before.notices.some(x=>x.id===n.id))out.push(db.prepare("INSERT INTO booking_notices(college_id,id,club_id,request_id,created_at,data) VALUES(?,?,?,?,?,?)").bind(col,n.id,n.clubId,n.requestId,n.createdAt,JSON.stringify(n)));
  for(const v of after.venues)if(JSON.stringify(v.steps)!==JSON.stringify(before.venues.find(x=>x.id===v.id)?.steps))out.push(db.prepare("INSERT INTO workflow_chains(college_id,venue_id,version,steps) VALUES(?,?,?,?) ON CONFLICT(college_id,venue_id) DO UPDATE SET version=excluded.version,steps=excluded.steps").bind(col,v.id,v.version,JSON.stringify(v.steps)));
  return out;
}
const conflict=(e:unknown)=>e instanceof Error&&/REVISION_CONFLICT|UNIQUE constraint failed: mutations/.test(e.message);
export async function maintainWorkflow(db:Database,account:Account,env:Env){
  for(let i=0;i<5;i++){const {s,snapshot,legacy}=await read(db,account,env),next=structuredClone(s);
    for(const id of legacy){const b=next.requests.find(b=>b.id===id)!;next.audit.push({id:crypto.randomUUID(),actorId:b.ownerId,actorName:snapshot.directory.users.find(u=>u.id===b.ownerId)?.name,role:"legacy-requester",requestId:id,action:"import",previousState:b.status,newState:b.status,occurredAt:b.createdAt,reason:"Existing hold preserved. Club details require operator verification before approval."});}
    maintain(next,Date.now());const community=structuredClone(snapshot.state);reconcileBookingEvents(next,community,snapshot.directory,Date.now());const changes=[...writes(db,s,next,legacy),...stateDiff(db,snapshot,community)];if(!changes.length)return;
    try{await commit(db,snapshot,account,crypto.randomUUID(),"workflow-maintenance",{},changes,"workflow-maintenance");return;}catch(e){if(conflict(e))continue;throw e;}
  }throw new HttpError(409,"REVISION_CONFLICT","Maintenance was interrupted; retry.");
}
export async function workflowRead(db:Database,account:Account,env:Env){await maintainWorkflow(db,account,env);const{s,actor}=await read(db,account,env);return projectWorkflow(s,actor,Date.now());}
export async function workflowCommand(db:Database,account:Account,env:Env,input:WorkflowCommand){
  // Reject injected ownership/status/college fields instead of trusting structural TS types.
  const allowed:Record<string,string[]>={submit:["clubId","venueId","eventName","purpose","attendees","date","start","end","recruit"],decide:["id","expectedRevision","stepId","decision","reason"],cancel:["id","expectedRevision","reason"],block:["venueId","date","start","end","label","reason","override","affected"],chain:["venueId","expectedVersion","steps"]};
  assert(input&&typeof input==="object"&&!Array.isArray(input)&&Object.hasOwn(allowed,input.kind)&&Object.keys(input).every(k=>["key","kind",...allowed[input.kind]].includes(k)),400,"VALIDATION","Identity, permissions, timestamps and booking state are assigned by the server.");
  assert(typeof input.key==="string"&&/^[\w-]{8,100}$/.test(input.key),400,"VALIDATION","Use a stable workflow request key.");
  await maintainWorkflow(db,account,env);
  const fingerprint=JSON.stringify(input);
  for(let i=0;i<5;i++){
    const {s,actor,snapshot,legacy}=await read(db,account,env);
    // Recheck access before a receipt replay; a revoked identity cannot retrieve old results.
    projectWorkflow(s,actor,Date.now());
    const prior=await priorMutation(db,account,input.key,fingerprint);
    if(prior)return {...prior.result,view:projectWorkflow(s,actor,Date.now())};
    const next=structuredClone(s);
    try{
      const id=applyWorkflow(next,actor,input,Date.now());
      for(const b of next.requests)b.clubName=snapshot.directory.clubs.find(c=>c.id===b.clubId)?.name??b.clubName;
      const community=structuredClone(snapshot.state);reconcileBookingEvents(next,community,snapshot.directory,Date.now());
      await commit(db,snapshot,account,input.key,fingerprint,{id},[...writes(db,s,next,legacy),...stateDiff(db,snapshot,community)],"workflow-"+input.kind);
      return {id,view:projectWorkflow(next,actor,Date.now())};
    }catch(e){if(conflict(e))continue;if(e instanceof WorkflowError)throw new HttpError(e.status,e.code,e.message);if(e instanceof Error&&/SLOT_CONFLICT/.test(e.message))throw new HttpError(409,"SLOT_CONFLICT","Availability changed. Review the latest calendar.");throw e;}
  }throw new HttpError(409,"REVISION_CONFLICT","Another request changed the record. Refresh before retrying.");
}
/** May be called by a configured Worker scheduled event; logical expiry also holds without it. */
export async function sweepColleges(db:Database,env:Env){
  const rows=await db.prepare("SELECT u.id,u.email,u.name,m.college_id,c.name college_name,m.year FROM users u JOIN college_memberships m ON m.user_id=u.id AND m.active=1 JOIN colleges c ON c.id=m.college_id GROUP BY m.college_id").all();
  for(const r of rows.results)await maintainWorkflow(db,{id:String(r.id),email:String(r.email),name:String(r.name),collegeId:String(r.college_id),collegeName:String(r.college_name),year:Number(r.year),pilot:false},env);
}

import type { ApprovalStep, AuditEntry, DecisionRequest, ServiceErrorCode, StaffRole } from "../contracts/staff";
import { bookingWindow, dateError, hoursFor, todayIST } from "../../features/bookings/bookingCalendar";
export type BookingStatus = "pending" | "confirmed" | "declined" | "expired" | "cancelled" | "overridden";
export interface Actor { id:string; name:string; collegeId:string; role:StaffRole|"lead"|"student"|"system"; clubIds:string[]; departments:string[]; venueIds:string[] }
export interface WorkflowVenue { id:string; name:string; department:string; capacity:number; version:number; steps:ApprovalStep[]; hours?:{opens:number;closes:number;increment:number} }
export interface WorkflowBooking {
  bookFor?:"club"|"department";
  assignedReviewer?:string;
  reviewAssignments?:Record<string,{id:string;name:string}>;
  requestedStepId?:string;
  requestedByStaff?:boolean;
  eventId?:string;
  eventDraftDeleted?:boolean;
  reminderMinutes?:number[];
  id:string; venueId:string; eventName:string; purpose:string; attendees:number; clubId:string; clubName:string; department:string; ownerId:string;
  date:string; start:number; end:number; recruit:boolean; status:BookingStatus; createdAt:string; expiresAt:string;
  revision:number; chainVersion:number; chain:ApprovalStep[]; step:number;
}
export interface Period { id:string; venueId:string; date:string; start:number; end:number; label:string; reason:string }
export interface WorkflowAudit extends AuditEntry { actorName?:string; role:string; previousState:string; newState:string }
export interface Notice { userId?:string; id:string; requestId:string; clubId:string; message:string; createdAt:string }
export interface WorkflowState {
  schemaVersion:1; collegeId:string; revision:number; ttlMinutes:number; reminderMinutes:number[];
  venues:WorkflowVenue[]; reviewers:Actor[]; requests:WorkflowBooking[]; blocks:Period[]; audit:WorkflowAudit[]; notices:Notice[];
  clubCoordinators?: Record<string,string>;
  receipts:Record<string,{fingerprint:string;resultId:string}>;
}
export type WorkflowCommand =
 | {kind:"submit"; bookFor?:"club"|"department"; facultyId?:string; key:string; clubId:string; venueId:string; eventName:string; purpose:string; attendees:number; date:string; start:number; end:number; recruit:boolean}
 | ({kind:"decide"; key:string} & Omit<DecisionRequest,"bookingId"|"idempotencyKey"> & {id:string})
 | {kind:"cancel"; key:string; id:string; expectedRevision:number; reason:string}
 | {kind:"block"; key:string; venueId:string; date:string; start:number; end:number; label:string; reason:string; override:boolean; affected:string[]}
 | {kind:"chain"; key:string; venueId:string; expectedVersion:number; steps:ApprovalStep[]};
export type WorkflowErrorCode=ServiceErrorCode|"IDEMPOTENCY_CONFLICT"|"TERMINAL"|"CONFIGURATION"|"STORAGE_CORRUPT";
export class WorkflowError extends Error {
  constructor(readonly code:WorkflowErrorCode,message:string,readonly status=409){super(message);this.name="WorkflowError";}
}
export function requireWorkflow(ok:unknown,code:WorkflowErrorCode,message:string,status=409):asserts ok{if(!ok)throw new WorkflowError(code,message,status);}
export const live = (b:WorkflowBooking,now:number) => b.status==="confirmed" || (b.status==="pending"&&Date.parse(b.expiresAt)>now);
export const overlaps = (a:{start:number;end:number},b:{start:number;end:number})=>a.start<b.end&&a.end>b.start;
export function scope(a:Actor,b:Pick<WorkflowBooking,"clubId"|"department"|"venueId"> & Partial<Pick<WorkflowBooking,"chain"|"reviewAssignments">>){
  if(a.role==="super-admin"||a.role==="system")return true;
  if(a.role==="lead")return a.clubIds.includes(b.clubId);
  if(a.role==="hod"&&b.chain&&!b.chain.some(s=>s.role==="hod"))return false;
  if(a.role==="resource-admin")return a.venueIds.includes(b.venueId);
  const facultyStep=b.clubId && b.chain?.find(step=>step.role==="faculty");
  const recordedFaculty=facultyStep ? b.reviewAssignments?.[facultyStep.id] : undefined;
  if(a.role==="faculty" && recordedFaculty)
    return recordedFaculty.id===a.id && (!a.venueIds.length || a.venueIds.includes(b.venueId));
  return ["faculty","hod"].includes(a.role)&&(a.departments.includes(b.department)||(a.role==="faculty"&&a.clubIds.includes(b.clubId)))&&(!a.venueIds.length||a.venueIds.includes(b.venueId));
}
function audit(s:WorkflowState,a:Actor,id:string,action:string,previousState:string,newState:string,reason:string,now:number) {
  s.audit.push({id:crypto.randomUUID(),actorId:a.id,actorName:a.name,role:a.role,occurredAt:new Date(now).toISOString(),action,reason,requestId:id,previousState,newState});
}
function notify(s:WorkflowState,b:WorkflowBooking,message:string,now:number,id:string=crypto.randomUUID()){
  if(!s.notices.some(n=>n.id===id))s.notices.push({id,clubId:b.clubId,requestId:b.id,message,createdAt:new Date(now).toISOString()});
}
export function cancelWorkflowBooking(s:WorkflowState,a:Actor,b:WorkflowBooking,reason:string,now:number){
  const old=b.status;b.status="cancelled";b.revision++;audit(s,a,b.id,"cancel",old,b.status,reason,now);notify(s,b,"Booking cancelled · "+b.eventName,now);
}
export function overrideBooking(s:WorkflowState,a:Actor,b:WorkflowBooking,reason:string,now:number){
 const old=b.status;b.status="overridden";b.revision++;
 audit(s,a,b.id,"override",old,b.status,reason,now);
 notify(s,b,`Priority override · ${b.eventName}: ${reason}`,now);
}
export function maintain(s:WorkflowState,now:number) {
  const system:Actor={id:"system",name:"System",collegeId:s.collegeId,role:"system",clubIds:[],departments:[],venueIds:[]};
  for(const b of s.requests)if(b.status==="pending"){
    for(const minutes of b.reminderMinutes??s.reminderMinutes)if(Date.parse(b.expiresAt)-now<=minutes*60000)notify(s,b,`Reminder · ${b.eventName}: hold expires within ${minutes} minutes`,Date.parse(b.expiresAt)-minutes*60000,`reminder:${b.id}:${minutes}`);
    if(Date.parse(b.expiresAt)<=now){b.status="expired";b.revision++;audit(s,system,b.id,"expire","pending","expired","Hold deadline passed",now);notify(s,b,"Hold expired · "+b.eventName,now);}
  }
}
export function bookingReviewers(reviewers: Actor[], venue: WorkflowVenue, clubId: string, role: ApprovalStep["role"], ownerId = "") {
  return reviewers.filter(a=>a.role===role && a.id!==ownerId &&
    scope(a,{venueId:venue.id,department:venue.department,clubId}))
    .sort((a,b)=>Number(b.clubIds.includes(clubId))-Number(a.clubIds.includes(clubId)) ||
      (a.id<b.id?-1:a.id>b.id?1:0));
}
export function bookingStepReviewers(reviewers: Actor[], venue: WorkflowVenue, clubId: string, step: ApprovalStep, ownerId="", coordinatorId?:string) {
  const assigned=step.role==="faculty" && coordinatorId ? coordinatorId : step.reviewerId;
  return bookingReviewers(reviewers,venue,clubId,step.role,ownerId).filter(person=>!assigned || person.id===assigned);
}
export function missingBookingReviewers(reviewers: Actor[], venue: WorkflowVenue, clubId: string, ownerId="", coordinatorId?:string) {
  return venue.steps.length ? venue.steps.filter(step=>!bookingStepReviewers(reviewers,venue,clubId,step,ownerId,coordinatorId).length &&
    !(step.role==="faculty" && !step.reviewerId && !clubId && reviewers.some(person=>person.role==="faculty" && person.clubIds.some(id=>
      scope(person,{venueId:venue.id,department:venue.department,clubId:id}))))).map(step=>step.label)
    : ["approval chain"];
}
export const bookingRouteWarning = (missing: string[]) =>
  "This venue’s approval route is not fully set up yet. Missing: " + missing.join(", ") + ".";
export function validateChain(s:WorkflowState,v:WorkflowVenue,steps:ApprovalStep[],clubId=""){
  requireWorkflow(steps.length>=2&&steps.length<=3&&steps[0]?.role==="faculty"&&(steps.at(-1)?.role==="resource-admin"||(steps.length===2&&steps[1].role==="hod"))&&new Set(steps.map(x=>x.role)).size===steps.length&&steps.every(x=>["faculty","hod","resource-admin"].includes(x.role)),"VALIDATION","Use Faculty, then HOD or Resource admin. Resource admin can follow HOD.",400);
  requireWorkflow(new Set(steps.map(x=>x.id)).size===steps.length&&steps.every(x=>/^[\w-]{1,80}$/.test(x.id)&&x.label.trim().length>0&&x.label.length<=80),"VALIDATION","Every step needs a unique ID and a label.",400);
  requireWorkflow(steps.every(step=>step.reviewerId===undefined || (typeof step.reviewerId==="string" && step.reviewerId.trim().length>0 && step.reviewerId.length<=160)),
    "VALIDATION","Choose an eligible reviewer for each assigned step.",400);
  const missing = missingBookingReviewers(s.reviewers,{...v,steps},clubId,"",s.clubCoordinators?.[clubId]);
  requireWorkflow(!missing.length,"CONFIGURATION",bookingRouteWarning(missing),503);
}
function validPeriod(_s:WorkflowState,v:WorkflowVenue,input:{date:string;start:number;end:number},now:number){
  const h=v.hours??hoursFor(v.id),issue=dateError(input.date,now);
  requireWorkflow(!issue,"VALIDATION",issue??"",400);
  requireWorkflow(Number.isFinite(input.start)&&Number.isFinite(input.end)&&input.start>=h.opens&&input.end<=h.closes&&input.end>input.start&&Number.isInteger((input.start-h.opens)/h.increment)&&Number.isInteger((input.end-h.opens)/h.increment),"VALIDATION","Choose aligned times within the venue’s opening hours.",400);
  const current=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const num=(type:string)=>Number(current.find(p=>p.type===type)?.value);
  requireWorkflow(input.date!==todayIST(now)||input.start>=num("hour")+num("minute")/60+num("second")/3600,"VALIDATION","The start time has already passed.",400);
}
export function applyWorkflow(s:WorkflowState,a:Actor,c:WorkflowCommand,now:number):string {
  requireWorkflow(s.collegeId===a.collegeId,"PERMISSION","This request belongs to another college.",403);
  requireWorkflow(typeof c.key==="string"&&/^[\w-]{8,100}$/.test(c.key),"VALIDATION","Use a stable request key.",400);
  const receiptKey=a.id+":"+c.key, fingerprint=JSON.stringify(c),receipt=s.receipts[receiptKey];
  if(receipt){requireWorkflow(receipt.fingerprint===fingerprint,"IDEMPOTENCY_CONFLICT","This retry key was used for different input.");return receipt.resultId;}
  const strings:Record<string,string[]>={submit:["clubId","venueId","eventName","purpose","date"],decide:["id","stepId","decision","reason"],cancel:["id","reason"],block:["venueId","date","label","reason"],chain:["venueId"]};
  requireWorkflow(strings[c.kind]?.every(k=>typeof (c as unknown as Record<string,unknown>)[k]==="string"),"VALIDATION","Booking fields are invalid.",400);
  if(c.kind==="block")requireWorkflow(Array.isArray(c.affected)&&c.affected.every(x=>typeof x==="string")&&typeof c.override==="boolean","VALIDATION","Review the affected booking list.",400);
  if(c.kind==="chain")requireWorkflow(Array.isArray(c.steps)&&c.steps.every(x=>x&&typeof x.id==="string"&&typeof x.label==="string"),"VALIDATION","Enter valid approval steps.",400);
  let resultId="";
  if(c.kind==="submit"){
    requireWorkflow((a.clubIds.includes(c.clubId)&&a.role==="lead") || a.role==="faculty" || a.role==="hod","PERMISSION","Only this club’s assigned lead can request a venue.",403);
    const v=s.venues.find(v=>v.id===c.venueId);requireWorkflow(v,"NOT_FOUND","Venue not available.",404);
    requireWorkflow(c.bookFor===undefined||c.bookFor==="club"||c.bookFor==="department","VALIDATION","Choose a booking type.",400);
    if(c.bookFor==="department")requireWorkflow(["faculty","hod"].includes(a.role)&&a.departments.includes(v.department)&&c.clubId==="","PERMISSION","Choose your assigned department.",403);
    else requireWorkflow(Boolean(c.clubId),"VALIDATION","Choose a verified club.",400);
    requireWorkflow(v.steps.length>0,"CONFIGURATION",bookingRouteWarning(["approval chain"]),503);
    validateChain(s,v,v.steps,c.clubId);validPeriod(s,v,c,now);
    requireWorkflow(typeof c.eventName==="string"&&c.eventName.trim().length>=3&&c.eventName.length<=100&&typeof c.purpose==="string"&&c.purpose.trim().length>=10&&c.purpose.length<=600&&Number.isInteger(c.attendees)&&c.attendees>0&&c.attendees<=v.capacity,"VALIDATION","Enter an event name, a purpose (10–600 characters) and attendees within venue capacity.",400);
    const occupied = [
      ...s.requests.filter(b=>b.venueId===v.id && b.date===c.date && live(b,now)),
      ...s.blocks.filter(b=>b.venueId===v.id && b.date===c.date),
    ];
    if (occupied.some(b=>overlaps(b,c))) {
      const hours = v.hours ?? hoursFor(v.id);
      const duration = c.end - c.start;
      let suggestion = "Use Find next available date on the calendar.";
      for (let start=c.start+hours.increment; start+duration<=hours.closes; start+=hours.increment) {
        if (!occupied.some(b=>overlaps(b,{start,end:start+duration}))) {
          const minutes=Math.round(start*60);
          suggestion="Next free start: "+Math.floor(minutes/60)+":"+String(minutes%60).padStart(2,"0")+" IST. Check availability before requesting.";
          break;
        }
      }
      throw new WorkflowError("SLOT_CONFLICT","This time is held, confirmed or blocked. "+suggestion);
    }
    const id=crypto.randomUUID(),b:WorkflowBooking={...c,id,ownerId:a.id,clubName:c.bookFor==="department"?v.department+" department":c.clubId,department:v.department,eventName:c.eventName.trim(),purpose:c.purpose.trim(),status:"pending",createdAt:new Date(now).toISOString(),expiresAt:new Date(now+s.ttlMinutes*60000).toISOString(),revision:1,chainVersion:v.version,chain:structuredClone(v.steps),step:0};
    if (c.facultyId!==undefined)
      requireWorkflow(a.role==="lead" && typeof c.facultyId==="string" && c.facultyId.length>0 &&
        c.facultyId.length<=160,"VALIDATION","Choose an authorized faculty coordinator.",400);
    if (a.role==="lead" && (c.facultyId!==undefined || s.clubCoordinators?.[c.clubId] || b.chain.some(step=>step.reviewerId))) {
      const assignments:NonNullable<WorkflowBooking["reviewAssignments"]>={};
      for (const step of b.chain) {
        const eligible=bookingStepReviewers(s.reviewers,v,c.clubId,step,a.id,s.clubCoordinators?.[c.clubId]);
        const selected=step.role==="faculty" && c.facultyId ? eligible.find(person=>person.id===c.facultyId) : eligible[0];
        requireWorkflow(selected,step.role==="faculty"?"PERMISSION":"CONFIGURATION",
          step.role==="faculty"?"Choose an active faculty coordinator assigned to this club or venue department.":bookingRouteWarning([step.label]),
          step.role==="faculty"?403:503);
        assignments[step.id]={id:selected.id,name:selected.name};
      }
      b.reviewAssignments=assignments;
      b.assignedReviewer=assignments[b.chain[0].id].id;
    }
    if(a.role==="faculty"||a.role==="hod"){requireWorkflow(scope(a,{venueId:v.id,department:v.department,clubId:c.clubId}),"PERMISSION","Venue outside your assignment.",403);b.requestedByStaff=true;b.requestedStepId=b.chain.find(step=>step.role===a.role)?.id;if(b.requestedStepId){audit(s,a,b.id,"requested by","unreviewed",b.requestedStepId,"Requester holds this step",now);if(b.chain[0].id===b.requestedStepId)b.step++;}}
    s.requests.push(b);audit(s,a,id,"submit","none","pending","Venue request submitted",now);resultId=id;
  } else if(c.kind==="chain"){
    requireWorkflow(a.role==="super-admin","PERMISSION","Only the assigned super admin can edit chains.",403);
    const v=s.venues.find(v=>v.id===c.venueId);requireWorkflow(v,"NOT_FOUND","Venue not available.",404);
    requireWorkflow(c.expectedVersion===v.version,"REVISION_CONFLICT","The chain changed in another tab. Review the latest version.");
    validateChain(s,v,c.steps);const previous=JSON.stringify(v.steps);v.steps=structuredClone(c.steps).map((x,i)=>({...x,position:i}));v.version++;
    audit(s,a,v.id,"chain",previous,JSON.stringify(v.steps),"Applies to new requests only",now);resultId=v.id;
  } else if(c.kind==="block"){
    const v=s.venues.find(v=>v.id===c.venueId);requireWorkflow(v,"NOT_FOUND","Venue not available.",404);
    requireWorkflow(a.role==="resource-admin"&&a.venueIds.includes(v.id),"PERMISSION","You are not assigned to this venue.",403);
    validPeriod(s,v,c,now);
    requireWorkflow(c.reason.trim().length>=5&&c.reason.length<=600&&c.label.trim().length>=3&&c.label.length<=100,"VALIDATION","Enter a label and a reason (at least 5 characters).",400);
    requireWorkflow(!s.blocks.some(b=>b.venueId===v.id&&b.date===c.date&&overlaps(b,c)),"SLOT_CONFLICT","An existing block overlaps this period.");
    const affected=s.requests.filter(b=>b.venueId===v.id&&b.date===c.date&&live(b,now)&&overlaps(b,c));
    requireWorkflow(!affected.length||c.override,"SLOT_CONFLICT","Review the affected bookings and confirm a priority override.");
    requireWorkflow(JSON.stringify(affected.map(b=>b.id+"@"+b.revision).sort())===JSON.stringify([...c.affected].sort()),"REVISION_CONFLICT","Affected bookings changed. Review them again before confirming.");
    for(const b of affected) overrideBooking(s,a,b,c.reason,now);
    const id=crypto.randomUUID();s.blocks.push({...c,id});audit(s,a,id,"block","free","blocked",c.reason,now);resultId=id;
  } else {
    const b=s.requests.find(b=>b.id===c.id);requireWorkflow(b,"NOT_FOUND","Booking not available.",404);
    requireWorkflow(scope(a,b),"PERMISSION","This booking is outside your assignment.",403);
    requireWorkflow(b.status!=="expired","EXPIRED","The hold expired. The latest record has been refreshed.");
    requireWorkflow(b.revision===c.expectedRevision,"REVISION_CONFLICT","Another reviewer changed this request. Review the refreshed record.");
    requireWorkflow(c.reason.length<=600,"VALIDATION","Keep the reason under 600 characters.",400);
    if(c.kind==="cancel"){
      requireWorkflow(a.role==="lead"&&a.clubIds.includes(b.clubId),"PERMISSION","Only the requesting club lead can cancel.",403);
      requireWorkflow(["pending","confirmed"].includes(b.status),"TERMINAL","This request has already ended.");
      cancelWorkflowBooking(s,a,b,c.reason||"Cancelled by club lead",now);
    } else {
      requireWorkflow(b.status==="pending"&&Date.parse(b.expiresAt)>now,"TERMINAL","This request is no longer awaiting a decision.");
      requireWorkflow((b.clubId||b.bookFor==="department")&&b.attendees>0&&!b.purpose.startsWith("Legacy hold"),"CONFIGURATION","An operator must verify the legacy club, purpose and attendance before approval.",503);
      requireWorkflow(b.ownerId!==a.id,"PERMISSION","You cannot decide your own request.",403);
      const step=b.chain[b.step];
      requireWorkflow(step&&step.id===c.stepId&&step.role===a.role&&(!b.assignedReviewer||b.assignedReviewer===a.id),"WRONG_STEP","This request is not at your approval step.",403);
      requireWorkflow(c.decision==="approve"||c.decision==="decline","VALIDATION","Choose Approve or Decline.",400);
      requireWorkflow(c.decision!=="decline"||c.reason.trim().length>=5,"VALIDATION","Enter a decline reason of at least 5 characters.",400);
      const previous="pending:"+step.label;
      if(c.decision==="decline"){b.status="declined";notify(s,b,`Declined · ${b.eventName}: ${c.reason}`,now);}
      else {
        delete b.assignedReviewer;
        b.step++;
        if(b.requestedStepId && b.chain[b.step]?.id===b.requestedStepId)b.step++;
        if(b.step===b.chain.length){b.status="confirmed";notify(s,b,"Confirmed · "+b.eventName,now);}
        else if(b.reviewAssignments) b.assignedReviewer=b.reviewAssignments[b.chain[b.step].id]?.id;
      }
      b.revision++;audit(s,a,b.id,c.decision,previous,b.status==="pending"?"pending:"+b.chain[b.step].label:b.status,c.reason||"Approved after review",now);
    }
    resultId=b.id;
  }
  s.revision++;s.receipts[receiptKey]={fingerprint,resultId};return resultId;
}
export function projectWorkflow(s:WorkflowState,a:Actor,now:number){
  requireWorkflow(a.collegeId===s.collegeId&&a.role!=="student"&&a.role!=="department-reviewer","PERMISSION","A server-assigned booking role is required.",403);
  const requests=s.requests.filter(b=>scope(a,b)||(["faculty","hod"].includes(a.role)&&b.ownerId===a.id)),ids=new Set(requests.map(b=>b.id));
  const blockIds=new Set(s.blocks.filter(b=>a.venueIds.includes(b.venueId)).map(b=>b.id));
  const venueIds=new Set(s.venues.filter(v=>a.role==="lead"||requests.some(b=>b.venueId===v.id)||scope(a,{clubId:"",department:v.department,venueId:v.id})).map(v=>v.id));
  return {...s,receipts:{},requests,venues:s.venues.filter(v=>venueIds.has(v.id)),blocks:s.blocks.filter(b=>venueIds.has(b.venueId)),reviewers:s.reviewers.filter(r=>r.role!=="student"),audit:s.audit.filter(e=>ids.has(e.requestId)||blockIds.has(e.requestId)||(a.role==="super-admin"&&venueIds.has(e.requestId))),notices:s.notices.filter(n=>!n.userId&&a.role==="lead"&&a.clubIds.includes(n.clubId)),actor:a,serverTime:new Date(now).toISOString(),window:bookingWindow(now)};
}
export type WorkflowView=ReturnType<typeof projectWorkflow>&{
  page?:{nextCursor:string|null};
  coordinatedClubs?:{id:string;name:string}[];
};

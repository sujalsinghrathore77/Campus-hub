import {addDemoBookingNotices} from "./demoNotices";
import {reconcileBookingEvents} from "../bookingEvents/domain";
import {demoData,DemoDataStorage,exclusiveDemo} from "../persistence/demoData";
import {readCommunity} from "../persistence/communityStorage";
import {memberships} from "../../data/communityFixtures";
import { venues } from "../../data/fixtures";
import { clubs } from "../../data/communityFixtures";
import { addDays,todayIST } from "../../features/bookings/bookingCalendar";
import { browserStorage,readStorage,writeStorage,type StoragePort } from "../persistence/browserStorage";
import type { ScheduleBlock } from "../../data/models";
import { applyWorkflow,maintain,live,projectWorkflow,WorkflowError,type Actor,type WorkflowState,type WorkflowCommand } from "./engine";
export const BOOKING_CLOCK_KEY="campusevent.booking-clock.v1";
export function demoBookingNow(){
  const raw=readStorage(browserStorage,BOOKING_CLOCK_KEY),offset=raw===null?0:Number(raw);
  if(!Number.isFinite(offset)||Math.abs(offset)>90*86400000)throw new WorkflowError("STORAGE_CORRUPT","The demo booking clock is invalid. Saved requests were preserved.",503);
  return Date.now()+offset;
}
export function changeDemoBookingClock(minutes:number|null){
  const offset=minutes===null?0:demoBookingNow()-Date.now()+minutes*60000;
  if(!Number.isFinite(offset)||Math.abs(offset)>90*86400000)throw new WorkflowError("VALIDATION","Keep demo clock changes within 90 days.",400);
  writeStorage(browserStorage,BOOKING_CLOCK_KEY,String(offset));
  if(typeof window!=="undefined")window.dispatchEvent(new Event("campusevent:workflow-change"));
}
export const WORKFLOW_KEY="campusevent.booking-workflow.v1";
export const staffDemoIds:Record<string,string>={faculty:"staff-faculty",hod:"staff-hod","resource-admin":"staff-resource","super-admin":"staff-super","department-reviewer":"staff-department"};
export function demoReviewers():Actor[]{
  return [{role:"faculty",id:"staff-faculty",name:"Prof. Kavya"},{role:"hod",id:"staff-hod",name:"Dr. Rao"},{role:"resource-admin",id:"staff-resource",name:"Kiran"},{role:"super-admin",id:"staff-super",name:"Dr. Sen"}].map(a=>({...a,role:a.role as Actor["role"],collegeId:"demo",departments:["CS"],clubIds:[],venueIds:["main-auditorium","ana","mech"]}));
}
export function freshWorkflow(now:number):WorkflowState {
  const s:WorkflowState={schemaVersion:1,collegeId:"demo",revision:0,ttlMinutes:4320,reminderMinutes:[1440,60,15],venues:[],reviewers:demoReviewers(),requests:[],blocks:[],audit:[],notices:[],receipts:{}};
  s.venues=venues.filter(v=>["main-auditorium","ana","mech"].includes(v.id)).map(v=>({id:v.id,name:v.name,capacity:v.capacity,department:"CS",version:1,steps:(v.id==="main-auditorium"?["faculty","hod","resource-admin"]:["faculty","resource-admin"]).map((role,i)=>({id:role,position:i,role:role as Actor["role"] & ("faculty"|"hod"|"resource-admin"),label:role==="faculty"?"Faculty coordinator":role==="hod"?"HOD":v.id==="main-auditorium"?"Resource admin":"Block in-charge"}))}));
  const a:Actor={id:"lead-ieee",name:"Isha",role:"lead",collegeId:"demo",clubIds:["ieee"],departments:[],venueIds:[]};
  for(const [i,venueId]of ["main-auditorium","ana","mech"].entries()){
    const id=applyWorkflow(s,a,{kind:"submit",key:"seed-request-"+i,clubId:"ieee",venueId,eventName:["Student innovation evening","Seminar on sustainable design","Algorithms study circle"][i],purpose:"Student-led learning and discussion for the campus community.",attendees:i?60:300,date:addDays(todayIST(now),4+i),start:i?10:16,end:i?12:18,recruit:false},now-86400000);
    s.requests.find(b=>b.id===id)!.clubName="IEEE Student Branch";
  }
  return s;
}
export function readWorkflow(storage:StoragePort=demoData):WorkflowState|null{
  const raw=readStorage(storage,WORKFLOW_KEY);if(!raw)return null;
  try{const s=JSON.parse(raw);if(s.schemaVersion===1&&s.collegeId==="demo"&&Array.isArray(s.requests)&&Array.isArray(s.venues)&&Array.isArray(s.blocks)&&Array.isArray(s.audit)&&Array.isArray(s.notices)&&Array.isArray(s.reviewers)&&s.receipts&&Number.isFinite(s.ttlMinutes))return s;}catch{}
  throw new WorkflowError("STORAGE_CORRUPT","Saved booking workflow data is damaged and has been preserved. Do not reset other demo data.",503);
}
export function workflowOccupancy(venueId:string,date:string,now=demoBookingNow()):ScheduleBlock[]{
  const s=readWorkflow();if(!s)return [];
  return [...s.requests.filter(b=>b.venueId===venueId&&b.date===date&&live(b,now)).map(b=>({start:b.start,end:b.end,kind:b.status==="confirmed"?"booked" as const:"held" as const,label:b.status==="confirmed"?"Confirmed booking":"Pending hold"})),...s.blocks.filter(b=>b.venueId===venueId&&b.date===date).map(b=>({start:b.start,end:b.end,kind:"blocked" as const,label:"Blocked · "+b.label}))];
}
function persistWorkflow(storage:StoragePort,s:WorkflowState,now:number){
  const priorAudit = readWorkflow(storage)?.audit.length ?? 0;
  for (const entry of s.audit.slice(priorAudit)) addDemoBookingNotices(s,entry);
  if(s.requests.some(b=>b.status==="confirmed"||b.eventId)){
    const community=readCommunity(storage);if(reconcileBookingEvents(s,community,{clubs,memberships},now)){
      if(!(storage instanceof DemoDataStorage))throw new WorkflowError("CONFIGURATION","Atomic linked demo storage is required.",503);
      storage.pairCommit(JSON.stringify(s),JSON.stringify(community));return;
    }
  }
  if(readStorage(storage,WORKFLOW_KEY)!==JSON.stringify(s))writeStorage(storage,WORKFLOW_KEY,JSON.stringify(s));
}
export class DemoWorkflowAdapter {
  constructor(private actor:()=>Actor,private storage:StoragePort=demoData,private now=demoBookingNow){}
  async load(){return exclusiveDemo(()=>{
    const s=readWorkflow(this.storage)??freshWorkflow(this.now()),old=JSON.stringify(s);maintain(s,this.now());
    projectWorkflow(s,this.actor(),this.now());
    void old;persistWorkflow(this.storage,s,this.now());
    return projectWorkflow(s,this.actor(),this.now());
  });}
  async command(c:WorkflowCommand){return exclusiveDemo(()=>{
    const s=readWorkflow(this.storage)??freshWorkflow(this.now());maintain(s,this.now());
    // Persist automatic expiry even when the attempted stale decision must fail.
    const raw=readStorage(this.storage,WORKFLOW_KEY);
    void raw;persistWorkflow(this.storage,s,this.now());
    const next=structuredClone(s),id=applyWorkflow(next,this.actor(),c,this.now());
    for(const b of next.requests)b.clubName=clubs.find(c=>c.id===b.clubId)?.name??b.clubName;
    persistWorkflow(this.storage,next,this.now());
    if(typeof window!=="undefined")window.dispatchEvent(new Event("campusevent:workflow-change"));
    return {id,view:projectWorkflow(next,this.actor(),this.now())};
  });}
}
export async function maintainDemoWorkflow(){return exclusiveDemo(()=>{
  const s=readWorkflow();if(!s)return;maintain(s,demoBookingNow());persistWorkflow(demoData,s,demoBookingNow());
});}

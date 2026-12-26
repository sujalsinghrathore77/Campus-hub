import {demoPrefix} from "../../config/staticDemo";
import type {WorkflowCommitted} from "./committed";
import {readLegacy} from "../persistence/legacyStorage";
import {fixtureSchedule} from "../../data/fixtures";
import {overlaps,WorkflowError} from "./engine";
import { community } from "../communityService";
import { demoWorkspace } from "../demo/workspaceSession";
import { sharedMode,request } from "../shared/runtime";
import { screenReads } from "../shared/screenReads";
import { demoReviewers,DemoWorkflowAdapter } from "./demoStore";
import type {Actor,WorkflowCommand,WorkflowView} from "./engine";
export function demoActor():Actor{
  const session=demoWorkspace.read(),staff=demoReviewers().find(a=>a.id===session.userId);
  return staff??{id:session.userId,name:community.currentUser().name,role:session.role==="lead"?"lead":"student",collegeId:"demo",clubIds:community.leadMemberships().map(m=>m.clubId),departments:[],venueIds:[]};
}
const local=new DemoWorkflowAdapter(demoActor);
const uncertainKeys=new Map<string,string>();
async function loadSharedWorkflow(signal:AbortSignal):Promise<WorkflowView>{let view=await request<WorkflowView>('/api/workflow',undefined,false,signal);const seen=new Set<string>();while(view.page?.nextCursor){const cursor=view.page.nextCursor;if(seen.has(cursor))throw new Error('Workflow pagination did not advance.');seen.add(cursor);const next=await request<WorkflowView>('/api/workflow?'+new URLSearchParams({cursor}),undefined,false,signal);for(const key of ['requests','venues','reviewers','blocks','audit','notices'] as const){const rows=new Map(view[key].map(x=>[x.id,x]));for(const x of next[key])rows.set(x.id,x as any);(next as any)[key]=[...rows.values()];}next.actor.clubIds=[...new Set([...view.actor.clubIds,...next.actor.clubIds])];view=next;}return view;}

export const workflow = {
  load:(signal?:AbortSignal):Promise<WorkflowView>=>sharedMode
    ? loadSharedWorkflow(signal ? AbortSignal.any([signal,AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000))
    : local.load(),
  async command(c:WorkflowCommand):Promise<Partial<WorkflowCommitted>&{id:string;view?:WorkflowView}>{
    const {key:requestedKey,...intent}=c, fingerprint=JSON.stringify(intent);
    const key=uncertainKeys.get(fingerprint)??requestedKey; uncertainKeys.set(fingerprint,key);
    if(!sharedMode&&c.kind==="submit"){
      const old=[...fixtureSchedule(c.venueId,c.date),...readLegacy().bookings.filter(b=>b.venueId===c.venueId&&b.date===c.date)];
      if(old.some(b=>overlaps(b,c)))throw new WorkflowError("SLOT_CONFLICT","This time overlaps an existing student demo hold or fixture.");
    }
    const result:Partial<WorkflowCommitted>&{id:string;view?:WorkflowView}=await (sharedMode?request<WorkflowCommitted>("/api/workflow",{...c,key}):local.command({...c,key}));
    if(sharedMode) {
      screenReads.invalidate(path=>path.startsWith("/api/venues?") || path==="/api/workflow");
      window.dispatchEvent(new Event("campusevent:booking-write"));
    }
    uncertainKeys.delete(fingerprint);return result;
  },
};
export interface BookingIntent {clubId:string;venueId:string;eventName:string;purpose:string;attendees:number}
const intentKey=demoPrefix+"campusevent.booking-intent.v1";
export function saveBookingIntent(intent:BookingIntent){sessionStorage.setItem(intentKey,JSON.stringify(intent));}
export function readBookingIntent():BookingIntent|null{try{const s=JSON.parse(sessionStorage.getItem(intentKey)||"null");return s&&typeof s.clubId==="string"&&typeof s.purpose==="string"&&Number.isInteger(s.attendees)?s:null;}catch{return null;}}

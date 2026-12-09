import type {StaffService,BookingDetailsResponse,BookingQueueItem} from "../contracts/staff";
import {live,overlaps,WorkflowError,type WorkflowView,type WorkflowCommand,type WorkflowBooking} from "./engine";
type Port={load:()=>Promise<WorkflowView>;command:(c:WorkflowCommand)=>Promise<{id:string;view?:WorkflowView}>};
function item(b:WorkflowBooking):BookingQueueItem{return{purpose:b.purpose,department:b.department,booking:b,club:{id:b.clubId,name:b.clubName},attendeeCount:b.attendees,expiresAt:b.expiresAt,revision:b.revision,activeStepId:b.status==="pending"?b.chain[b.step]?.id??null:null};}
export function bookingDetails(view:WorkflowView,id:string):BookingDetailsResponse {
  const b=view.requests.find(b=>b.id===id);if(!b)throw new WorkflowError("NOT_FOUND","This booking is not available to your account.",404);
  const clash=view.blocks.some(x=>x.venueId===b.venueId&&x.date===b.date&&overlaps(x,b))||view.requests.some(x=>x.id!==b.id&&x.venueId===b.venueId&&x.date===b.date&&live(x,Date.parse(view.serverTime))&&overlaps(x,b));
  return{request:item(b),chain:{chainVersion:String(b.chainVersion),steps:b.chain,activeStepId:item(b).activeStepId,entries:view.audit.filter(e=>e.requestId===id)},clashCheck:clash?"conflict":"clear",serverTime:view.serverTime};
}
/** M1 contracts implemented over either authoritative workflow adapter. */
export function createStaffService(port:Port):StaffService {
  return {
    async pending(input){
      const view=await port.load();
      const pending=view.requests.filter(b=>b.status==="pending"&&b.chain[b.step]?.role===view.actor.role&&(!input.venueId||b.venueId===input.venueId));
      const offset=input.cursor?pending.findIndex(b=>'k:'+b.id===input.cursor)+1:0;if(input.cursor&&!offset)throw new WorkflowError('VALIDATION','Queue cursor is no longer available.',400);const page=pending.slice(offset,offset+30);return{items:page.map(item),nextCursor:offset+30<pending.length?'k:'+page.at(-1)!.id:null,serverTime:view.serverTime};
    },
    async details({bookingId}){return bookingDetails(await port.load(),bookingId);},
    async history({bookingId}){return bookingDetails(await port.load(),bookingId).chain;},
    async decide(input){
      const result=await port.command({kind:"decide",key:input.idempotencyKey,id:input.bookingId,expectedRevision:input.expectedRevision,stepId:input.stepId,decision:input.decision,reason:input.reason});
      const view=result.view??await port.load();
      const entry=view.audit.find(e=>e.requestId===input.bookingId&&e.actorId===view.actor.id&&e.action===input.decision);
      return{details:bookingDetails(view,input.bookingId),auditId:entry?.id??""};
    },
  };
}

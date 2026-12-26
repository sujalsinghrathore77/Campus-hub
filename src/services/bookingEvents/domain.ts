import type {CommunityState,EventPost,PostInput,Club,Membership} from "../../data/models";
import type {WorkflowState,WorkflowBooking} from "../workflow/engine";
import {blankDetails} from "../../data/communityFixtures";
import {eventInstant} from "../../features/events/eventQueries";
import {appError} from "../../lib/errors";
export type BookingSource=Pick<WorkflowBooking,"id"|"clubId"|"venueId"|"date"|"start"|"end"|"status"|"attendees">;
export interface BookingContext {bookings:BookingSource[];venues:{id:string;name:string;capacity:number}[]}
export const bookingClock=(hour:number)=>{const m=Math.round(hour*60);return `${String(Math.floor(m/60)).padStart(2,"0")}:${String(m%60).padStart(2,"0")}`;};
export function decorateBooking(e:EventPost,context:BookingContext):EventPost{
  const next=structuredClone(e);delete next.venueBooking;
  if(!e.details.linkedBookingId)return next;
  const b=context.bookings.find(b=>b.id===e.details.linkedBookingId&&b.clubId===e.details.clubId),v=context.venues.find(v=>v.id===b?.venueId);
  if(b&&v)next.venueBooking={id:b.id,clubId:b.clubId,venueId:v.id,venueName:v.name,capacity:v.capacity,status:b.status,date:b.date,startTime:bookingClock(b.start),endTime:bookingClock(b.end)};
  return next;
}
export function linkedInputErrors(e:EventPost,input:PostInput,context:BookingContext,publishing:boolean):string[]{
  const id=e.details.linkedBookingId;if(!id)return [];
  const b=context.bookings.find(b=>b.id===id&&b.clubId===e.details.clubId),v=context.venues.find(v=>v.id===b?.venueId);
  if(!b||!v)return ["The linked booking is unavailable. Refresh or request a new booking before publishing."];
  const errors:string[]=[];
  if(input.bookingId!==id||input.venueMode!=="booking"||input.venueName!==v.name||input.eventDate!==b.date||input.startTime!==bookingClock(b.start)||input.endTime!==bookingClock(b.end))errors.push("The approved venue and time are read-only. Changing them requires a new booking request.");
  if(input.capacity!==null&&input.capacity>v.capacity)errors.push(`Capacity cannot exceed the venue’s ${v.capacity} seats.`);
  if(publishing&&(b.status!=="confirmed"||e.details.venueState==="changed"))errors.push("Venue changed: the linked booking must still be confirmed before publishing.");
  return errors;
}
/** Same transition for demo and server; callers commit both aggregates and audits atomically. */
export function reconcileBookingEvents(workflow:WorkflowState,state:CommunityState,directory:{clubs:Club[];memberships:Membership[]},now:number){
  const stamp=new Date(now).toISOString();let changed=false;
  for(const b of workflow.requests){
    let event=state.events.find(e=>e.details.linkedBookingId===b.id);
    const venue=workflow.venues.find(v=>v.id===b.venueId),club=directory.clubs.find(c=>c.id===b.clubId);
    const publisher=directory.memberships.find(m=>m.clubId===b.clubId&&m.role==="lead"&&(m.userId===b.ownerId||b.requestedByStaff));
    if(!event&&b.status==="confirmed"&&venue&&club&&b.attendees>0&&publisher){
      if(b.attendees>venue.capacity)throw appError("VALIDATION","Expected attendees exceed the current venue capacity. Request a suitable venue before confirmation.","booking-events","create");
      const id="booking-event-"+b.id;
      if(state.events.some(e=>e.id===id))throw appError("CONFLICT","The automatic event ID is already in use. Nothing was changed.","booking-events","create");
      const details=blankDetails(b.clubId,publisher.userId,stamp);
      Object.assign(details,{linkedBookingId:b.id,bookingId:b.id,venueMode:"booking",venueName:venue.name,eventDate:b.date,startTime:bookingClock(b.start),endTime:bookingClock(b.end),capacity:b.attendees,description:b.purpose,eligibility:"Members of this college",registrationOpensAt:stamp,registrationClosesAt:new Date(eventInstant(b.date,bookingClock(b.start))).toISOString()});
      event={id,type:"event",title:b.eventName,club:club.name,initials:club.initials,venue:venue.name,date:b.date,time:bookingClock(b.start),details};state.events.push(event);b.eventId=id;changed=true;
      workflow.audit.push({id:"event-draft:"+b.id,actorId:"system",actorName:"CampusEvent",role:"system",requestId:b.id,action:"event-draft",previousState:"none",newState:"draft",occurredAt:stamp,reason:"Created one draft event from the confirmed booking."});
    }
    if(!event)continue;
    if(b.eventId!==event.id){b.eventId=event.id;changed=true;}
    if(b.status==="confirmed"||event.details.draftDeletedAt||event.details.venueState==="changed"||eventInstant(event.details.eventDate,event.details.endTime||"23:59")<=now)continue;
    const reason=workflow.audit.slice().reverse().find(a=>a.requestId===b.id&&["cancel","override","expire"].includes(a.action))?.reason||`Booking is ${b.status}.`;
    event.details.venueState="changed";event.details.venueChangedReason=reason;event.details.venueChangedAt=stamp;event.details.updatedAt=stamp;event.details.revision++;changed=true;
    const recipients=new Set([...directory.memberships.filter(m=>m.role==="lead"&&m.clubId===b.clubId).map(m=>m.userId),...state.registrations.filter(r=>r.eventId===event!.id&&["registered","waitlisted"].includes(r.status)).map(r=>r.userId)]);
    for(const userId of recipients){const id=`venue-change:${event.id}:${userId}`;if(!state.notifications.some(n=>n.id===id))state.notifications.push({id,userId,eventId:event.id,title:"Venue changed · "+event.title,text:reason+" New registrations are paused. Your existing registration is preserved; wait for the club’s update.",createdAt:stamp,read:false});}
    workflow.audit.push({id:"event-venue-changed:"+b.id,actorId:"system",actorName:"CampusEvent",role:"system",requestId:b.id,action:"venue-changed",previousState:event.details.status,newState:"Venue changed",occurredAt:stamp,reason});
  }
  if(changed)state.revision++;
  return changed;
}

import type { Booking,ScheduleBlock } from "../data/models";
import { fixtureSchedule } from "../data/fixtures";
import { bookingWindow, dateError, hoursFor } from "../features/bookings/bookingCalendar";
import { ApiError } from "./shared/runtime";
import { AppError } from "../lib/errors";
import { AvailabilityError, type AvailabilityResponse, type AvailabilityService } from "./contracts/availability";
export function createDemoAvailabilityAdapter(readBookings: ()=>Booking[], now=Date.now, extraBlocks:(venueId:string,date:string,now:number)=>ScheduleBlock[]=()=>[]): AvailabilityService {
  return { async load({venueId,date}) {
    const clock=now(),issue=dateError(date,clock);
    if(issue)throw new AvailabilityError("VALIDATION",issue);
    try {
      return {venueId,date,serverTime:new Date(clock).toISOString(),...bookingWindow(clock),hours:hoursFor(venueId),blocks:[
        ...fixtureSchedule(venueId,date), ...extraBlocks(venueId,date,clock),
        ...readBookings().filter(b=>b.venueId===venueId && b.date===date).map(b=>({start:b.start,end:b.end,label:`Held · ${b.eventName}`,kind:"held" as const})),
      ]};
    }catch(e){if(e instanceof AppError)throw e;throw new AvailabilityError("UNAVAILABLE","Availability could not be loaded. Retry before sending a request.");}
  }};
}
export function createSharedAvailabilityAdapter(request: <T>(path:string)=>Promise<T>): AvailabilityService {
  return {async load(input) {
    try{return await request<AvailabilityResponse>("/api/bookings/availability?"+new URLSearchParams({...input}));}
    catch(e){
      if(e instanceof ApiError)throw new AvailabilityError(e.status>=500?"UNAVAILABLE":e.status===401||e.status===403?"PERMISSION":"VALIDATION",e.message,e.requestId);
      throw new AvailabilityError("UNAVAILABLE",e instanceof Error?e.message:"The shared availability service could not be reached.");
    }
  }};
}

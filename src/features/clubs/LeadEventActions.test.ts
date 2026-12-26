import { expect, it } from "vitest";
import { blankDetails } from "../../data/communityFixtures";
import type { EventPost } from "../../data/models";
import { leadEventFilters, matchesLeadEvent } from "./LeadEventActions";

it("groups events by the canonical IST end, independently of registration closure",()=>{
  const date="2026-12-25";
  const start={...blankDetails("club","lead",date),status:"published" as const,eventDate:date,registrationsClosed:true};
  const event=(title:string,details:Partial<EventPost["details"]>):EventPost=>({
    id:title,title,type:"event",club:"Club",initials:"C",venue:"Hall",date,time:"",details:{...start,...details},
  });
  const events=[event("ongoing",{endTime:"18:00"}),event("legacy",{}),event("ended",{endTime:"17:00"}),
    event("draft",{status:"draft"}),event("deleted",{status:"draft",draftDeletedAt:date}),event("cancelled",{status:"cancelled"}),
    event("archived",{leadArchivedAt:date})];
  const now=Date.parse(date+"T17:00:00+05:30");
  const counts=(instant:number)=>leadEventFilters.map(filter=>events.filter(item=>matchesLeadEvent(item,filter,instant)).length);
  expect(counts(now)).toEqual([5,2,1,2,1]);
  expect(counts(Date.parse(date+"T23:59:00+05:30"))).toEqual([5,0,1,4,1]);
});

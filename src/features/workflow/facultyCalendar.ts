import type { ScheduleBlock } from "../../data/models";
import type { WorkflowView } from "../../services/workflow/engine";

export const assignmentHelp="Ask your HOD or super admin to update your assignments in People.";
export const unassignedFaculty="You’re not assigned to any club or venue yet. "+assignmentHelp;

type FacultyScope=Pick<WorkflowView,"actor"|"venues">;
export function approvalVenues(view:FacultyScope) {
  return view.venues.filter(venue=>venue.steps.some(step=>
    step.role===view.actor.role && (!step.reviewerId || step.reviewerId===view.actor.id)));
}

export function facultyWithoutAssignments(view:FacultyScope) {
  return view.actor.role==="faculty" &&
    !view.actor.clubIds.length && !view.actor.venueIds.length && !approvalVenues(view).length;
}

export function freeIntervals({opens,closes}:{opens:number;closes:number},blocks:ScheduleBlock[]) {
  const free:{start:number;end:number}[]=[];
  let cursor=opens;
  for (const {start,end} of [...blocks].sort((a,b)=>a.start-b.start)) {
    if (end<=cursor || start>=closes) continue;
    if (start>cursor) free.push({start:cursor,end:start});
    cursor=Math.min(closes,Math.max(cursor,end));
  }
  if (cursor<closes) free.push({start:cursor,end:closes});
  return free;
}

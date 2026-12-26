import {expect,it} from "vitest";
import {approvalVenues,facultyWithoutAssignments,freeIntervals} from "./facultyCalendar";
import type {WorkflowView} from "../../services/workflow/engine";

it("computes available hours around overlapping holds, bookings and blocks",()=>{
  expect(freeIntervals({opens:9,closes:17},[
    {kind:"held",start:8,end:10,label:""},
    {kind:"blocked",start:12,end:14,label:""},
    {kind:"booked",start:13,end:15,label:""},
    {kind:"held",start:16,end:19,label:""},
  ])).toEqual([{start:10,end:12},{start:15,end:16}]);
  expect(freeIntervals({opens:9,closes:17},[])).toEqual([{start:9,end:17}]);
});

it("distinguishes accessible venues from venues assigned to a faculty coordinator",()=>{
  const view:Pick<WorkflowView,"actor"|"venues">={
    actor:{id:"me",name:"Coordinator",collegeId:"college",role:"faculty",clubIds:[],venueIds:[],departments:["ISE"]},
    venues:[{id:"hall",name:"Hall",department:"ISE",capacity:100,version:1,
      steps:[{id:"faculty",label:"Faculty",position:0,role:"faculty",reviewerId:"other"},
        {id:"hod",label:"HOD",position:1,role:"hod"}]}],
  };
  expect(approvalVenues(view)).toEqual([]);
  expect(facultyWithoutAssignments(view)).toBe(true);
  view.venues[0].steps[0].reviewerId="me";
  expect(facultyWithoutAssignments(view)).toBe(false);
});

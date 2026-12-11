import {beforeEach,describe,it,expect,vi} from "vitest";
import {DemoWorkflowAdapter,freshWorkflow,WORKFLOW_KEY,demoReviewers} from "./demoStore";
import {applyWorkflow,maintain,live,type Actor,type WorkflowState,type WorkflowCommand} from "./engine";
let s:WorkflowState;const now=Date.parse("2026-11-15T05:00:00Z");
const lead:Actor={id:"lead-ieee",name:"Isha",role:"lead",collegeId:"demo",clubIds:["ieee"],departments:[],venueIds:[]};
beforeEach(()=>{s=freshWorkflow(now);});
const decide=(state:WorkflowState,actor:Actor,id=state.requests[0].id,decision:"approve"|"decline"="approve",reason="Reviewed event plan")=>{const b=state.requests.find(b=>b.id===id)!;return applyWorkflow(state,actor,{kind:"decide",key:crypto.randomUUID(),id,stepId:b.chain[b.step]?.id,expectedRevision:b.revision,decision,reason},now);};
describe("booking workflow domain and local transactions",()=>{
  it("moves auditorium through exactly Faculty, HOD and resource admin with distinct audit actors",()=>{
    const b=s.requests[0];for(const role of ["faculty","hod","resource-admin"]){decide(s,demoReviewers().find(a=>a.role===role)!);expect(b.step).toBe(["faculty","hod","resource-admin"].indexOf(role)+1);}
    expect(b.status).toBe("confirmed");expect(live(b,now+10*86400000)).toBe(true);
    expect(s.audit.filter(a=>a.action==="approve").map(a=>a.actorId)).toEqual(["staff-faculty","staff-hod","staff-resource"]);
  });
  it("seminar hall skips HOD and cannot be approved by HOD",()=>{
    const b=s.requests[1];decide(s,demoReviewers()[0],b.id);expect(b.chain[b.step].label).toBe("Block in-charge");
    expect(()=>decide(s,demoReviewers()[1],b.id)).toThrow(/outside your assignment/);
    decide(s,demoReviewers()[2],b.id);expect(b.status).toBe("confirmed");
  });
  it("requires a decline reason and notifies the club while releasing the hold",()=>{
    const b=s.requests[0];expect(()=>decide(s,demoReviewers()[0],b.id,"decline","")).toThrow(/decline reason/);
    decide(s,demoReviewers()[0],b.id,"decline","Please reduce the attendance estimate");
    expect(b.status).toBe("declined");expect(live(b,now)).toBe(false);expect(s.notices.at(-1)?.message).toContain("reduce");
    expect(()=>decide(s,demoReviewers()[0],b.id)).toThrow(/no longer awaiting/);
  });
  it("expired holds release without a reviewer and each reminder threshold appears once",()=>{
    const b=s.requests[0],deadline=Date.parse(b.expiresAt);
    maintain(s,deadline-10*60000);maintain(s,deadline-5*60000);
    expect(s.notices.filter(n=>n.requestId===b.id&&n.id.startsWith("reminder:"))).toHaveLength(3);
    maintain(s,deadline);expect(b.status).toBe("expired");expect(live(b,deadline)).toBe(false);
    expect(()=>decide(s,demoReviewers()[0],b.id)).toThrow(/expired/);
  });
  it("cancellation is terminal and records its reason",()=>{
    const b=s.requests[0];applyWorkflow(s,lead,{kind:"cancel",key:crypto.randomUUID(),id:b.id,expectedRevision:b.revision,reason:"Schedule changed"},now);
    expect(b.status).toBe("cancelled");expect(s.audit.at(-1)?.reason).toBe("Schedule changed");expect(()=>decide(s,demoReviewers()[0],b.id)).toThrow();
  });
  it("keeps older chain snapshots after an edit and copies the new version only to new requests",()=>{
    const v=s.venues[0],old=structuredClone(s.requests[0].chain);
    applyWorkflow(s,demoReviewers()[3],{kind:"chain",key:crypto.randomUUID(),venueId:v.id,expectedVersion:1,steps:v.steps.filter(x=>x.role!=="hod")},now);
    expect(s.requests[0].chain).toEqual(old);
    const id=applyWorkflow(s,lead,{kind:"submit",key:crypto.randomUUID(),clubId:"ieee",venueId:v.id,eventName:"New request",purpose:"Another student community meeting",attendees:50,date:s.requests[0].date,start:18,end:20,recruit:false},now);
    expect(s.requests.find(b=>b.id===id)?.chain.map(x=>x.role)).toEqual(["faculty","resource-admin"]);expect(s.requests.find(b=>b.id===id)?.chainVersion).toBe(2);
  });
  it("rejects unusable or unassignable chains",()=>{
    const v=s.venues[0];expect(()=>applyWorkflow(s,demoReviewers()[3],{kind:"chain",key:crypto.randomUUID(),venueId:v.id,expectedVersion:1,steps:v.steps.slice().reverse()},now)).toThrow(/Use Faculty/);
    s.reviewers=s.reviewers.filter(a=>a.role!=="hod");expect(()=>applyWorkflow(s,demoReviewers()[3],{kind:"chain",key:crypto.randomUUID(),venueId:v.id,expectedVersion:1,steps:v.steps},now)).toThrow(/Assign/);
  });
  it("priority override requires the exact affected revisions and records all outcomes",()=>{
    const b=s.requests[0],c:WorkflowCommand={kind:"block",key:crypto.randomUUID(),venueId:b.venueId,date:b.date,start:b.start,end:b.end,label:"Official exam",reason:"Required exam timetable",override:true,affected:[]};
    expect(()=>applyWorkflow(s,demoReviewers()[2],c,now)).toThrow(/changed/);
    applyWorkflow(s,demoReviewers()[2],{...c,affected:[b.id+"@"+b.revision]},now);
    expect(b.status).toBe("overridden");expect(s.blocks).toHaveLength(1);expect(s.notices.at(-1)?.message).toContain("Required exam");
    expect(s.audit.slice(-2).map(a=>a.action)).toEqual(["override","block"]);
  });
  it("replays successful decisions without advancing another step and refuses changed retry payloads",()=>{
    const b=s.requests[0],c:WorkflowCommand={kind:"decide",key:crypto.randomUUID(),id:b.id,expectedRevision:b.revision,stepId:b.chain[0].id,decision:"approve",reason:"Reviewed"};
    applyWorkflow(s,demoReviewers()[0],c,now);applyWorkflow(s,demoReviewers()[0],c,now);expect(b.step).toBe(1);expect(s.audit.filter(a=>a.action==="approve")).toHaveLength(1);
    expect(()=>applyWorkflow(s,demoReviewers()[0],{...c,reason:"Changed"},now)).toThrow(/different input/);
  });
  it("serializes two tabs and rolls back every record on local write failure",async()=>{
    let raw=JSON.stringify(s);const storage={getItem:()=>raw,setItem:(_k:string,v:string)=>{raw=v;}};
    const actor=()=>demoReviewers()[0],a=new DemoWorkflowAdapter(actor,storage,()=>now),b=s.requests[0];
    const c:WorkflowCommand={kind:"decide",key:crypto.randomUUID(),id:b.id,expectedRevision:1,stepId:"faculty",decision:"approve",reason:"Reviewed"};
    const results=await Promise.allSettled([a.command(c),a.command({...c,key:crypto.randomUUID()})]);expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
    const before=raw;storage.setItem=vi.fn(()=>{throw Error("quota");});
    const admin=new DemoWorkflowAdapter(()=>demoReviewers()[1],storage,()=>now);
    await expect(admin.command({...c,key:crypto.randomUUID(),expectedRevision:2,stepId:"hod"})).rejects.toMatchObject({code:"STORAGE_WRITE"});
    expect(raw).toBe(before);expect(JSON.parse(raw).requests[0].step).toBe(1);
    expect(WORKFLOW_KEY).toContain("campusevent");
  });
});
it.each(["faculty","hod"] as const)("records the %s requester and skips only that assigned step",role=>{
 const actor=demoReviewers().find(a=>a.role===role)!;
 const id=applyWorkflow(s,actor,{kind:"submit",key:crypto.randomUUID(),clubId:"ieee",venueId:s.venues[0].id,date:s.requests[0].date,start:18,end:20,eventName:"Department forum",attendees:40,purpose:"Department student forum",recruit:false},now);
 const b=s.requests.find(r=>r.id===id)!;
 expect(b.ownerId).toBe(actor.id);
 expect(s.audit.some(a=>a.requestId===id && a.actorId===actor.id && a.action==="requested by")).toBe(true);
 expect(()=>decide(s,actor,id)).toThrow(/own request/);
 decide(s,demoReviewers()[role==="faculty"?1:0],id);
 expect(b.chain[b.step].role).toBe("resource-admin");
 decide(s,demoReviewers()[2],id);expect(b.status).toBe("confirmed");
});

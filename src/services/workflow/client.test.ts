import {it,expect,vi,afterEach} from "vitest";
afterEach(()=>{vi.unstubAllGlobals();vi.resetModules();});
it("the demo facade sends zero network requests during role switches, submission, decisions and cancellation",async()=>{
  vi.resetModules();const bytes=new Map<string,string>();
  vi.stubGlobal("location",{pathname:"/demo/workspace"});
  vi.stubGlobal("localStorage",{getItem:(k:string)=>bytes.get(k)??null,setItem:(k:string,v:string)=>bytes.set(k,v)});
  vi.stubGlobal("window",new EventTarget());vi.stubGlobal("navigator",{});
  const network=vi.fn(()=>{throw Error("A demo operation must never use the network");});vi.stubGlobal("fetch",network);
  const {initialiseDemoSession}=await import("../persistence/demoSession");initialiseDemoSession(globalThis.localStorage);
  const communityBefore=bytes.get("campusevent.community.v2");
  const {demoWorkspace}=await import("../demo/workspaceSession");
  const {workflow}=await import("./client");
  demoWorkspace.select("lead");const initial=await workflow.load(),b=initial.requests[0];
  await workflow.command({kind:"submit",key:crypto.randomUUID(),clubId:"ieee",venueId:b.venueId,eventName:"Transport isolation submission",purpose:"Verify that submitting a new club request is local only.",attendees:30,date:b.date,start:18,end:20,recruit:false});
  for(const role of ["faculty","hod","resource-admin"] as const){
    demoWorkspace.select(role);const view=await workflow.load(),current=view.requests.find(x=>x.id===b.id)!;
    await workflow.command({kind:"decide",key:crypto.randomUUID(),id:b.id,expectedRevision:current.revision,stepId:current.chain[current.step].id,decision:"approve",reason:"Transport isolation review"});
  }
  demoWorkspace.select("lead");const confirmed=(await workflow.load()).requests.find(x=>x.id===b.id)!;
  expect(confirmed.status).toBe("confirmed");
  await workflow.command({kind:"cancel",key:crypto.randomUUID(),id:b.id,expectedRevision:confirmed.revision,reason:"Demo cancellation"});
  expect(network).not.toHaveBeenCalled();
  expect(bytes.get("campusevent.community.v2")).toBe(communityBefore);
  expect(JSON.parse(communityBefore!).events.find((e:{id:string})=>e.id==="techfest").details.status).toBe("published");
});
it("keeps the same workflow key after an uncertain shared response",async()=>{
  vi.resetModules();vi.stubGlobal("location",{pathname:"/workflow/queue"});
  const keys:string[]=[];vi.stubGlobal("fetch",vi.fn(async(_url:string,options:RequestInit)=>{keys.push(JSON.parse(String(options.body)).key);if(keys.length===1)throw Error("Response lost");return Response.json({id:"request-1",view:{}});}));
  const {workflow}=await import("./client");
  const input={kind:"decide" as const,id:"request-1",expectedRevision:1,stepId:"faculty",decision:"approve" as const,reason:"Reviewed"};
  await expect(workflow.command({...input,key:crypto.randomUUID()})).rejects.toThrow(/could not be reached/);
  await workflow.command({...input,key:crypto.randomUUID()});
  expect(keys[0]).toBe(keys[1]);
});
